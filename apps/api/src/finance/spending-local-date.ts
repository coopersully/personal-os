export function financeSpendingLocalDate(value: string, timezone: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(value));
  const part = (type: string) => parts.find((item) => item.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** Resolve both sides of each relationship in the same owner's calendar
 * before comparing a settlement window, computing totals or explaining it. */
export function localPostingDates<T extends { transactionDate: string }>(
  rows: readonly T[],
  timezone: string,
): T[] {
  return rows.map((row) => ({
    ...row,
    transactionDate: financeSpendingLocalDate(row.transactionDate, timezone),
  }));
}
