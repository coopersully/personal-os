import { type FinanceTransaction, toCents } from "@personal-os/domain";

/** Use the entire breakdown before display filters. A filtered share cannot
 * change the category of a whole transaction. */
export function allocatedCategory(item: Pick<FinanceTransaction, "amount" | "allocations">) {
  if (!item.allocations?.length) return null;
  const parts = item.allocations.filter((part) => part.state === "active");
  const first = parts[0];
  if (!first) return { id: null, name: null };
  if (parts.reduce((sum, part) => sum + toCents(part.amount), 0) !== toCents(Math.abs(item.amount)))
    return { id: null, name: "Incomplete split" };
  if (parts.some((part) => part.categoryId !== first.categoryId))
    return { id: null, name: "Mixed categories" };
  return { id: first.categoryId, name: first.categoryName ?? null };
}
