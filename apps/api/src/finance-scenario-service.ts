import { createHash } from "node:crypto";
import {
  type FinanceScenarioInput,
  type FinanceScenarioProjection,
  type FinanceScenarioResult,
  financeScenarioInputSchema,
  financeScenarioResultSchema,
  toCents,
} from "@personal-os/domain";

type ScenarioPlan = FinanceScenarioInput["baseline"];

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .toSorted()
      .map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function normalizePlan(plan: ScenarioPlan): ScenarioPlan {
  return {
    ...plan,
    assumptions: [...plan.assumptions].toSorted(),
    budgetAllocations: [...plan.budgetAllocations].toSorted((left, right) =>
      left.categoryId.localeCompare(right.categoryId),
    ),
  };
}

function normalizeScenarioInput(input: FinanceScenarioInput): FinanceScenarioInput {
  const parsed = financeScenarioInputSchema.parse(input);
  return {
    ...parsed,
    alternatives: parsed.alternatives
      .map(normalizePlan)
      .toSorted(
        (left, right) =>
          left.label.localeCompare(right.label) ||
          stableJson(left).localeCompare(stableJson(right)),
      ),
    baseline: normalizePlan(parsed.baseline),
  };
}

function projectScenario(plan: ScenarioPlan, horizonMonths: number): FinanceScenarioProjection {
  // Input bounds (100 lines, <= $100M each, <= 120 months) keep every
  // intermediate below 2^53 cents, including a negative starting balance.
  const recurring =
    toCents(plan.monthlyHousingCost) +
    plan.budgetAllocations.reduce((sum, allocation) => sum + toCents(allocation.limit), 0);
  const income = toCents(plan.monthlyIncome);
  const contribution = toCents(plan.monthlyReserveContribution);
  const scheduled = toCents(plan.monthlyDebtPayment);
  const principal = plan.debtBalance === undefined ? null : toCents(plan.debtBalance);
  const starting = toCents(plan.startingCash);
  const firstOutflow = recurring + Math.min(scheduled, principal ?? scheduled);
  let cash = starting;
  let lowest = cash;
  let balance = principal;
  for (let month = 0; month < horizonMonths; month++) {
    const payment = Math.min(scheduled, balance ?? scheduled);
    if (balance !== null) balance -= payment;
    cash += income - recurring - contribution - payment;
    lowest = Math.min(lowest, cash);
  }
  return {
    debtPayoffMonths: principal && scheduled > 0 ? Math.ceil(principal / scheduled) : null,
    goalDateEffects:
      plan.goalTarget !== undefined && plan.goalCurrent !== undefined && contribution > 0
        ? [
            `Goal reaches its target in ${Math.ceil(Math.max(0, toCents(plan.goalTarget) - toCents(plan.goalCurrent)) / contribution)} months.`,
          ]
        : [],
    label: plan.label,
    monthlyCashFlow: (income - firstOutflow - contribution) / 100,
    projectedLowestBalance: lowest / 100,
    runwayMonthlyOutflow: firstOutflow / 100,
    reserveRunwayMonths: firstOutflow > 0 ? Math.max(0, starting / firstOutflow) : null,
  };
}

function scenarioFingerprint(input: FinanceScenarioInput) {
  return `sha256:${createHash("sha256")
    .update(stableJson({ model: "capped-debt-v2", input }))
    .digest("hex")}`;
}

/**
 * Produce a deterministic planning preview. It intentionally holds income,
 * expenses, and returns fixed so a fingerprint always represents the same
 * projection rather than a simulated market outcome.
 */
export function compareFinanceScenarios(input: FinanceScenarioInput): FinanceScenarioResult {
  const normalized = normalizeScenarioInput(input);
  const baseline = projectScenario(normalized.baseline, normalized.horizonMonths);
  const alternatives = normalized.alternatives.map((plan) => {
    const projection = projectScenario(plan, normalized.horizonMonths);
    const reserveDifference =
      (toCents(plan.monthlyReserveContribution) -
        toCents(normalized.baseline.monthlyReserveContribution)) /
      100;
    return {
      ...projection,
      goalDateEffects: [
        ...projection.goalDateEffects,
        ...(reserveDifference === 0
          ? []
          : [
              `Reserve contribution is ${Math.abs(reserveDifference)}/month ${reserveDifference > 0 ? "higher" : "lower"} than ${normalized.baseline.label}.`,
            ]),
      ],
    };
  });
  const allPlans = [baseline, ...alternatives];
  return financeScenarioResultSchema.parse({
    alternatives,
    asOf: normalized.asOf,
    assumptions: [
      ...new Set([
        ...normalized.baseline.assumptions,
        ...normalized.alternatives.flatMap((plan) => plan.assumptions),
      ]),
    ],
    baseline,
    fingerprint: scenarioFingerprint(normalized),
    goalConflicts: allPlans
      .filter((plan) => plan.monthlyCashFlow < 0)
      .map((plan) => `${plan.label} spends more than its stated income in the first month.`),
    missingInputs: [normalized.baseline, ...normalized.alternatives].flatMap((plan, index) => {
      const prefix = index === 0 ? "" : `${plan.label}: `;
      if (plan.monthlyDebtPayment > 0 && plan.debtBalance === undefined)
        return [`${prefix}Debt balance is needed to estimate payoff timing.`];
      if (plan.debtBalance !== undefined && plan.debtBalance > 0 && plan.monthlyDebtPayment === 0)
        return [`${prefix}Monthly debt payment is needed to estimate payoff timing.`];
      return [];
    }),
    sensitivityWarnings: [
      "Income and recurring expenses stay fixed. Interest, returns and irregular costs are excluded.",
      "Debt payments stop at payoff. Without a balance, payments continue throughout the projection. Freed cash stays in the account.",
      "Runway divides starting cash by first-month housing, debt payments and every budget allocation. It excludes reserve transfers.",
      ...(allPlans.some((plan) => plan.monthlyCashFlow < 0)
        ? ["A negative first-month cash flow reduces the starting balance."]
        : []),
    ],
  });
}
