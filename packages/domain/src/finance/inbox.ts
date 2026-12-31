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

/** The category an open case proposes, bound to the revisions the person would be answering. */
export type FinanceCategoryProposal = {
  id: string;
  revision: string;
  transaction: NonNullable<FinanceInboxCase["context"]>;
  proposal: Extract<FinanceReviewResolution, { categoryId: string }>;
  /** What the person already said about it, while the case waits on that note. */
  note?: string | undefined;
};
/** An open case that one yes or no can settle, or null when it needs more than that. */
export function financeCategoryProposal(item: FinanceInboxCase): FinanceCategoryProposal | null {
  const proposal = financeReviewResolutionSchema.safeParse(item.proposedResolution).data;
  if (
    item.status !== "open" ||
    !item.revision ||
    !item.context?.revision ||
    !proposal ||
    !("categoryId" in proposal)
  )
    return null;
  const note =
    item.resolution?.type === "clarify" && typeof item.resolution.clarification === "string"
      ? item.resolution.clarification
      : undefined;
  return { id: item.id, revision: item.revision, transaction: item.context, proposal, note };
}

/** Every record in a batch is visible on its card, so a batch never outgrows one. */
export const FINANCE_BATCH_LIMIT = 5;

/**
 * Groups Finance choices that one answer can honestly settle: the same merchant, account,
 * direction, currency and proposed resolution. A choice with the person's own note, or a
 * transaction that is still pending, always stands alone. Groups keep the queue's order.
 */
export function groupFinanceDecisions<Row extends FinanceCategoryProposal>(
  rows: readonly Row[],
): Row[][] {
  const groups: Row[][] = [];
  const open = new Map<string, Row[]>();
  for (const row of rows) {
    const { transaction: tx, proposal } = row;
    if (row.note || tx.pending !== false) {
      groups.push([row]);
      continue;
    }
    const key = JSON.stringify([
      tx.merchant.trim().toLowerCase(),
      tx.accountId,
      tx.direction,
      tx.currencyCode,
      Object.entries(proposal).sort(([left], [right]) => left.localeCompare(right)),
    ]);
    const group = open.get(key);
    if (group && group.length < FINANCE_BATCH_LIMIT) group.push(row);
    else {
      const next = [row];
      open.set(key, next);
      groups.push(next);
    }
  }
  return groups;
}

/**
 * Undo one Finance Inbox answer shortly after it was given. expectedRevision is the resolved
 * case's revision, as get_finance_review_history_item returns it; it also names the undo for
 * safe retries. Only a decline or a category answer that recorded an exact inverse can be undone.
 */
export const undoFinanceReviewAnswerInputSchema = z
  .object({ expectedRevision: z.string().regex(/^[1-9]\d{0,18}$/) })
  .strict();
export type UndoFinanceReviewAnswerInput = z.infer<typeof undoFinanceReviewAnswerInputSchema>;
export type FinanceReviewAnswerUndo = {
  reviewId: string;
  status: "open" | "deferred";
  revision: string;
  /** The category put back on the transaction; null when the answer changed no category. */
  category: { before: string | null; after: string | null } | null;
};
/** Read from a resolved case's provenance: when, if ever, its answer can still be undone. */
export function financeReviewUndoUntil(
  item: Pick<FinanceReviewHistoryItem, "status" | "resolutionProvenance">,
): string | null {
  const undo = item.resolutionProvenance?.undo;
  return item.status === "resolved" &&
    undo &&
    typeof undo === "object" &&
    "until" in undo &&
    typeof undo.until === "string"
    ? undo.until
    : null;
}
