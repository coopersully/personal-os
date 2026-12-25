import {
  type Database,
  financeActiveTransactions,
  type financeIncomeStreams,
} from "@personal-os/database";
import { nextPayCalendarDate } from "@personal-os/domain";
import { and, eq, gte, lte } from "drizzle-orm";
import { isPayrollDeposit } from "./merchant-identity.js";
import { postedPaycheck } from "./payday-holds.js";
import { ownerPostingDay } from "./posting-day.js";
import { payDrift, payTolerance, payWindowDays } from "./schedule-revision.js";

type Pay = typeof financeIncomeStreams.$inferSelect;
const shift = (date: string, days: number) =>
  new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);

/**
 * The one deposit from a confirmed employer that came on payday at another amount. The schedule
 * waits for the usual amount, so only the person can say whether it is that paycheck. A second
 * deposit, or a second job with the same description, leaves nothing safe to ask about.
 */
export async function readChangedPaycheck(
  tx: Pick<Database, "select">,
  userId: string,
  pay: Pay,
  streams: readonly Pay[],
  today: string,
) {
  const { accountId, nextExpectedDate: due } = pay;
  if (
    !accountId ||
    !due ||
    pay.status !== "active" ||
    !pay.setupPayReviewedAt ||
    pay.sourceCurrencyCode !== "USD" ||
    pay.payrollTransition ||
    streams.some(
      (row) =>
        row.id !== pay.id &&
        row.status !== "paused" &&
        (row.payrollJobId === pay.id ||
          (row.accountId === accountId && isPayrollDeposit(pay, row.displayName))),
    )
  )
    return null;
  const window = payWindowDays(pay.cadence);
  if (shift(due, -window) > today) return null;
  const next = nextPayCalendarDate(due, pay.cadence, pay.payCalendarDays ?? null);
  // A payday nobody corrected for a whole cycle needs a new schedule, not one more paycheck.
  if (!next || next <= today) return null;
  const day = ownerPostingDay(userId, financeActiveTransactions.transactionDate);
  const after = pay.lastObservedDate ? shift(pay.lastObservedDate, 1) : shift(due, -window);
  const deposits = (
    await tx
      .select({
        id: financeActiveTransactions.id,
        amount: financeActiveTransactions.amount,
        merchant: financeActiveTransactions.merchant,
        date: day,
      })
      .from(financeActiveTransactions)
      .where(
        and(
          postedPaycheck(userId),
          eq(financeActiveTransactions.accountId, accountId),
          eq(financeActiveTransactions.currencyCode, "USD"),
          gte(day, after > shift(due, -window) ? after : shift(due, -window)),
          lte(day, shift(due, window) < today ? shift(due, window) : today),
        ),
      )
  ).filter((row) => row.amount > 0 && isPayrollDeposit(pay, row.merchant));
  const [deposit] = deposits;
  if (
    !deposit ||
    deposits.length > 1 ||
    // The usual amount moves the payday by itself.
    Math.abs(deposit.amount - pay.expectedAmount) <= Math.round(pay.expectedAmount * payDrift)
  )
    return null;
  return {
    transactionId: deposit.id,
    amountCents: deposit.amount,
    receivedDate: deposit.date,
    nextDate: next,
    tolerance: payTolerance(deposit.amount),
  };
}
