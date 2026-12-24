import type { AccountBalanceMetric } from "@personal-os/domain";
import { router, useLocalSearchParams } from "expo-router";
import { type PropsWithChildren, useEffect, useState } from "react";
import { Action } from "../../components/forms/form-rows";
import { hasPictures, PictureScreen } from "../../components/picture-screen";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { BalanceAttention, balanceHint, balancesFor, balanceTotal } from "./balances";
import { BudgetOverview } from "./budget-overview";
import { BudgetPace } from "./budget-pace";
import { BudgetPlanDestinations } from "./budget-plan";
import { FinanceCashflow } from "./cashflow";

import { useCategoryIcon } from "./category-look";
import { useFinance, useFinanceRead, useUpcoming } from "./data";
import { FinanceGoals } from "./goals";
import { netWorthPicture } from "./net-worth";
import { cashflowPicture, planPicture } from "./plan-summary";
import { financeLabel, formatMoney } from "./presentation";
import { spendingMonth } from "./spending-math";
import {
  Card,
  Copy,
  FinanceRow,
  FinanceScreen,
  financeReads,
  Metric,
  ReadState,
  Section,
  Segments,
  useFinancePageRefresh,
} from "./ui";

function Budget() {
  const categoryIcon = useCategoryIcon();
  const query = useFinanceRead(["budget"], (api) => api.getFinanceBudget());
  const budget = query.data?.data;
  const allocations = budget && (
    <Card>
      <Copy>{budget.rationale}</Copy>
      {budget.allocations.map((item) => (
        <FinanceRow
          key={item.key}
          title={item.description ?? item.key}
          subtitle={financeLabel(item.kind)}
          value={formatMoney(item.amount, "USD")}
          icon={
            item.kind === "spending"
              ? categoryIcon(`${item.legacyCategory ?? item.key} ${item.description ?? ""}`)
              : item.kind === "goal"
                ? "target"
                : "wallet"
          }
        />
      ))}
    </Card>
  );
  return (
    <>
      {hasPictures && <FinanceGoals />}
      <BudgetOverview />
      <BudgetPace />
      <BudgetPlanDestinations />
      <ReadState query={query}>
        {budget ? (
          <>
            {hasPictures ? (
              <Section
                title="What it’s for"
                action={
                  <SettingsAccentProvider workspace="finances">
                    <Action
                      label="Edit plan"
                      onPress={() =>
                        router.push({
                          pathname: "/finance-budget-plan",
                          params: { view: "edit" },
                        })
                      }
                    />
                  </SettingsAccentProvider>
                }
              >
                {allocations}
              </Section>
            ) : (
              allocations
            )}
            <Section title="Resources">
              <Card>
                {budget.resources.map((item) => (
                  <FinanceRow
                    key={item.key}
                    title={item.description ?? item.key}
                    subtitle={financeLabel(item.kind)}
                    value={formatMoney(item.amount, "USD")}
                    icon="wallet"
                  />
                ))}
              </Card>
            </Section>
            {budget.assumptions.length > 0 && (
              <Section title="Assumptions">
                <Card>
                  {budget.assumptions.map((item, index) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: immutable text occurrences have no identity or local state; duplicate assumptions must stay visible.
                    <Copy key={`${index}:${item}`}>{item}</Copy>
                  ))}
                </Card>
              </Section>
            )}
          </>
        ) : null}
      </ReadState>
    </>
  );
}
const wealthIcons = {
  cash: "wallet",
  investments: "plant",
  debt: "receipt",
  otherAssets: "home",
} as const;

function Wealth() {
  const query = useFinanceRead(["accounts"], (api) => api.listFinanceAccounts());
  const balances = query.data ? balancesFor(query.data) : null;
  const total = (metric: AccountBalanceMetric) => balanceTotal(metric, query.data?.accounts ?? []);
  const netWorth = balances ? total(balances.netWorth) : null;
  return (
    <>
      <ReadState query={query}>
        {query.data && (
          <>
            {!hasPictures && (
              <Metric
                label="Net worth"
                value={formatMoney(netWorth?.amount, balances?.netWorth.currency)}
                hint={
                  balances
                    ? balances.netWorth.partial
                      ? netWorth?.note
                      : balanceHint(balances.netWorth)
                    : undefined
                }
              />
            )}
            <BalanceAttention data={query.data} />
            <Card>
              {(["cash", "investments", "debt", "otherAssets"] as const).map((key) => (
                <FinanceRow
                  key={key}
                  title={
                    key === "otherAssets" ? "Other assets" : key[0].toUpperCase() + key.slice(1)
                  }
                  value={formatMoney(
                    balances ? total(balances[key]).amount : null,
                    balances?.[key].currency,
                  )}
                  subtitle={
                    balances?.[key].partial
                      ? total(balances[key]).note
                      : balances?.[key].issues.length
                        ? balanceHint(balances[key])
                        : undefined
                  }
                  valueTone={balances?.[key].issues.length ? "attention" : undefined}
                  icon={wealthIcons[key]}
                />
              ))}
            </Card>
          </>
        )}
      </ReadState>
      <FinanceGoals />
    </>
  );
}
type PlanMode = "Budget" | "Cash flow" | "Wealth";

/** Cash flow reads what is coming up only while its tab is open. */
function CashflowPicturePage({ children }: PropsWithChildren) {
  useFinancePageRefresh("Plan");
  const upcoming = useUpcoming();
  return (
    <PictureScreen
      refreshScope={financeReads}
      picture={cashflowPicture({
        occurrences: upcoming.data?.occurrences,
        failed: upcoming.isError,
      })}
    >
      {children}
    </PictureScreen>
  );
}

/** The money as a stream that parts, or as layers of what is owned when the page is on Wealth. */
function PlanPicturePage({ mode, children }: PropsWithChildren<{ mode: PlanMode }>) {
  useFinancePageRefresh("Plan");
  const { timezone } = useFinance();
  const wealth = mode === "Wealth";
  const plan = useFinanceRead(["budget"], (api) => api.getFinanceBudget(), !wealth);
  const payday = useFinanceRead(["payday"], (api) => api.getFinancePayday(), !wealth);
  const accounts = useFinanceRead(["accounts"], (api) => api.listFinanceAccounts(), wealth);
  return (
    <PictureScreen
      refreshScope={financeReads}
      picture={
        wealth
          ? netWorthPicture(accounts.data, accounts.isError)
          : planPicture({
              plan: plan.data && (plan.data.data ?? null),
              month: timezone ? spendingMonth(timezone) : undefined,
              nextPayday: payday.data?.nextPayday,
              failed: plan.isError,
            })
      }
    >
      {children}
    </PictureScreen>
  );
}

export function FinancePlanScreen() {
  const [mode, setMode] = useState<PlanMode>("Budget");
  const { view } = useLocalSearchParams<{ view?: string }>();
  useEffect(() => {
    setMode(view === "Cash flow" || view === "Wealth" ? view : "Budget");
  }, [view]);
  const page = (
    <>
      <Segments
        value={mode}
        options={["Budget", "Cash flow", "Wealth"]}
        onChange={(next) => {
          setMode(next);
          router.setParams({ view: next });
        }}
      />
      {mode === "Budget" ? <Budget /> : mode === "Cash flow" ? <FinanceCashflow /> : <Wealth />}
    </>
  );
  return hasPictures ? (
    mode === "Cash flow" ? (
      <CashflowPicturePage>{page}</CashflowPicturePage>
    ) : (
      <PlanPicturePage mode={mode}>{page}</PlanPicturePage>
    )
  ) : (
    <FinanceScreen title="Plan" tabBar>
      {page}
    </FinanceScreen>
  );
}
