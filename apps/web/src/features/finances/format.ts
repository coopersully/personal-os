import type { FinanceTransaction } from "@personal-os/domain";

/** Balances and postings are stored to cents even for currencies whose default precision differs. */
export function formatAccountMoney(value: number, currencyCode: string | null): string {
  const precision = { minimumFractionDigits: 2, maximumFractionDigits: 2 };
  return currencyCode
    ? new Intl.NumberFormat(undefined, {
        ...precision,
        currency: currencyCode,
        style: "currency",
      }).format(value)
    : `${value.toLocaleString(undefined, precision)} · Currency unknown`;
}

export function formatTransactionAmount({
  amount,
  currencyCode,
  direction,
}: Pick<FinanceTransaction, "amount" | "currencyCode" | "direction">) {
  const sign = direction === "income" ? "+" : direction === "transfer" ? "↔ " : "−";
  return `${sign}${formatAccountMoney(amount, currencyCode)}`;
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
