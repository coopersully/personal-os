import { describe, expect, it } from "vitest";
import {
  applyFinanceGoalMapping,
  type FinanceGoalMappingInput,
  planFinanceGoalMapping,
  rollbackFinanceGoalMapping,
} from "./finance-mapping.js";

const date = new Date("2026-12-18T00:00:00Z");
function requiredFixture<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("Required fixture is missing");
  return value;
}
function fixture(): FinanceGoalMappingInput {
  return {
    ownerId: "owner",
    goals: [],
    associations: [],
    financeGoals: ["a", "b"].map((id) => ({
      id,
      userId: "owner",
      name: "Rainy day",
      targetAmount: 100,
      currentAmount: 25,
      deadline: null,
      priority: "high",
      status: "active",
      version: 1,
      createdAt: date,
      updatedAt: date,
    })),
    allocations: [{ id: "line", userId: "owner", goalId: "a", amount: 20 }],
  };
}
describe("Finance Goal identity bridge", () => {
  it("dry runs twice, applies twice, rolls back without changing Finance rows", () => {
    const input = fixture();
    const before = structuredClone(input);
    const plan = planFinanceGoalMapping(input);
    expect(planFinanceGoalMapping(input)).toEqual(plan);
    expect(plan.links.map((link) => link.goalId)).toEqual(["a", "b"]);
    expect(plan.sameNameGroups).toEqual([["a", "b"]]);
    expect(plan.allocationLinks).toEqual([
      { allocationId: "line", financeGoalId: "a", goalId: "a" },
    ]);
    const applied = applyFinanceGoalMapping(input.goals, plan);
    expect(applyFinanceGoalMapping(applied, plan)).toEqual(applied);
    expect(planFinanceGoalMapping({ ...input, goals: applied }, plan).creates).toEqual([]);
    expect(rollbackFinanceGoalMapping(applied, plan)).toEqual([]);
    expect(input).toEqual(before);
    expect(JSON.stringify(applied)).not.toMatch(/Amount|amount|"high"/);
  });
  it("rejects occupied IDs and cross-owner inputs, even with equal names", () => {
    const input = fixture();
    input.goals = [
      {
        id: "a",
        userId: "owner",
        title: "Rainy day",
        description: null,
        status: "active",
        horizon: null,
        priority: "medium" as const,
        reviewCadence: null,
        measure: null,
        progress: 0,
        targetDate: null,
        createdAt: date,
        updatedAt: date,
      },
    ];
    expect(() => planFinanceGoalMapping(input)).toThrow("association");
    input.associations = [
      { ownerId: "owner", financeGoalId: "a", goalId: "a", evidenceId: "confirmed-link" },
    ];
    expect(planFinanceGoalMapping(input).creates.map((goal) => goal.id)).toEqual(["b"]);
    requiredFixture(input.allocations[0]).userId = "other";
    expect(() => planFinanceGoalMapping(input)).toThrow("owner");
  });
  it("uses explicit different-ID associations and rejects stale rollback", () => {
    const input = fixture();
    input.goals = [
      {
        id: "existing",
        userId: "owner",
        title: "Direction",
        description: null,
        status: "paused",
        horizon: null,
        priority: "medium" as const,
        reviewCadence: null,
        measure: null,
        progress: 0,
        targetDate: null,
        createdAt: date,
        updatedAt: date,
      },
    ];
    input.associations = [
      { ownerId: "owner", financeGoalId: "a", goalId: "existing", evidenceId: "confirmed-link" },
    ];
    const plan = planFinanceGoalMapping(input);
    expect(plan.allocationLinks[0]?.goalId).toBe("existing");
    const applied = applyFinanceGoalMapping(input.goals, plan);
    requiredFixture(applied.find((goal) => goal.id === "b")).title = "Edited";
    expect(() => rollbackFinanceGoalMapping(applied, plan)).toThrow("changed");
    expect(() => applyFinanceGoalMapping(applied, plan)).toThrow("changed");
  });
});

it("keeps removed goals closed pending archive-aware migration and rejects owner replay", () => {
  const input = fixture();
  requiredFixture(input.financeGoals[0]).status = "removed";
  expect(() => planFinanceGoalMapping(input)).toThrow("archive-aware migration");
  requiredFixture(input.financeGoals[0]).status = "active";
  const plan = planFinanceGoalMapping(input);
  const rows = applyFinanceGoalMapping([], plan);
  requiredFixture(rows[0]).userId = "other";
  expect(() => applyFinanceGoalMapping(rows, plan)).toThrow("owner");
  expect(() => rollbackFinanceGoalMapping(rows, plan)).toThrow("owner");
});

it("resolves existing canonical references and Finance references before and after rollback", () => {
  const input = fixture();
  input.goals = [
    {
      id: "task-goal",
      userId: "owner",
      title: "Reserve",
      description: null,
      status: "active",
      horizon: null,
      priority: "medium" as const,
      reviewCadence: null,
      measure: null,
      progress: 0,
      targetDate: null,
      createdAt: date,
      updatedAt: date,
    },
  ];
  input.associations = [
    {
      ownerId: "owner",
      financeGoalId: "a",
      goalId: "task-goal",
      evidenceId: "owner-confirmed-association",
    },
  ];
  const references = {
    budget: { goalId: "task-goal", total: 300 },
    knowledge: { goalId: "task-goal" },
    evidence: { goalId: "a", sourceId: "statement" },
    allocation: input.allocations[0],
  };
  const before = structuredClone({ references, finance: input.financeGoals });
  const plan = planFinanceGoalMapping(input);
  const applied = applyFinanceGoalMapping(input.goals, plan);
  const rolledBack = rollbackFinanceGoalMapping(applied, plan);
  for (const canonicalRows of [input.goals, applied, rolledBack]) {
    const resolveGoal = (id: string) =>
      canonicalRows.find((row) => row.userId === input.ownerId && row.id === id);
    expect(resolveGoal(references.budget.goalId)?.id).toBe("task-goal");
    expect(resolveGoal(references.knowledge.goalId)?.id).toBe("task-goal");
    const resolveFinance = (id: string | null | undefined) =>
      input.financeGoals.find((row) => row.userId === input.ownerId && row.id === id);
    expect(resolveFinance(references.evidence.goalId)?.id).toBe("a");
    expect(resolveFinance(references.allocation?.goalId)?.id).toBe("a");
  }
  expect(plan.allocationLinks).toEqual([
    { allocationId: "line", financeGoalId: "a", goalId: "task-goal" },
  ]);
  expect(rolledBack).toEqual(input.goals);
  expect({ references, finance: input.financeGoals }).toEqual(before);
});

it("exposes the legacy Finance-only Goal lookup gap and resolves it after mapping", () => {
  const input = fixture();
  const allocation = input.allocations[0];
  if (!allocation?.goalId) throw new Error("Fixture needs a Finance goal allocation");
  // The existing Goal service / Knowledge lookup resolves goals by owner and ID.
  const legacyLookup = (rows: FinanceGoalMappingInput["goals"], id: string) =>
    rows.find((row) => row.userId === input.ownerId && row.id === id);
  expect(legacyLookup(input.goals, allocation.goalId)).toBeUndefined();
  const plan = planFinanceGoalMapping(input);
  const canonical = applyFinanceGoalMapping(input.goals, plan);
  expect(legacyLookup(canonical, allocation.goalId)?.id).toBe("a");
  expect(
    legacyLookup(rollbackFinanceGoalMapping(canonical, plan), allocation.goalId),
  ).toBeUndefined();
});

it("rejects removed Finance goals even with an explicit association or prior mapping receipt", () => {
  const input = fixture();
  const receipt = planFinanceGoalMapping(input);
  const applied = applyFinanceGoalMapping(input.goals, receipt);
  const source = input.financeGoals.find((goal) => goal.id === "a");
  if (!source) throw new Error("Missing fixture goal");
  source.status = "removed";
  expect(() => planFinanceGoalMapping({ ...input, goals: applied }, receipt)).toThrow(
    "archive-aware migration",
  );
  expect(() =>
    planFinanceGoalMapping({
      ...input,
      goals: applied,
      associations: [
        { ownerId: input.ownerId, financeGoalId: "a", goalId: "b", evidenceId: "confirmed-link" },
      ],
    }),
  ).toThrow("archive-aware migration");
});
