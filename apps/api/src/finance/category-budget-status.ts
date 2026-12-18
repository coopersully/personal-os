import { type Database, financeBudgets, financeCategories, users } from "@personal-os/database";
import { type FinanceBudget, type FinanceBudgetStatus, finalDayOfMonth } from "@personal-os/domain";
import { and, eq } from "drizzle-orm";
import { createFinanceBudgetBaselineQualificationService } from "./baseline-qualification-service.js";
import { budgetPlanningDate } from "./budget-plan-projection.js";
import { carriedInByCategory, readFinanceBudgetRollover } from "./budget-rollover-service.js";
import type { FinanceTransaction } from "./context.js";
import { projectFinanceSpending } from "./spending-contributions.js";
import { loadFinanceSpendingEvidence } from "./spending-evidence.js";

export function categoryBudget(row: typeof financeBudgets.$inferSelect): FinanceBudget {
  return {
    bucketId: row.bucketId,
    category: row.category,
    categoryId: row.categoryId,
    createdAt: row.createdAt.toISOString(),
    id: row.id,
    limit: row.limit / 100,
    month: row.month,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Use the same eligible contributions for totals and drill-down. Carry is computed
 * in this snapshot, for this month and the same account selection, exactly once. */
export async function categoryBudgetStatus(
  db: Database,
  tx: FinanceTransaction,
  userId: string,
  asOf: Date,
  requestedMonth?: string,
  options: { includePending?: boolean; drillDown?: boolean } = {},
): Promise<Array<FinanceBudgetStatus & { contributions: Map<string, number> }>> {
  const [owner] = await tx
    .select({ timezone: users.planningTimezone })
    .from(users)
    .where(eq(users.id, userId));
  if (!owner) return [];
  const today = budgetPlanningDate(asOf, owner.timezone);
  const month = requestedMonth ?? today.slice(0, 7);
  const budgets = await tx
    .select()
    .from(financeBudgets)
    .where(and(eq(financeBudgets.userId, userId), eq(financeBudgets.month, month)))
    .orderBy(financeBudgets.category);
  if (!budgets.length) return [];
  const categories = await tx
    .select({ id: financeCategories.id, name: financeCategories.name })
    .from(financeCategories)
    .where(eq(financeCategories.userId, userId));
  const byId = new Map(categories.map((row) => [row.id, row.name]));
  const qualification = await createFinanceBudgetBaselineQualificationService({
    db,
    now: () => asOf,
  }).getQualification(userId, month, tx);
  const accountIds =
    qualification.state === "qualified" ? qualification.qualification.accountIds : null;
  const from = `${month}-01`;
  const end = finalDayOfMonth(month);
  const through = today < end ? today : end;
  const scope = {
    from,
    through,
    timezone: owner.timezone,
    accountIds,
    categoryIds: null,
    basis: "personal_cost" as const,
    includePending: options.includePending ?? false,
    subtractRefunds: true,
  };
  const ledger =
    from <= through
      ? await loadFinanceSpendingEvidence(tx, userId, asOf.toISOString(), scope)
      : null;
  const spending = ledger ? projectFinanceSpending(ledger, scope) : null;
  const unlinked = new Map(ledger?.transactions.map((row) => [row.id, row.category]));
  const unsupportedCurrencies = [
    ...new Set(
      ledger?.accounts
        .filter(
          (row) =>
            row.includeInPlanning &&
            (!accountIds || accountIds.includes(row.id)) &&
            row.currencyCode !== "USD",
        )
        .map((row) => row.currencyCode ?? "Unknown"),
    ),
  ].sort();
  // An older aggregate may be too large to reconstruct. The savepoint preserves
  // the ability to show independently observed spending with carry unavailable.
  const rollover =
    options.drillDown || !ledger
      ? undefined
      : await tx
          .transaction((nested) =>
            readFinanceBudgetRollover({ db, tx: nested, userId, asOf, accountIds, month }),
          )
          .catch(() => null);
  const confirmed = rollover ? carriedInByCategory(rollover) : new Map<string, number>();
  const provisional = rollover ? carriedInByCategory(rollover, true) : new Map<string, number>();
  return budgets.map((row) => {
    // Legacy limits may have only a label. Keep their historical spending visible
    // where unambiguous, but never assign a financial carry using a label.
    const names = categories.filter((category) => category.name === row.category);
    const labelId = names.length === 1 ? names[0]?.id : null;
    const id = row.categoryId ?? labelId;
    const label = row.categoryId ? (byId.get(row.categoryId) ?? row.category) : row.category;
    const contributions = new Map<string, number>();
    let spent = 0;
    for (const value of spending?.contributions ?? []) {
      const matches = value.categoryId
        ? value.categoryId === id
        : !value.allocationId && unlinked.get(value.transactionId) === label;
      if (!matches || !value.netCents) continue;
      contributions.set(
        value.transactionId,
        (contributions.get(value.transactionId) ?? 0) + value.netCents,
      );
      spent += value.netCents;
    }
    const linked =
      row.categoryId && budgets.filter((other) => other.categoryId === row.categoryId).length === 1
        ? row.categoryId
        : null;
    const carry = linked ? (confirmed.get(linked) ?? 0) : 0;
    const unverified = linked ? (provisional.get(linked) ?? 0) : 0;
    const missing = rollover === null || (!linked && (confirmed.size > 0 || provisional.size > 0));
    return {
      budget: categoryBudget(row),
      contributions,
      spent: spent / 100,
      remaining: (row.limit + carry - spent) / 100,
      carry: {
        confirmed: carry / 100,
        provisional: unverified / 100,
        state: missing ? "unavailable" : unverified ? "provisional" : "confirmed",
        provisionalMonths: rollover?.evidence.provisionalMonths ?? [],
      },
      evidence: {
        categoryLabel: label,
        asOf: asOf.toISOString(),
        through: ledger ? through : null,
        accountIds,
        timezone: owner.timezone,
        includePending: scope.includePending,
        coverage: spending?.coverage ?? "unknown",
        unsupportedCurrencies,
      },
    };
  });
}
