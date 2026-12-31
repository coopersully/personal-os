import type { AccountBalanceMetric } from "@personal-os/domain";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Action } from "../../components/forms/form-rows";
import { useWorkspaceHeader } from "../../components/header-page";
import { hasPictures, PictureScreen } from "../../components/picture-screen";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { BalanceAttention, balanceHint, balancesFor, balanceTotal } from "./balances";
import { BudgetOverview } from "./budget-overview";
import { BudgetPace } from "./budget-pace";
import { BudgetPlanDestinations } from "./budget-plan";
import { FinanceCashflow } from "./cashflow";

import { useCategoryIcon } from "./category-look";
import { planLineName } from "./category-presentation";
import { useFinance, useFinanceRead, useUpcoming } from "./data";
import { FinanceGoals, GoalsSheet } from "./goals";
import { netWorthPicture } from "./net-worth";
import { PaydayPhone } from "./payday-phone";
import { cashflowPicture, planPicture } from "./plan-summary";
import { financeLabel, formatMoney } from "./presentation";
import { IconTile, moneyTone, SheetPage, SheetRow, SheetRows } from "./sheet";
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
  // The name decides the icon; "10% of take-home pay" is not about a home.
  const lineIcon = (item: {
    key: string;
    legacyCategory?: string | null;
    description?: string;
  }) => {
    const named = categoryIcon(item.legacyCategory ?? item.key.replace(/[-_]+/g, " "));
    return named === "categoryTags" ? categoryIcon(item.description ?? "") : named;
  };
  const allocations = budget && (
    <Card>
      <Copy>{budget.rationale}</Copy>
      {budget.allocations.map((item) => (
        <FinanceRow
          key={item.key}
          title={planLineName(item.key)}
          subtitle={item.description ?? financeLabel(item.kind)}
          value={formatMoney(item.amount, "USD")}
          icon={
            item.kind === "spending" ? lineIcon(item) : item.kind === "goal" ? "target" : "wallet"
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
            <Section title="Where it comes from">
              <Card>
                {budget.resources.map((item) => (
                  <FinanceRow
                    key={item.key}
                    title={planLineName(item.key)}
                    subtitle={item.description ?? financeLabel(item.kind)}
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

type PlanProps = { view: PlanView; onBack: () => void };
type PlanView = "Details" | "Cash flow" | "Wealth";
const planTitles: Record<PlanView, string> = {
  Details: "Plan details",
  "Cash flow": "Coming up",
  Wealth: "What you own and owe",
};

/** The rest of the plan on iPhone, each under its own name with a way back to the plan. */
function PlanDetailPage({ view, onBack }: PlanProps) {
  useFinancePageRefresh("Plan");
  const upcoming = useUpcoming();
  const accounts = useFinanceRead(
    ["accounts"],
    (api) => api.listFinanceAccounts(),
    view === "Wealth",
  );
  useWorkspaceHeader({
    detail: { title: planTitles[view], onBack },
    menu: [{ id: "plan", label: "Your plan", icon: "target", onPress: onBack }],
  });
  if (view === "Details")
    return (
      <SheetPage>
        <Budget />
      </SheetPage>
    );
  return (
    <PictureScreen
      refreshScope={financeReads}
      picture={
        view === "Wealth"
          ? netWorthPicture(accounts.data, accounts.isError)
          : cashflowPicture({ occurrences: upcoming.data?.occurrences, failed: upcoming.isError })
      }
    >
      {view === "Wealth" ? <Wealth /> : <FinanceCashflow />}
    </PictureScreen>
  );
}

/** Plan on iPhone: the money parting into what it is for, then the goals it feeds. */
function PlanPicturePage() {
  useFinancePageRefresh("Plan");
  const { timezone } = useFinance();
  const plan = useFinanceRead(["budget"], (api) => api.getFinanceBudget());
  const payday = useFinanceRead(["payday"], (api) => api.getFinancePayday());
  const open = (view: PlanView | "Payday") => () => router.setParams({ view });
  const edit = () => router.push({ pathname: "/finance-budget-plan", params: { view: "edit" } });
  useWorkspaceHeader({
    menu: [
      {
        id: "details",
        label: "Plan details",
        short: "Details",
        icon: "views",
        onPress: open("Details"),
      },
      { id: "payday", label: "Payday", short: "Payday", icon: "today", onPress: open("Payday") },
      {
        id: "coming",
        label: "Coming up",
        short: "Coming up",
        icon: "calendar",
        onPress: open("Cash flow"),
      },
      { id: "wealth", label: "What you own and owe", icon: "finances", onPress: open("Wealth") },
      {
        id: "goal",
        label: "New goal",
        icon: "add",
        onPress: () => router.push("/finance-goal-edit"),
      },
    ],
  });
  const current = plan.data && (plan.data.data ?? null);
  return (
    <PictureScreen
      refreshScope={financeReads}
      picture={planPicture({
        plan: current,
        month: timezone ? spendingMonth(timezone) : undefined,
        // A paycheck that is due has no day to promise.
        nextPayday:
          payday.data?.nextPayday && payday.data.nextPayday > payday.data.asOf
            ? payday.data.nextPayday
            : null,
        failed: plan.isError,
        onBand: (band) =>
          router.push({ pathname: "/finance-budget-plan", params: { view: "edit", band } }),
      })}
    >
      {plan.isError && <ReadState query={plan}>{null}</ReadState>}
      {current?.status === "proposed" && (
        <SheetRows>
          <SheetRow
            title="Review this plan"
            detail="It starts once you approve it"
            leading={<IconTile icon="save" tone={moneyTone.green} />}
            onPress={() =>
              router.push({
                pathname: "/finance-chat-reference",
                params: { kind: "budget_plan", id: current.planId, versionId: current.id },
              })
            }
          />
        </SheetRows>
      )}
      <GoalsSheet
        action={{ label: current === null ? "Make a plan" : "Edit plan", onPress: edit }}
      />
    </PictureScreen>
  );
}

function PlanPhone() {
  const { view } = useLocalSearchParams<{ view?: string }>();
  const back = () => router.setParams({ view: "" });
  if (view === "Payday") return <PlanPayday onBack={back} />;
  if (view === "Details" || view === "Cash flow" || view === "Wealth")
    return <PlanDetailPage view={view} onBack={back} />;
  return <PlanPicturePage />;
}

/** Payday takes Plan's place under the same header until the person leaves it. */
function PlanPayday({ onBack }: { onBack: () => void }) {
  useWorkspaceHeader({
    menu: [{ id: "plan", label: "Your plan", icon: "target", onPress: onBack }],
  });
  return <PaydayPhone tabBar />;
}

type PlanMode = "Budget" | "Cash flow" | "Wealth";
export const FinancePlanScreen = () => (hasPictures ? <PlanPhone /> : <PlanTabs />);

function PlanTabs() {
  const [mode, setMode] = useState<PlanMode>("Budget");
  const { view } = useLocalSearchParams<{ view?: string }>();
  useEffect(() => {
    setMode(view === "Cash flow" || view === "Wealth" ? view : "Budget");
  }, [view]);
  return (
    <FinanceScreen title="Plan" tabBar>
      <Segments
        value={mode}
        options={["Budget", "Cash flow", "Wealth"]}
        onChange={(next) => {
          setMode(next);
          router.setParams({ view: next });
        }}
      />
      {mode === "Budget" ? <Budget /> : mode === "Cash flow" ? <FinanceCashflow /> : <Wealth />}
    </FinanceScreen>
  );
}
