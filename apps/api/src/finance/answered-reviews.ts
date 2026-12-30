import {
  type Database,
  financeContextualQuestions,
  financeReviewCases,
  financeTransactions,
} from "@personal-os/database";
import { and, eq, inArray, isNotNull, or, sql } from "drizzle-orm";
import type { FinanceTransaction } from "./context.js";
import { recentQuestionSince, surplusUpkeepQuestions } from "./question-limit.js";
import { finishMaintenanceReviewFromApp } from "./review-action-service.js";

type Review = typeof financeReviewCases.$inferSelect;
type Cause = "already_sorted" | "over_question_limit";

const rationale: Record<Cause, string> = {
  already_sorted: "The transaction was sorted another way, so this has nothing left to ask.",
  over_question_limit: "Too many questions were waiting. Upkeep asks again when there is room.",
};
// The question is what the transaction was. One about a transfer or a repayment is separate.
const categoryReasons = ["ambiguous_merchant", "low_confidence", "unknown_merchant"] as const;
const categoryCodes = ["category_ambiguity", "merchant_identity", "missing_provenance"] as const;

/** Nothing the person has started to answer is ever closed here. */
const untouched = sql`${financeReviewCases.humanAction}->>'state' IN ('absent', 'open')
  AND coalesce(${financeReviewCases.resolution}->>'type', '') <> 'clarify'
  AND jsonb_typeof(${financeReviewCases.evidence}->'clarification') IS DISTINCT FROM 'string'
  AND NOT EXISTS (
    SELECT 1 FROM ${financeContextualQuestions} q
    WHERE q.user_id = ${financeReviewCases.userId}
      AND q.review_case_id = ${financeReviewCases.id} AND q.state = 'open'
  )`;

async function withdraw(tx: FinanceTransaction, review: Review, cause: Cause, at: Date) {
  const terminal = await finishMaintenanceReviewFromApp(tx, review, "withdraw");
  await tx
    .update(financeReviewCases)
    .set({
      ...(terminal ? { humanAction: terminal } : {}),
      resolution: { cause, rationale: rationale[cause], type: "dismiss", withdrawn: true },
      resolutionProvenance: { actorType: "system", source: "finance_upkeep" },
      resolvedAt: at,
      resolvedByActorId: "finance_upkeep",
      resolvedByActorType: "system",
      status: "resolved",
      updatedAt: at,
    })
    .where(eq(financeReviewCases.id, review.id));
}

/** Closes category questions about transactions that have since been sorted by anyone. */
export async function closeAnsweredReviews(
  tx: FinanceTransaction,
  userId: string,
  at: Date,
  scope: { ids?: readonly string[]; limit?: number } = {},
) {
  if (scope.ids?.length === 0) return 0;
  const rows = await tx
    .select({ review: financeReviewCases })
    .from(financeReviewCases)
    .innerJoin(
      financeTransactions,
      and(
        eq(financeTransactions.id, financeReviewCases.transactionId),
        eq(financeTransactions.userId, financeReviewCases.userId),
      ),
    )
    .where(
      and(
        eq(financeReviewCases.userId, userId),
        inArray(financeReviewCases.status, ["open", "deferred"]),
        inArray(financeReviewCases.reason, [...categoryReasons]),
        inArray(financeReviewCases.reasonCode, [...categoryCodes]),
        eq(financeTransactions.needsReview, false),
        eq(financeTransactions.pending, false),
        // A split has no category of its own. Shares that add up to the amount are its answer.
        or(
          isNotNull(financeTransactions.categoryDecidedAt),
          sql`${financeTransactions.amount} = (
            SELECT sum(share.amount_cents) FROM finance_transaction_allocations share
            WHERE share.user_id = ${financeTransactions.userId}
              AND share.transaction_id = ${financeTransactions.id} AND share.state = 'active'
          )`,
        ),
        scope.ids ? inArray(financeTransactions.id, [...scope.ids]) : undefined,
        untouched,
      ),
    )
    .orderBy(financeReviewCases.id)
    .limit(scope.limit ?? 1_000);
  for (const { review } of rows) await withdraw(tx, review, "already_sorted", at);
  return rows.length;
}

/**
 * Takes back upkeep questions beyond the limit, asked before the limit existed. Each transaction
 * keeps its review flag, so upkeep asks about it again when an answer frees a place.
 */
async function withdrawSurplusQuestions(
  tx: FinanceTransaction,
  userId: string,
  at: Date,
  limit: number,
) {
  const rows = await tx
    .select({
      date: financeTransactions.transactionDate,
      merchant: financeTransactions.merchant,
      review: financeReviewCases,
    })
    .from(financeReviewCases)
    .innerJoin(
      financeTransactions,
      and(
        eq(financeTransactions.id, financeReviewCases.transactionId),
        eq(financeTransactions.userId, financeReviewCases.userId),
      ),
    )
    .where(
      and(
        eq(financeReviewCases.userId, userId),
        eq(financeReviewCases.status, "open"),
        eq(financeTransactions.needsReview, true),
        sql`${financeReviewCases.humanAction}->>'state' = 'open'`,
        untouched,
      ),
    )
    .orderBy(financeReviewCases.id);
  const since = recentQuestionSince(at);
  const surplus = surplusUpkeepQuestions(
    rows.map((row) => ({
      id: row.review.id,
      impactAmount: row.review.impactAmount,
      merchant: row.merchant,
      recent: row.date.slice(0, 10) >= since,
      review: row.review,
    })),
    (row) => row.merchant,
  ).slice(0, limit);
  for (const { review } of surplus) await withdraw(tx, review, "over_question_limit", at);
  return surplus.length;
}

/** Small transactions, so a large backlog never holds the person's ledger locked for long. */
export async function tidyFinanceReviews(
  db: Database,
  userId: string,
  at: Date,
  before: (tx: FinanceTransaction) => Promise<void>,
  onProgress?: () => Promise<void>,
) {
  const slice = 50;
  for (const step of [
    (tx: FinanceTransaction) => closeAnsweredReviews(tx, userId, at, { limit: slice }),
    (tx: FinanceTransaction) => withdrawSurplusQuestions(tx, userId, at, slice),
  ]) {
    let closed: number;
    do {
      await onProgress?.();
      closed = await db.transaction(async (tx) => {
        await before(tx);
        return step(tx);
      });
    } while (closed === slice);
  }
}
