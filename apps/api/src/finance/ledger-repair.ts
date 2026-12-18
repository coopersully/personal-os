import { createHash } from "node:crypto";
import {
  auditEvents,
  type Database,
  financeEconomicEvents,
  financeMerchantAliases,
  financeProviderEvidenceRows,
  financeReimbursementMatches,
  financeReviewCases,
  financeTransactionAllocations,
  financeTransactionRelationships,
  financeTransactionRevisions,
  financeTransactions,
} from "@personal-os/database";
import { financeProvenanceSchema } from "@personal-os/domain";
import { and, desc, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";
import { AppError } from "../errors.js";
import { lockReimbursementTopology } from "../finance-reimbursement-locks.js";
import type { FinanceTransaction } from "./context.js";
import { prepareBreakdown } from "./ledger-allocations.js";
import {
  activeLinks,
  linkLedgerTransactions,
  reimbursementReservations,
  retireLedgerEvents,
} from "./ledger-relationships.js";
import { normalizedMerchant } from "./merchant-identity.js";
import { finishMaintenanceReviewFromApp } from "./review-action-service.js";

type Link = typeof financeTransactionRelationships.$inferSelect;
type Row = typeof financeTransactions.$inferSelect;
const row = financeTransactions;
const links = financeTransactionRelationships;

function changed() {
  return new AppError("conflict", "The historical evidence changed. Preview this page again.");
}

// Never infer a review decision from matching amounts. Require the owner's event,
// exact submitted pair, answer, actor and original request in the resolved case.
async function recoverLink(
  tx: FinanceTransaction,
  original: Row,
  link: Link,
  at: Date,
  digest: ReturnType<typeof createHash>,
) {
  const info = link.provenance;
  if (
    link.relationship === "split" ||
    link.transactionIds.length !== 2 ||
    !info ||
    typeof info.actorId !== "string" ||
    typeof info.requestId !== "string" ||
    !["user", "agent"].includes(String(info.actorType))
  )
    return false;
  const reviews = await tx
    .select()
    .from(financeReviewCases)
    .where(
      and(
        eq(financeReviewCases.userId, original.userId),
        eq(financeReviewCases.transactionId, original.id),
        eq(financeReviewCases.economicEventId, link.economicEventId),
        eq(financeReviewCases.status, "resolved"),
        eq(financeReviewCases.resolvedByActorId, info.actorId),
        sql`${financeReviewCases.resolutionProvenance}->>'requestId'=${info.requestId}`,
      ),
    )
    .orderBy(financeReviewCases.id)
    .limit(2)
    .for("update");
  // An audit correction can change who authorized this link or when, even
  // if the resulting pair is identical. Never choose between two histories.
  digest.update(
    JSON.stringify(reviews, (_key, value) =>
      typeof value === "bigint" ? value.toString() : value,
    ),
  );
  const [review] = reviews;
  if (
    reviews.length !== 1 ||
    !review?.resolvedAt ||
    review.resolvedByActorType !== info.actorType ||
    review.resolutionProvenance?.actorId !== info.actorId ||
    review.resolutionProvenance.actorType !== info.actorType ||
    review.resolution?.type !== "link_transactions" ||
    review.resolution.relationship !== link.relationship ||
    review.resolution.answer !== link.rationale ||
    review.resolution.relatedTransactionId !== link.transactionIds[1]
  )
    return false;
  const actorType = review.resolvedByActorType;
  if (actorType !== "agent" && actorType !== "user") return false;
  await linkLedgerTransactions(
    tx,
    {
      userId: original.userId,
      actorId: info.actorId,
      actorType,
      requestId: info.requestId,
      bypassEnabled: false,
      canMutate: false,
      canSelfApprove: false,
    },
    {
      relationship: link.relationship,
      transactionIds: link.transactionIds,
      rationale: link.rationale,
    },
    at,
    { source: "retained_resolution", eventId: link.economicEventId, observedAt: review.resolvedAt },
  );
  return true;
}

// A verified legacy child was created in the same split transaction, has no
// provider identity, and was never independently edited or used as evidence.
async function convertSplit(
  tx: FinanceTransaction,
  original: Row,
  link: Link,
  parts: Row[],
  now: Date,
) {
  const userId = original.userId;
  const provenance = financeProvenanceSchema.safeParse(link.provenance);
  if (
    !provenance.success ||
    !["user", "agent"].includes(provenance.data.actorType) ||
    !provenance.data.actorId ||
    !provenance.data.requestId ||
    original.category !== "Split" ||
    original.categoryRationale !== "Replaced by linked split parts." ||
    original.direction !== "transfer" ||
    original.transferGroupId ||
    new Set(link.transactionIds).size !== link.transactionIds.length ||
    parts.length < 2 ||
    parts.length !== link.transactionIds.length - 1
  )
    return false;
  const [event] = await tx
    .select()
    .from(financeEconomicEvents)
    .where(
      and(
        eq(financeEconomicEvents.userId, userId),
        eq(financeEconomicEvents.id, link.economicEventId),
      ),
    )
    .for("update");
  if (event?.kind !== "split" || event.stableKey !== "split:" + original.id) return false;
  const [revision] = await tx
    .select()
    .from(financeTransactionRevisions)
    .where(
      and(
        eq(financeTransactionRevisions.userId, userId),
        eq(financeTransactionRevisions.transactionId, original.id),
      ),
    )
    .orderBy(desc(financeTransactionRevisions.version))
    .limit(1);
  if (
    !revision ||
    JSON.stringify(revision.changes.splitPartIds) !==
      JSON.stringify(link.transactionIds.slice(1)) ||
    revision.provenance.actorId !== provenance.data.actorId ||
    revision.provenance.requestId !== provenance.data.requestId ||
    revision.provenance.actorType !== provenance.data.actorType
  )
    return false;
  const direction = parts[0]?.direction;
  if (
    !direction ||
    direction === "transfer" ||
    (original.providerDirection && direction !== original.providerDirection) ||
    parts.some(
      (part) =>
        part.accountId !== original.accountId ||
        part.merchant !== original.merchant ||
        part.transactionDate !== original.transactionDate ||
        part.providerTransactionId ||
        part.pendingTransactionId ||
        (part.currencyCode !== null && part.currencyCode !== original.currencyCode) ||
        part.transferGroupId ||
        part.pending ||
        part.direction !== direction ||
        part.amount <= 0 ||
        !part.categoryId ||
        part.categorySource !== provenance.data.actorType ||
        part.reconciliationStatus !== "matched" ||
        part.updatedAt.getTime() !== part.createdAt.getTime() ||
        part.createdAt.getTime() !== link.createdAt.getTime(),
    ) ||
    parts.reduce((sum, item) => sum + item.amount, 0) !== original.amount
  )
    return false;
  const ids = parts.map((item) => item.id);
  const [allocation] = await tx
    .select({ id: financeTransactionAllocations.id })
    .from(financeTransactionAllocations)
    .where(inArray(financeTransactionAllocations.transactionId, link.transactionIds))
    .limit(1);
  const [match] = await tx
    .select({ id: financeReimbursementMatches.id })
    .from(financeReimbursementMatches)
    .where(inArray(financeReimbursementMatches.creditTransactionId, link.transactionIds))
    .limit(1);
  const [review] = await tx
    .select({ id: financeReviewCases.id })
    .from(financeReviewCases)
    .where(inArray(financeReviewCases.transactionId, ids))
    .limit(1);
  const [edit] = await tx
    .select({ id: financeTransactionRevisions.id })
    .from(financeTransactionRevisions)
    .where(inArray(financeTransactionRevisions.transactionId, ids))
    .limit(1);
  if (
    edit ||
    allocation ||
    match ||
    review ||
    (await activeLinks(tx, userId, link.transactionIds)).length !== 1
  )
    return false;
  // Preserve the original historic link in place and keep
  // every synthetic row addressable by its original FK. The live projection
  // omits archived parts, including those the old writer incorrectly posted.
  await retireLedgerEvents(tx, userId, [link.economicEventId], now, "converted_split");
  const archived = await tx
    .update(financeProviderEvidenceRows)
    .set({
      providerRemoval: sql`jsonb_build_object('kind','superseded_split_part','removedAt',${now.toISOString()}::text,'parentId',${original.id}::text,'relationshipId',${link.id}::text)`,
      updatedAt: now,
    })
    .where(
      and(
        eq(financeProviderEvidenceRows.userId, userId),
        inArray(financeProviderEvidenceRows.id, ids),
        isNull(financeProviderEvidenceRows.providerRemoval),
      ),
    )
    .returning({ id: financeProviderEvidenceRows.id });
  if (archived.length !== ids.length) throw changed();
  await tx
    .update(row)
    .set({
      direction,
      reconciliationStatus: "not_applicable",
      category: null,
      categoryId: null,
      categoryConfidence: null,
      categoryRationale: null,
      categorySource: null,
      needsReview: true,
      updatedAt: now,
    })
    .where(and(eq(row.userId, userId), eq(row.id, original.id)));
  if (!original.pending) {
    const breakdown = await prepareBreakdown(
      tx,
      original,
      {
        allocations: parts.map((part) => ({
          amount: part.amount / 100,
          categoryId: part.categoryId ?? "",
          rationale: part.categoryRationale ?? "Historical split",
          treatment: "personal" as const,
        })),
        rationale: "Recovered from verified split history.",
      },
      provenance.data.actorType === "agent" ? "agent" : "user",
      () => now,
    );
    await breakdown.save();
  }
  return true;
}

const pageSize = 25;
// An account cascade can remove the first leg. Page each orphan by its
// first surviving posting, and ignore superseded versions of the same event.
async function orphanedLinks(tx: FinanceTransaction, owner: string, after?: string) {
  const result = await tx.execute<{ survivor: string; link_ids: string[] }>(sql`
    select survivor, array_agg(link_id order by link_id) as link_ids from (
      select r.id as link_id,
        (array_agg(t.id order by leg.ordinal) filter (where t.id is not null))[1] as survivor
      from ${links} r
      cross join lateral jsonb_array_elements_text(
        case when jsonb_typeof(r.transaction_ids) = 'array' then r.transaction_ids else '[]'::jsonb end
      ) with ordinality as leg(id, ordinal)
      left join ${row} t on t.user_id = r.user_id and t.id = case
        when leg.id ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then leg.id::uuid end
      where r.user_id = ${owner} and r.relationship <> 'split'
        and not exists (select 1 from ${links} n
            where n.user_id=r.user_id and n.economic_event_id=r.economic_event_id
              and (n.created_at,n.id)>(r.created_at,r.id))
      group by r.id
      having count(*) between 2 and 100 and count(t.id) between 1 and count(*) - 1
    ) missing
    ${after ? sql`where survivor > ${after}::uuid` : sql``}
    group by survivor order by survivor limit ${pageSize + 1}
  `);
  return new Map(result.rows.map((pair) => [pair.survivor, pair.link_ids]));
}

// Never rewrite a posting or a claim to make a broken link look balanced.
// Active receipts, overlapping events, groups or malformed records need review.
async function retireOrphan(tx: FinanceTransaction, link: Link, survivors: Row[], at: Date) {
  const ids = survivors.map((item) => item.id);
  if (
    link.relationship === "split" ||
    !financeProvenanceSchema.safeParse(link.provenance).success ||
    !link.transactionIds.every(
      (id) => typeof id === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(id),
    ) ||
    new Set(link.transactionIds).size !== link.transactionIds.length ||
    ids.length >= link.transactionIds.length ||
    survivors.some(
      (item) => item.pending || item.transferGroupId || item.direction === "transfer",
    ) ||
    (await activeLinks(tx, link.userId, ids)).some((item) => item.id !== link.id) ||
    (await reimbursementReservations(tx, link.userId, ids)).size
  )
    return false;
  await retireLedgerEvents(tx, link.userId, [link.economicEventId], at, "missing_leg");
  await tx
    .update(row)
    .set({
      needsReview: true,
      reconciliationStatus: link.relationship === "transfer" ? "candidate" : "not_applicable",
      updatedAt: at,
    })
    .where(and(eq(row.userId, link.userId), inArray(row.id, ids)));
  return true;
}

// A prior decision applies only to the same causes and supporting records.
// The receipt and the review use different keys: a case change invalidates a
// preview, but the review's own timestamps must never trigger another review.
async function refreshLedgerReview(
  tx: FinanceTransaction,
  input: {
    original: Row;
    link: Link | undefined;
    overlaps: Link[];
    orphanGroup: string[] | undefined;
    suspectAliases: (typeof financeMerchantAliases.$inferSelect)[];
    effects: string[];
    evidence: Record<string, unknown>;
    now: Date;
    digest: ReturnType<typeof createHash>;
  },
) {
  const { original, link, overlaps, orphanGroup, suspectAliases, effects, evidence, now, digest } =
    input;
  const { userId } = original;
  const stableKey = "legacy-ledger:" + original.id;
  const cases = financeReviewCases;
  const [prior] = await tx
    .select()
    .from(cases)
    .where(and(eq(cases.userId, userId), eq(cases.stableKey, stableKey)))
    .orderBy(sql`${cases.status} = 'resolved'`, desc(cases.createdAt), desc(cases.id))
    .limit(1)
    .for("update");
  digest.update(JSON.stringify([prior?.id, prior?.contextualRevision.toString()]));
  const reason = suspectAliases.length ? "ambiguous_merchant" : "low_confidence";
  const reasonCode = suspectAliases.length ? "merchant_identity" : "missing_provenance";
  const causes = effects.filter((effect) => effect.startsWith("review"));
  const reviewRevision = createHash("sha256")
    .update(
      JSON.stringify(
        [
          causes,
          reason,
          reasonCode,
          evidence,
          overlaps.length ? overlaps : link,
          orphanGroup,
          suspectAliases.map((alias) => [alias.id, alias.rawName, alias.normalizedName]),
          causes.includes("review_direction")
            ? [original.direction, original.providerDirection, original.categoryRationale]
            : null,
        ],
        (_key, value) => (typeof value === "bigint" ? value.toString() : value),
      ),
    )
    .digest("hex");
  if (prior?.evidence.reviewRevision === reviewRevision) return false;

  const values = {
    economicEventId: link?.economicEventId ?? null,
    reason,
    reasonCode,
    rationale:
      "Review the original account entry before confirming the merchant, category or linked amounts.",
    evidence: { effects: causes, ...evidence, reviewRevision },
  } as const;
  if (prior && prior.status !== "resolved") {
    const terminal = await finishMaintenanceReviewFromApp(tx, prior, "withdraw");
    const ownerCase = and(eq(cases.userId, userId), eq(cases.id, prior.id));
    const action = terminal ? { humanAction: terminal } : {};
    if (!prior.resolution && !prior.resolutionProvenance) {
      await tx
        .update(cases)
        .set({
          ...values,
          ...action,
          status: "open",
          proposedResolution: null,
          suggestedCategoryId: null,
          resolvedAt: null,
          resolvedByActorId: null,
          resolvedByActorType: null,
          lastSeenAt: now,
          updatedAt: now,
        })
        .where(ownerCase);
      return true;
    }
    // Clarifications belong to the evidence the owner saw. Retain that
    // history and give the new question its own unanswered generation.
    await tx
      .update(cases)
      .set({ ...action, status: "resolved", resolvedAt: now, updatedAt: now })
      .where(ownerCase);
  }
  await tx.insert(cases).values({
    ...values,
    userId,
    transactionId: original.id,
    stableKey,
    reopenedFromId: prior?.id,
  });
  return true;
}

type Summary = {
  inspected: number;
  converted: number;
  recovered: number;
  retiredOrphans: number;
  reviews: number;
  next: string | null;
  revision: string;
};
class DryRun extends Error {
  constructor(readonly summary: Summary) {
    super("Preview");
  }
}

// Internal operator entrypoint. No HTTP, agent or automatic execution. A preview
// executes the exact transaction then rolls it back. A confirmed replay is inert.
export async function repairFinanceLedger(
  db: Database,
  userId: string,
  options: { after?: string; revision?: string } = {},
): Promise<Summary> {
  try {
    return await db.transaction(
      async (tx) => {
        await lockReimbursementTopology(tx, userId);
        if (options.revision) {
          const [receipt] = await tx
            .select()
            .from(auditEvents)
            .where(
              and(
                eq(auditEvents.userId, userId),
                eq(auditEvents.action, "finance.legacy_ledger_batch"),
                eq(auditEvents.requestId, options.revision),
              ),
            )
            .limit(1);
          if (receipt?.after) return receipt.after as Summary;
        }
        const orphanIds = await orphanedLinks(tx, userId, options.after);
        const alias = financeMerchantAliases;
        const candidates = await tx
          .select()
          .from(row)
          .where(
            and(
              eq(row.userId, userId),
              options.after ? gt(row.id, options.after) : undefined,
              or(
                inArray(row.id, [...orphanIds.keys()]),
                and(
                  eq(row.categorySource, "rule"),
                  sql`${row.categoryRationale} like 'User rule: % is rent.'`,
                ),
                sql`exists (select 1 from ${alias} a where a.user_id=${row.userId} and a.merchant_id=${row.merchantId} and (a.normalized_name='' or a.raw_name ~ '[^ -~]'))`,
                sql`exists (select 1 from ${links} r where r.user_id=${row.userId} and r.transaction_ids->>0=${row.id}::text and (r.relationship='split' or not (r.provenance ? 'observedAt')) and not exists(select 1 from ${links} n where n.user_id=r.user_id and n.economic_event_id=r.economic_event_id and (n.created_at,n.id)>(r.created_at,r.id)))`,
              ),
            ),
          )
          .orderBy(row.id)
          .limit(pageSize + 1)
          .for("update");
        const page = candidates.slice(0, pageSize);
        const digest = createHash("sha256").update(JSON.stringify([userId, options.after ?? null]));
        const summary: Summary = {
          revision: "",
          inspected: page.length,
          converted: 0,
          recovered: 0,
          retiredOrphans: 0,
          reviews: 0,
          next: candidates.length > pageSize ? (page.at(-1)?.id ?? null) : null,
        };
        const now = new Date();
        for (const original of page) {
          const effects: string[] = [];
          const orphanGroup = orphanIds.get(original.id);
          const active = await activeLinks(tx, userId, [original.id]);
          // Keep all overlapping events intact. A single review covers the survivor,
          // and a change to any competing link must invalidate the operator's preview.
          const overlaps =
            orphanGroup && active.length > 1 ? active.sort((a, b) => a.id.localeCompare(b.id)) : [];
          const link = overlaps.length
            ? undefined
            : active.find((item) =>
                orphanGroup
                  ? orphanGroup.includes(item.id)
                  : item.transactionIds[0] === original.id &&
                    (item.relationship === "split" ||
                      !financeProvenanceSchema.safeParse(item.provenance).success),
              );
          const evidence = overlaps.length
            ? { relationshipIds: overlaps.map((item) => item.id) }
            : { relationshipId: link?.id ?? null };
          const suspectAliases = original.merchantId
            ? (
                await tx
                  .select()
                  .from(alias)
                  .where(and(eq(alias.userId, userId), eq(alias.merchantId, original.merchantId)))
                  .orderBy(alias.id)
              ).filter(
                (item) =>
                  !item.normalizedName || normalizedMerchant(item.rawName) !== item.normalizedName,
              )
            : [];
          const ids = orphanGroup
            ? (link?.transactionIds.filter((id) => id !== original.id) ?? [])
            : (link?.transactionIds.slice(1) ?? []);
          const related =
            ids.length &&
            ids.length <= 100 &&
            ids.every((id) => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu.test(id))
              ? await tx
                  .select()
                  .from(row)
                  .where(and(eq(row.userId, userId), inArray(row.id, ids)))
                  .orderBy(row.id)
                  .for("update")
              : [];
          const parts = ids.flatMap((id) => related.filter((item) => item.id === id));
          if (overlaps.length) {
            effects.push("review_link");
          } else if (link && orphanGroup) {
            if (await retireOrphan(tx, link, [original, ...parts], now)) {
              summary.retiredOrphans++;
              effects.push("retired_orphan");
            }
            effects.push("review_link");
          } else if (link) {
            let repaired = false;
            try {
              repaired = await tx.transaction((savepoint) =>
                link.relationship === "split"
                  ? convertSplit(savepoint, original, link, parts, now)
                  : parts.length === 1
                    ? recoverLink(savepoint, original, link, now, digest)
                    : Promise.resolve(false),
              );
            } catch (error) {
              if (!(error instanceof AppError) || error.code === "internal_error") throw error;
            }
            if (repaired && link.relationship === "split") {
              summary.converted++;
              effects.push("converted");
            }
            if (repaired && link.relationship !== "split") {
              summary.recovered++;
              effects.push("recovered");
            }
            if (!repaired || original.pending) effects.push("review_link");
          }
          if (suspectAliases.length) effects.push("review_alias");
          if (
            original.categorySource === "rule" &&
            /^User rule: .+ is rent\.$/.test(original.categoryRationale ?? "")
          )
            effects.push("review_direction");
          if (effects.some((item) => item.startsWith("review"))) {
            const refreshed = await refreshLedgerReview(tx, {
              original,
              link,
              overlaps,
              orphanGroup,
              suspectAliases,
              effects,
              evidence,
              now,
              digest,
            });
            if (refreshed) summary.reviews++;
            else effects.push("already_reviewed");
          }
          digest.update(
            JSON.stringify(
              [original, overlaps.length ? overlaps : link, parts, suspectAliases, effects],
              (_key, value) => (typeof value === "bigint" ? value.toString() : value),
            ),
          );
          if (
            effects.length &&
            (!effects.includes("already_reviewed") ||
              effects.includes("retired_orphan") ||
              effects.includes("recovered") ||
              effects.includes("converted"))
          )
            await tx.insert(auditEvents).values({
              userId,
              action: "finance.legacy_ledger_repaired",
              actorType: "system",
              actorId: "finance-ledger-repair",
              requestId: options.revision ?? "preview",
              entityType: "finance_transaction",
              entityId: original.id,
              before: evidence,
              after: { effects },
            });
        }
        summary.revision = digest.digest("hex");
        if (!options.revision) throw new DryRun(summary);
        if (options.revision !== summary.revision) throw changed();
        await tx.insert(auditEvents).values({
          userId,
          action: "finance.legacy_ledger_batch",
          actorType: "system",
          actorId: "finance-ledger-repair",
          requestId: summary.revision,
          entityType: "user",
          entityId: userId,
          after: summary,
        });
        return summary;
      },
      { isolationLevel: "serializable" },
    );
  } catch (error) {
    if (error instanceof DryRun) return error.summary;
    throw error;
  }
}
