import {
  type Database,
  financeBudgetAllocations,
  financeBudgetVersions,
  financeGoals,
  financesWorkspaceSettings,
  users,
} from "@personal-os/database";
import {
  type FinanceBudgetRolloverRead,
  type FinanceRolloverChainMonth,
  finalDayOfMonth,
  financeBudgetRolloverReadSchema,
  financeRolloverCarryIn,
  financeRolloverLineClass,
  financeRolloverLineIdentity,
  financeRolloverSettings,
  projectFinanceRolloverChain,
  resolveWorkspaceSettings,
} from "@personal-os/domain";
import { and, desc, eq, gte, inArray, isNotNull, lte } from "drizzle-orm";
import { budgetPlanningDate } from "./budget-plan-projection.js";
import type { FinanceTransaction } from "./context.js";
import { createFinanceSpendingService } from "./spending-service.js";

/** Closed months reach back at most this far; older carry is not reconstructed. */
export const financeRolloverLookbackMonths = 12;

export function shiftFinanceMonth(month: string, by: number) {
  const [year, number] = month.split("-").map(Number);
  return new Date(Date.UTC(year ?? 0, (number ?? 1) - 1 + by, 1)).toISOString().slice(0, 7);
}

type Reader = Pick<Database, "select">;

export async function readFinanceRolloverSettings(reader: Reader, userId: string) {
  const [row] = await reader
    .select()
    .from(financesWorkspaceSettings)
    .where(eq(financesWorkspaceSettings.userId, userId));
  return financeRolloverSettings(resolveWorkspaceSettings("finances", row).preferences);
}

/**
 * Rebuilds month closes from approved budgets and observed spending. For each closed month in
 * the lookback, its approved budget version (the one effective that month) is closed in order,
 * starting with what the month before carried out. Spending counts pending charges and
 * subtracts refunds, like "Spent this month". Pure read in the caller's transaction.
 */
export async function readFinanceBudgetRollover(input: {
  db: Database;
  tx: FinanceTransaction;
  userId: string;
  asOf: Date;
  /** The accounts this month's budget scope reads; null reads every account. */
  accountIds: string[] | null;
}): Promise<FinanceBudgetRolloverRead> {
  const { db, tx, userId, asOf } = input;
  const settings = await readFinanceRolloverSettings(tx, userId);
  const [owner] = await tx
    .select({ timezone: users.planningTimezone })
    .from(users)
    .where(eq(users.id, userId));
  const timezone = owner?.timezone ?? "UTC";
  const currentMonth = budgetPlanningDate(asOf, timezone).slice(0, 7);
  const earliest = shiftFinanceMonth(currentMonth, -financeRolloverLookbackMonths);
  const versions = await tx
    .select()
    .from(financeBudgetVersions)
    .where(
      and(
        eq(financeBudgetVersions.userId, userId),
        inArray(financeBudgetVersions.status, ["active", "retired"]),
        isNotNull(financeBudgetVersions.approvedAt),
        eq(financeBudgetVersions.balanceDelta, 0),
        gte(financeBudgetVersions.effectiveFrom, earliest),
        lte(financeBudgetVersions.effectiveFrom, currentMonth),
      ),
    )
    .orderBy(
      desc(financeBudgetVersions.approvedAt),
      desc(financeBudgetVersions.version),
      desc(financeBudgetVersions.id),
    );
  // The latest approval for a month governs it, as the current budget read does.
  const byMonth = new Map<string, (typeof versions)[number]>();
  for (const version of versions)
    if (version.expectedResources === version.allocatedTotal && !byMonth.has(version.effectiveFrom))
      byMonth.set(version.effectiveFrom, version);
  const allocations = byMonth.size
    ? await tx
        .select()
        .from(financeBudgetAllocations)
        .where(
          and(
            eq(financeBudgetAllocations.userId, userId),
            inArray(
              financeBudgetAllocations.budgetVersionId,
              [...byMonth.values()].map((row) => row.id),
            ),
          ),
        )
    : [];
  const goals = await tx
    .select({ id: financeGoals.id, priority: financeGoals.priority, status: financeGoals.status })
    .from(financeGoals)
    .where(eq(financeGoals.userId, userId));
  const priorityOf = new Map(goals.map((goal) => [goal.id, goal.priority]));
  const activeGoalIds = goals.filter((goal) => goal.status === "active").map((goal) => goal.id);
  const linesFor = (versionId: string) =>
    allocations
      .filter((row) => row.budgetVersionId === versionId)
      .sort((a, b) => a.allocationKey.localeCompare(b.allocationKey))
      .map((row) => ({
        key: row.allocationKey,
        kind: row.kind,
        group: row.lineGroup,
        setAside: row.setAside,
        categoryId: row.categoryId,
        goalId: row.goalId,
        goalPriority: row.goalId ? (priorityOf.get(row.goalId) ?? null) : null,
        budgetedCents: row.amount,
      }));
  const closedMonths = [...byMonth.keys()].filter((month) => month < currentMonth).sort();
  const first = closedMonths[0];
  const chainMonths: string[] = [];
  if (first)
    for (let month = first; month < currentMonth; month = shiftFinanceMonth(month, 1))
      chainMonths.push(month);
  const spendingByMonth = new Map<string, Map<string | null, number>>();
  let evidence: FinanceBudgetRolloverRead["evidence"] = { coverage: "none", freshness: null };
  const last = chainMonths.at(-1);
  if (first && last) {
    const spending = await createFinanceSpendingService({ db, now: () => asOf }).readSpending(
      userId,
      {
        scope: {
          from: `${first}-01`,
          through: finalDayOfMonth(last),
          timezone,
          accountIds: input.accountIds,
          categoryIds: null,
          basis: "personal_cost",
          includePending: true,
          subtractRefunds: true,
        },
        grouping: "categories",
        includeUncategorized: true,
      },
      tx,
    );
    evidence = {
      coverage: spending.snapshot.coverage,
      freshness: spending.source.freshness,
    };
    for (const contribution of spending.snapshot.contributions) {
      const month = contribution.date.slice(0, 7);
      const totals = spendingByMonth.get(month) ?? new Map<string | null, number>();
      totals.set(
        contribution.categoryId,
        (totals.get(contribution.categoryId) ?? 0) + contribution.netCents,
      );
      spendingByMonth.set(month, totals);
    }
  }
  const months: FinanceRolloverChainMonth[] = chainMonths.map((month) => {
    const version = byMonth.get(month);
    return {
      month,
      budget: version ? { id: version.id, version: version.version } : null,
      lines: version ? linesFor(version.id) : null,
      spendingByCategory: spendingByMonth.get(month) ?? new Map(),
    };
  });
  const chain = projectFinanceRolloverChain({ months, settings, activeGoalIds });
  const current = byMonth.get(currentMonth);
  const placed = current
    ? financeRolloverCarryIn(chain.carry, linesFor(current.id))
    : {
        lines: [],
        unplacedCarryInCents: [...chain.carry.lines.values()].reduce(
          (total, value) => total + value,
          0,
        ),
      };
  return financeBudgetRolloverReadSchema.parse({
    currentMonth,
    settings,
    accountIds: input.accountIds,
    evidence,
    months: chain.months,
    carriedIntoCurrent: {
      budget: current ? { id: current.id, version: current.version } : null,
      lines: placed.lines
        .filter((line) => line.carriedInCents > 0)
        .map((line) => ({
          key: line.key,
          identity: financeRolloverLineIdentity(line),
          lineClass: financeRolloverLineClass(line),
          categoryId: line.categoryId ?? null,
          goalId: line.goalId ?? null,
          cents: line.carriedInCents,
        })),
      unplacedCents: placed.unplacedCarryInCents,
    },
  });
}

/** Carried-in cents for this month's spending lines, by category. */
export function carriedInByCategory(read: FinanceBudgetRolloverRead) {
  const totals = new Map<string, number>();
  for (const line of read.carriedIntoCurrent.lines)
    if (line.categoryId && ["bill", "flexible", "set_aside"].includes(line.lineClass))
      totals.set(line.categoryId, (totals.get(line.categoryId) ?? 0) + line.cents);
  return totals;
}
