import {
  financeBudgetAllocations,
  financeBudgets,
  type financeBudgetVersions,
  financeCategories,
} from "@personal-os/database";
import { and, eq, inArray } from "drizzle-orm";
import type { FinanceTransaction } from "./context.js";

/** What each category may spend in a plan: every spending line filed under it, bills included. */
async function categoryAmounts(tx: FinanceTransaction, userId: string, versionIds: string[]) {
  const amounts = new Map<string, number>();
  if (!versionIds.length) return amounts;
  const lines = await tx
    .select({
      amount: financeBudgetAllocations.amount,
      categoryId: financeBudgetAllocations.categoryId,
    })
    .from(financeBudgetAllocations)
    .where(
      and(
        eq(financeBudgetAllocations.userId, userId),
        inArray(financeBudgetAllocations.budgetVersionId, versionIds),
        eq(financeBudgetAllocations.kind, "spending"),
      ),
    );
  for (const { amount, categoryId } of lines)
    if (categoryId && amount > 0) amounts.set(categoryId, (amounts.get(categoryId) ?? 0) + amount);
  return amounts;
}

/**
 * An approved plan sets its month's category limits, so the Budget page, buckets and pace measure
 * against what was approved. A limit for a category the plan never mentions stays, and so does one
 * changed by hand after an earlier plan set it.
 */
export async function applyApprovedCategoryLimits(
  tx: FinanceTransaction,
  version: Pick<typeof financeBudgetVersions.$inferSelect, "effectiveFrom" | "id" | "userId">,
  replaced: { id: string }[],
  updatedAt: Date,
) {
  const { userId, effectiveFrom: month } = version;
  const next = await categoryAmounts(tx, userId, [version.id]);
  const previous = await categoryAmounts(
    tx,
    userId,
    replaced.map(({ id }) => id).filter((id) => id !== version.id),
  );
  const limits = await tx
    .select()
    .from(financeBudgets)
    .where(and(eq(financeBudgets.userId, userId), eq(financeBudgets.month, month)))
    .orderBy(financeBudgets.id)
    .for("update");
  const dropped = limits.filter(
    ({ categoryId, limit }) =>
      categoryId && !next.has(categoryId) && previous.get(categoryId) === limit,
  );
  if (dropped.length)
    await tx.delete(financeBudgets).where(
      inArray(
        financeBudgets.id,
        dropped.map(({ id }) => id),
      ),
    );
  if (!next.size) return;
  const categories = await tx
    .select({ id: financeCategories.id, name: financeCategories.name })
    .from(financeCategories)
    .where(
      and(eq(financeCategories.userId, userId), inArray(financeCategories.id, [...next.keys()])),
    )
    .orderBy(financeCategories.id);
  for (const { id: categoryId, name: category } of categories) {
    const limit = next.get(categoryId) ?? 0;
    // A limit keeps its row when its category was renamed or was only ever a label.
    const current =
      limits.find((row) => row.categoryId === categoryId) ??
      limits.find((row) => !row.categoryId && row.category === category);
    if (!current)
      await tx
        .insert(financeBudgets)
        .values({ category, categoryId, limit, month, userId })
        .onConflictDoUpdate({
          set: { categoryId, limit, updatedAt },
          target: [financeBudgets.userId, financeBudgets.category, financeBudgets.month],
        });
    else if (current.limit !== limit || !current.categoryId)
      await tx
        .update(financeBudgets)
        .set({ categoryId, limit, updatedAt })
        .where(eq(financeBudgets.id, current.id));
  }
}
