import { financeMonthSpendingBasis } from "@personal-os/api-client";
import { router } from "expo-router";
import type { ReactNode } from "react";
import { View } from "react-native";
import { AgentPortrait } from "../../components/agent-portrait";
import { picturePalette } from "../../components/picture-palette";
import { hasPictures, PictureScreen } from "../../components/picture-screen";
import { byDisplayName } from "../../lib/display-order";
import { InboxStack } from "../decisions/inbox-stack";
import { balanceHint, balancesFor, balanceTotal } from "./balances";
import { useFinance, useFinanceRead, useMonthSpending, useUpcoming } from "./data";
import { DroppedAccountQuestion, droppedAccounts } from "./dropped-account";
import { OverviewMetric } from "./overview-metric";
import { FogPicture, fogHeight, RunwayPicture } from "./overview-picture";
import { PaycheckQuestion, PaydayRow, usePayday } from "./payday";
import {
  expectedAmount,
  financeLabel,
  formatLocalDate,
  formatMoney,
  upcomingScope,
} from "./presentation";
import {
  buildRunway,
  incomeBeforePayday,
  overviewWords,
  runwayBills,
  runwayHeight,
  runwayShape,
  runwayWords,
} from "./runway";
import { FinishFinanceSetup } from "./setup";
import { monthNavigation } from "./spending-data";
import {
  Card,
  Copy,
  FinanceRow,
  FinanceScreen,
  financeReads,
  ReadState,
  Section,
  useFinancePageRefresh,
} from "./ui";
import { upcomingCategory, useUpcomingCategories } from "./upcoming-category";

/** The verdict and the bills behind it, as the drawing at the top of Overview. */
function useOverviewPicture(cash: string | null) {
  const { timezone } = useFinance();
  const glance = useFinanceRead(["glance"], (api) => api.getFinanceGlance());
  const payday = usePayday().data;
  const scope = upcomingScope(glance.data?.timeZone ?? timezone ?? "UTC");
  const today = scope.from;
  const left = glance.data?.leftToSpend;
  const until = left?.untilDate ?? today;
  const near = useUpcoming();
  // Upcoming covers 30 days. A payday further out needs the bills up to it.
  const range = { from: today, to: until };
  const beyond = until > scope.to;
  const far = useFinanceRead(
    ["upcoming", range],
    (api) => api.listFinanceRecurringOccurrences(range),
    beyond,
  );
  const upcoming = beyond ? far : near;
  const undated = !!upcoming.data?.unavailableSources.some(
    ({ source }) => source.kind === "obligation",
  );
  const obligations = useUpcomingCategories(undated);
  const income = useFinanceRead(
    ["income-streams"],
    (api) => api.listFinanceIncomeStreams(),
    !!upcoming.data?.unavailableSources.some(({ source }) => source.kind === "income"),
  );
  // A payday that has passed belongs to an old answer; the next read replaces it.
  if (!glance.data || (left && until <= today))
    return {
      glance,
      picture: {
        palette: picturePalette.fog,
        title: glance.isError ? "Can’t check your money right now" : "Checking your money",
        art: <FogPicture known={false} />,
        artHeight: fogHeight,
      },
    };
  const deposit = upcoming.data && incomeBeforePayday(upcoming.data, income.data, { today, until });
  const bills =
    upcoming.data && deposit === false && !(undated && obligations.isPending)
      ? runwayBills(upcoming.data, obligations.data, { today, until })
      : null;
  const { tone, ...words } = overviewWords(glance.data, { today, cash, payday, placed: bills });
  if (tone === "fog" || !left)
    return {
      glance,
      picture: {
        ...words,
        palette: picturePalette.fog,
        art: <FogPicture known={!!cash} />,
        artHeight: fogHeight,
      },
    };
  const currency = glance.data.currencyCode;
  const runway =
    bills && buildRunway({ leftCents: left.amountCents, currency, today, until, bills });
  return {
    glance,
    picture: {
      ...words,
      detail:
        !bills && upcoming.isError
          ? [words.detail, "The bills on the way can’t be shown right now."]
              .filter(Boolean)
              .join(" ")
          : words.detail,
      palette: picturePalette[tone],
      art: runway && <RunwayPicture shape={runwayShape(runway)} tight={tone === "tight"} />,
      // No hill is coming, so the sky closes up.
      artHeight: deposit || income.isError || upcoming.isError ? 60 : runwayHeight,
      artLabel:
        runway && bills ? runwayWords(runway, bills, { today, until, currency }) : undefined,
    },
  };
}

/** Overview on iPhone: the verdict and the hill, then one question at a time, then the rest. */
function OverviewPicturePage({
  cash,
  dropped,
  next,
  totals,
  changed,
}: {
  cash: string | null;
  dropped: ReturnType<typeof droppedAccounts>;
  next: ReactNode;
  totals: ReactNode;
  changed: ReactNode;
}) {
  useFinancePageRefresh("Overview");
  const { glance, picture } = useOverviewPicture(cash);
  const paycheck = usePayday().data?.suggestedPaycheck;
  return (
    <PictureScreen picture={picture} refreshScope={financeReads}>
      {glance.isError && <ReadState query={glance}>{null}</ReadState>}
      <FinishFinanceSetup />
      <PaycheckQuestion />
      {/* The paycheck decides everything above, so the other questions wait for that answer. */}
      {!paycheck &&
        (dropped[0] ? (
          <DroppedAccountQuestion
            key={dropped[0].id}
            account={dropped[0]}
            waiting={dropped.length}
          />
        ) : (
          !!glance.data?.openQuestions && <InboxStack workspaces={["finances"]} />
        ))}
      <PaydayRow />
      {next}
      {totals}
      {changed}
    </PictureScreen>
  );
}

export function FinanceOverviewScreen() {
  const spending = useMonthSpending();
  const upcoming = useUpcoming();
  const categories = useUpcomingCategories(
    !!upcoming.data?.occurrences.some((item) => item.source?.kind === "obligation"),
  );
  const accounts = useFinanceRead(["accounts"], (api) => api.listFinanceAccounts());
  const dropped = droppedAccounts(accounts.data?.accounts);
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
            value={formatMoney(spending.data.snapshot.netCents / 100, "USD")}
            status={
              spending.data.snapshot.coverage !== "complete" ||
              spending.data.currency.unsupported.length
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
                <Section title="Coverage">
                  <Copy>
                    {spending.data.snapshot.coverage === "complete"
                      ? "All spending in this scope is covered."
                      : spending.data.snapshot.coverage === "partial"
                        ? "Only part of this month's spending is covered. The total may change as more data becomes available."
                        : "Coverage hasn’t been confirmed. This total may be incomplete."}
                  </Copy>
                  {!!spending.data.currency.unsupported.length && (
                    <Copy>Other currencies are excluded from this dollar total.</Copy>
                  )}
                </Section>
                <Section title="Updates">
                  <Copy>
                    {spending.data.source.freshness === "current"
                      ? "Sources are up to date."
                      : spending.data.source.freshness === "unknown"
                        ? "Source freshness hasn’t been confirmed."
                        : "Some sources need an update."}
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
    <Section title={hasPictures ? "Next" : "Coming next"}>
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
  const changed = (
    <Section title="What changed">
      <ReadState query={activity}>
        <Card rows={!!activity.data?.entries.length}>
          {activity.data?.entries.length ? (
            activity.data.entries.map((entry) => (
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
            ))
          ) : (
            <Copy secondary>No recorded activity yet.</Copy>
          )}
        </Card>
      </ReadState>
    </Section>
  );
  if (hasPictures) {
    const cash = totals?.cash;
    // "Without Savings" reads on from the amount.
    const without = cash?.note ? `, ${cash.note.replace(/^W/, "w")}` : "";
    return (
      <OverviewPicturePage
        cash={
          cash?.amount == null
            ? null
            : `${formatMoney(cash.amount, balances?.cash.currency)} in cash${without}`
        }
        dropped={dropped}
        next={next}
        totals={metrics}
        changed={changed}
      />
    );
  }
  return (
    <FinanceScreen title="Overview" tabBar>
      <FinishFinanceSetup />
      {dropped[0] && (
        <DroppedAccountQuestion key={dropped[0].id} account={dropped[0]} waiting={dropped.length} />
      )}
      <PaycheckQuestion />
      <PaydayRow />
      {metrics}
      {next}
      {changed}
    </FinanceScreen>
  );
}
