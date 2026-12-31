import { dayNumber } from "@personal-os/domain";

type ReturnedPaymentRow = {
  accountId: string;
  amount: number;
  currencyCode?: string | null;
  direction: string;
  id: string;
  merchant: string;
  pending?: boolean;
  providerCategory?: string | null;
  providerDirection?: string | null;
  rawMerchant?: string | null;
  transactionDate: string;
};

/** The payment that went out, and the credit that brought it back. */
export type ReturnedPaymentPair = { payment: string; returned: string };

const returnedWording =
  /\b(?:return(?:ed)?|revers(?:al|ed))\b.*\b(?:wire|ach|transfer|payment)\b|\b(?:wire|ach|transfer|payment)\s+(?:return(?:ed)?|revers(?:al|ed))\b/i;
/** A purchase in person or online. Money back on one is a shop's refund, not a returned payment. */
const purchases = new Set([
  "ENTERTAINMENT",
  "FOOD_AND_DRINK",
  "GENERAL_MERCHANDISE",
  "PERSONAL_CARE",
  "TRANSPORTATION",
  "TRAVEL",
]);
const direction = (row: ReturnedPaymentRow) => row.providerDirection ?? row.direction;

/**
 * Payments the bank sent back. The credit must say it is a return, and a payment of the same
 * amount must have left the same account in the days before it. When several look alike, they are
 * paired in order only if every payment came back. Anything less stays a question.
 */
export function returnedPaymentPairs(
  rows: readonly ReturnedPaymentRow[],
  windowDays = 30,
): ReturnedPaymentPair[] {
  const posted = rows
    .filter((row) => !row.pending && row.currencyCode)
    .toSorted(
      (a, b) => a.transactionDate.localeCompare(b.transactionDate) || a.id.localeCompare(b.id),
    );
  const credits = posted.filter(
    (row) =>
      direction(row) === "income" && returnedWording.test(`${row.merchant} ${row.rawMerchant}`),
  );
  const payments = posted.filter(
    (row) => direction(row) === "expense" && !purchases.has(row.providerCategory ?? ""),
  );
  const compatible = (payment: ReturnedPaymentRow, credit: ReturnedPaymentRow) => {
    const days = dayNumber(credit.transactionDate) - dayNumber(payment.transactionDate);
    return (
      payment.accountId === credit.accountId &&
      payment.amount === credit.amount &&
      payment.currencyCode === credit.currencyCode &&
      days >= 0 &&
      days <= windowDays
    );
  };
  const seen = new Set<string>();
  return credits.flatMap((first) => {
    if (seen.has(first.id)) return [];
    // Everything a payment or a return here could be mistaken for, directly or through another.
    const returns = new Set([first]);
    const sent = new Set<ReturnedPaymentRow>();
    for (let size = 0; size !== returns.size + sent.size; ) {
      size = returns.size + sent.size;
      for (const payment of payments)
        if ([...returns].some((credit) => compatible(payment, credit))) sent.add(payment);
      for (const credit of credits)
        if ([...sent].some((payment) => compatible(payment, credit))) returns.add(credit);
    }
    for (const credit of returns) seen.add(credit.id);
    const inOrder = credits.filter((credit) => returns.has(credit));
    const pairs = payments
      .filter((payment) => sent.has(payment))
      .map((payment, index) => ({ payment, credit: inOrder[index] }));
    return pairs.length === inOrder.length &&
      pairs.every(({ payment, credit }) => credit && compatible(payment, credit))
      ? pairs.flatMap(({ payment, credit }) =>
          credit ? [{ payment: payment.id, returned: credit.id }] : [],
        )
      : [];
  });
}
