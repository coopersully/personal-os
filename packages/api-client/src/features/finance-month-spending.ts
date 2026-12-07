import type { FinanceSpendingQuery } from "@personal-os/domain";

/**
 * The fixed basis every client states beside Finance Overview's "Spent this month": your share,
 * pending included, refunds subtracted (Cooper's product decision, 2026-12-07). Saved Spending
 * preferences never change this figure; only the Spending page applies them.
 */
export const financeMonthSpendingBasis = "Your share · includes pending · refunds subtracted";

/** The account timezone's current calendar month as inclusive `YYYY-MM-DD` dates. */
export function financeMonthSpendingRange(timezone: string, now = new Date()) {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const [year, month] = today.split("-").map(Number) as [number, number];
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    from: `${today.slice(0, 7)}-01`,
    through: `${today.slice(0, 7)}-${String(lastDay).padStart(2, "0")}`,
  };
}

/** The `/v1/finances/spending` request behind "Spent this month" on every client. */
export function financeMonthSpendingQuery(
  timezone: string,
  now = new Date(),
): FinanceSpendingQuery {
  return {
    scope: {
      ...financeMonthSpendingRange(timezone, now),
      timezone,
      accountIds: null,
      categoryIds: null,
      basis: "personal_cost",
      includePending: true,
      subtractRefunds: true,
    },
    grouping: "auto",
    includeUncategorized: true,
  };
}
