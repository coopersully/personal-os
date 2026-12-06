import {
  auditEvents,
  financeAccountConnections,
  financeAccounts,
  financeIncomeStreams,
  financeProviderItems,
  financeRecurringObligations,
} from "@personal-os/database";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { FinanceTransaction } from "./context.js";

type AccountRow = typeof financeAccounts.$inferSelect;

export type FinanceAccountCopyMerge = { copyId: string; keepId: string };

export type FinanceAccountCopyResolution = {
  merged: Array<FinanceAccountCopyMerge & { movedTransactionCount: number }>;
  skipped: number;
};

export const financeAccountMergedErrorCode = "finance_account_merged";

const normalize = (value: string | null | undefined) =>
  (value ?? "").normalize("NFKC").trim().replace(/\s+/gu, " ").toLocaleLowerCase("en-US");

const mask = (row: AccountRow) => row.providerAccountMask?.trim() || null;

function names(row: AccountRow): Set<string> {
  return new Set([normalize(row.providerAccountName), normalize(row.name)].filter(Boolean));
}

/** A live, synced Plaid account whose ledger can absorb an older copy without double counting. */
export function isFinanceAccountKeeper(row: AccountRow): boolean {
  return (
    row.provider === "plaid" &&
    row.mergedIntoAccountId === null &&
    row.status === "connected" &&
    row.providerItemRecordId !== null &&
    row.syncState === "current" &&
    row.lastSyncedAt !== null
  );
}

/** A Plaid row that no longer syncs: legacy, explicitly disconnected, or waiting on reconnect. */
export function isStaleFinanceAccountCopy(row: AccountRow): boolean {
  return (
    row.provider === "plaid" &&
    row.mergedIntoAccountId === null &&
    (row.status !== "connected" || row.providerItemRecordId === null)
  );
}

/**
 * Provider evidence that a stale row and a live row are one bank account. Conflicting evidence
 * always wins; a row without a mask (written before nohmi stored masks) may match on name alone,
 * and the planner then requires that match to be unique.
 */
export function financeAccountCopyMatches(copy: AccountRow, keeper: AccountRow): boolean {
  if (copy.userId !== keeper.userId || copy.id === keeper.id) return false;
  if (copy.kind !== keeper.kind) return false;
  if (copy.currencyCode && keeper.currencyCode && copy.currencyCode !== keeper.currencyCode)
    return false;
  if (copy.providerPersistentAccountId && keeper.providerPersistentAccountId)
    return copy.providerPersistentAccountId === keeper.providerPersistentAccountId;
  if (
    copy.providerInstitutionId &&
    keeper.providerInstitutionId &&
    copy.providerInstitutionId !== keeper.providerInstitutionId
  )
    return false;
  const copyMask = mask(copy);
  const keeperMask = mask(keeper);
  if (copyMask && keeperMask && copyMask !== keeperMask) return false;
  if (copyMask && !keeperMask) return false;
  const keeperNames = names(keeper);
  return [...names(copy)].some((name) => keeperNames.has(name));
}

/**
 * Plans only certain merges. A copy that fits two live accounts (two cards, same bank, same last
 * four) or a mask-less copy beside another same-named card with a different mask is left for
 * the person to decide in the existing duplicate review.
 */
export function planFinanceAccountCopyMerges(rows: AccountRow[]): {
  merges: FinanceAccountCopyMerge[];
  ambiguousCopyIds: string[];
} {
  const keepers = rows.filter(isFinanceAccountKeeper);
  const merges: FinanceAccountCopyMerge[] = [];
  const ambiguousCopyIds: string[] = [];
  for (const copy of rows.filter(isStaleFinanceAccountCopy)) {
    const matches = keepers.filter((keeper) => financeAccountCopyMatches(copy, keeper));
    if (matches.length === 0) continue;
    const [keeper] = matches;
    const otherCard =
      !mask(copy) &&
      keeper &&
      rows.some(
        (other) =>
          other.id !== copy.id &&
          other.id !== keeper.id &&
          other.mergedIntoAccountId === null &&
          other.kind === copy.kind &&
          mask(other) !== null &&
          mask(other) !== mask(keeper) &&
          [...names(other)].some((name) => names(copy).has(name)),
      );
    if (matches.length > 1 || !keeper || otherCard) {
      ambiguousCopyIds.push(copy.id);
      continue;
    }
    merges.push({ copyId: copy.id, keepId: keeper.id });
  }
  return { merges, ambiguousCopyIds: ambiguousCopyIds.sort() };
}

type MergeContext = { now: Date; requestId: string };

/**
 * Folds stale copies into their live account. The caller holds the owner's topology lock.
 * Posted charges dated before the live ledger begins move onto it, so nothing is counted twice;
 * later and pending charges stay on the retired row. Nothing is deleted except a Provider Item
 * left with no accounts, matching explicit disconnection.
 */
export async function mergeFinanceAccountCopies(
  tx: FinanceTransaction,
  userId: string,
  context: MergeContext,
): Promise<FinanceAccountCopyResolution> {
  const rows = await tx
    .select()
    .from(financeAccounts)
    .where(
      and(
        eq(financeAccounts.userId, userId),
        eq(financeAccounts.provider, "plaid"),
        isNull(financeAccounts.mergedIntoAccountId),
      ),
    )
    .orderBy(financeAccounts.id)
    .for("update");
  const { merges, ambiguousCopyIds } = planFinanceAccountCopyMerges(rows);
  const resolution: FinanceAccountCopyResolution = {
    merged: [],
    skipped: ambiguousCopyIds.length,
  };
  if (merges.length === 0) return resolution;
  const byId = new Map(rows.map((row) => [row.id, row]));
  const itemIds = [
    ...new Set(
      merges.flatMap(({ copyId, keepId }) =>
        [byId.get(copyId)?.providerItemRecordId, byId.get(keepId)?.providerItemRecordId].filter(
          (id): id is string => Boolean(id),
        ),
      ),
    ),
  ].sort();
  const busyItems =
    itemIds.length === 0
      ? new Set<string>()
      : new Set(
          (
            await tx
              .select({ id: financeProviderItems.id })
              .from(financeProviderItems)
              .where(
                and(
                  inArray(financeProviderItems.id, itemIds),
                  sql`${financeProviderItems.syncClaimId} IS NOT NULL AND ${financeProviderItems.syncClaimExpiresAt} > CURRENT_TIMESTAMP`,
                ),
              )
          ).map((item) => item.id),
        );
  const claimed = (row: AccountRow) =>
    (row.syncClaimId !== null &&
      row.syncClaimExpiresAt !== null &&
      row.syncClaimExpiresAt > context.now) ||
    (row.providerItemRecordId !== null && busyItems.has(row.providerItemRecordId));
  const carried = new Set<string>();
  for (const { copyId, keepId } of merges) {
    const copy = byId.get(copyId);
    const keeper = byId.get(keepId);
    if (!copy || !keeper) continue;
    if (claimed(copy) || claimed(keeper)) {
      resolution.skipped += 1;
      continue;
    }
    // The live feed is authoritative from its first posted charge on; only older history moves.
    // Merchant text can differ between Plaid Items, so matching charges one by one could count a
    // purchase twice. Later charges stay, preserved, on the retired copy.
    const moved = await tx.execute<{ id: string }>(sql`
      WITH live_start AS (
        SELECT min(k.transaction_date) AS first_date
        FROM finance_transactions k
        WHERE k.user_id = ${userId} AND k.account_id = ${keepId} AND NOT k.pending
      )
      UPDATE finance_transactions t
      SET account_id = ${keepId}, updated_at = ${context.now}
      FROM live_start
      WHERE t.user_id = ${userId} AND t.account_id = ${copyId} AND NOT t.pending
        AND (live_start.first_date IS NULL OR t.transaction_date < live_start.first_date)
        AND NOT EXISTS (
          SELECT 1 FROM finance_contextual_questions q
          WHERE q.user_id = t.user_id AND q.transaction_id = t.id
        )
        AND (
          t.provider_transaction_id IS NULL OR NOT EXISTS (
            SELECT 1 FROM finance_transactions same
            WHERE same.account_id = ${keepId}
              AND same.provider_transaction_id = t.provider_transaction_id
          )
        )
      RETURNING t.id
    `);
    await tx
      .update(financeRecurringObligations)
      .set({
        accountId: keepId,
        revision: sql`${financeRecurringObligations.revision} + 1`,
        updatedAt: context.now,
      })
      .where(
        and(
          eq(financeRecurringObligations.userId, userId),
          eq(financeRecurringObligations.accountId, copyId),
        ),
      );
    await tx
      .update(financeIncomeStreams)
      .set({
        accountId: keepId,
        revision: sql`${financeIncomeStreams.revision} + 1`,
        updatedAt: context.now,
      })
      .where(
        and(eq(financeIncomeStreams.userId, userId), eq(financeIncomeStreams.accountId, copyId)),
      );
    // Carry facts the person confirmed on the old row; never overwrite ones confirmed on the live row.
    if (
      keeper.ownershipType === "unknown" &&
      copy.ownershipType !== "unknown" &&
      !carried.has(`${keepId}:ownership`)
    ) {
      carried.add(`${keepId}:ownership`);
      keeper.ownershipType = copy.ownershipType;
      keeper.ownershipShareBps = copy.ownershipShareBps;
    }
    if (
      copy.kindSource === "user" &&
      keeper.kindSource !== "user" &&
      !carried.has(`${keepId}:kind`)
    ) {
      carried.add(`${keepId}:kind`);
      keeper.kind = copy.kind;
      keeper.kindSource = "user";
    }
    await tx
      .update(financeAccounts)
      .set({
        kind: keeper.kind,
        kindSource: keeper.kindSource,
        ownershipShareBps: keeper.ownershipShareBps,
        ownershipType: keeper.ownershipType,
        updatedAt: context.now,
      })
      .where(eq(financeAccounts.id, keepId));
    await tx
      .update(financeAccounts)
      .set({
        encryptedCredentials: null,
        includeInPlanning: false,
        mergedIntoAccountId: keepId,
        nextSyncAt: null,
        providerItemId: null,
        providerItemRecordId: null,
        status: "needs_reauth",
        syncClaimExpiresAt: null,
        syncClaimId: null,
        syncCursor: null,
        syncError: "Merged into the connected account; its history moved there.",
        syncErrorCategory: "configuration",
        syncErrorCode: financeAccountMergedErrorCode,
        syncFailureCount: Math.max(1, copy.syncFailureCount),
        // Nothing for the person to reconnect: the live account already carries this history.
        syncRecovery: "operator",
        syncState: "blocked",
        updatedAt: new Date(Math.max(context.now.getTime(), copy.updatedAt.getTime() + 1)),
      })
      .where(eq(financeAccounts.id, copyId));
    if (copy.providerItemRecordId) {
      const [remaining] = await tx
        .select({ id: financeAccounts.id })
        .from(financeAccounts)
        .where(eq(financeAccounts.providerItemRecordId, copy.providerItemRecordId))
        .limit(1);
      if (!remaining)
        await tx
          .delete(financeProviderItems)
          .where(eq(financeProviderItems.id, copy.providerItemRecordId));
    }
    const connections = await tx
      .select()
      .from(financeAccountConnections)
      .where(
        and(
          eq(financeAccountConnections.userId, userId),
          eq(financeAccountConnections.provider, "plaid"),
        ),
      );
    for (const connection of connections.filter((row) => row.accountIds.includes(copyId))) {
      const accountIds = [
        ...new Set(connection.accountIds.map((id) => (id === copyId ? keepId : id))),
      ];
      await tx
        .update(financeAccountConnections)
        .set({ accountIds, updatedAt: context.now })
        .where(eq(financeAccountConnections.id, connection.id));
    }
    await tx.insert(auditEvents).values({
      action: "finance.account_copy_merged",
      actorId: null,
      actorType: "system",
      after: {
        id: copyId,
        includeInPlanning: false,
        mergedIntoAccountId: keepId,
        movedTransactionCount: moved.rows.length,
      },
      before: {
        id: copyId,
        includeInPlanning: copy.includeInPlanning,
        status: copy.status,
        updatedAt: copy.updatedAt.toISOString(),
      },
      entityId: copyId,
      entityType: "finance_account",
      requestId: context.requestId,
      userId,
    });
    resolution.merged.push({ copyId, keepId, movedTransactionCount: moved.rows.length });
  }
  return resolution;
}
