import {
  type Database,
  financeActiveTransactions,
  financePaydayChoices,
} from "@personal-os/database";
import { and, eq, gt, inArray } from "drizzle-orm";

/**
 * Holds that still count against Safe to spend. A hold ends on the payday it was answered for, and
 * stops at once when its paycheck is reversed, removed or no longer posted income.
 */
export async function readPaydayHolds(
  tx: Pick<Database, "select">,
  userId: string,
  today: string,
  spendingAccountIds: string[],
) {
  if (!spendingAccountIds.length) return [];
  return tx
    .select({
      id: financePaydayChoices.id,
      revision: financePaydayChoices.revision,
      goalId: financePaydayChoices.goalId,
      amount: financePaydayChoices.amount,
      holdUntil: financePaydayChoices.holdUntil,
    })
    .from(financePaydayChoices)
    .innerJoin(
      financeActiveTransactions,
      and(
        eq(financeActiveTransactions.id, financePaydayChoices.transactionId),
        eq(financeActiveTransactions.userId, userId),
      ),
    )
    .where(
      and(
        eq(financePaydayChoices.userId, userId),
        eq(financePaydayChoices.status, "held"),
        gt(financePaydayChoices.holdUntil, today),
        eq(financeActiveTransactions.direction, "income"),
        eq(financeActiveTransactions.pending, false),
        eq(financeActiveTransactions.reconciliationStatus, "not_applicable"),
        inArray(financeActiveTransactions.accountId, spendingAccountIds),
      ),
    )
    .orderBy(financePaydayChoices.createdAt, financePaydayChoices.id);
}
