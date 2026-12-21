import {
  type Database,
  financeBudgetAllocations,
  financeGoals,
  goals,
} from "@personal-os/database";
import { eq } from "drizzle-orm";
import { type FinanceGoalAssociation, planFinanceGoalMapping } from "./finance-mapping.js";

/** Internal read-only adapter. Caller must authorize Finance access before invoking.
 * A repeatable-read transaction keeps the dry run coherent with concurrent Finance edits.
 * Does not rewrite references: Knowledge keeps canonical Goal IDs; Finance evidence keeps Finance IDs.
 */
export async function readFinanceGoalMapping(
  db: Database,
  ownerId: string,
  associations: FinanceGoalAssociation[] = [],
) {
  return db.transaction(
    async (tx) => {
      const canonical = await tx.select().from(goals).where(eq(goals.userId, ownerId));
      const finance = await tx.select().from(financeGoals).where(eq(financeGoals.userId, ownerId));
      const allocations = await tx
        .select()
        .from(financeBudgetAllocations)
        .where(eq(financeBudgetAllocations.userId, ownerId));
      return planFinanceGoalMapping({
        ownerId,
        goals: canonical,
        financeGoals: finance,
        allocations,
        associations,
      });
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}
