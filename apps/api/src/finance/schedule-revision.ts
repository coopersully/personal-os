import { addDays, financeSetupNextDateAfter, nextPayCalendarDate } from "@personal-os/domain";
import { payCadenceFromDates } from "./cashflow.js";

type RecurringSource = {
  revision: number;
  scheduleCarry: { from: number; through: number } | null;
  accountId: string | null;
  expectedAmount: number;
  cadence: string;
  nextExpectedDate: string | null;
  status: string;
  lastObservedDate: string | null;
  kind?: string;
  payCalendarDays?: number[] | null;
};

/** A receipt extends only the exact revision it read. Any other writer breaks
 * the chain by default, including a schedule replacement or an old client. */
export function scheduleTermsRevision(source: Pick<RecurringSource, "revision" | "scheduleCarry">) {
  const carry = source.scheduleCarry;
  return carry?.through === source.revision && carry.from > 0 && carry.from < source.revision
    ? carry.from
    : source.revision;
}

export function carrySchedule(
  before: RecurringSource,
  patch: Partial<Omit<RecurringSource, "revision" | "scheduleCarry">>,
  observation = false,
) {
  const after = { ...before, ...patch };
  if (
    before.status !== after.status ||
    before.accountId !== after.accountId ||
    before.expectedAmount !== after.expectedAmount ||
    before.cadence !== after.cadence ||
    before.kind !== after.kind ||
    (before.payCalendarDays ?? []).join(",") !== (after.payCalendarDays ?? []).join(",")
  )
    return null;
  if (before.nextExpectedDate !== after.nextExpectedDate) {
    const { cadence, nextExpectedDate } = before;
    if (
      !observation ||
      !nextExpectedDate ||
      !after.lastObservedDate ||
      (before.lastObservedDate && after.lastObservedDate <= before.lastObservedDate) ||
      Math.abs(Date.parse(after.lastObservedDate) - Date.parse(nextExpectedDate)) >
        ("payCalendarDays" in before ? payWindowDays(cadence) : 3) * 86400000 ||
      (cadence === "semimonthly" || cadence === "monthly"
        ? after.nextExpectedDate !==
          nextPayCalendarDate(nextExpectedDate, cadence, before.payCalendarDays ?? null)
        : (cadence !== "weekly" &&
            cadence !== "biweekly" &&
            cadence !== "quarterly" &&
            cadence !== "yearly") ||
          after.nextExpectedDate !==
            financeSetupNextDateAfter(nextExpectedDate, cadence, nextExpectedDate))
    )
      return null;
  }
  return { from: scheduleTermsRevision(before), through: before.revision + 1 };
}

/**
 * Pausing, resuming or ending something changes none of its terms, so its confirmed dates hold. One
 * resumed after its next date went by has to be confirmed again: what came due meanwhile is unknown.
 */
export function carryThroughStatus(before: RecurringSource, status: string, today: string) {
  const missed = !!before.nextExpectedDate && before.nextExpectedDate < today;
  if (status === "active" && before.status !== "active" && missed) return null;
  return { from: scheduleTermsRevision(before), through: before.revision + 1 };
}

/** Tax and benefit changes move take-home pay a little without making it a different paycheck. */
export const payDrift = 0.08;

/** Detection also allows a few dollars on small deposits. Confirmed pay does not. */
export function payTolerance(amount: number) {
  return Math.max(500, Math.round(amount * payDrift));
}

/**
 * Monthly pay has a whole month around it, so a late or early deposit is still that month's. Pay
 * twice a month can come early by two business days with a weekend and a holiday in between.
 */
export const payWindowDays = (cadence: string) =>
  cadence === "monthly" ? 7 : cadence === "semimonthly" ? 5 : 3;

/** Advance only a contiguous chain of unambiguous posted deposits. Preserve the
 * revision of the original schedule even when a single refresh spans several dates. */
export function observedPayAdvance<
  T extends { transactionDate: string; amount: number; currencyCode: string | null },
>(source: RecurringSource & { sourceCurrencyCode: string | null }, history: T[]) {
  let expected = source.nextExpectedDate;
  let last = source.lastObservedDate;
  let receipt: T | undefined;
  if (!expected || source.status !== "active" || source.sourceCurrencyCode !== "USD") return null;
  const byDate = history.filter(
    (row) =>
      Math.abs(row.amount - source.expectedAmount) <=
        Math.round(source.expectedAmount * payDrift) &&
      row.currencyCode === source.sourceCurrencyCode,
  );
  for (let i = 0; i < byDate.length; i++) {
    const due = Date.parse(expected);
    const matches = byDate.filter(
      (row) =>
        (!last || row.transactionDate > last) &&
        Math.abs(Date.parse(row.transactionDate) - due) <= payWindowDays(source.cadence) * 86400000,
    );
    if (matches.length > 1) return { state: "ambiguous" as const, receipt: matches[0] as T };
    if (!matches[0]) break;
    const next = nextPayCalendarDate(expected, source.cadence, source.payCalendarDays ?? null);
    if (!next) break;
    receipt = matches[0];
    last = receipt.transactionDate;
    expected = next;
  }
  if (!receipt) return null;
  return {
    state: "advanced" as const,
    receipt,
    values: {
      nextExpectedDate: expected,
      lastObservedDate: last,
      scheduleCarry: { from: scheduleTermsRevision(source), through: source.revision + 1 },
    },
  };
}

/**
 * Confirming pay says whose it is, not that its rhythm was read correctly. When a payday passed
 * unmatched and pay of the usual size kept coming in a steady rhythm, that rhythm is the schedule.
 * Anything less steady leaves the confirmed schedule for the person.
 */
export function relearnedPaySchedule<
  T extends { transactionDate: string; amount: number; currencyCode: string | null },
>(source: RecurringSource & { sourceCurrencyCode: string | null }, history: T[], today: string) {
  const { nextExpectedDate: due, lastObservedDate } = source;
  if (!due || source.status !== "active" || source.sourceCurrencyCode !== "USD") return null;
  if (addDays(due, payWindowDays(source.cadence)) >= today) return null;
  const recent = history.slice(-6);
  const receipt = recent.at(-1);
  const dates = [...new Set(recent.map((row) => row.transactionDate))];
  if (
    !receipt ||
    dates.length < 4 ||
    dates.length !== recent.length ||
    (lastObservedDate && receipt.transactionDate <= lastObservedDate) ||
    recent.some(
      (row) =>
        row.currencyCode !== source.sourceCurrencyCode ||
        Math.abs(row.amount - source.expectedAmount) > Math.round(source.expectedAmount * payDrift),
    )
  )
    return null;
  const learned = payCadenceFromDates(dates);
  const cadence = learned?.cadence;
  if (
    !learned?.regular ||
    (cadence !== "weekly" &&
      cadence !== "biweekly" &&
      cadence !== "semimonthly" &&
      cadence !== "monthly")
  )
    return null;
  const next = "next" in learned ? learned.next : null;
  if (!next || next <= today) return null;
  return {
    receipt,
    values: {
      cadence,
      payCalendarDays: learned.days,
      nextExpectedDate: next,
      lastObservedDate: receipt.transactionDate,
      // The dates changed, so anything confirmed against the old ones is reviewed again.
      scheduleCarry: null,
    },
  };
}
