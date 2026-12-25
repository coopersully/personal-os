import { z } from "zod";
import { idSchema, isoDateTimeSchema } from "../common.js";
import { financeAccountRoleSchema } from "./account-role.js";
import { financeMutationMetaSchema, financeProvenanceSchema } from "./common.js";
import { financeConfirmObligationPlanningEvidenceInputSchema } from "./planning-evidence.js";

export const financeEconomicEventKindSchema = z.enum([
  "purchase",
  "income",
  "transfer",
  "reimbursement",
  "refund",
  "reversal",
  "duplicate",
  "split",
  "other",
]);

export const financeEconomicEventSchema = z.object({
  createdAt: isoDateTimeSchema,
  id: idSchema,
  kind: financeEconomicEventKindSchema,
  stableKey: z.string().trim().min(1).max(500),
  updatedAt: isoDateTimeSchema,
  userId: idSchema,
});
export type FinanceEconomicEvent = z.infer<typeof financeEconomicEventSchema>;

export const financeTransactionRelationshipSchema = z.object({
  createdAt: isoDateTimeSchema,
  eventId: idSchema,
  id: idSchema,
  provenance: financeProvenanceSchema,
  rationale: z.string().trim().min(1).max(1_000),
  relationship: z.enum(["transfer", "reimbursement", "refund", "reversal", "duplicate", "split"]),
  transactionIds: z.array(idSchema).min(2).max(100),
});
export type FinanceTransactionRelationship = z.infer<typeof financeTransactionRelationshipSchema>;

export const financeTransactionRevisionSchema = z.object({
  changes: z.record(z.string(), z.unknown()),
  createdAt: isoDateTimeSchema,
  id: idSchema,
  provenance: financeProvenanceSchema,
  transactionId: idSchema,
  version: z.number().int().positive(),
});
export type FinanceTransactionRevision = z.infer<typeof financeTransactionRevisionSchema>;

export const financeClassificationSchema = z.object({
  categoryId: idSchema,
  confidence: z.number().min(0).max(1),
  meaning: z.string().trim().min(1).max(500),
  provenance: financeProvenanceSchema,
  rationale: z.string().trim().min(1).max(1_000),
  transactionId: idSchema,
});
export type FinanceClassification = z.infer<typeof financeClassificationSchema>;

export const classifyFinanceTransactionsInputSchema = z
  .object({
    classifications: z
      .array(
        z.object({
          expectedEditRevision: z
            .string()
            .regex(/^[0-9a-f]{64}$/)
            .optional(),
          expectedTransactionUpdatedAt: isoDateTimeSchema.optional(),
          categoryId: idSchema,
          confidence: z.number().min(0).max(1),
          meaning: z.string().trim().min(1).max(500),
          rationale: z.string().trim().min(1).max(1_000),
          transactionId: idSchema,
        }),
      )
      .min(1)
      .max(100),
  })
  .and(financeMutationMetaSchema);
export type ClassifyFinanceTransactionsInput = z.infer<
  typeof classifyFinanceTransactionsInputSchema
>;

export const financeLinkEditsSchema = z
  .array(
    z.object({
      transactionId: idSchema,
      expectedEditRevision: z.string().regex(/^[0-9a-f]{64}$/),
      expectedTransactionUpdatedAt: isoDateTimeSchema,
    }),
  )
  .min(2)
  .max(100);

export const linkFinanceTransactionsInputSchema = z
  .object({
    rationale: z.string().trim().min(1).max(1_000),
    relationship: z.enum(["transfer", "reimbursement", "refund", "reversal", "duplicate"]),
    transactionIds: z.array(idSchema).min(2).max(100),
    expectedEdits: financeLinkEditsSchema,
  })
  .and(financeMutationMetaSchema);
export type LinkFinanceTransactionsInput = z.infer<typeof linkFinanceTransactionsInputSchema>;

export const splitFinanceTransactionInputSchema = z
  .object({
    expectedEditRevision: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .optional(),
    expectedTransactionUpdatedAt: isoDateTimeSchema.optional(),
    parts: z
      .array(
        z.object({
          amount: z.number().finite().positive(),
          categoryId: idSchema,
          meaning: z.string().trim().min(1).max(500),
          notes: z.string().trim().max(4_000).nullable(),
        }),
      )
      .min(2)
      .max(100),
    transactionId: idSchema,
  })
  .and(financeMutationMetaSchema.required({ expectedVersion: true }));
export type SplitFinanceTransactionInput = z.infer<typeof splitFinanceTransactionInputSchema>;

export const startFinanceAccountConnectionInputSchema = z.object({
  idempotencyKey: z.string().trim().min(1).max(200),
  provider: z.literal("plaid"),
});
export type StartFinanceAccountConnectionInput = z.infer<
  typeof startFinanceAccountConnectionInputSchema
>;

const financeAccountChanges = z.object({
  expectedUpdatedAt: isoDateTimeSchema.optional(),
  balance: z.number().finite().nullable().optional(),
  /** Owner may give a hand-entered or export account without a currency one, once. */
  currencyCode: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .optional(),
  includeInPlanning: z.boolean().optional(),
  institution: z.string().trim().min(1).max(160).optional(),
  kind: z.enum(["cash", "investment", "debt", "other"]).optional(),
  name: z.string().trim().min(1).max(160).optional(),
  ownershipShare: z.number().finite().gt(0).max(1).nullable().optional(),
  ownershipType: z.enum(["individual", "joint", "unknown"]).optional(),
  /** Confirms what the account is and sets its kind to match; null returns it to nohmi's guess. */
  role: financeAccountRoleSchema.nullable().optional(),
  /** Only for a vault: the account it lives inside. */
  parentAccountId: idSchema.nullable().optional(),
  purposeCategoryId: idSchema.nullable().optional(),
  /** Blank clears the notes. */
  notes: z
    .string()
    .trim()
    .max(2000)
    .transform((value) => value || null)
    .nullable()
    .optional(),
});
export const updateFinanceAccountInputSchema = financeAccountChanges.and(financeMutationMetaSchema);
/** Only the owner may set the currency of an account that has none. */
export const updateFinanceAccountAgentInputSchema = financeAccountChanges
  .omit({ currencyCode: true })
  .and(financeMutationMetaSchema);
export type UpdateFinanceAccountInput = z.infer<typeof updateFinanceAccountInputSchema>;

export const disconnectFinanceAccountInputSchema = financeMutationMetaSchema
  .pick({ idempotencyKey: true })
  .extend({
    /** The person says the account no longer exists: also leave it out of planning and totals. */
    closed: z.boolean().optional(),
  });
export type DisconnectFinanceAccountInput = z.infer<typeof disconnectFinanceAccountInputSchema>;

export const removeFinanceTransactionInputSchema = financeMutationMetaSchema
  .pick({ idempotencyKey: true })
  .extend({
    expectedEditRevision: z.string().regex(/^[0-9a-f]{64}$/u),
    expectedTransactionUpdatedAt: isoDateTimeSchema,
  });
export type RemoveFinanceTransactionInput = z.infer<typeof removeFinanceTransactionInputSchema>;

export const financeRuleSchema = z.object({
  category: z.string().trim().min(1).max(80),
  createdAt: isoDateTimeSchema,
  id: idSchema,
  merchant: z.string().trim().min(1).max(240),
  updatedAt: isoDateTimeSchema,
});
export type FinanceRule = z.infer<typeof financeRuleSchema>;

export const previewFinanceRuleInputSchema = z.union([
  z.object({
    category: z.string().trim().min(1).max(80),
    merchant: z.string().trim().min(1).max(240),
    operation: z.literal("create"),
  }),
  z
    .object({
      category: z.string().trim().min(1).max(80).optional(),
      merchant: z.string().trim().min(1).max(240).optional(),
      operation: z.literal("update"),
      ruleId: idSchema,
    })
    .refine((input) => input.category !== undefined || input.merchant !== undefined, {
      message: "Provide a category or merchant to update.",
    }),
  z.object({
    operation: z.literal("remove"),
    ruleId: idSchema,
  }),
]);
export type PreviewFinanceRuleInput = z.infer<typeof previewFinanceRuleInputSchema>;
export type FinanceRulePreview = {
  category: string | null;
  merchant: string;
  prior: FinanceRule | null;
  revision: string;
  matches: number;
  conflicts: number;
  undo: string;
};
const ruleKeys = {
  idempotencyKey: z.string().trim().min(1).max(200),
  rulePreviewRevision: z.string().regex(/^[a-f0-9]{64}$/),
};
export const manageFinanceRuleInputSchema = z.union([
  previewFinanceRuleInputSchema.options[0].safeExtend(ruleKeys),
  previewFinanceRuleInputSchema.options[1].safeExtend(ruleKeys),
  previewFinanceRuleInputSchema.options[2].safeExtend(ruleKeys),
]);
export type ManageFinanceRuleInput = z.infer<typeof manageFinanceRuleInputSchema>;

const changeRecurringStatusSchema = z.object({
  expectedRevision: z.int().positive(),
  idempotencyKey: z.string().trim().min(1).max(200),
  itemId: idSchema,
  itemType: z.enum(["income", "obligation"]),
  operation: z.enum(["pause", "resume", "cancel"]),
});
const confirmRecurringCostSchema = financeConfirmObligationPlanningEvidenceInputSchema
  .omit({ obligationId: true })
  .extend({
    idempotencyKey: z.string().trim().min(1).max(200),
    itemId: idSchema,
    itemType: z.literal("obligation"),
    operation: z.literal("confirm_cost"),
  });
export const manageFinanceRecurringItemInputSchema = z.discriminatedUnion("operation", [
  changeRecurringStatusSchema,
  confirmRecurringCostSchema,
]);
/** Only the owner may also change what a bill is expected to cost. */
export const manageFinanceRecurringItemAgentInputSchema = z.discriminatedUnion("operation", [
  changeRecurringStatusSchema,
  confirmRecurringCostSchema.omit({ newAmountCents: true }),
]);
export type ManageFinanceRecurringItemInput = z.infer<typeof manageFinanceRecurringItemInputSchema>;

export const financeAccountConnectionSchema = z.object({
  accountIds: z.array(idSchema),
  externalHandoff: z
    .object({
      artifact: z.string().trim().min(1).max(4_000),
      expiresAt: isoDateTimeSchema.nullable(),
      provider: z.string().min(1).max(120),
    })
    .nullable(),
  id: idSchema,
  lastError: z
    .object({
      code: z.string().min(1).max(120),
      message: z.string().min(1).max(2_000),
      retryable: z.boolean(),
    })
    .nullable(),
  provider: z.string().min(1).max(120),
  status: z.enum(["pending", "connected", "needs_reauth", "failed", "disconnected"]),
  updatedAt: isoDateTimeSchema,
});
export type FinanceAccountConnection = z.infer<typeof financeAccountConnectionSchema>;
