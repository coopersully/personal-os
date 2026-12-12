import {
  type Database,
  type financeAccounts,
  financeBalanceSnapshots,
  financeTransactions,
} from "@personal-os/database";
import { balanceMovementEffect, reconcileAccountBalance } from "@personal-os/domain";
import { and, eq, gt, gte, inArray } from "drizzle-orm";
/**
 * Whether each account's posted transactions explain the bank's own balance over the last
 * 35 days of snapshots. Shared by ledger health and the verdict gate.
 */
export async function reconcileAccounts(
  db: Database,
  at: Date,
  userId: string,
  accounts: ReadonlyArray<
    Pick<typeof financeAccounts.$inferSelect, "id" | "kind" | "balance" | "currencyCode">
  >,
) {
  if (accounts.length === 0) return [];
  const ids = accounts.map((account) => account.id);
  const since = new Date(at.getTime() - 35 * 86_400_000).toISOString().slice(0, 10);
  const [snapshots, movements] = await Promise.all([
    db
      .select({
        accountId: financeBalanceSnapshots.accountId,
        balanceCents: financeBalanceSnapshots.balanceCents,
        observedOn: financeBalanceSnapshots.observedOn,
        currencyCode: financeBalanceSnapshots.currencyCode,
      })
      .from(financeBalanceSnapshots)
      .where(
        and(
          eq(financeBalanceSnapshots.userId, userId),
          inArray(financeBalanceSnapshots.accountId, ids),
          gte(financeBalanceSnapshots.observedOn, since),
        ),
      )
      .orderBy(financeBalanceSnapshots.observedAt),
    db
      .select({
        accountId: financeTransactions.accountId,
        amount: financeTransactions.amount,
        direction: financeTransactions.direction,
        pending: financeTransactions.pending,
        providerDirection: financeTransactions.providerDirection,
        transactionDate: financeTransactions.transactionDate,
      })
      .from(financeTransactions)
      .where(
        and(
          eq(financeTransactions.userId, userId),
          inArray(financeTransactions.accountId, ids),
          gt(financeTransactions.transactionDate, since),
        ),
      ),
  ]);
  return accounts.map((account) => {
    const evidence = snapshots.filter((snapshot) => snapshot.accountId === account.id);
    if (
      evidence.length &&
      (!account.currencyCode ||
        evidence.some((row) => row.currencyCode !== account.currencyCode) ||
        evidence.at(-1)?.balanceCents !== account.balance)
    ) {
      return { state: "unverifiable", reason: "balance_unknown", accountId: account.id } as const;
    }
    return reconcileAccountBalance({
      accountId: account.id,
      snapshots: evidence,
      movements: movements
        .filter((item) => item.accountId === account.id)
        .map((item) => ({
          date: item.transactionDate,
          effectCents: balanceMovementEffect(account.kind, {
            amountCents: item.amount,
            direction: item.direction,
            providerDirection: item.providerDirection,
          }),
          pending: item.pending,
        })),
    });
  });
}
