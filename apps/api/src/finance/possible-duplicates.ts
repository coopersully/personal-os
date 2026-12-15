import { normalizedMerchant } from "./merchant-identity.js";

type DuplicateCandidate = {
  accountId: string;
  amount: number;
  direction: string;
  merchant: string;
  transactionDate: string;
};

/** Repeated same-day fares and peer payments are normal, never duplicate evidence. */
const routineRepeatMerchant = /^(mta|venmo)$/iu;

/**
 * The one definition of "possible duplicate" every Finance surface counts with. Returns null for
 * a transaction that can never be a duplicate candidate.
 */
export function possibleDuplicateKey(row: DuplicateCandidate): string | null {
  if (row.direction === "transfer" || routineRepeatMerchant.test(row.merchant)) return null;
  return [
    row.accountId,
    row.transactionDate,
    normalizedMerchant(row.merchant),
    row.amount,
    row.direction,
  ].join(":");
}

export function possibleDuplicateGroups(rows: DuplicateCandidate[]): Map<string, number> {
  const groups = new Map<string, number>();
  for (const row of rows) {
    const key = possibleDuplicateKey(row);
    if (key !== null) groups.set(key, (groups.get(key) ?? 0) + 1);
  }
  return groups;
}

/** Number of duplicate groups: each set of matching transactions counts once. */
export function countPossibleDuplicates(groups: Map<string, number>): number {
  return [...groups.values()].filter((count) => count > 1).length;
}

export function isPossibleDuplicate(row: DuplicateCandidate, groups: Map<string, number>): boolean {
  const key = possibleDuplicateKey(row);
  return key !== null && (groups.get(key) ?? 0) > 1;
}
