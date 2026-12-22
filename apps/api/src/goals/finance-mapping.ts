import type { financeBudgetAllocations, financeGoals, goals } from "@personal-os/database";

type GoalRow = typeof goals.$inferSelect;
type FinanceGoalRow = typeof financeGoals.$inferSelect;
type Allocation = Pick<
  typeof financeBudgetAllocations.$inferSelect,
  "id" | "userId" | "goalId" | "amount"
>;

/** Caller supplies durable, owner-confirmed associations; names are never evidence. */
export type FinanceGoalAssociation = {
  ownerId: string;
  financeGoalId: string;
  goalId: string;
  evidenceId: string;
};
export type FinanceGoalMappingInput = {
  ownerId: string;
  goals: GoalRow[];
  financeGoals: FinanceGoalRow[];
  allocations: Allocation[];
  associations: FinanceGoalAssociation[];
};
export type FinanceGoalMappingPlan = {
  ownerId: string;
  creates: GoalRow[];
  links: { financeGoalId: string; goalId: string }[];
  allocationLinks: { allocationId: string; financeGoalId: string; goalId: string }[];
  sameNameGroups: string[][];
};

/** Pure dry run. Finance IDs, balances, budgets and existing evidence references stay intact.
 * New canonical records carry no money. Keep this plan server-side: name diagnostics are private.
 */
export function planFinanceGoalMapping(
  input: FinanceGoalMappingInput,
  receipt?: FinanceGoalMappingPlan,
): FinanceGoalMappingPlan {
  const { ownerId } = input;
  if (receipt && receipt.ownerId !== ownerId) throw new Error("Receipt owner mismatch");
  for (const rows of [input.goals, input.financeGoals, input.allocations]) {
    if (rows.some((row) => row.userId !== ownerId)) throw new Error("Goal mapping owner mismatch");
    if (new Set(rows.map((row) => row.id)).size !== rows.length)
      throw new Error("Duplicate source ID");
  }
  const existing = new Map(input.goals.map((goal) => [goal.id, goal]));
  const finance = new Map(input.financeGoals.map((goal) => [goal.id, goal]));
  const associations = new Map<string, string>();
  for (const association of input.associations) {
    if (
      association.ownerId !== ownerId ||
      !association.evidenceId.trim() ||
      !finance.has(association.financeGoalId) ||
      !existing.has(association.goalId) ||
      associations.has(association.financeGoalId)
    )
      throw new Error("Invalid owner-confirmed association");
    associations.set(association.financeGoalId, association.goalId);
  }
  const creates: GoalRow[] = [];
  const links = [...input.financeGoals]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((source) => {
      if (source.status === "removed")
        throw new Error("Removed Finance goal requires archive-aware migration");
      const associated = associations.get(source.id);
      if (associated) return { financeGoalId: source.id, goalId: associated };
      const prior = receipt?.creates.find((goal) => goal.id === source.id);
      const canonical = existing.get(source.id);
      if (canonical) {
        if (!prior || !equal(canonical, prior))
          throw new Error("Occupied Goal ID requires explicit association");
        return { financeGoalId: source.id, goalId: source.id };
      }
      creates.push({
        id: source.id,
        userId: ownerId,
        title: source.name,
        description: null,
        status: source.status,
        progress: 0,
        targetDate: source.deadline,
        horizon: null,
        // Finance keeps its own priority; only identity and lifecycle cross over.
        priority: "medium",
        reviewCadence: null,
        measure: null,
        createdAt: source.createdAt,
        updatedAt: source.updatedAt,
      });
      return { financeGoalId: source.id, goalId: source.id };
    });
  // Never collapse two Finance records onto one canonical identity implicitly.
  if (new Set(links.map((link) => link.goalId)).size !== links.length)
    throw new Error("Many-to-one association requires review");
  const byFinanceId = new Map(links.map((link) => [link.financeGoalId, link.goalId]));
  const allocationLinks = [...input.allocations]
    .sort((a, b) => a.id.localeCompare(b.id))
    .flatMap((line) => {
      if (!line.goalId) return [];
      const goalId = byFinanceId.get(line.goalId);
      if (!goalId) throw new Error("Allocation references an unavailable Finance goal");
      return [{ allocationId: line.id, financeGoalId: line.goalId, goalId }];
    });
  const names = new Map<string, string[]>();
  for (const source of input.financeGoals)
    names.set(source.name, [...(names.get(source.name) ?? []), source.id]);
  const sameNameGroups = [...names.values()]
    .filter((ids) => ids.length > 1)
    .map((ids) => ids.sort())
    .sort((a, b) => (a[0] ?? "").localeCompare(b[0] ?? ""));
  return { ownerId, creates, links, allocationLinks, sameNameGroups };
}

function equal(a: GoalRow, b: GoalRow) {
  return (Object.keys(b) as (keyof GoalRow)[]).every((key) =>
    a[key] instanceof Date && b[key] instanceof Date
      ? a[key].getTime() === b[key].getTime()
      : a[key] === b[key],
  );
}

/** Snapshot transform only; the eventual transaction owner persists the plan and receipt together. */
export function applyFinanceGoalMapping(rows: GoalRow[], plan: FinanceGoalMappingPlan): GoalRow[] {
  if (
    rows.some((row) => row.userId !== plan.ownerId) ||
    plan.creates.some((row) => row.userId !== plan.ownerId)
  )
    throw new Error("Mapping owner mismatch");
  const result = structuredClone(rows);
  for (const goal of plan.creates) {
    const current = result.find((row) => row.id === goal.id);
    if (current && !equal(current, goal)) throw new Error("Goal changed since dry run");
    if (!current) result.push(structuredClone(goal));
  }
  return result;
}

/** Restore only unchanged rows created by this exact receipt; never overwrite subsequent edits. */
export function rollbackFinanceGoalMapping(
  rows: GoalRow[],
  receipt: FinanceGoalMappingPlan,
): GoalRow[] {
  if (rows.some((row) => row.userId !== receipt.ownerId))
    throw new Error("Rollback owner mismatch");
  for (const goal of receipt.creates) {
    const current = rows.find((row) => row.id === goal.id);
    if (current && !equal(current, goal)) throw new Error("Goal changed since mapping");
  }
  const created = new Set(receipt.creates.map((goal) => goal.id));
  return structuredClone(rows.filter((row) => !created.has(row.id)));
}
