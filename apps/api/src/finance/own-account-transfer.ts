type NamedTransfer = {
  category?: string | null;
  categorySource?: string | null;
  merchant?: string | null;
  providerCategory?: string | null;
};

type OwnAccount = {
  id: string;
  includeInPlanning: boolean;
  kind: string;
  ownershipShareBps: number | null;
  ownershipType: string;
  providerAccountMask?: string | null;
  providerItemRecordId?: string | null;
};

/**
 * The last four digits of the account a bank says it sent money to, from wording such as
 * "Withdrawal to Brokerage - 4821" or "To Savings • 7730". Null unless the bank also labels the
 * row a transfer out and no person, agent or rule has called it something else.
 */
export function transferDestinationMask(row: NamedTransfer): string | null {
  if (row.providerCategory !== "TRANSFER_OUT") return null;
  const decided =
    row.categorySource === "user" ||
    row.categorySource === "agent" ||
    row.categorySource === "rule";
  if (decided && row.category != null && row.category !== "Transfers") return null;
  return /\bto\b.*[^\w\s]\s*(\d{4})\s*$/i.exec(row.merchant ?? "")?.[1] ?? null;
}

/**
 * The person's own account that a debit names as its destination. The account must sit on the
 * same bank connection, carry those last four digits alone, and be owned in the same share, so
 * the money stayed with the person even when the bank never reports the receiving side. A card
 * or loan never qualifies: paying one is settled by `settledCardPaymentIds`.
 */
export function ownTransferDestination<T extends OwnAccount>(
  row: NamedTransfer,
  source: OwnAccount | undefined,
  accounts: readonly T[],
): T | null {
  const mask = transferDestinationMask(row);
  if (!mask || !source?.providerItemRecordId) return null;
  const named = accounts.filter(
    (account) =>
      account.id !== source.id &&
      account.providerItemRecordId === source.providerItemRecordId &&
      account.providerAccountMask === mask,
  );
  const [account] = named;
  if (!account || named.length > 1) return null;
  return account.includeInPlanning &&
    (account.kind === "cash" || account.kind === "investment") &&
    account.ownershipType !== "unknown" &&
    account.ownershipShareBps !== null &&
    account.ownershipShareBps === source.ownershipShareBps
    ? account
    : null;
}

const savedDetails = new Set([
  "TRANSFER_OUT_INVESTMENT_AND_RETIREMENT_FUNDS",
  "TRANSFER_OUT_SAVINGS",
]);

/** Categories that agree the money was put away, whoever chose them. */
const savedCategories = new Set(["Transfers", "Investments", "Savings"]);

/**
 * Money the bank says went into savings or investments, such as an automatic investment, when no
 * other account shows it arriving. It is still the person's, so it was never spent. A category
 * the person, an agent or a rule chose wins when it names something else, and filing any transfer
 * out under Investments or Savings says the same as the bank's own label.
 */
export function isMoneyPutAway(
  row: NamedTransfer & { providerCategoryDetailed?: string | null },
  source: { kind: string } | undefined,
) {
  if (source?.kind !== "cash") return false;
  const decided =
    row.categorySource === "user" ||
    row.categorySource === "agent" ||
    row.categorySource === "rule";
  if (savedDetails.has(row.providerCategoryDetailed ?? ""))
    return !decided || row.category == null || savedCategories.has(row.category);
  return (
    decided &&
    row.providerCategory === "TRANSFER_OUT" &&
    (row.category === "Investments" || row.category === "Savings")
  );
}
