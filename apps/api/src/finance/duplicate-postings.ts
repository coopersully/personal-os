import type { financeAccounts, financeTransactions } from "@personal-os/database";

type Posting = typeof financeTransactions.$inferSelect;
/** One question per group of posted rows on the same owner-local day.
 * Preserve reference digits. A recurring merchant match is weaker than
 * evidence that two purchases might be the same payment. */
export function possibleDuplicatePostings(
  rows: readonly Posting[],
  accounts: readonly Pick<typeof financeAccounts.$inferSelect, "id" | "currencyCode">[],
) {
  const currencies = new Map(accounts.map((account) => [account.id, account.currencyCode]));
  const groups = new Map<string, Posting[]>();
  for (const row of rows) {
    if (row.pending || row.direction === "transfer") continue;
    const key = JSON.stringify([
      row.accountId,
      row.transactionDate,
      row.merchant.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase(),
      row.amount,
      row.currencyCode ?? currencies.get(row.accountId) ?? null,
      row.direction,
    ]);
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }
  return [...groups.values()].filter((group) => group.length > 1);
}
