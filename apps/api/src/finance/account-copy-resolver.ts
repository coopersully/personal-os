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

/** A live, synced Plaid account whose ledger can absorb an older copy without double counting. */
export function isFinanceAccountKeeper(row: AccountRow): boolean {
  return (
    row.provider === "plaid" &&
    row.mergedIntoAccountId === null &&
    row.status === "connected" &&
    row.includeInPlanning &&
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
    (row.status === "needs_reauth" ||
      (row.providerItemRecordId === null && !row.encryptedCredentials))
  );
}

/** Display names are editable. Never use them as provider identity. */
export function financeAccountCopyMatches(copy: AccountRow, keeper: AccountRow): boolean {
  if (copy.userId !== keeper.userId || copy.id === keeper.id || copy.kind !== keeper.kind)
    return false;
  if (!copy.currencyCode || copy.currencyCode !== keeper.currencyCode) return false;
  const name = normalize(copy.providerAccountName);
  if (!name || name !== normalize(keeper.providerAccountName)) return false;
  const institution = copy.providerInstitutionId?.trim();
  const otherInstitution = keeper.providerInstitutionId?.trim();
  const persistent = copy.providerPersistentAccountId?.trim();
  const otherPersistent = keeper.providerPersistentAccountId?.trim();
  if (institution && otherInstitution && institution !== otherInstitution) return false;
  if (mask(copy) && mask(keeper) && mask(copy) !== mask(keeper)) return false;
  if (copy.providerType && keeper.providerType && copy.providerType !== keeper.providerType)
    return false;
  if (
    copy.providerSubtype &&
    keeper.providerSubtype &&
    copy.providerSubtype !== keeper.providerSubtype
  )
    return false;
  if (persistent && otherPersistent) return persistent === otherPersistent;
  return Boolean(
    institution &&
      institution === otherInstitution &&
      /^\d{4}$/.test(mask(copy) ?? "") &&
      mask(copy) === mask(keeper),
  );
}

export function planFinanceAccountCopyMerges(rows: AccountRow[]): {
  merges: FinanceAccountCopyMerge[];
  ambiguousCopyIds: string[];
} {
  // A second linked account counts even if its first sync is still pending.
  const linked = rows.filter(
    (row) =>
      row.provider === "plaid" &&
      row.mergedIntoAccountId === null &&
      row.status === "connected" &&
      row.providerItemRecordId !== null,
  );
  const merges: FinanceAccountCopyMerge[] = [];
  const ambiguousCopyIds: string[] = [];
  for (const copy of rows.filter(isStaleFinanceAccountCopy)) {
    const matches = linked.filter((keeper) => financeAccountCopyMatches(copy, keeper));
    const [keeper] = matches;
    if (!keeper || matches.length !== 1 || !isFinanceAccountKeeper(keeper)) {
      if (
        matches.length > 1 ||
        (!mask(copy) &&
          linked.some(
            (row) =>
              row.userId === copy.userId &&
              row.kind === copy.kind &&
              normalize(row.providerAccountName) === normalize(copy.providerAccountName),
          ))
      )
        ambiguousCopyIds.push(copy.id);
      continue;
    }
    merges.push({ copyId: copy.id, keepId: keeper.id });
  }
  return { merges, ambiguousCopyIds: ambiguousCopyIds.sort() };
}

type MergeContext = { now: Date; requestId: string };

// Two different accounts on the same Item are siblings, even when one goes missing
// during sync. A keeper missing a field must not bridge contradictory stale copies.
function hasConflictingEvidence(group: AccountRow[]): boolean {
  const itemIds = group.flatMap((row) =>
    row.providerItemRecordId ? [row.providerItemRecordId] : [],
  );
  const remoteItems = group.flatMap((row) => (row.providerItemId ? [row.providerItemId] : []));
  const disagrees = (read: (row: AccountRow) => string | null) =>
    new Set(group.map((row) => read(row)?.trim()).filter(Boolean)).size > 1;
  return (
    new Set(itemIds).size !== itemIds.length ||
    new Set(remoteItems).size !== remoteItems.length ||
    disagrees((row) => row.providerPersistentAccountId) ||
    disagrees((row) => row.providerInstitutionId) ||
    disagrees(mask) ||
    disagrees((row) => row.providerType) ||
    disagrees((row) => row.providerSubtype)
  );
}

// Preserve confirmed structure and approved references in place when we cannot carry
// them without changing their meaning. Resolve the whole group or leave it visible.
async function safeGroup(tx: FinanceTransaction, keeper: AccountRow, copies: AccountRow[]) {
  const group = [keeper, ...copies];
  const ownership = new Set(
    group
      .filter((row) => row.ownershipType !== "unknown")
      .map((row) => JSON.stringify([row.ownershipType, row.ownershipShareBps])),
  );
  if (
    ownership.size > 1 ||
    hasConflictingEvidence(group) ||
    copies.some(
      (row) =>
        (row.confirmedRole && row.confirmedRole !== keeper.confirmedRole) ||
        (row.parentAccountId && row.parentAccountId !== keeper.parentAccountId) ||
        (row.purposeCategoryId && row.purposeCategoryId !== keeper.purposeCategoryId) ||
        (row.notes && row.notes !== keeper.notes),
    )
  )
    return false;

  const ids = sql.join(
    copies.map((row) => sql`${row.id}::uuid`),
    sql`, `,
  );
  const pinned = await tx.execute(sql`
    SELECT 1 FROM finance_accounts WHERE parent_account_id IN (${ids})
    UNION ALL SELECT 1 FROM finance_accounts a
      WHERE a.id IN (${ids}) AND NOT a.include_in_planning AND (
        EXISTS (SELECT 1 FROM finance_transactions WHERE account_id = a.id)
        OR EXISTS (SELECT 1 FROM finance_recurring_obligations WHERE account_id = a.id)
        OR EXISTS (SELECT 1 FROM finance_income_streams WHERE account_id = a.id)
      )
    UNION ALL SELECT 1 FROM finance_budget_allocations WHERE account_id IN (${ids})
    UNION ALL SELECT 1 FROM finance_profiles WHERE pay_account_id IN (${ids})
    UNION ALL SELECT 1 FROM finance_contextual_questions WHERE account_id IN (${ids})
    UNION ALL SELECT 1 FROM finance_recurring_schedule_versions WHERE account_id IN (${ids})
    UNION ALL SELECT 1 FROM finance_cash_balance_bases WHERE account_id IN (${ids})
    UNION ALL SELECT 1 FROM finance_transaction_coverage WHERE account_id IN (${ids})
    UNION ALL SELECT 1 FROM finance_opening_statements WHERE account_id IN (${ids})
    LIMIT 1
  `);
  if (pinned.rows.length) return false;

  // Lock before measuring. Account locks prevent new FK references while we decide.
  // Compute ranges once, before any copy can change the keeper's first posted date.
  // Match the attended review bound. The extra row forces deferral, never partial transfer.
  const unsafe = await tx.execute(sql`
    WITH ledger AS MATERIALIZED (
      SELECT user_id, account_id, transaction_date, pending, provider_transaction_id
      FROM finance_transactions WHERE account_id IN (${ids}, ${keeper.id}::uuid)
      ORDER BY id LIMIT 50001 FOR UPDATE
    ), spans AS (
      SELECT account_id, min(transaction_date) AS first_day, max(transaction_date) AS last_day
      FROM ledger WHERE account_id <> ${keeper.id} GROUP BY account_id
    )
    SELECT 1 FROM ledger HAVING count(*) > 50000
    UNION ALL SELECT 1 FROM ledger WHERE user_id <> ${keeper.userId} OR (pending AND account_id <> ${keeper.id})
    UNION ALL SELECT 1 FROM spans WHERE last_day >=
      coalesce((SELECT min(transaction_date) FROM ledger WHERE account_id = ${keeper.id} AND NOT pending),'')
    UNION ALL SELECT 1 FROM spans a JOIN spans b ON a.account_id < b.account_id
      AND a.first_day <= b.last_day AND b.first_day <= a.last_day
    UNION ALL SELECT 1 FROM ledger WHERE provider_transaction_id IS NOT NULL
      GROUP BY provider_transaction_id HAVING count(*) > 1
    LIMIT 1
  `);
  return unsafe.rows.length === 0;
}

/** The caller holds the owner's topology lock and a transaction for the entire pass. */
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
  const items = await tx
    .select()
    .from(financeProviderItems)
    .where(and(eq(financeProviderItems.userId, userId), inArray(financeProviderItems.id, itemIds)))
    .orderBy(financeProviderItems.id)
    .for("update", { skipLocked: true });
  const groups = new Map<string, AccountRow[]>();
  for (const { copyId, keepId } of merges) {
    const copy = byId.get(copyId);
    if (copy) groups.set(keepId, [...(groups.get(keepId) ?? []), copy]);
  }
  for (const [keepId, copies] of groups) {
    const keeper = byId.get(keepId);
    if (!keeper) continue;
    const unavailable = [keeper, ...copies].some((row) => {
      if (row.syncClaimId) return true;
      if (!row.providerItemRecordId) return false;
      const item = items.find((candidate) => candidate.id === row.providerItemRecordId);
      return (
        !item ||
        item.syncClaimId ||
        (row === keeper && (item.syncState !== "current" || !item.lastSyncedAt))
      );
    });
    if (unavailable || !(await safeGroup(tx, keeper, copies))) {
      resolution.skipped += copies.length;
      continue;
    }
    for (const copy of copies) {
      const copyId = copy.id;
      const moved = await tx.execute(sql`
        UPDATE finance_transactions SET account_id = ${keepId}, updated_at = ${context.now}
        WHERE user_id = ${userId} AND account_id = ${copyId}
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
      if (keeper.ownershipType === "unknown" && copy.ownershipType !== "unknown") {
        keeper.ownershipType = copy.ownershipType;
        keeper.ownershipShareBps = copy.ownershipShareBps;
      }
      if (copy.kindSource === "user" && keeper.kindSource !== "user") {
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
          updatedAt: new Date(Math.max(context.now.getTime(), keeper.updatedAt.getTime() + 1)),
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
            .where(
              and(
                eq(financeProviderItems.id, copy.providerItemRecordId),
                eq(financeProviderItems.userId, userId),
              ),
            );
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
          movedTransactionCount: moved.rowCount ?? 0,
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
      resolution.merged.push({ copyId, keepId, movedTransactionCount: moved.rowCount ?? 0 });
    }
  }
  return resolution;
}
