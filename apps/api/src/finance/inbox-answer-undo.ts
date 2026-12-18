import {
  auditEvents,
  financeCategories,
  financeClassificationDecisions,
  financeReviewCases,
  financeTransactionAllocations,
  financeTransactionRevisions,
  financeTransactions,
} from "@personal-os/database";
import {
  DECISION_UNDO_WINDOW_MS,
  type FinanceReviewAnswerUndo,
  type FinanceReviewResolution,
} from "@personal-os/domain";
import { and, eq, inArray, ne, notInArray, sql } from "drizzle-orm";
import { auditValues } from "../audit.js";
import { AppError } from "../errors.js";
import type { FinanceMutationContext, FinanceTransaction } from "./context.js";
import { assertSimpleClassification } from "./ledger-allocations.js";
import { nextFinanceTransactionRevision } from "./transaction-revision-lock.js";

type TransactionRow = typeof financeTransactions.$inferSelect;
type ReviewRow = typeof financeReviewCases.$inferSelect;

/** Every field a category answer changes, so its undo can put each back exactly. */
type LedgerRestore = {
  category: string | null;
  categoryConfidence: number | null;
  categoryDecidedAt: string | null;
  categoryId: string | null;
  categoryRationale: string | null;
  categorySource: TransactionRow["categorySource"];
  needsReview: boolean;
  /** The single personal allocation the answer replaced; null when none existed. */
  allocation: { categoryId: string; rationale: string | null } | null;
  allocationReplaced: boolean;
};

/** Stored in the resolved case's resolutionProvenance under `undo`. */
type AnswerUndo = {
  until: string;
  previous: {
    status: "open" | "deferred";
    resolution: Record<string, unknown> | null;
    resolutionProvenance: Record<string, unknown> | null;
  };
  ledger: {
    appliedCategoryId: string;
    appliedCategory: string;
    classificationDecisionIds: string[];
    revisionVersion: number;
    restore: LedgerRestore;
  } | null;
};

/** Answers with an exact inverse: a decline, or a category with no other ledger effect. */
export const undoableAnswer = (resolution: FinanceReviewResolution) =>
  resolution.type === "dismiss" ||
  resolution.type === "classify_transaction" ||
  resolution.type === "confirm_classification";

/** Captures the transaction's category state before a category answer replaces it. */
export async function captureCategoryRestore(tx: FinanceTransaction, before: TransactionRow) {
  const active = before.pending
    ? []
    : await tx
        .select()
        .from(financeTransactionAllocations)
        .where(
          and(
            eq(financeTransactionAllocations.userId, before.userId),
            eq(financeTransactionAllocations.transactionId, before.id),
            eq(financeTransactionAllocations.state, "active"),
          ),
        );
  const decisions = await tx
    .select({ id: financeClassificationDecisions.id })
    .from(financeClassificationDecisions)
    .where(
      and(
        eq(financeClassificationDecisions.userId, before.userId),
        eq(financeClassificationDecisions.transactionId, before.id),
      ),
    );
  const prior = active[0];
  const restore: LedgerRestore = {
    allocation: prior ? { categoryId: prior.categoryId, rationale: prior.rationale } : null,
    allocationReplaced: !before.pending,
    category: before.category,
    categoryConfidence: before.categoryConfidence,
    categoryDecidedAt: before.categoryDecidedAt?.toISOString() ?? null,
    categoryId: before.categoryId,
    categoryRationale: before.categoryRationale,
    categorySource: before.categorySource,
    needsReview: before.needsReview,
  };
  return { restore, knownDecisionIds: decisions.map((row) => row.id) };
}

/** The classification decisions a category answer just recorded, so undo can retract them. */
export async function newClassificationDecisions(
  tx: FinanceTransaction,
  transaction: Pick<TransactionRow, "id" | "userId">,
  known: string[],
) {
  const rows = await tx
    .select({ id: financeClassificationDecisions.id })
    .from(financeClassificationDecisions)
    .where(
      and(
        eq(financeClassificationDecisions.userId, transaction.userId),
        eq(financeClassificationDecisions.transactionId, transaction.id),
        ...(known.length ? [notInArray(financeClassificationDecisions.id, known)] : []),
      ),
    );
  return rows.map((row) => row.id);
}

export function answerUndo(
  review: ReviewRow,
  answeredAt: Date,
  ledger: AnswerUndo["ledger"],
): AnswerUndo {
  return {
    until: new Date(answeredAt.getTime() + DECISION_UNDO_WINDOW_MS).toISOString(),
    previous: {
      status: review.status === "deferred" ? "deferred" : "open",
      resolution: review.resolution,
      resolutionProvenance: review.resolutionProvenance,
    },
    ledger,
  };
}

function storedUndo(review: ReviewRow): AnswerUndo | null {
  const undo = review.resolutionProvenance?.undo;
  return undo && typeof undo === "object" && typeof (undo as AnswerUndo).until === "string"
    ? (undo as AnswerUndo)
    : null;
}

/**
 * Reverses one Finance Inbox answer: puts back the category, breakdown and classification the
 * answer replaced, and reopens the case with the note it had. Only the actor who answered, within
 * the undo window, and only while nothing changed since.
 */
export async function undoFinanceReviewAnswer(
  tx: FinanceTransaction,
  context: FinanceMutationContext,
  caseId: string,
  expectedRevision: string,
  now: () => Date,
): Promise<FinanceReviewAnswerUndo> {
  const [review] = await tx
    .select()
    .from(financeReviewCases)
    .where(and(eq(financeReviewCases.id, caseId), eq(financeReviewCases.userId, context.userId)))
    .for("update");
  if (!review) throw new AppError("not_found", "That Finance Inbox case was not found.");
  if (review.contextualRevision.toString() !== expectedRevision)
    throw new AppError("conflict", "This decision changed since it was answered.");
  const undo = review.status === "resolved" ? storedUndo(review) : null;
  if (!undo) throw new AppError("conflict", "This answer can't be undone.");
  const answeredBy = review.resolutionProvenance;
  if (answeredBy?.actorId !== context.actorId || answeredBy?.actorType !== context.actorType)
    throw new AppError("forbidden", "Only whoever answered can undo this answer.");
  const undoneAt = now();
  if (undoneAt.getTime() > Date.parse(undo.until))
    throw new AppError("conflict", "The time to undo this answer has passed.");
  const [duplicate] = await tx
    .select({ id: financeReviewCases.id })
    .from(financeReviewCases)
    .where(
      and(
        eq(financeReviewCases.userId, context.userId),
        eq(financeReviewCases.stableKey, review.stableKey),
        inArray(financeReviewCases.status, ["open", "deferred"]),
        ne(financeReviewCases.id, review.id),
      ),
    )
    .limit(1);
  if (duplicate) throw new AppError("conflict", "A newer question replaced this one.");

  let category: FinanceReviewAnswerUndo["category"] = null;
  if (undo.ledger) {
    const { ledger } = undo;
    const { restore } = ledger;
    const [current] = await tx
      .select()
      .from(financeTransactions)
      .where(
        and(
          eq(financeTransactions.userId, context.userId),
          eq(financeTransactions.id, review.transactionId),
        ),
      )
      .for("update");
    if (!current) throw new AppError("conflict", "The transaction is no longer available.");
    const [later] = await tx
      .select({ id: financeTransactionRevisions.id })
      .from(financeTransactionRevisions)
      .where(
        and(
          eq(financeTransactionRevisions.transactionId, current.id),
          sql`${financeTransactionRevisions.version} > ${ledger.revisionVersion}`,
          sql`${financeTransactionRevisions.changes} ? 'category'`,
        ),
      )
      .limit(1);
    if (later || current.categoryId !== ledger.appliedCategoryId)
      throw new AppError("conflict", "The category changed again after this answer.");
    if (restore.categoryId) {
      const [owned] = await tx
        .select({ id: financeCategories.id })
        .from(financeCategories)
        .where(
          and(
            eq(financeCategories.userId, context.userId),
            eq(financeCategories.id, restore.categoryId),
          ),
        )
        .for("share");
      if (!owned) throw new AppError("conflict", "The earlier category no longer exists.");
    }
    let syncAllocation = false;
    let restoredAllocation: LedgerRestore["allocation"] = null;
    if (!current.pending) {
      const active = await assertSimpleClassification(tx, current, now);
      if (active && active.categoryId !== ledger.appliedCategoryId)
        throw new AppError("conflict", "The breakdown changed after this answer.");
      syncAllocation = restore.allocationReplaced || active !== undefined;
      restoredAllocation = restore.allocationReplaced
        ? restore.allocation
        : restore.categoryId
          ? { categoryId: restore.categoryId, rationale: active?.rationale ?? null }
          : null;
    }
    const [after] = await tx
      .update(financeTransactions)
      .set({
        category: restore.category,
        categoryConfidence: restore.categoryConfidence,
        categoryDecidedAt: restore.categoryDecidedAt ? new Date(restore.categoryDecidedAt) : null,
        categoryId: restore.categoryId,
        categoryRationale: restore.categoryRationale,
        categorySource: restore.categorySource,
        needsReview: restore.needsReview,
        updatedAt: undoneAt,
      })
      .where(eq(financeTransactions.id, current.id))
      .returning();
    /* v8 ignore next -- the row is locked above; the update cannot miss it. */
    if (!after) throw new AppError("internal_error", "The transaction could not be updated.");
    if (syncAllocation) {
      await tx
        .delete(financeTransactionAllocations)
        .where(
          and(
            eq(financeTransactionAllocations.transactionId, after.id),
            eq(financeTransactionAllocations.userId, after.userId),
            eq(financeTransactionAllocations.state, "active"),
          ),
        );
      if (restoredAllocation)
        await tx.insert(financeTransactionAllocations).values({
          allocationOrder: 0,
          amount: after.amount,
          categoryId: restoredAllocation.categoryId,
          rationale: restoredAllocation.rationale,
          transactionId: after.id,
          treatment: "personal",
          userId: after.userId,
        });
    }
    if (ledger.classificationDecisionIds.length)
      await tx
        .update(financeClassificationDecisions)
        .set({ retractedAt: undoneAt, updatedAt: undoneAt })
        .where(
          and(
            eq(financeClassificationDecisions.userId, context.userId),
            inArray(financeClassificationDecisions.id, ledger.classificationDecisionIds),
          ),
        );
    await tx.insert(financeTransactionRevisions).values({
      userId: context.userId,
      transactionId: current.id,
      version: await nextFinanceTransactionRevision(tx, current.id),
      changes: { category: { before: current.category, after: restore.category } },
      provenance: {
        actorId: context.actorId,
        actorType: context.actorType,
        maintenanceRunId: null,
        observedAt: undoneAt.toISOString(),
        requestId: context.requestId,
        retractsInboxAnswer: review.id,
        source: "inbox_answer_undo",
      },
      createdAt: undoneAt,
    });
    category = { before: current.category, after: restore.category };
  }

  const [reopened] = await tx
    .update(financeReviewCases)
    .set({
      resolution: undo.previous.resolution,
      resolutionProvenance: undo.previous.resolutionProvenance,
      resolvedAt: null,
      resolvedByActorId: null,
      resolvedByActorType: null,
      status: undo.previous.status,
      updatedAt: undoneAt,
    })
    .where(and(eq(financeReviewCases.id, review.id), eq(financeReviewCases.status, "resolved")))
    .returning();
  /* v8 ignore next -- the case is locked above; the update cannot miss it. */
  if (!reopened) throw new AppError("internal_error", "The decision could not be reopened.");
  await tx.insert(auditEvents).values(
    auditValues({
      action: "finance.review_answer_undone",
      before: { resolution: review.resolution, status: review.status },
      after: { category, status: reopened.status },
      entityId: review.id,
      entityType: "finance_review_case",
      principal: {
        actorId: context.actorId,
        actorType: context.actorType,
        userId: context.userId,
      },
      requestId: context.requestId,
    }),
  );
  return {
    reviewId: review.id,
    status: reopened.status === "deferred" ? "deferred" : "open",
    revision: reopened.contextualRevision.toString(),
    category,
  };
}
