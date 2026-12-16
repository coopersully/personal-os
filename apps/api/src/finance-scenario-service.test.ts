import { describe, expect, it } from "vitest";
import { compareFinanceScenarios } from "./finance-scenario-service.js";

describe("Finance scenarios", () => {
  it("compares deterministic cash, reserve, debt, and goal effects", () => {
    const result = compareFinanceScenarios({
      alternatives: [
        {
          assumptions: ["Housing change begins this month."],
          budgetAllocations: [{ categoryId: "11111111-1111-4111-8111-111111111111", limit: 1_400 }],
          label: "Lower housing",
          monthlyDebtPayment: 300,
          monthlyHousingCost: 1_200,
          monthlyIncome: 5_000,
          monthlyReserveContribution: 500,
          startingCash: 2_000,
        },
      ],
      asOf: "2026-08-15",
      baseline: {
        assumptions: ["Income remains stable."],
        budgetAllocations: [{ categoryId: "11111111-1111-4111-8111-111111111111", limit: 1_800 }],
        label: "Current plan",
        monthlyDebtPayment: 200,
        monthlyHousingCost: 1_800,
        monthlyIncome: 5_000,
        monthlyReserveContribution: 200,
        startingCash: 2_000,
      },
      horizonMonths: 3,
    });

    expect(result.baseline).toMatchObject({
      debtPayoffMonths: null,
      label: "Current plan",
      monthlyCashFlow: 1_000,
      projectedLowestBalance: 2_000,
      runwayMonthlyOutflow: 3800,
    });
    expect(result.alternatives[0]).toMatchObject({
      label: "Lower housing",
      monthlyCashFlow: 1_600,
      projectedLowestBalance: 2_000,
    });
    expect(result.alternatives[0]?.reserveRunwayMonths).toBeCloseTo(2000 / 2900, 2);
    expect(result.alternatives[0]?.goalDateEffects).toContain(
      "Reserve contribution is 300/month higher than Current plan.",
    );
    expect(result.assumptions).toEqual([
      "Income remains stable.",
      "Housing change begins this month.",
    ]);
    expect(result.missingInputs).toContain("Debt balance is needed to estimate payoff timing.");
    expect(result.sensitivityWarnings).toContain(
      "Runway divides starting cash by first-month housing, debt payments and every budget allocation. It excludes reserve transfers.",
    );
  });

  it("caps a fractional final installment and stops payments without reallocating freed cash", () => {
    const baseline = {
      label: "Debt",
      assumptions: [],
      budgetAllocations: [],
      debtBalance: 100,
      monthlyDebtPayment: 100,
      monthlyHousingCost: 0,
      monthlyIncome: 0,
      monthlyReserveContribution: 0,
      startingCash: 1000,
    };
    const project = (debtBalance: number) =>
      compareFinanceScenarios({
        asOf: "2026-12-11",
        horizonMonths: 6,
        baseline: { ...baseline, debtBalance },
        alternatives: [],
      }).baseline;
    expect(project(100)).toMatchObject({
      projectedLowestBalance: 900,
      debtPayoffMonths: 1,
      monthlyCashFlow: -100,
    });
    expect(project(200.05)).toMatchObject({ projectedLowestBalance: 799.95, debtPayoffMonths: 3 });
    expect(project(0.03)).toMatchObject({ projectedLowestBalance: 999.97, monthlyCashFlow: -0.03 });
    expect(project(0)).toMatchObject({
      projectedLowestBalance: 1000,
      monthlyCashFlow: 0,
      reserveRunwayMonths: null,
    });
    expect(() => project(0.003)).toThrow();
  });

  it("uses a stable fingerprint regardless of alternative input order", () => {
    const baseline = {
      assumptions: [],
      budgetAllocations: [],
      label: "Baseline",
      monthlyDebtPayment: 0,
      monthlyHousingCost: 1_000,
      monthlyIncome: 3_000,
      monthlyReserveContribution: 500,
      startingCash: 1_000,
    };
    const alternative = { ...baseline, label: "Alternative", monthlyHousingCost: 900 };
    const input = { alternatives: [alternative], asOf: "2026-08-15", baseline, horizonMonths: 12 };

    expect(compareFinanceScenarios(input).fingerprint).toBe(
      compareFinanceScenarios(input).fingerprint,
    );
  });

  it("only reports debt inputs when debt exists and projects supplied debt and goals", () => {
    const plan = {
      assumptions: [],
      budgetAllocations: [],
      debtBalance: 1_000,
      goalCurrent: 100,
      goalTarget: 400,
      label: "Plan",
      monthlyDebtPayment: 250,
      monthlyHousingCost: 500,
      monthlyIncome: 2_000,
      monthlyReserveContribution: 100,
      startingCash: -20,
    };
    const result = compareFinanceScenarios({
      alternatives: [],
      asOf: "2026-08-15",
      baseline: plan,
      horizonMonths: 3,
    });
    expect(result.baseline.debtPayoffMonths).toBe(4);
    expect(result.baseline.goalDateEffects).toContain("Goal reaches its target in 3 months.");
    expect(result.baseline.reserveRunwayMonths).toBe(0);
    expect(result.missingInputs).toEqual([]);
  });

  it("represents a zero debt balance as already paid without an invalid zero-month payoff", () => {
    const result = compareFinanceScenarios({
      alternatives: [],
      asOf: "2026-08-15",
      baseline: {
        assumptions: [],
        budgetAllocations: [],
        debtBalance: 0,
        label: "Paid debt",
        monthlyDebtPayment: 250,
        monthlyHousingCost: 500,
        monthlyIncome: 2_000,
        monthlyReserveContribution: 100,
        startingCash: 500,
      },
      horizonMonths: 3,
    });

    expect(result.baseline.debtPayoffMonths).toBeNull();
    expect(result.missingInputs).toEqual([]);
  });

  it("keeps every alternative's own goal projection while adding the relative reserve effect", () => {
    const result = compareFinanceScenarios({
      alternatives: [
        {
          assumptions: [],
          budgetAllocations: [],
          goalCurrent: 100,
          goalTarget: 500,
          label: "Accelerate goal",
          monthlyDebtPayment: 0,
          monthlyHousingCost: 500,
          monthlyIncome: 2_000,
          monthlyReserveContribution: 200,
          startingCash: 500,
        },
      ],
      asOf: "2026-08-15",
      baseline: {
        assumptions: [],
        budgetAllocations: [],
        label: "Baseline",
        monthlyDebtPayment: 0,
        monthlyHousingCost: 500,
        monthlyIncome: 2_000,
        monthlyReserveContribution: 100,
        startingCash: 500,
      },
      horizonMonths: 3,
    });

    expect(result.alternatives[0]?.goalDateEffects).toEqual([
      "Goal reaches its target in 2 months.",
      "Reserve contribution is 100/month higher than Baseline.",
    ]);
  });

  it("reports missing debt balances for alternatives as well as the baseline", () => {
    const result = compareFinanceScenarios({
      alternatives: [
        {
          assumptions: [],
          budgetAllocations: [],
          label: "Alternative debt",
          monthlyDebtPayment: 200,
          monthlyHousingCost: 500,
          monthlyIncome: 2_000,
          monthlyReserveContribution: 0,
          startingCash: 500,
        },
      ],
      asOf: "2026-08-15",
      baseline: {
        assumptions: [],
        budgetAllocations: [],
        label: "Baseline debt",
        monthlyDebtPayment: 100,
        monthlyHousingCost: 500,
        monthlyIncome: 2_000,
        monthlyReserveContribution: 0,
        startingCash: 500,
      },
      horizonMonths: 3,
    });

    expect(result.missingInputs).toEqual([
      "Debt balance is needed to estimate payoff timing.",
      "Alternative debt: Debt balance is needed to estimate payoff timing.",
    ]);
  });

  it("uses a stable fingerprint for reordered alternatives with duplicate labels", () => {
    const baseline = {
      assumptions: [],
      budgetAllocations: [],
      label: "Baseline",
      monthlyDebtPayment: 0,
      monthlyHousingCost: 1_000,
      monthlyIncome: 3_000,
      monthlyReserveContribution: 500,
      startingCash: 1_000,
    };
    const first = { ...baseline, label: "Duplicate", monthlyHousingCost: 700 };
    const second = { ...baseline, label: "Duplicate", monthlyHousingCost: 800 };
    const baseInput = { asOf: "2026-08-15", baseline, horizonMonths: 12 };

    expect(
      compareFinanceScenarios({ ...baseInput, alternatives: [first, second] }).fingerprint,
    ).toBe(compareFinanceScenarios({ ...baseInput, alternatives: [second, first] }).fingerprint);
  });

  it("accepts maximum valid assumptions without producing an invalid result", () => {
    const assumptions = Array.from({ length: 25 }, (_, index) => `Assumption ${index}`);
    expect(
      compareFinanceScenarios({
        alternatives: Array.from({ length: 5 }, (_, index) => ({
          assumptions,
          budgetAllocations: [],
          label: `Alt ${index}`,
          monthlyDebtPayment: 0,
          monthlyHousingCost: 0,
          monthlyIncome: 1,
          monthlyReserveContribution: 0,
          startingCash: 0,
        })),
        asOf: "2026-08-15",
        baseline: {
          assumptions,
          budgetAllocations: [],
          label: "Base",
          monthlyDebtPayment: 0,
          monthlyHousingCost: 0,
          monthlyIncome: 1,
          monthlyReserveContribution: 0,
          startingCash: 0,
        },
        horizonMonths: 1,
      }).assumptions,
    ).toHaveLength(25);
  });

  it("surfaces shrinking cash, lower reserves, and debt without a payment plan", () => {
    const baseline = {
      assumptions: [],
      budgetAllocations: [],
      debtBalance: 1_000,
      label: "Baseline",
      monthlyDebtPayment: 0,
      monthlyHousingCost: 1_500,
      monthlyIncome: 1_000,
      monthlyReserveContribution: 200,
      startingCash: 2_000,
    };
    const result = compareFinanceScenarios({
      alternatives: [{ ...baseline, label: "Lower reserve", monthlyReserveContribution: 50 }],
      asOf: "2026-08-15",
      baseline,
      horizonMonths: 3,
    });

    expect(result.baseline.projectedLowestBalance).toBe(-100);
    expect(result.missingInputs).toContain(
      "Monthly debt payment is needed to estimate payoff timing.",
    );
    expect(result.alternatives[0]?.goalDateEffects).toContain(
      "Reserve contribution is 150/month lower than Baseline.",
    );
    expect(result.sensitivityWarnings).toContain(
      "A negative first-month cash flow reduces the starting balance.",
    );
  });
});
