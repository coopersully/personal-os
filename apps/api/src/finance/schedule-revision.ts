import { financeSetupNextDateAfter } from "@personal-os/domain";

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
    before.kind !== after.kind
  )
    return null;
  if (before.nextExpectedDate !== after.nextExpectedDate) {
    const { cadence, nextExpectedDate } = before;
    if (
      !observation ||
      !nextExpectedDate ||
      !after.lastObservedDate ||
      (before.lastObservedDate && after.lastObservedDate <= before.lastObservedDate) ||
      Math.abs(Date.parse(after.lastObservedDate) - Date.parse(nextExpectedDate)) > 3 * 86400000 ||
      (cadence !== "weekly" &&
        cadence !== "biweekly" &&
        cadence !== "monthly" &&
        cadence !== "quarterly" &&
        cadence !== "yearly") ||
      after.nextExpectedDate !==
        financeSetupNextDateAfter(nextExpectedDate, cadence, nextExpectedDate)
    )
      return null;
  }
  return { from: scheduleTermsRevision(before), through: before.revision + 1 };
}
