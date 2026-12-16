import type { financeTransactionCoverage } from "@personal-os/database";

export type SpendingCoverageInterval = typeof financeTransactionCoverage.$inferSelect;

/** Completeness is explicit for every selected account/date, never inferred from row count. */
export function spendingDateCoverage(input: {
  userId: string;
  accounts: Array<{ id: string; currencyCode: string | null }>;
  date: string;
  timezone: string;
  asOf: string;
  intervals: SpendingCoverageInterval[];
}): "complete" | "partial" | "unknown" {
  const covered = input.accounts.filter((account) =>
    input.intervals.some(
      (row) =>
        row.userId === input.userId &&
        row.accountId === account.id &&
        account.currencyCode === "USD" &&
        row.timezone === input.timezone &&
        row.currencyCode === "USD" &&
        row.fromDate <= input.date &&
        row.throughDate >= input.date &&
        row.recordedAt.getTime() <= Date.parse(input.asOf) &&
        row.evidenceRef.trim().length > 0,
    ),
  ).length;
  return covered === 0 ? "unknown" : covered === input.accounts.length ? "complete" : "partial";
}

/** Earliest supporting verification time for a gap-free historical interval.
 * Owner verification establishes only these days, never a live balance. */
export function spendingPeriodVerification(input: {
  account: { id: string; currencyCode: string | null };
  userId: string;
  from: string;
  through: string;
  timezone: string;
  asOf: string;
  intervals: SpendingCoverageInterval[];
}): string | null {
  if (input.from > input.through) return null;
  let next = Date.parse(input.from);
  let verifiedAt = Number.POSITIVE_INFINITY;
  const end = Date.parse(input.through);
  const intervals = input.intervals
    .filter(
      (row) =>
        row.accountId === input.account.id &&
        row.throughDate >= input.from &&
        row.fromDate <= input.through,
    )
    .sort((a, b) => a.fromDate.localeCompare(b.fromDate) || a.id.localeCompare(b.id));
  for (const row of intervals) {
    if (
      spendingDateCoverage({
        ...input,
        accounts: [input.account],
        date: row.fromDate,
        intervals: [row],
      }) !== "complete"
    )
      continue;
    if (Date.parse(row.fromDate) > next) return null;
    if (Date.parse(row.throughDate) < next) continue;
    verifiedAt = Math.min(verifiedAt, row.recordedAt.getTime());
    next = Date.parse(row.throughDate) + 86_400_000;
    if (next > end) return new Date(verifiedAt).toISOString();
  }
  return null;
}
