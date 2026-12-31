import { financeMonthSpendingBasis } from "@personal-os/api-client";
import { spendingCoverage } from "@personal-os/client-features/finance";
import { router } from "expo-router";
import { View } from "react-native";
import { AgentPortrait } from "../../components/agent-portrait";
import { ConnectionAlert } from "../../components/connection-alert";
import { hasPictures } from "../../components/picture-screen";
import { byDisplayName } from "../../lib/display-order";
import { balanceHint, balancesFor, balanceTotal } from "./balances";
import { useFinanceRead, useMonthSpending, useUpcoming } from "./data";
import { UsualMonthCard } from "./months-card";
import { useFinanceMonths } from "./months-data";
import { OverviewDecisions } from "./overview-decisions";
import { OverviewMetric } from "./overview-metric";
import { OverviewPicturePage } from "./overview-phone";
import { PaydayCorrection, PaydayRow } from "./payday";
import { expectedAmount, financeLabel, formatLocalDate, formatMoney } from "./presentation";
import { FinishFinanceSetup } from "./setup";
import { monthNavigation } from "./spending-data";
import { Card, Copy, FinanceRow, FinanceScreen, ReadState, Section } from "./ui";
import { upcomingCategory, useUpcomingCategories } from "./upcoming-category";

export const FinanceOverviewScreen = () =>
  hasPictures ? <OverviewPicturePage /> : <OverviewList />;

function OverviewList() {
  const spending = useMonthSpending();
  const months = useFinanceMonths();
  const coverage = spending.data && spendingCoverage(spending.data);
  const upcoming = useUpcoming();
  const categories = useUpcomingCategories(
    !!upcoming.data?.occurrences.some((item) => item.source?.kind === "obligation"),
  );
  const accounts = useFinanceRead(["accounts"], (api) => api.listFinanceAccounts());
  const balances = accounts.data ? balancesFor(accounts.data) : null;
  const totals =
    balances && accounts.data
      ? {
          cash: balanceTotal(balances.cash, accounts.data.accounts),
          netWorth: balanceTotal(balances.netWorth, accounts.data.accounts),
        }
      : null;
  const activity = useFinanceRead(["recent-activity"], (api) =>
    api.listFinanceActivity({ limit: 3 }),
  );
  const accountDetails = (kind: "cash" | "netWorth") => (
    <>
      <Copy>
        {kind === "cash"
          ? "Balances in your included cash accounts, adjusted for your ownership share."
          : "Your included cash, investments and other assets, minus debt, adjusted for your ownership share."}
      </Copy>
      {!!balances?.[kind].issues.length && (
        <Copy>
          {balanceHint(balances[kind])}. Review the accounts below for the source of this
          limitation.
        </Copy>
      )}
      <Section title="Included accounts">
        <Card rows>
          {byDisplayName(accounts.data?.accounts, (account) => account.name)
            .filter(
              (account) =>
                account.includeInPlanning && (kind === "netWorth" || account.kind === "cash"),
            )
            .map((account) => (
              <FinanceRow
                key={account.id}
                title={account.name}
                value={formatMoney(account.balance, account.currencyCode)}
                subtitle={
                  balances?.[kind].issues
                    .filter((issue) => issue.accountIds.includes(account.id))
                    .map((issue) => balanceHint({ amount: null, currency: null, issues: [issue] }))
                    .join(" · ") || account.institution
                }
                icon="finances"
              />
            ))}
          {!accounts.data?.accounts.some(
            (account) =>
              account.includeInPlanning && (kind === "netWorth" || account.kind === "cash"),
          ) && <Copy secondary>No accounts included.</Copy>}
        </Card>
      </Section>
    </>
  );
  const metrics = (
    <>
      <ReadState query={spending}>
        {spending.data && (
          <OverviewMetric
            label="Spent this month"
            basis={financeMonthSpendingBasis}
            value={
              coverage?.amountCents == null
                ? "Unavailable"
                : formatMoney(coverage.amountCents / 100, "USD")
            }
            status={
              coverage?.amountCents == null
                ? undefined
                : coverage.missing
                  ? "Partial total"
                  : spending.data.source.freshness !== "current"
                    ? "Needs update"
                    : undefined
            }
            details={
              <>
                <Copy>
                  Your share of spending this month. Includes pending transactions and subtracts
                  refunds.
                </Copy>
                <Section title="What it counts">
                  {coverage?.messages.map((message) => (
                    <Copy key={message}>{message}</Copy>
                  ))}
                  <Copy>
                    {spending.data.snapshot.coverage === "complete"
                      ? "Every day this month was checked against a bank statement."
                      : spending.data.snapshot.coverage === "partial"
                        ? "Only part of this month's spending is covered. The total may change as more data becomes available."
                        : "This adds up every charge your banks have sent. No bank statement has been checked against it."}
                  </Copy>
                  {!!spending.data.currency.unsupported.length && (
                    <Copy>Other currencies are excluded from this dollar total.</Copy>
                  )}
                </Section>
                <Section title="Updates">
                  <Copy>
                    {spending.data.source.freshness === "current"
                      ? "Your accounts are up to date."
                      : spending.data.source.freshness === "unknown"
                        ? "nohmi can’t tell when your accounts last updated."
                        : "Some accounts need an update."}
                  </Copy>
                </Section>
              </>
            }
            onPress={() =>
              router.navigate({
                pathname: "/finances/spending",
                params: monthNavigation(spending.request),
              })
            }
          />
        )}
      </ReadState>
      <ReadState query={accounts}>
        {accounts.data && (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
            <View style={{ flex: 1, minWidth: 140 }}>
              <OverviewMetric
                label="Cash"
                value={
                  totals?.cash.amount == null
                    ? "—"
                    : formatMoney(totals.cash.amount, balances?.cash.currency)
                }
                status={totals?.cash.note}
                details={accountDetails("cash")}
                onPress={() => router.navigate("/finances/accounts")}
                compact
              />
            </View>
            <View style={{ flex: 1, minWidth: 140 }}>
              <OverviewMetric
                label="Net worth"
                status={totals?.netWorth.note}
                details={accountDetails("netWorth")}
                value={
                  totals?.netWorth.amount == null
                    ? "—"
                    : formatMoney(totals.netWorth.amount, balances?.netWorth.currency)
                }
                onPress={() =>
                  router.navigate({ pathname: "/finances/plan", params: { view: "Wealth" } })
                }
                compact
              />
            </View>
          </View>
        )}
      </ReadState>
    </>
  );
  const next = (
    <Section title="Coming next">
      <ReadState query={upcoming}>
        {categories.isError && <ReadState query={categories}>{null}</ReadState>}
        <Card rows>
          {upcoming.data?.occurrences
            .filter(
              (item) =>
                item.inCurrentSchedule &&
                (item.matchState === "expected" || item.matchState === "partially_matched"),
            )
            .sort((a, b) => a.localDate.localeCompare(b.localDate))
            .slice(0, 3)
            .map((item) => (
              <FinanceRow
                key={item.key}
                title={item.displayName}
                subtitle={`${formatLocalDate(item.localDate)} · ${upcomingCategory(item, categories.data).label} · expected`}
                value={expectedAmount(item)}
                valueTone={item.remainingExpectedCents == null ? "attention" : undefined}
                icon={upcomingCategory(item, categories.data).icon}
              />
            ))}
          <FinanceRow
            title="See upcoming income and bills"
            subtitle="Next 30 days · expected amounts"
            icon="calendar"
            onPress={() =>
              router.navigate({ pathname: "/finances/plan", params: { view: "Cash flow" } })
            }
          />
        </Card>
      </ReadState>
    </Section>
  );
  const changed = (!activity.data || activity.data.entries.length > 0) && (
    <Section title="What changed">
      <ReadState query={activity}>
        {!!activity.data && (
          <Card rows>
            {activity.data.entries.map((entry) => (
              <FinanceRow
                key={entry.id}
                title={financeLabel(entry.action)}
                subtitle={
                  entry.agentAccount
                    ? `${entry.agentAccount.displayName} · ${entry.explanation}`
                    : entry.explanation
                }
                leading={entry.agentAccount && <AgentPortrait account={entry.agentAccount} />}
                value={financeLabel(entry.status)}
                icon="history"
                onPress={() =>
                  router.navigate({
                    pathname: "/finances/assistant",
                    params: { view: "Activity" },
                  })
                }
              />
            ))}
          </Card>
        )}
      </ReadState>
    </Section>
  );
  return (
    <FinanceScreen title="Overview" tabBar>
      <ConnectionAlert workspace="finances" />
      <FinishFinanceSetup />
      <OverviewDecisions />
      <PaydayCorrection />
      <PaydayRow />
      {metrics}
      <UsualMonthCard view={months.data} />
      {next}
      {changed}
    </FinanceScreen>
  );
}
