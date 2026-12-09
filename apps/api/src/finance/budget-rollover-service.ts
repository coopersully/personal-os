import {
  type Database,
  financeBudgetAllocations,
  financeBudgetVersions,
  financeGoals,
  financeRecurringObligations,
  financesWorkspaceSettings,
  financeTransactions,
  users,
} from "@personal-os/database";
import {
  type FinanceBudgetRolloverRead,
  type FinanceRolloverBillPayment,
  type FinanceRolloverChainMonth,
  finalDayOfMonth,
  financeBudgetRolloverReadSchema,
  financeRolloverCarryIn,
  financeRolloverLineClass,
  financeRolloverLineIdentity,
  financeRolloverSettings,
  financeSetupBillTolerance,
  financeSetupChargeIsBill,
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
 * The bill each set-aside line is for. Setup names a set-aside "<bill name> set-aside", so a line
 * is linked to the open bill with that name; a line that names no bill stays unlinked and is met
 * by its category's spending instead.
 */
async function setAsideBills(tx: Reader, userId: string, keys: readonly string[]) {
  const linked = new Map<
    string,
    {
      merchant: string;
      merchantId: string | null;
      expectedAmountCents: number;
      amountToleranceCents: number;
    }
  >();
  if (!keys.length) return linked;
  const bills = await tx
    .select()
    .from(financeRecurringObligations)
    .where(eq(financeRecurringObligations.userId, userId));
  for (const key of new Set(keys)) {
    const name = key.toLowerCase().replace(/ set-aside$/, "");
    const bill = bills.find(
      (row) => row.status !== "cancelled" && row.displayName.toLowerCase() === name,
    );
    if (bill && name !== key.toLowerCase())
      linked.set(key, {
        merchant: bill.merchant,
        merchantId: bill.merchantId,
        expectedAmountCents: bill.expectedAmount,
        amountToleranceCents: bill.amountTolerance,
      });
  }
  return linked;
}

/** The merchant of each charge, for matching charges to the bills they pay. */
async function chargeMerchants(tx: Reader, userId: string, ids: readonly string[]) {
  const merchants = new Map<string, { merchant: string; merchantId: string | null }>();
  for (let start = 0; start < ids.length; start += 1_000) {
    const rows = await tx
      .select({
        id: financeTransactions.id,
        merchant: financeTransactions.merchant,
        merchantId: financeTransactions.merchantId,
      })
      .from(financeTransactions)
      .where(
        and(
          eq(financeTransactions.userId, userId),
          inArray(financeTransactions.id, [...new Set(ids.slice(start, start + 1_000))]),
        ),
      );
    for (const row of rows)
      merchants.set(row.id, { merchant: row.merchant, merchantId: row.merchantId });
  }
  return merchants;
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
  const billPaymentsByMonth = new Map<string, Map<string, FinanceRolloverBillPayment[]>>();
  const linkedKeys = new Set<string>();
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
    const billFor = await setAsideBills(
      tx,
      userId,
      allocations.filter((row) => row.setAside).map((row) => row.allocationKey),
    );
    for (const key of billFor.keys()) linkedKeys.add(key);
    const merchants = await chargeMerchants(
      tx,
      userId,
      // Only a charge near some bill's amount can be its payment.
      spending.snapshot.contributions
        .filter((row) =>
          [...billFor.values()].some(
            (bill) =>
              Math.abs(row.netCents - bill.expectedAmountCents) <= financeSetupBillTolerance(bill),
          ),
        )
        .map((row) => row.transactionId),
    );
    for (const contribution of spending.snapshot.contributions) {
      const month = contribution.date.slice(0, 7);
      const charge = merchants.get(contribution.transactionId);
      if (charge)
        for (const [key, bill] of billFor) {
          if (!financeSetupChargeIsBill(bill, { ...charge, amountCents: contribution.netCents }))
            continue;
          const payments = billPaymentsByMonth.get(month) ?? new Map();
          payments.set(key, [
            ...(payments.get(key) ?? []),
            { categoryId: contribution.categoryId, cents: contribution.netCents },
          ]);
          billPaymentsByMonth.set(month, payments);
          break;
        }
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
      billPayments: version
        ? new Map(
            linesFor(version.id)
              .filter((line) => line.setAside && linkedKeys.has(line.key))
              .map((line) => [line.key, billPaymentsByMonth.get(month)?.get(line.key) ?? []]),
          )
        : new Map(),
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
