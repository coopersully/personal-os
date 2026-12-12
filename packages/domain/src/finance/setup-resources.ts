import type { FinanceBudgetResource } from "./budget.js";
import { type FinanceSetupDraft, financeSetupMonthlyCents } from "./setup-draft.js";

/** One resource per current deposit component. Identical job names never
 * collapse distinct accounts. Multiple sources require an explicit horizon. */
export function setupPaySources(draft: FinanceSetupDraft) {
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
  const sources = setupPaySources(draft);
  if (
    !draft.reviewRevision ||
    draft.unavailableReason ||
    draft.currencyCode !== "USD" ||
    !sources.length ||
    sources.length > 100
  )
    return null;
  const chosen = sources.length === 1 ? sources[0]?.id : selectedId;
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
