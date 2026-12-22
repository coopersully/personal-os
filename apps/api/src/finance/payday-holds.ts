import {
  type Database,
  financeActiveTransactions,
  financePaydayChoices,
} from "@personal-os/database";
import { and, eq, gt, inArray } from "drizzle-orm";

/** Posted income that nothing has reversed, matched away or removed since. */
export const postedPaycheck = (userId: string) =>
  and(
    eq(financeActiveTransactions.userId, userId),
    eq(financeActiveTransactions.direction, "income"),
    eq(financeActiveTransactions.pending, false),
    eq(financeActiveTransactions.reconciliationStatus, "not_applicable"),
  );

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
      eq(financeActiveTransactions.id, financePaydayChoices.transactionId),
    )
    .where(
      and(
        eq(financePaydayChoices.userId, userId),
        eq(financePaydayChoices.status, "held"),
        gt(financePaydayChoices.holdUntil, today),
        postedPaycheck(userId),
        inArray(financeActiveTransactions.accountId, spendingAccountIds),
      ),
    )
    .orderBy(financePaydayChoices.createdAt, financePaydayChoices.id);
}
