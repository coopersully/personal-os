import type { FinanceTransaction } from "@personal-os/domain";

export type TransactionAmount = Pick<FinanceTransaction, "amount" | "currencyCode" | "direction">;

/** Balances and postings are stored to cents even for currencies whose default precision differs. */
function accountMoneyParts(
  value: number,
  currencyCode: string | null,
): [string] | [string, string] {
  const precision = { minimumFractionDigits: 2, maximumFractionDigits: 2 };
  if (!currencyCode) return [value.toLocaleString(undefined, precision), "Currency unknown"];
  return [
    new Intl.NumberFormat(undefined, {
      ...precision,
      currency: currencyCode,
      style: "currency",
    }).format(value),
  ];
}

export function formatAccountMoney(value: number, currencyCode: string | null): string {
  return accountMoneyParts(value, currencyCode).join(" · ");
}

/** The number and its optional caption can wrap independently in narrow columns. */
export function transactionAmountParts({ amount, currencyCode, direction }: TransactionAmount) {
  const sign = direction === "income" ? "+" : direction === "transfer" ? "↔ " : "−";
  const [value, ...caption] = accountMoneyParts(amount, currencyCode);
  return [`${sign}${value}`, ...caption] as const;
}

export function formatTransactionAmount(transaction: TransactionAmount) {
  return transactionAmountParts(transaction).join(" · ");
}

/** USD-denominated planning metrics and budgets. */
export function formatMoney(value: number): string {
  return formatAccountMoney(value, "USD");
}

/** Compact KPI values retain currency and at most one fractional digit. */
export function formatCompactMoney(value: number): string {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
    notation: "compact",
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  })
    .formatToParts(value)
    .map((part) => (part.type === "compact" && part.value === "K" ? "k" : part.value))
    .join("");
}
