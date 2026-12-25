import {
  type AccountBalanceMetric,
  type FinanceAccountList,
  financeAccountBalances,
} from "@personal-os/domain";
import { router } from "expo-router";
import { hasPictures } from "../../components/picture-screen";
import { byDisplayName } from "../../lib/display-order";
import { csvFed } from "./csv-import";
import { IconTile, moneyTone, SheetRow, SheetRows } from "./sheet";
import { Card, FinanceRow } from "./ui";

export function balancesFor(value: FinanceAccountList) {
  return value.balances ?? financeAccountBalances(value.accounts, value.accountSemantics);
}
export function balanceHint(metric: AccountBalanceMetric) {
  const reason = metric.issues[0]?.reason;
  return reason
    ? {
        no_accounts: "No included accounts",
        ownership: "Confirm account ownership",
        duplicate: "Review possible duplicate accounts",
        balance: "Balance unavailable",
        reconnect: "Reconnect account",
        sync: "Waiting for current balances",
        currency: "Currencies cannot be combined",
        account_type: "Account type unknown",
      }[reason]
    : "Included account balances";
}
/** The total to show, and in words what it leaves out. An incomplete total always says so. */
export function balanceTotal(
  metric: AccountBalanceMetric,
  accounts: FinanceAccountList["accounts"],
) {
  if (metric.amount !== null || !metric.partial)
    return {
      amount: metric.amount,
      note: metric.issues.length ? "Unavailable" : undefined,
    };
  const names = accounts
    .filter((account) => metric.partial?.missingAccountIds.includes(account.id))
    .map((account) => account.name)
    .sort((a, b) => a.localeCompare(b));
  return {
    amount: metric.partial.amount,
    note:
      names.length > 2
        ? `Without ${names.length} accounts`
        : `Without ${names.join(" and ") || "every account"}`,
  };
}
export function BalanceAttention({ data }: { data: FinanceAccountList }) {
  const issues = balancesFor(data).netWorth.issues;
  const ids = new Set(issues.flatMap((issue) => issue.accountIds));
  if (!issues.length) return null;
  const rows = byDisplayName(data.accounts, (account) => account.name)
    .filter((account) => ids.has(account.id))
    .map((account) => ({
      id: account.id,
      name: account.name,
      detail:
        // A CSV account cannot be reconnected; say what it is instead.
        csvFed(account)
          ? "CSV account · not counted in this total"
          : balanceHint({
              amount: null,
              currency: null,
              issues: issues.filter((issue) => issue.accountIds.includes(account.id)),
            }),
      open: () => router.push({ pathname: "/finance-account", params: { id: account.id } }),
    }));
  if (hasPictures)
    return rows.length ? (
      <SheetRows>
        {rows.map((row) => (
          <SheetRow
            key={row.id}
            title={row.name}
            detail={row.detail}
            leading={<IconTile icon="attention" tone={moneyTone.gold} />}
            onPress={row.open}
          />
        ))}
      </SheetRows>
    ) : null;
  return (
    <Card rows>
      {rows.map((row) => (
        <FinanceRow
          key={row.id}
          title={row.name}
          icon="attention"
          subtitle={row.detail}
          onPress={row.open}
        />
      ))}
      {!ids.size && (
        <FinanceRow
          title="No included accounts"
          subtitle="Include an account in planning to see your totals."
          icon="finances"
          onPress={() => router.navigate("/finances/accounts")}
        />
      )}
    </Card>
  );
}
