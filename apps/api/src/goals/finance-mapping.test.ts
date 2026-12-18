import { describe, expect, it } from "vitest";
import {
  applyFinanceGoalMapping,
  type FinanceGoalMappingInput,
  planFinanceGoalMapping,
  rollbackFinanceGoalMapping,
} from "./finance-mapping.js";

const date = new Date("2026-12-18T00:00:00Z");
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
      priority: "medium",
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
    expect(JSON.stringify(applied)).not.toMatch(/Amount|priority|amount/);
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
    input.allocations[0]!.userId = "other";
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
    applied.find((goal) => goal.id === "b")!.title = "Edited";
    expect(() => rollbackFinanceGoalMapping(applied, plan)).toThrow("changed");
    expect(() => applyFinanceGoalMapping(applied, plan)).toThrow("changed");
  });
});

it("keeps removed goals closed pending archive-aware migration and rejects owner replay", () => {
  const input = fixture();
  input.financeGoals[0]!.status = "removed";
  expect(() => planFinanceGoalMapping(input)).toThrow("archived association");
  input.financeGoals[0]!.status = "active";
  const plan = planFinanceGoalMapping(input);
  const rows = applyFinanceGoalMapping([], plan);
  rows[0]!.userId = "other";
  expect(() => applyFinanceGoalMapping(rows, plan)).toThrow("owner");
  expect(() => rollbackFinanceGoalMapping(rows, plan)).toThrow("owner");
});

it("preserves external references and money exactly through round trip", () => {
  const input = fixture();
  const preserved = {
    budgets: [{ goalId: "task-goal", total: 300 }],
    balances: input.financeGoals.map((goal) => goal.currentAmount),
    knowledge: [{ entityType: "finance_goal", entityId: "a" }],
    evidence: [{ goalId: "b", sourceId: "statement" }],
    allocations: input.allocations,
  };
  const before = structuredClone(preserved);
  const plan = planFinanceGoalMapping(input);
  const applied = applyFinanceGoalMapping(input.goals, plan);
  rollbackFinanceGoalMapping(applied, plan);
  expect(preserved).toEqual(before);
  expect(plan.links.some((link) => link.financeGoalId === preserved.knowledge[0]!.entityId)).toBe(
    true,
  );
  expect(plan.links.some((link) => link.financeGoalId === preserved.evidence[0]!.goalId)).toBe(
    true,
  );
});
