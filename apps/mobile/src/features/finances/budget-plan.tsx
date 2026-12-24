import { router, useLocalSearchParams } from "expo-router";
import { hasPictures } from "../../components/picture-screen";
import { leaveTo } from "../../navigation/leave-to";
import { BudgetBucketEditor, BudgetBuckets } from "./budget-buckets";
import { BudgetPlanEditor } from "./budget-plan-editor";
import { BudgetScope } from "./budget-qualification";
import { budgetMonth } from "./budget-write";
import { MoneyCreateWaiting } from "./create-page";
import { useFinance, useFinanceRead } from "./data";
import { PushedPage } from "./pushed-page";
import { SheetPage } from "./sheet";
import { spendingMonth } from "./spending-math";
import { Card, Copy, FinanceRow, FinanceScreen, ReadState, Section } from "./ui";

const route = "/finance-budget-plan" as const;

/** The Budget tab's way into revising the plan, its buckets and the month's scope. */
export function BudgetPlanDestinations() {
  const { timezone } = useFinance();
  const query = useFinanceRead(["budget"], (api) => api.getFinanceBudget());
  const plan = query.data?.data;
  const month = timezone ? spendingMonth(timezone) : plan?.effectiveFrom;
  return (
    <Section title="Manage plan">
      <ReadState query={query}>
        <Card rows>
          {plan?.status === "proposed" && (
            <FinanceRow
              title="Review proposal"
              subtitle={`Version ${plan.version} · not approved`}
              icon="check"
              onPress={() =>
                router.push({
                  pathname: "/finance-chat-reference",
                  params: { kind: "budget_plan", id: plan.planId, versionId: plan.id },
                })
              }
            />
          )}
          <FinanceRow
            title={plan ? "Revise plan" : "Create plan"}
            subtitle="Saved as a proposal for your approval"
            icon="edit"
            onPress={() => router.push({ pathname: route, params: { view: "edit" } })}
          />
          {month && (
            <>
              <FinanceRow
                title="Budget buckets"
                subtitle="Group categories for planning"
                icon="categoryLayers"
                onPress={() => router.push({ pathname: route, params: { view: "buckets", month } })}
              />
              <FinanceRow
                title="Confirm budget scope"
                subtitle="Accounts and currency this month is measured against"
                icon="calendar"
                onPress={() => router.push({ pathname: route, params: { view: "scope", month } })}
              />
            </>
          )}
        </Card>
      </ReadState>
    </Section>
  );
}

const missingTimezone = {
  configurationMissing: true,
  isPending: false,
  isError: false,
  data: undefined,
  refetch: async () => ({ isError: false }),
};

/** One route for the budget plan's pages; `view` names the page. */
export function FinanceBudgetPlanScreen() {
  const params = useLocalSearchParams<{
    view?: string;
    id?: string;
    month?: string;
    band?: string;
    planId?: string;
    versionId?: string;
  }>();
  const { owner, timezone } = useFinance();
  const month = budgetMonth(params.month) ?? (timezone ? spendingMonth(timezone) : undefined);
  if (params.view === "edit")
    return (
      <BudgetPlanEditor
        key={`${owner}:${params.planId ?? ""}:${params.versionId ?? ""}`}
        band={params.band}
        planId={params.planId}
        versionId={params.versionId}
      />
    );
  if (params.view === "buckets" && month) return <BudgetBuckets month={month} />;
  if (params.view === "bucket" && month)
    return (
      <BudgetBucketEditor key={`${owner}:${params.id ?? "new"}`} id={params.id} month={month} />
    );
  // Their bar is hidden on iPhone, so each needs a way out even before there is a month to show.
  if (hasPictures && params.view === "buckets")
    return (
      <PushedPage title="Budget buckets" parent="/finances/spending">
        <SheetPage>
          <ReadState query={missingTimezone}>{null}</ReadState>
        </SheetPage>
      </PushedPage>
    );
  if (hasPictures && params.view === "bucket" && !params.id)
    return (
      <MoneyCreateWaiting title="New bucket" onClose={() => leaveTo("/finances/spending")}>
        <ReadState query={missingTimezone}>{null}</ReadState>
      </MoneyCreateWaiting>
    );
  if (params.view === "scope" && month) return <BudgetScope key={owner} month={month} />;
  return (
    <FinanceScreen title="Budget">
      <Copy>This page is unavailable.</Copy>
    </FinanceScreen>
  );
}
