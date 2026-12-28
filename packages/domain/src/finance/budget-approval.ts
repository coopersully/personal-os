import { z } from "zod";
import { type FinanceBudgetVersion, financeBudgetVersionSchema } from "./budget.js";
import type { FinanceToolResult } from "./common.js";

/** Setup retains only the opaque retry keys, or the exact agent proposal ID. */
export const financeSetupBudgetIntentSchema = z.union([
  z.strictObject({ create: z.uuid(), approve: z.uuid() }),
  z.strictObject({ agentVersionId: z.uuid(), approve: z.uuid() }),
]);
export type FinanceSetupBudgetIntent = z.infer<typeof financeSetupBudgetIntentSchema>;

export const financeSetupBudgetRecoverySchema = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("missing") }),
  z.strictObject({ state: z.literal("changed"), versionId: z.uuid() }),
  z.strictObject({
    state: z.literal("active"),
    month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/u),
  }),
  z.strictObject({ state: z.literal("proposal"), budget: financeBudgetVersionSchema }),
]);
export type FinanceSetupBudgetRecovery = z.infer<typeof financeSetupBudgetRecoverySchema>;

/** Month-specific approved plan context; category limits are a separate projection. */
export const financeBudgetPlanSummarySchema = z.object({
  id: z.uuid(),
  planId: z.uuid(),
  version: z.int().positive(),
  effectiveFrom: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/u),
  status: z.enum(["active", "retired", "proposed", "incomplete"]),
  approvedAt: z.iso.datetime().nullable(),
  profileVersionId: z.uuid().nullable(),
  expectedResources: z.number().finite(),
  allocatedTotal: z.number().finite(),
  spendingTotal: z.number().finite(),
});
export const financeBudgetPlanContextSchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/u),
  timezone: z.string(),
  state: z.enum(["approved", "missing"]),
  recovery: z.enum(["none", "create_proposal", "review_proposal", "revise_proposal"]),
  current: financeBudgetPlanSummarySchema.nullable(),
  previous: financeBudgetPlanSummarySchema.nullable(),
  upcoming: financeBudgetPlanSummarySchema.nullable(),
});
export type FinanceBudgetPlanContext = z.infer<typeof financeBudgetPlanContextSchema>;

export const financeBudgetApprovalReadinessSchema = z.object({
  ready: z.boolean(),
  code: z.enum([
    "ready",
    "no_budget",
    "not_proposed",
    "invalid_budget",
    "profile_changed",
    "superseded",
  ]),
  recovery: z.enum(["approve", "create_proposal", "revise_proposal", "refresh_plan", "none"]),
  message: z.string(),
  budgetVersionId: z.string().nullable(),
  latestBudgetVersionId: z.string().nullable(),
  currentProfileVersionId: z.string().nullable(),
});
export type FinanceBudgetApprovalReadiness = z.infer<typeof financeBudgetApprovalReadinessSchema>;
export type FinanceBudgetReadResult = FinanceToolResult<FinanceBudgetVersion | null> & {
  approvalReadiness: FinanceBudgetApprovalReadiness;
  planContext?: FinanceBudgetPlanContext;
};

/** Data prerequisites only. Approval still checks authenticated authority and locks current state. */
export function getFinanceBudgetApprovalReadiness(input: {
  budget: FinanceBudgetVersion | null;
  currentProfileVersionId: string | null;
  latestBudgetVersionId: string | null;
  /** A later profile version that changed nothing a budget is built from. */
  budgetFactsUnchanged?: boolean;
}): FinanceBudgetApprovalReadiness {
  const { budget, currentProfileVersionId, latestBudgetVersionId } = input;
  const base = {
    budgetVersionId: budget?.id ?? null,
    currentProfileVersionId,
    latestBudgetVersionId,
  };
  const blocked = (
    code: FinanceBudgetApprovalReadiness["code"],
    recovery: FinanceBudgetApprovalReadiness["recovery"],
    message: string,
  ): FinanceBudgetApprovalReadiness => ({ ...base, ready: false, code, recovery, message });
  if (!budget)
    return blocked("no_budget", "create_proposal", "Create a budget proposal before approving.");
  if (budget.id !== latestBudgetVersionId)
    return blocked(
      "superseded",
      "refresh_plan",
      "Review the latest budget revision before approving.",
    );
  if (budget.status !== "proposed")
    return blocked(
      "not_proposed",
      budget.status === "active" ? "none" : "revise_proposal",
      budget.status === "active"
        ? "This budget is already active."
        : "Create a complete proposal before approving.",
    );
  if (
    !financeBudgetVersionSchema.safeParse(budget).success ||
    [...budget.resources, ...budget.allocations].some(
      ({ amount }) => Math.abs(amount * 100 - Math.round(amount * 100)) > 0.000001,
    )
  )
    return blocked(
      "invalid_budget",
      "revise_proposal",
      "Review resources and allocations. The proposal must be complete and balance to the cent.",
    );
  if ((budget.profileVersionId ?? null) !== currentProfileVersionId && !input.budgetFactsUnchanged)
    return blocked(
      "profile_changed",
      "revise_proposal",
      "Your financial profile changed. Review and save a new proposal using the current profile.",
    );
  return {
    ...base,
    ready: true,
    code: "ready",
    recovery: "approve",
    message:
      "Ready to approve this version. Permission and current revisions are checked again on approval.",
  };
}
