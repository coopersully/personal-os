import { type Database, financeRecurringScheduleVersions } from "@personal-os/database";
import { expandRecurringOccurrences } from "@personal-os/domain";
import { and, desc, eq, isNotNull } from "drizzle-orm";
import { scheduleTermsRevision } from "./schedule-revision.js";

type Bill = {
  id: string;
  cadence: string;
  expectedAmount: number;
  revision: number;
  scheduleCarry: { from: number; through: number } | null;
};

const dayBefore = (date: string) =>
  new Date(Date.parse(date) - 86_400_000).toISOString().slice(0, 10);

/**
 * Bills with the terms of the schedule the person confirmed, where it repeats differently from the
 * bill. The bill keeps how nohmi first read it, which can't say "twice a month", so a total read
 * from it alone counts such a bill once. A schedule confirmed before the bill last changed no
 * longer speaks for it.
 */
export async function withConfirmedBillTerms<T extends Bill>(
  tx: Pick<Database, "select">,
  userId: string,
  bills: readonly T[],
  today: string,
) {
  const versions = bills.length
    ? await tx
        .select()
        .from(financeRecurringScheduleVersions)
        .where(
          and(
            eq(financeRecurringScheduleVersions.userId, userId),
            isNotNull(financeRecurringScheduleVersions.obligationId),
          ),
        )
        .orderBy(desc(financeRecurringScheduleVersions.sourceRevision))
    : [];
  return bills.map((bill) => {
    const own = versions.filter((row) => row.obligationId === bill.id);
    const current =
      own[0]?.sourceRevision === scheduleTermsRevision(bill)
        ? own.find((row) => row.effectiveFrom <= today)
        : undefined;
    if (!current || current.cadence === "unknown" || current.cadence === bill.cadence)
      return { ...bill, cadence: bill.cadence as string, confirmed: null };
    const expectedAmount = current.amountCents ?? bill.expectedAmount;
    return {
      ...bill,
      cadence: current.cadence,
      expectedAmount,
      confirmed: {
        currencyCode: current.currencyCode,
        /**
         * Its own dates from `from` up to, not including, `until`. The bill's next date belongs to
         * the way it used to repeat.
         */
        datesBetween(from: string, until: string): string[] {
          const start = from > current.effectiveFrom ? from : current.effectiveFrom;
          if (start >= until) return [];
          return expandRecurringOccurrences(
            {
              confirmed: true,
              scheduleVersionId: current.id,
              sourceId: bill.id,
              sourceRevision: current.sourceRevision,
              timezone: current.timezone,
              anchorLocalDate: current.anchorLocalDate,
              cadence: current.cadence as "monthly",
              ...(current.semimonthlyDays
                ? { semimonthlyDays: current.semimonthlyDays as [number, number] }
                : {}),
              amountCents: expectedAmount,
              currencyCode: current.currencyCode,
              sourceReferences: [bill.id],
            },
            { fromLocalDate: start, toLocalDate: dayBefore(until) },
          ).occurrences.map((row) => row.localDate);
        },
      },
    };
  });
}
