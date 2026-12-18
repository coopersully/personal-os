import { type Database, financeBudgetPlans, financeBudgetVersions } from "@personal-os/database";
import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";

export function approvedBudgetVersion() {
  return and(
    inArray(financeBudgetVersions.status, ["active", "retired"]),
    isNotNull(financeBudgetVersions.approvedAt),
    eq(financeBudgetVersions.balanceDelta, 0),
    eq(financeBudgetVersions.expectedResources, financeBudgetVersions.allocatedTotal),
  );
}

export function latestBudgetApprovalFirst() {
  return [
    desc(financeBudgetVersions.approvedAt),
    desc(financeBudgetVersions.version),
    desc(financeBudgetVersions.id),
  ];
}

/** Approval of a later month retires its predecessor without revoking that month's approval. */
export async function selectApplicableBudgetVersion(
  reader: Pick<Database, "select">,
  userId: string,
  month: string,
) {
  const [current] = await reader
    .select({ version: financeBudgetVersions })
    .from(financeBudgetVersions)
    .innerJoin(
      financeBudgetPlans,
      and(
        eq(financeBudgetPlans.id, financeBudgetVersions.planId),
        eq(financeBudgetPlans.userId, userId),
      ),
    )
    .where(
      and(
        eq(financeBudgetVersions.userId, userId),
        eq(financeBudgetPlans.status, "active"),
        approvedBudgetVersion(),
        eq(financeBudgetVersions.effectiveFrom, month),
      ),
    )
    .orderBy(...latestBudgetApprovalFirst())
    .limit(1);
  return current?.version;
}
