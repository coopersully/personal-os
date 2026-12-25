import { type Database, financeRecurringScheduleVersions } from "@personal-os/database";
import { and, desc, eq, isNotNull } from "drizzle-orm";
import { scheduleTermsRevision } from "./schedule-revision.js";

type Bill = {
  id: string;
  cadence: string;
  expectedAmount: number;
  revision: number;
  scheduleCarry: { from: number; through: number } | null;
};

/**
 * Bills with the cadence and amount of the schedule the person confirmed. The bill itself keeps how
 * nohmi first read it, which can't say "twice a month", so a total read from it alone counts such a
 * bill once. A schedule the bill has since changed under no longer speaks for it.
 */
export async function withConfirmedBillTerms<T extends Bill>(
  tx: Pick<Database, "select">,
  userId: string,
  bills: readonly T[],
  today: string,
): Promise<(Omit<T, "cadence"> & { cadence: string; semimonthlyDays: number[] | null })[]> {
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
    if (!current || current.cadence === "unknown") return { ...bill, semimonthlyDays: null };
    return {
      ...bill,
      cadence: current.cadence,
      expectedAmount: current.amountCents ?? bill.expectedAmount,
      semimonthlyDays: current.semimonthlyDays,
    };
  });
}
