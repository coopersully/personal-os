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
  /\breturn(?:ed)?\b.*\b(?:wire|ach|transfer|payment)\b|\b(?:wire|ach|transfer|payment)\s+return(?:ed)?\b/i;
const day = (value: string) => Date.parse(`${value.slice(0, 10)}T00:00:00Z`) / 86_400_000;
const direction = (row: ReturnedPaymentRow) => row.providerDirection ?? row.direction;

/**
 * Payments the bank sent back. The credit must say it is a return, and exactly one payment of the
 * same amount must have left the same account in the days before it. Anything less stays a question.
 */
export function returnedPaymentPairs(
  rows: readonly ReturnedPaymentRow[],
  windowDays = 10,
): ReturnedPaymentPair[] {
  const posted = rows.filter((row) => !row.pending && row.currencyCode);
  const credits = posted.filter(
    (row) =>
      direction(row) === "income" && returnedWording.test(`${row.merchant} ${row.rawMerchant}`),
  );
  const payments = posted.filter(
    (row) => direction(row) === "expense" && row.providerCategory === "TRANSFER_OUT",
  );
  const compatible = (payment: ReturnedPaymentRow, credit: ReturnedPaymentRow) => {
    const days = day(credit.transactionDate) - day(payment.transactionDate);
    return (
      payment.accountId === credit.accountId &&
      payment.amount === credit.amount &&
      payment.currencyCode === credit.currencyCode &&
      days >= 0 &&
      days <= windowDays
    );
  };
  return credits.flatMap((credit) => {
    const [payment, ...others] = payments.filter((row) => compatible(row, credit));
    if (
      !payment ||
      others.length ||
      credits.some((other) => other.id !== credit.id && compatible(payment, other))
    )
      return [];
    return [{ payment: payment.id, returned: credit.id }];
  });
}
