import { createHash } from "node:crypto";
import { knowledgeUsageEvents as events } from "@personal-os/database";
import type {
  AccessScope,
  KnowledgePurpose,
  KnowledgeQuery,
  KnowledgeRecord,
  KnowledgeRecordReference,
  KnowledgeUsageSummary,
} from "@personal-os/domain";
import { and, eq, sql } from "drizzle-orm";
import { AppError } from "../errors.js";
import type { Principal } from "../types.js";
import {
  createKnowledgeAccess,
  createKnowledgeDisclosureCache,
  type KnowledgeTransaction,
  ownedKnowledgeHistory,
  ownedKnowledgeRevision,
  ownedUsageRevisions,
  projectKnowledgeRevision,
} from "./access.js";

export type UsageSurface =
  | "search"
  | "context"
  | "core"
  | "mail"
  | "finances"
  | "read"
  | "chat"
  | "finance_card"
  | "owner_edit";
function surfaceScopes(surface: UsageSurface): AccessScope[] {
  if (surface === "finance_card" || surface === "finances") return ["finances:read"];
  return surface === "mail" ? ["mail:read"] : [];
}

export async function recordExposure(
  tx: KnowledgeTransaction,
  principal: Principal,
  at: Date,
  surface: UsageSurface,
  records: readonly (Pick<KnowledgeRecord, "id" | "revision"> &
    Partial<Pick<KnowledgeRecord, "sensitivity">>)[],
  purpose?: KnowledgePurpose,
  kind: "surfaced" | "corrected" = "surfaced",
  workspace?: KnowledgeQuery["workspace"],
) {
  if (!records.length || (kind === "surfaced" && principal.actorType !== "agent")) return;
  await tx.insert(events).values(
    records.map((record) => ({
      userId: principal.userId,
      actorId: principal.actorId,
      recordId: record.id,
      revision: record.revision,
      kind,
      surface,
      purpose,
      occurredAt: at,
      requiredScopes: workspace ? [`${workspace}:read` as const] : surfaceScopes(surface),
      sensitive: record.sensitivity === "sensitive",
    })),
  );
}

async function historical(tx: KnowledgeTransaction, userId: string, ref: KnowledgeRecordReference) {
  const [row] = await ownedKnowledgeHistory(tx, userId, {
    recordId: ref.recordId,
    seek: { revision: ref.revision, inclusive: true },
    limit: 1,
  });
  return row?.revision === ref.revision ? projectKnowledgeRevision(row) : undefined;
}

/** Use the caller's transaction so an attached outcome and all its usage receipts commit together. */
export async function recordApplied(
  tx: KnowledgeTransaction,
  principal: Principal,
  at: Date,
  surface: "chat" | "finance_card",
  outcomeId: string,
  purpose: KnowledgePurpose,
  refs: KnowledgeRecordReference[],
  replayOnly = false,
) {
  const access = createKnowledgeAccess(() => at);
  // The owner write lock serializes the lookup and insert even across rotated tokens.
  // Keep the actual reporting actor on each row. A card already has a stable message ID.
  const { authority } = await access.admit(tx, principal, ["knowledge:read", "knowledge:write"]);
  const outcomeKey =
    surface === "chat" ? `${authority.connectionId ?? principal.actorId}:${outcomeId}` : outcomeId;
  const normalized = refs
    .map((ref) => ({ ...ref, recordId: ref.recordId.toLowerCase() }))
    .sort((a, b) => a.recordId.localeCompare(b.recordId));
  const requestHash = createHash("sha256")
    .update(JSON.stringify([purpose, normalized]))
    .digest("hex");
  const rows = [];
  for (const ref of normalized) {
    const current = await ownedKnowledgeRevision(tx, principal, ref.recordId);
    await access.disclose(tx, principal, current);
    const stale = current.snapshot.revision !== ref.revision;
    const observed = stale ? await historical(tx, principal.userId, ref) : current;
    if (!observed) throw new AppError("not_found", "The memory revision is unavailable.");
    const policy = await access.effectiveDisclosure(tx, principal, observed);
    rows.push({
      userId: principal.userId,
      actorId: principal.actorId,
      ...ref,
      kind: "applied" as const,
      surface,
      purpose,
      outcomeKey,
      requestHash,
      stale,
      requiredScopes: surfaceScopes(surface),
      sensitive: policy.effectiveSensitivity === "sensitive",
      occurredAt: at,
    });
  }
  const [prior] = await tx
    .select({ hash: events.requestHash })
    .from(events)
    .where(
      and(
        eq(events.userId, principal.userId),
        eq(events.surface, surface),
        eq(events.outcomeKey, outcomeKey),
      ),
    )
    .limit(1);
  if (prior && prior.hash !== requestHash)
    throw new AppError("conflict", "This outcome already reported different memory use.");
  if (!prior && replayOnly)
    throw new AppError("conflict", "The saved card has different memory references.");
  if (!prior) await tx.insert(events).values(rows);
}

export function emptyUsage(): KnowledgeUsageSummary {
  return {
    surfaced30d: 0,
    applied30d: 0,
    appliedLifetime: 0,
    staleApplied30d: 0,
    corrected30d: 0,
    lastAppliedAt: null,
    purposes30d: [],
  };
}

/** Aggregate in PostgreSQL, then recheck disclosure of any older revision contributing signals. */
export async function dreamUsage(
  tx: KnowledgeTransaction,
  principal: Principal,
  at: Date,
  records: readonly Pick<KnowledgeRecord, "id" | "revision">[],
  scopes: AccessScope[],
) {
  const current = new Map(records.map((record) => [record.id, record.revision]));
  const totals = new Map<string, KnowledgeUsageSummary>();
  if (!records.length) return totals;
  const cutoff = new Date(at.getTime() - 30 * 86400000).toISOString();
  const groups = await tx
    .select({
      id: events.recordId,
      revision: events.revision,
      kind: events.kind,
      purpose: events.purpose,
      total: sql<number>`count(*)`.mapWith(Number),
      recent: sql<number>`count(*) filter(where ${events.occurredAt} >= ${cutoff})`.mapWith(Number),
      stale:
        sql<number>`count(*) filter(where ${events.stale} and ${events.occurredAt} >= ${cutoff})`.mapWith(
          Number,
        ),
      last: sql<string>`max(${events.occurredAt})::text`,
    })
    .from(events)
    .where(
      and(
        eq(events.userId, principal.userId),
        eq(events.sensitive, false),
        // Only applications contribute lifetime statistics.
        sql`(${events.kind} = 'applied' or ${events.occurredAt} >= ${cutoff})`,
        sql`${events.recordId} in (select value::uuid from jsonb_array_elements_text(${JSON.stringify([...current.keys()])}::jsonb))`,
        principal.actorType === "agent"
          ? sql`${events.requiredScopes} <@ ${JSON.stringify(scopes)}::jsonb`
          : undefined,
      ),
    )
    .groupBy(events.recordId, events.revision, events.kind, events.purpose);
  const access = createKnowledgeAccess(() => at);
  const checked = createKnowledgeDisclosureCache();
  const visible = new Set<string>();
  const older = new Map<string, { id: string; revision: number }>();
  for (const { id, revision } of groups) {
    if (current.get(id) !== revision) older.set(`${id}/${revision}`, { id, revision });
  }
  const refs = [...older.values()];
  for (let start = 0; start < refs.length; start += 100) {
    const batch = await ownedUsageRevisions(tx, principal.userId, refs.slice(start, start + 100));
    for (const row of batch) {
      const revision = projectKnowledgeRevision(row);
      const disclosure = await access.retrievalDisclosure(tx, principal, revision, checked);
      if (
        disclosure.state === "available" &&
        disclosure.projection.effectiveSensitivity === "standard"
      )
        visible.add(`${revision.snapshot.id}/${row.revision}`);
    }
  }
  for (const group of groups) {
    if (current.get(group.id) !== group.revision && !visible.has(`${group.id}/${group.revision}`))
      continue;
    const summary = totals.get(group.id) ?? emptyUsage();
    totals.set(group.id, summary);
    if (group.kind === "surfaced") summary.surfaced30d += group.recent;
    if (group.kind === "corrected") summary.corrected30d += group.recent;
    if (group.kind === "applied") {
      summary.applied30d += group.recent;
      summary.appliedLifetime += group.total;
      summary.staleApplied30d += group.stale;
      const last = new Date(group.last).toISOString();
      if (!summary.lastAppliedAt || last > summary.lastAppliedAt) summary.lastAppliedAt = last;
      if (group.purpose && group.recent && !summary.purposes30d.includes(group.purpose))
        summary.purposes30d.push(group.purpose);
      summary.purposes30d.sort();
    }
  }
  return totals;
}

export async function verifyCardUsageRetry(
  tx: KnowledgeTransaction,
  principal: Principal,
  id: string,
  refs: KnowledgeRecordReference[] | undefined,
  at: Date,
) {
  if (refs) return recordApplied(tx, principal, at, "finance_card", id, "bookkeeping", refs, true);
  const [prior] = await tx
    .select({ id: events.id })
    .from(events)
    .where(
      and(
        eq(events.userId, principal.userId),
        eq(events.surface, "finance_card"),
        eq(events.outcomeKey, id),
      ),
    )
    .limit(1);
  if (prior) throw new AppError("conflict", "The saved card has different memory references.");
}
