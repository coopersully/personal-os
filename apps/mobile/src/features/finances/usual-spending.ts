import type { FinanceSpendingDashboard, FinanceSpendingQuery } from "@personal-os/domain";
import { dateIn } from "@personal-os/domain";
import { useFinance, useFinanceRead } from "./data";
import { useSpendingPreferences } from "./spending-data";
import { wholeMonthsBefore } from "./spending-math";

export type UsualSpending = {
  /** Whole months with spending behind the averages. */
  months: number;
  /** An average month, in cents, by category. Null stands for everything without one. */
  byCategory: ReadonlyMap<string | null, number>;
  /** The same up to this day of the month. */
  byNow: ReadonlyMap<string | null, number>;
  totalCents: number;
};

/** An ordinary month, from complete months the person actually spent in. */
export function usualSpending(
  dashboards: readonly FinanceSpendingDashboard[],
  today: string,
): UsualSpending | null {
  const months = dashboards.filter(
    ({ snapshot, currency }) =>
      snapshot.coverage === "complete" && snapshot.netCents > 0 && !currency.unsupported.length,
  );
  // One month alone is what happened, not what is usual.
  if (months.length < 2) return null;
  const average = (through: string) => {
    const sums = new Map<string | null, number>();
    for (const { snapshot } of months)
      for (const { categoryId, date, netCents } of snapshot.contributions)
        if (date.slice(8, 10) <= through)
          sums.set(categoryId, (sums.get(categoryId) ?? 0) + netCents);
    return new Map([...sums].map(([id, cents]) => [id, cents / months.length]));
  };
  return {
    months: months.length,
    byCategory: average("31"),
    byNow: average(today.slice(8, 10)),
    totalCents: months.reduce((sum, { snapshot }) => sum + snapshot.netCents, 0) / months.length,
  };
}

/** Reads the last three whole months, with the same accounts and rules as Spending. */
export function useUsualSpending(enabled = true) {
  const { timezone } = useFinance();
  const { data: saved } = useSpendingPreferences();
  const today = timezone ? dateIn(timezone) : null;
  const queries: FinanceSpendingQuery[] | null =
    saved && timezone && today
      ? wholeMonthsBefore(today, 3).map((month) => ({
          scope: {
            ...month,
            timezone,
            accountIds: saved.accountIds,
            categoryIds: null,
            basis: saved.basis,
            includePending: saved.includePending,
            subtractRefunds: saved.subtractRefunds,
          },
          grouping: "categories",
          includeUncategorized: true,
        }))
      : null;
  const read = useFinanceRead(
    ["usual-spending", queries],
    (api) => Promise.all((queries ?? []).map((query) => api.getFinanceSpending(query))),
    enabled && !!queries,
  );
  return { ...read, usual: read.data && today ? usualSpending(read.data, today) : null };
}
