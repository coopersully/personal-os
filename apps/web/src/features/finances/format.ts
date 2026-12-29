import {
  type FinanceTransaction,
  financeMovementDirection,
  financeStoredAmountPrecision,
} from "@personal-os/domain";

export type TransactionAmount = Pick<
  FinanceTransaction,
  "amount" | "currencyCode" | "direction" | "providerDirection"
>;

function accountMoneyParts(
  value: number,
  currencyCode: string | null,
): [string] | [string, string] {
  if (!currencyCode)
    return [value.toLocaleString(undefined, financeStoredAmountPrecision), "Currency unknown"];
  return [
    new Intl.NumberFormat(undefined, {
      ...financeStoredAmountPrecision,
      currency: currencyCode,
      style: "currency",
    }).format(value),
  ];
}

export function formatAccountMoney(value: number, currencyCode: string | null): string {
  return accountMoneyParts(value, currencyCode).join(" · ");
}

/** The number and its optional caption can wrap independently in narrow columns. */
export function transactionAmountParts(transaction: TransactionAmount) {
  const direction = financeMovementDirection(transaction);
  const [value, caption] = accountMoneyParts(
    Math.abs(transaction.amount),
    transaction.currencyCode,
  );
  const sign = direction === "income" ? "+" : direction === "expense" ? "−" : "";
  const detail = [caption, !direction && "Direction unknown"].filter(Boolean).join(" · ");
  return [`${sign}${value}`, detail] as const;
}

export function formatTransactionAmount(transaction: TransactionAmount) {
  return transactionAmountParts(transaction).filter(Boolean).join(" · ");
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
