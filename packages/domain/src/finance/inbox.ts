import { z } from "zod";
import { idSchema, isoDateTimeSchema } from "../common.js";
import { financePositiveMoneySchema } from "./common.js";
import { financeLinkEditsSchema } from "./ledger.js";

export const financeReviewReasonSchema = z.enum([
  "merchant_identity",
  "category_ambiguity",
  "possible_duplicate",
  "possible_transfer",
  "reimbursement",
  "refund_or_reversal",
  "unusual_amount",
  "missing_provenance",
  "source_freshness",
  "recurring_status",
  "budget_variance",
  "profile_fact",
  "card_purpose_mismatch",
]);
export type FinanceReviewReason = z.infer<typeof financeReviewReasonSchema>;

const financeSourceRevision = z.string().regex(/^[1-9]\d{0,18}$/);
export const financeInboxCaseSchema = z.object({
  revision: z
    .string()
    .regex(/^[1-9]\d{0,18}$/)
    .optional(),
  transactionId: idSchema.optional(),
  context: z
    .object({
      revision: financeSourceRevision.optional(),
      accountId: idSchema,
      accountName: z.string(),
      institution: z.string(),
      merchant: z.string(),
      date: z.iso.date(),
      amount: z.number(),
      currencyCode: z.string().nullable(),
      direction: z.enum(["income", "expense", "transfer"]),
      pending: z.boolean(),
    })
    .optional(),
  prompt: z.string().optional(),
  economicEventId: idSchema,
  evidence: z.record(z.string(), z.unknown()),
  firstSeenAt: isoDateTimeSchema,
  id: idSchema,
  impactAmount: financePositiveMoneySchema,
  lastSeenAt: isoDateTimeSchema,
  proposedResolution: z.record(z.string(), z.unknown()).nullable(),
  reason: financeReviewReasonSchema,
  reopenedFromId: idSchema.nullable(),
  resolution: z.record(z.string(), z.unknown()).nullable().optional(),
  resolvedAt: isoDateTimeSchema.nullable(),
  stableKey: z.string().trim().min(1).max(500),
  status: z.enum(["open", "deferred", "resolved"]),
});
export type FinanceInboxCase = z.infer<typeof financeInboxCaseSchema>;

export const financeReviewHistoryQuerySchema = z
  .object({
    cursor: idSchema.optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();
export type FinanceReviewHistoryQuery = z.infer<typeof financeReviewHistoryQuerySchema>;

export type FinanceReviewHistoryItem = Omit<FinanceInboxCase, "economicEventId"> & {
  economicEventId: string | null;
  resolutionProvenance: Record<string, unknown> | null;
  archived?: boolean;
  relatedTransactionAvailable?: boolean;
  retainedQuestions?: { id: string; prompt: string; state: string }[];
  retainedAnswers?: { id: string; text: string; sourceKind: string; recordedAt: string }[];
};
export type FinanceReviewHistorySummary = Pick<
  FinanceInboxCase,
  "context" | "firstSeenAt" | "id" | "reason" | "resolvedAt" | "status"
> & { transactionId: string; archived?: boolean };
export type FinanceReviewHistoryPage = {
  items: FinanceReviewHistorySummary[];
  nextCursor: string | null;
};

export const financeReviewResolutionSchema = z.discriminatedUnion("type", [
  z.object({ categoryId: idSchema, type: z.literal("confirm_classification") }),
  z.object({
    categoryId: idSchema,
    meaning: z.string().trim().min(1).max(500),
    type: z.literal("classify_transaction"),
  }),
  z.object({
    relatedTransactionId: idSchema,
    relationship: z.enum(["transfer", "reimbursement", "refund", "reversal", "duplicate"]),
    type: z.literal("link_transactions"),
  }),
  z.object({
    changes: z.record(z.string(), z.unknown()),
    type: z.literal("update_profile"),
  }),
  z.object({ rationale: z.string().trim().min(1).max(1_000), type: z.literal("dismiss") }),
  z.object({ clarification: z.string().trim().min(1).max(1_000), type: z.literal("clarify") }),
]);
export type FinanceReviewResolution = z.infer<typeof financeReviewResolutionSchema>;

export const answerFinanceReviewInputSchema = z.object({
  expectedEdits: financeLinkEditsSchema.optional(),
  expectedTransactionRevision: financeSourceRevision.optional(),
  expectedRevision: z
    .string()
    .regex(/^[1-9]\d{0,18}$/)
    .optional(),
  answer: z.string().trim().min(1).max(10_000),
  idempotencyKey: z.string().trim().min(1).max(200),
  resolution: financeReviewResolutionSchema,
});
export type AnswerFinanceReviewInput = z.infer<typeof answerFinanceReviewInputSchema>;
