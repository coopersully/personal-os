import {
  type Database,
  type financeAccounts,
  financeBalanceSnapshots,
  financeTransactions,
} from "@personal-os/database";
import {
  type FinanceAccountReconciliation,
  financeBalanceMovementEffect,
  financeBalanceReconciliationStart,
  reconcileFinanceAccountBalance,
} from "@personal-os/domain";
import { and, eq, gt, gte, inArray } from "drizzle-orm";
import { ownerPostingDay, readFinancePlanningDate } from "./posting-day.js";

type Reader = Pick<Database, "select">;
type Writer = Pick<Database, "insert" | "select">;

/**
 * Keeps each projected bank balance as evidence the ledger can be checked against. Callers run
 * this inside the transaction that writes the balance onto the account, so the two never differ.
 */
export async function recordFinanceBalanceSnapshots(
  tx: Writer,
  userId: string,
  observedAt: Date,
  rows: readonly { accountId: string; balanceCents: number | null; currencyCode: string | null }[],
) {
  if (!rows.length) return;
  const observedOn = await readFinancePlanningDate(tx, userId, observedAt);
  await tx
    .insert(financeBalanceSnapshots)
    .values(rows.map((row) => ({ ...row, userId, observedAt, observedOn })))
    .onConflictDoNothing();
}

type ReconcilableAccount = Pick<
  typeof financeAccounts.$inferSelect,
  "id" | "kind" | "currencyCode" | "provider"
>;

/**
 * Whether each bank account's posted transactions explain the bank's own balance change over
 * the last 35 days. Accounts without a bank feed are not checked. Runs in the caller's snapshot.
 */
export async function readFinanceBalanceReconciliation(
  tx: Reader,
  userId: string,
  today: string,
  accounts: readonly ReconcilableAccount[],
): Promise<FinanceAccountReconciliation[]> {
  const checked = accounts.filter((account) => account.provider === "plaid");
  if (!checked.length) return [];
  const ids = checked.map((account) => account.id);
  const since = financeBalanceReconciliationStart(today);
  // A transaction holds one connection: read one after another, never concurrently.
  const snapshots = await tx
    .select({
      accountId: financeBalanceSnapshots.accountId,
      balanceCents: financeBalanceSnapshots.balanceCents,
      currencyCode: financeBalanceSnapshots.currencyCode,
      observedAt: financeBalanceSnapshots.observedAt,
      observedOn: financeBalanceSnapshots.observedOn,
    })
    .from(financeBalanceSnapshots)
    .where(
      and(
        eq(financeBalanceSnapshots.userId, userId),
        inArray(financeBalanceSnapshots.accountId, ids),
        gte(financeBalanceSnapshots.observedOn, since),
      ),
    );
  const postingDay = ownerPostingDay(userId);
  const movements = await tx
    .select({
      accountId: financeTransactions.accountId,
      amount: financeTransactions.amount,
      date: postingDay,
      direction: financeTransactions.direction,
      pending: financeTransactions.pending,
      providerDirection: financeTransactions.providerDirection,
    })
    .from(financeTransactions)
    .where(
      and(
        eq(financeTransactions.userId, userId),
        inArray(financeTransactions.accountId, ids),
        eq(financeTransactions.pending, false),
        gt(postingDay, since),
      ),
    );
  return checked.map((account) =>
    reconcileFinanceAccountBalance({
      accountId: account.id,
      accountKind: account.kind,
      currencyCode: account.currencyCode,
      today,
      snapshots: snapshots
        .filter((row) => row.accountId === account.id)
        .map((row) => ({ ...row, observedAt: row.observedAt.toISOString() })),
      movements: movements
        .filter((row) => row.accountId === account.id)
        .map((row) => ({
          date: row.date,
          pending: row.pending,
          effectCents: financeBalanceMovementEffect(account.kind, {
            amountCents: row.amount,
            direction: row.direction,
            providerDirection: row.providerDirection,
          }),
        })),
    }),
  );
}
