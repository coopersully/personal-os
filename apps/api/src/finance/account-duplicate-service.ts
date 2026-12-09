import { createHash } from "node:crypto";
import {
  auditEvents,
  type Database,
  financeAccounts,
  financeProviderItems,
  financeTransactions,
} from "@personal-os/database";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { AppError } from "../errors.js";
import { plaidAccountsHaveSameIdentity } from "../finance-provider-item-service.js";
import type { FinanceTransaction } from "./context.js";

const normalized = (value: string) => value.normalize("NFKC").trim().toLocaleLowerCase("en-US");

/** Provider evidence survives user-editable display names; never expose remote IDs. */
export function financeProviderDuplicateGroups(
  rows: Array<typeof financeAccounts.$inferSelect>,
): string[][] {
  const buckets = new Map<string, Array<typeof financeAccounts.$inferSelect>>();
  const groups: string[][] = [];
  for (const row of rows) {
    if (row.provider !== "plaid") continue;
    const identity = {
      institutionId: row.providerInstitutionId,
      mask: row.providerAccountMask,
      persistentAccountId: row.providerPersistentAccountId,
      name: row.providerAccountName ?? "",
    };
    const keys = [
      ...(identity.persistentAccountId ? [`persistent:${identity.persistentAccountId}`] : []),
      ...(identity.institutionId && identity.mask && identity.name
        ? [
            `composite:${JSON.stringify([identity.institutionId, identity.mask.trim(), identity.name.trim().replace(/\s+/gu, " ").toLocaleLowerCase("en-US")])}`,
          ]
        : []),
    ];
    for (const key of keys) {
      const previous = buckets.get(key) ?? [];
      for (const other of previous) {
        if (
          plaidAccountsHaveSameIdentity(identity, {
            institutionId: other.providerInstitutionId,
            mask: other.providerAccountMask,
            persistentAccountId: other.providerPersistentAccountId,
            name: other.providerAccountName ?? "",
          })
        )
          groups.push([other.id, row.id]);
      }
      buckets.set(key, [...previous, row]);
    }
  }
  return groups;
}

/** Owner-scoped evidence only. Equal ledger entries are candidates, never permission to delete. */
export async function inspectFinanceAccountDuplicate(
  db: Database | FinanceTransaction,
  userId: string,
  redundantId: string,
  keepId: string,
  lock = false,
) {
  if (redundantId === keepId)
    throw new AppError("invalid_request", "Choose two different accounts.");
  const query = db
    .select()
    .from(financeAccounts)
    .where(
      and(eq(financeAccounts.userId, userId), inArray(financeAccounts.id, [redundantId, keepId])),
    )
    .orderBy(financeAccounts.id);
  const rows = await (lock ? query.for("update") : query);
  const redundant = rows.find((row) => row.id === redundantId);
  const kept = rows.find((row) => row.id === keepId);
  if (!redundant || !kept) throw new AppError("not_found", "The financial account was not found.");
  if (redundant.provider !== "plaid" || kept.provider !== "plaid")
    throw new AppError(
      "invalid_request",
      "Only Plaid accounts can be compared as duplicate connections.",
    );
  const item = kept.providerItemRecordId
    ? (
        await db
          .select()
          .from(financeProviderItems)
          .where(
            and(
              eq(financeProviderItems.userId, userId),
              eq(financeProviderItems.id, kept.providerItemRecordId),
            ),
          )
          .limit(1)
      )[0]
    : undefined;
  if (
    kept.status !== "connected" ||
    kept.syncState !== "current" ||
    !item ||
    item.syncState !== "current"
  )
    throw new AppError("conflict", "Choose a connected, current account to keep.");
  const identity = (row: typeof kept) => ({
    institutionId: row.providerInstitutionId,
    mask: row.providerAccountMask,
    persistentAccountId: row.providerPersistentAccountId,
    name: row.providerAccountName ?? row.name,
  });
  const strong = plaidAccountsHaveSameIdentity(identity(redundant), identity(kept));
  const conflicting =
    (redundant.providerAccountMask &&
      kept.providerAccountMask &&
      redundant.providerAccountMask !== kept.providerAccountMask) ||
    (redundant.providerInstitutionId &&
      kept.providerInstitutionId &&
      redundant.providerInstitutionId !== kept.providerInstitutionId) ||
    (redundant.providerPersistentAccountId &&
      kept.providerPersistentAccountId &&
      redundant.providerPersistentAccountId !== kept.providerPersistentAccountId);
  const possible =
    normalized(redundant.institution) === normalized(kept.institution) &&
    normalized(redundant.name) === normalized(kept.name);
  if (
    (!strong && (!possible || conflicting)) ||
    (redundant.currencyCode && kept.currencyCode && redundant.currencyCode !== kept.currencyCode)
  )
    throw new AppError(
      "invalid_request",
      "These accounts do not have compatible duplicate evidence.",
    );
  if (lock) {
    // Bound the attended operation and fence edits while rechecking its preview.
    const transactions = await db
      .select({ id: financeTransactions.id })
      .from(financeTransactions)
      .where(
        and(
          eq(financeTransactions.userId, userId),
          inArray(financeTransactions.accountId, [redundantId, keepId]),
        ),
      )
      .orderBy(financeTransactions.id)
      .limit(50_001)
      .for("update");
    if (transactions.length > 50_000)
      throw new AppError(
        "conflict",
        "This account history needs an attended reconciliation before resolving duplicates.",
      );
  }
  const stats = await db.execute<{ account_id: string; count: number; fingerprint: string }>(sql`
    SELECT account_id, count(*)::int AS count,
      coalesce(sum(hashtextextended(to_jsonb(t)::text, 0)::numeric), 0)::text AS fingerprint
    FROM finance_transactions t WHERE user_id = ${userId} AND account_id IN (${redundantId}, ${keepId}) GROUP BY account_id
  `);
  const overlap = await db.execute<{ count: number }>(sql`
    WITH grouped AS (
      SELECT transaction_date, amount_cents, currency_code, direction, merchant, pending,
        count(*) FILTER (WHERE account_id = ${redundantId}) AS redundant_count,
        count(*) FILTER (WHERE account_id = ${keepId}) AS kept_count
      FROM finance_transactions WHERE user_id = ${userId} AND account_id IN (${redundantId}, ${keepId})
      GROUP BY transaction_date, amount_cents, currency_code, direction, merchant, pending
    ) SELECT coalesce(sum(least(redundant_count, kept_count)), 0)::int AS count FROM grouped
  `);
  const redundantTransactionCount =
    stats.rows.find((row) => row.account_id === redundantId)?.count ?? 0;
  const keptTransactionCount = stats.rows.find((row) => row.account_id === keepId)?.count ?? 0;
  const overlappingTransactionCount = overlap.rows[0]?.count ?? 0;
  const revision = createHash("sha256")
    .update(
      JSON.stringify({
        rows: rows.map((row) => ({ ...row, contextualRevision: String(row.contextualRevision) })),
        stats: stats.rows.sort((a, b) => a.account_id.localeCompare(b.account_id)),
        item: { id: item.id, state: item.syncState, updatedAt: item.updatedAt },
      }),
    )
    .digest("hex");
  return {
    redundant,
    kept,
    redundantTransactionCount,
    keptTransactionCount,
    overlappingTransactionCount,
    uniqueRedundantTransactionCount: redundantTransactionCount - overlappingTransactionCount,
    match: strong ? ("provider_identity" as const) : ("possible" as const),
    revision,
  };
}

type AccountRow = typeof financeAccounts.$inferSelect;
/** The bank connection's own state; a row on a connection that needs reconnecting is not live. */
export type FinanceItemHealth = { syncState: string; syncRecovery: string | null };

/** A row the bank still feeds: connected, on a working Item, and not disconnected by the person. */
function isLiveCopy(row: AccountRow, items: ReadonlyMap<string, FinanceItemHealth>) {
  const item = row.providerItemRecordId ? items.get(row.providerItemRecordId) : undefined;
  return (
    row.provider === "plaid" &&
    row.status === "connected" &&
    item !== undefined &&
    item.syncState !== "blocked" &&
    item.syncRecovery !== "reconnect" &&
    row.syncErrorCode !== "finance_account_disconnected" &&
    row.supersededByAccountId === null
  );
}

/**
 * Pairs each stale copy of a bank account with the one live copy of it. Only provider identity
 * counts (persistent ID, or institution, mask and name together), so two different cards at one
 * bank that share a last four still differ by name and are never paired. A stale copy that matches
 * more than one live row, or a live row with two live twins, stays for the person to decide.
 */
export function certainFinanceAccountSupersessions(
  rows: AccountRow[],
  items: ReadonlyMap<string, FinanceItemHealth>,
): Array<{ staleId: string; liveId: string }> {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const liveFor = new Map<string, Set<string>>();
  const liveTwins = new Set<string>();
  for (const [leftId = "", rightId = ""] of financeProviderDuplicateGroups(rows)) {
    const left = byId.get(leftId);
    const right = byId.get(rightId);
    if (!left || !right) continue;
    const leftLive = isLiveCopy(left, items);
    const rightLive = isLiveCopy(right, items);
    if (leftLive && rightLive) {
      liveTwins.add(left.id);
      liveTwins.add(right.id);
      continue;
    }
    if (leftLive === rightLive) continue;
    const [live, stale] = leftLive ? [left, right] : [right, left];
    if (stale.supersededByAccountId !== null) continue;
    if (live.currencyCode && stale.currencyCode && live.currencyCode !== stale.currencyCode)
      continue;
    const candidates = liveFor.get(stale.id) ?? new Set<string>();
    candidates.add(live.id);
    liveFor.set(stale.id, candidates);
  }
  return [...liveFor.entries()]
    .flatMap(([staleId, live]) => {
      const [liveId] = [...live];
      return live.size === 1 && liveId && !liveTwins.has(liveId) ? [{ staleId, liveId }] : [];
    })
    .sort((a, b) => a.staleId.localeCompare(b.staleId));
}

/**
 * Retires stale copies of accounts the bank still feeds through a live copy. The stale row keeps
 * its history for audit but leaves planning, so it no longer double-counts a balance or blocks
 * maintenance. Idempotent: a row already superseded is never touched again.
 */
export async function supersedeCertainFinanceAccountDuplicates(
  tx: Database | FinanceTransaction,
  userId: string,
  now: Date,
  requestId = "finance-duplicate-supersession",
) {
  const rows = await tx
    .select()
    .from(financeAccounts)
    .where(and(eq(financeAccounts.userId, userId), eq(financeAccounts.provider, "plaid")))
    .orderBy(financeAccounts.id);
  const itemRows = await tx
    .select({
      id: financeProviderItems.id,
      syncState: financeProviderItems.syncState,
      syncRecovery: financeProviderItems.syncRecovery,
    })
    .from(financeProviderItems)
    .where(eq(financeProviderItems.userId, userId));
  const pairs = certainFinanceAccountSupersessions(
    rows,
    new Map(itemRows.map((item) => [item.id, item])),
  );
  for (const { staleId, liveId } of pairs) {
    const [updated] = await tx
      .update(financeAccounts)
      .set({
        includeInPlanning: false,
        supersededByAccountId: liveId,
        nextSyncAt: null,
        updatedAt: now,
      })
      .where(
        and(
          eq(financeAccounts.userId, userId),
          eq(financeAccounts.id, staleId),
          isNull(financeAccounts.supersededByAccountId),
        ),
      )
      .returning({ id: financeAccounts.id });
    if (!updated) continue;
    await tx.insert(auditEvents).values({
      action: "finance.account_superseded",
      actorId: userId,
      actorType: "system",
      after: { supersededByAccountId: liveId, includeInPlanning: false },
      before: null,
      entityId: staleId,
      entityType: "finance_account",
      requestId,
      userId,
    });
  }
  return pairs;
}
