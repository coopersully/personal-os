import type { FinanceRecurringObligation } from "@personal-os/domain";
import { cashflowPage } from "./cashflow-data";
import { useFinanceRead } from "./data";
import { formatLocalDate, formatMoney } from "./presentation";
import { FinanceRow } from "./ui";

const shift = (date: string, days: number) => {
  const day = new Date(`${date}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
};

/** Asks about a charge that looks like a confirmed bill at another price. The bill keeps waiting
 * for the old price until the person answers. */
export function PriceSuggestion({ item }: { item: FinanceRecurringObligation }) {
  const due = item.nextExpectedDate;
  const enabled =
    item.status === "active" &&
    item.source === "user" &&
    item.kind !== "savings" &&
    item.cadence !== "irregular" &&
    !!item.accountId &&
    !!due;
  const from = due ? shift(due, -3) : "";
  const monthly = ["monthly", "quarterly", "yearly"].includes(item.cadence);
  const query = useFinanceRead(
    ["bill-price", item.id, item.revision, due],
    (api) =>
      api
        .listFinanceTransactions({
          accountId: item.accountId as string,
          search: item.merchant,
          flow: "out",
          pending: false,
          from:
            item.lastObservedDate && item.lastObservedDate >= from
              ? shift(item.lastObservedDate, 1)
              : from,
          to: shift(due as string, monthly ? 7 : 3),
          limit: 50,
        })
        // Only a hint: failing to load it must not hold back the page's own actions.
        .catch(() => null),
    enabled,
  );
  const charges = (query.data?.items ?? []).filter(
    ({ amount }) => amount >= item.expectedAmount / 2 && amount <= item.expectedAmount * 2,
  );
  const [charge] = charges;
  // More than one charge has no obvious answer. A few cents is not a new price.
  if (!enabled || query.data?.nextCursor || charges.length !== 1 || !charge) return null;
  if (Math.abs(charge.amount - item.expectedAmount) <= Math.max(0.05, item.expectedAmount * 0.005))
    return null;
  const paid = formatMoney(charge.amount, charge.currencyCode ?? "USD");
  return (
    <FinanceRow
      title={`Is ${paid} the new price?`}
      subtitle={`You were charged ${paid} on ${formatLocalDate(charge.date)}. nohmi still expects ${formatMoney(item.expectedAmount, charge.currencyCode ?? "USD")}.`}
      icon="receipt"
      onPress={() => cashflowPage("cost", { id: item.id, amount: charge.amount.toFixed(2) })}
    />
  );
}
