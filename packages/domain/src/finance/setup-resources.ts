import type { FinanceBudgetResource, FinanceGoal, SetupGoalReview } from "./budget.js";
import { type FinanceSetupDraft, financeSetupMonthlyCents } from "./setup-draft.js";

/** Keep every confirmed component for monthly income, even when part of
 * the deposit goes straight into a reserve account. */
function budgetIncomeSources(draft: FinanceSetupDraft) {
  return draft.pay
    .filter(
      (row) =>
        row.reviewed &&
        row.status === "active" &&
        row.steady &&
        row.nextDate &&
        row.nextDate > draft.asOf,
    )
    .sort((a, b) => a.id.localeCompare(b.id));
}

/** Only an eligible deposit can end the spending forecast. Older cached
 * drafts without a funding list still require server revalidation. */
export function setupPaySources(draft: FinanceSetupDraft) {
  const funding = draft.fundingAccounts && new Set(draft.fundingAccounts.map((row) => row.id));
  return budgetIncomeSources(draft).filter(
    (row) => !funding || (row.accountId && funding.has(row.accountId)),
  );
}

export function selectedBudgetPayday(resources: readonly FinanceBudgetResource[]) {
  const income = resources.filter((row) => row.kind === "income");
  const ids = new Set(income.map((row) => row.sourceId));
  if (!income.length || ids.size !== income.length || ids.has(undefined)) return null;
  const chosen = income.filter((row) => row.payday);
  return (
    (income.length === 1 ? income[0] : chosen.length === 1 ? chosen[0] : null)?.sourceId ?? null
  );
}

export function setupBudgetResources(
  draft: FinanceSetupDraft,
  selectedId?: string | null,
): FinanceBudgetResource[] | null {
  const sources = budgetIncomeSources(draft);
  const choices = setupPaySources(draft);
  if (
    !draft.reviewRevision ||
    draft.unavailableReason ||
    draft.currencyCode !== "USD" ||
    !sources.length ||
    sources.length > 100
  )
    return null;
  const chosen = choices.length === 1 ? choices[0]?.id : selectedId;
  if (!choices.some((row) => row.id === chosen) || (selectedId && selectedId !== chosen))
    return null;
  const resources: FinanceBudgetResource[] = [];
  let total = 0;
  for (const source of sources) {
    const amount = financeSetupMonthlyCents(source.amountCents, source.cadence);
    if (amount === null || amount <= 0 || source.currencyCode !== "USD" || !source.accountId)
      return null;
    total += amount;
    resources.push({
      key: `Pay ${source.id}`,
      kind: "income",
      description: source.name.slice(0, 500),
      sourceId: source.id,
      amount: amount / 100,
      payday: chosen === source.id,
      setupRevision: draft.reviewRevision,
    });
  }
  return selectedBudgetPayday(resources) && total === draft.plan.incomeMonthlyCents
    ? resources
    : null;
}

/** The setup currency is USD. The planning month can be later than the evidence cutoff. */
export function setupGoalProgress(
  goal: FinanceGoal,
  asOf: string,
): NonNullable<FinanceGoal["progress"]> {
  const progress = goal.progress;
  if (!progress) return { state: "unknown", reason: "missing_evidence" };
  if (progress.state === "unknown") return progress;
  if (progress.version !== goal.version) return { state: "unknown", reason: "source_changed" };
  if (progress.currencyCode !== "USD") return { state: "unknown", reason: "currency_mismatch" };
  if (progress.asOf > asOf) return { state: "unknown", reason: "future_as_of" };
  return progress;
}

export function setupGoalReview(
  goals: readonly FinanceGoal[] | null,
  asOf: string,
): SetupGoalReview {
  if (!goals) return { mode: "without_goals" };
  const active = goals
    .filter((goal) => goal.status === "active")
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const rows = active.map((goal) => ({
    id: goal.id,
    version: goal.version,
    progress: setupGoalProgress(goal, asOf),
  }));
  return {
    mode: active.some((goal, index) => goal.deadline && rows[index]?.progress.state === "unknown")
      ? "without_unverified"
      : "reviewed",
    goals: rows,
  };
}
