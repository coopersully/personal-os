import type { FinanceSafeChange } from "@personal-os/domain";

export function monthlyBudgetImpact(
  month: string,
  replace: boolean,
  incoming: readonly { categoryId: string; limit: number }[],
  categories: readonly { id: string; name: string }[],
  existing: readonly { id: string; category: string; limit: number }[],
) {
  const names = new Map(categories.map((row) => [row.id, row.name]));
  const before = new Map(existing.map((row) => [row.category, row.limit]));
  const changes: FinanceSafeChange[] = [];
  let totalCents = 0;
  for (const item of incoming) {
    const category = names.get(item.categoryId);
    if (!category) throw new Error("Missing reviewed budget category");
    const prior = before.get(category);
    before.delete(category);
    totalCents += Math.round(item.limit * 100);
    changes.push({
      entityId: item.categoryId,
      entityType: "finance_budget",
      summary:
        prior === undefined
          ? `Set ${month} ${category} allocation to $${item.limit.toFixed(2)} (${incoming.length} allocations).`
          : `Change ${month} ${category} from $${(prior / 100).toFixed(2)} to $${item.limit.toFixed(2)}.`,
    });
  }
  for (const row of existing) {
    if (!before.has(row.category)) continue;
    if (!replace) totalCents += row.limit;
    changes.push({
      entityId: row.id,
      entityType: "finance_budget",
      summary: `${replace ? "Remove" : "Keep"} ${month} ${row.category} allocation of $${(row.limit / 100).toFixed(2)}.`,
    });
  }
  return { changes, total: totalCents / 100 };
}
