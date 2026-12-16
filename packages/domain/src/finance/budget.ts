import { z } from "zod";
import { actorTypeSchema, idSchema, isoDateTimeSchema } from "../common.js";
import { financeMutationMetaSchema, financePositiveMoneySchema } from "./common.js";
import {
  financeConfirmGoalPlanningEvidenceInputSchema,
  financeGoalPlanningEvidenceSchema,
  financePlanningEvidenceUnknownReasonSchema,
} from "./planning-evidence.js";

export const financeMonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

const goalProgressSchema = z.discriminatedUnion("state", [
  z.object({
    state: z.literal("applicable"),
    evidenceId: idSchema,
    amountCents: z.number().int().nonnegative(),
    currencyCode: z.string().regex(/^[A-Z]{3}$/),
    asOf: z.iso.date(),
    version: z.number().int().positive(),
  }),
  z.object({ state: z.literal("unknown"), reason: financePlanningEvidenceUnknownReasonSchema }),
]);

/** Saved on the first setup resource. An unavailable read is an explicit choice to allocate nothing. */
export const setupGoalReviewSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("without_goals") }).strict(),
  z
    .object({
      mode: z.enum(["reviewed", "without_unverified"]),
      goals: z
        .array(
          z.object({
            id: idSchema,
            version: z.number().int().positive(),
            progress: goalProgressSchema,
          }),
        )
        .max(500),
    })
    .strict(),
]);
export type SetupGoalReview = z.infer<typeof setupGoalReviewSchema>;

export const financeBudgetResourceSchema = z.object({
  amount: financePositiveMoneySchema,
  description: z.string().trim().min(1).max(500).optional(),
  key: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .refine((value) => value.length <= 120, "Use at most 120 characters."),
  kind: z.enum(["income", "reserve_draw", "borrowing", "other"]),
  sourceId: idSchema.optional(),
  payday: z.boolean().optional(),
  setupGoals: setupGoalReviewSchema.optional(),
  setupRevision: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
});
export type FinanceBudgetResource = z.infer<typeof financeBudgetResourceSchema>;

/** The part of a budget a line belongs to: bills, everyday spending, or money set aside. */
export const financeBudgetLineGroupSchema = z.enum(["fixed", "flexible", "saving"]);
export type FinanceBudgetLineGroup = z.infer<typeof financeBudgetLineGroupSchema>;

const allocationBase = z.object({
  amount: financePositiveMoneySchema,
  /** Why the line is this amount, in plain words. */
  description: z.string().trim().min(1).max(500).optional(),
  group: financeBudgetLineGroupSchema.optional(),
  key: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .refine((value) => value.length <= 120, "Use at most 120 characters."),
});

export const financeBudgetAllocationSchema = z.discriminatedUnion("kind", [
  allocationBase.extend({
    categoryId: idSchema.optional(),
    kind: z.literal("spending"),
    legacyCategory: z.string().trim().min(1).max(240).optional(),
    /** Money put aside each month for a yearly or quarterly bill; rollover settings treat it apart. */
    setAside: z.boolean().optional(),
    /** The recurring bill this reserve is intended to pay, independent of the display name. */
    obligationId: idSchema.optional(),
  }),
  allocationBase.extend({ goalId: idSchema.optional(), kind: z.literal("savings") }),
  allocationBase.extend({ accountId: idSchema, kind: z.literal("debt") }),
  allocationBase.extend({ goalId: idSchema, kind: z.literal("goal") }),
  allocationBase.extend({ kind: z.literal("buffer") }),
]);
export type FinanceBudgetAllocation = z.infer<typeof financeBudgetAllocationSchema>;

function roundCents(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export const financeBudgetVersionSchema = z
  .object({
    allocatedTotal: financePositiveMoneySchema,
    allocations: z.array(financeBudgetAllocationSchema).max(500),
    approvedAt: isoDateTimeSchema.nullable(),
    assumptions: z.array(z.string().trim().min(1).max(1_000)).max(100),
    balanceDelta: z.number().finite(),
    createdAt: isoDateTimeSchema,
    /** Who drafted this version: the person in the app, or an agent such as their Claude. */
    createdByActorType: actorTypeSchema.nullable().optional(),
    effectiveFrom: financeMonthSchema,
    expectedResources: financePositiveMoneySchema,
    id: idSchema,
    profileVersionId: idSchema.nullable().optional(),
    planId: idSchema,
    rationale: z.string().trim().min(1).max(4_000),
    resources: z.array(financeBudgetResourceSchema).max(100),
    status: z.enum(["incomplete", "proposed", "active", "retired"]),
    version: z.number().int().positive(),
  })
  .superRefine((value, context) => {
    const resourceTotal = roundCents(
      value.resources.reduce((total, resource) => total + resource.amount, 0),
    );
    const allocationTotal = roundCents(
      value.allocations.reduce((total, allocation) => total + allocation.amount, 0),
    );
    const balances =
      resourceTotal === roundCents(value.expectedResources) &&
      allocationTotal === roundCents(value.allocatedTotal) &&
      roundCents(resourceTotal - allocationTotal) === roundCents(value.balanceDelta) &&
      (value.status === "incomplete" ||
        (roundCents(value.balanceDelta) === 0 &&
          value.resources.length > 0 &&
          value.allocations.length > 0));

    if (!balances) {
      context.addIssue({
        code: "custom",
        message: "Budget resources and allocations must balance to the cent.",
        path: ["balanceDelta"],
      });
    }
  });
export type FinanceBudgetVersion = z.infer<typeof financeBudgetVersionSchema>;

export const createFinanceBudgetVersionInputSchema = z
  .object({
    allocations: z.array(financeBudgetAllocationSchema).max(500),
    assumptions: z.array(z.string().trim().min(1).max(1_000)).max(100),
    effectiveFrom: financeMonthSchema,
    status: z.enum(["incomplete", "proposed"]).optional(),
    name: z.string().trim().min(1).max(160).default("Monthly plan"),
    rationale: z.string().trim().min(1).max(4_000),
    resources: z.array(financeBudgetResourceSchema).max(100),
  })
  .refine(
    (value) =>
      value.status === "incomplete" || (value.resources.length > 0 && value.allocations.length > 0),
    "A complete plan needs explicit resources and allocations.",
  )
  .and(financeMutationMetaSchema);
export type CreateFinanceBudgetVersionInput = z.infer<typeof createFinanceBudgetVersionInputSchema>;

export const reviseFinanceBudgetInputSchema = createFinanceBudgetVersionInputSchema.and(
  z.object({
    planId: idSchema,
    expectedVersion: z.number().int().positive(),
  }),
);
export type ReviseFinanceBudgetInput = z.infer<typeof reviseFinanceBudgetInputSchema>;

export const approveFinanceBudgetInputSchema = financeMutationMetaSchema.and(
  z.object({
    approvalSource: z.enum(["user_instruction", "agent_self_approval"]),
    budgetVersionId: idSchema,
    expectedProfileVersionId: idSchema.nullable().optional(),
    expectedVersion: z.number().int().positive(),
  }),
);
export type ApproveFinanceBudgetInput = z.infer<typeof approveFinanceBudgetInputSchema>;

export const financeGoalSchema = z.object({
  progress: goalProgressSchema.optional(),
  planningEvidence: financeGoalPlanningEvidenceSchema.nullable().optional(),
  createdAt: isoDateTimeSchema,
  currentAmount: financePositiveMoneySchema,
  deadline: z.iso.date().nullable(),
  id: idSchema,
  name: z.string().trim().min(1).max(240),
  priority: z.enum(["low", "medium", "high"]),
  status: z.enum(["active", "completed", "paused", "removed"]),
  targetAmount: financePositiveMoneySchema,
  updatedAt: isoDateTimeSchema,
  version: z.number().int().positive(),
});
export type FinanceGoal = z.infer<typeof financeGoalSchema>;

export const manageFinanceGoalInputSchema = z.discriminatedUnion("operation", [
  financeConfirmGoalPlanningEvidenceInputSchema.extend({
    operation: z.literal("confirm_progress"),
    idempotencyKey: z.string().min(1).max(200),
  }),
  z.object({
    deadline: z.iso.date().nullable(),
    idempotencyKey: z.string().min(1).max(200),
    name: z.string().trim().min(1).max(240),
    operation: z.literal("create"),
    priority: z.enum(["low", "medium", "high"]),
    targetAmount: financePositiveMoneySchema,
  }),
  z.object({
    changes: z
      .object({
        deadline: z.iso.date().nullable().optional(),
        name: z.string().trim().min(1).max(240).optional(),
        priority: z.enum(["low", "medium", "high"]).optional(),
        targetAmount: financePositiveMoneySchema.optional(),
      })
      .refine((changes) => Object.keys(changes).length > 0, "Provide at least one goal change."),
    expectedVersion: z.number().int().positive(),
    goalId: idSchema,
    idempotencyKey: z.string().min(1).max(200),
    operation: z.literal("update"),
  }),
  z.object({
    expectedVersion: z.number().int().positive(),
    goalId: idSchema,
    idempotencyKey: z.string().min(1).max(200),
    operation: z.enum(["complete", "pause", "resume", "remove"]),
  }),
]);
export type ManageFinanceGoalInput = z.infer<typeof manageFinanceGoalInputSchema>;
