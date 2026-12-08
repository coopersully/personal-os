import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { BudgetOverview } from "./budget-overview";
import { BudgetPace } from "./budget-pace";
import { BudgetPlanDestinations } from "./budget-plan";
import { FinanceCashflow } from "./cashflow";
import { FinanceGoals } from "./goals";
import { FinanceScreen, Segments } from "./ui";

function Budget() {
  return (
    <>
      <BudgetOverview />
      <FinanceGoals />
      <BudgetPace />
      <BudgetPlanDestinations />
    </>
  );
}
export function FinancePlanScreen() {
  const [mode, setMode] = useState<"Budget" | "Cash flow">("Budget");
  const { view } = useLocalSearchParams<{ view?: string }>();
  useEffect(() => {
    if (view === "Budget" || view === "Cash flow") setMode(view);
    // Net worth moved to Accounts; older links to the Wealth view follow it there.
    if (view === "Wealth") {
      router.setParams({ view: undefined });
      router.navigate("/finances/accounts");
    }
  }, [view]);
  return (
    <FinanceScreen title="Plan" tabBar>
      <Segments
        value={mode}
        options={["Budget", "Cash flow"]}
        onChange={(next) => {
          setMode(next);
          router.setParams({ view: next });
        }}
      />
      {mode === "Budget" ? <Budget /> : <FinanceCashflow />}
    </FinanceScreen>
  );
}
