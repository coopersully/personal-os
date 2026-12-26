import {
  auditEvents,
  financeAgentActionReviews,
  financeContextualQuestions,
  financeReviewCases,
  financeTransactions,
} from "@personal-os/database";
import type { MaterialSourceReference } from "@personal-os/domain";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { auditValues } from "../../audit.js";
import { requireDatabaseRecord } from "../../database.js";
import { sha256Json } from "../../digest.js";
import { contextualSubtype } from "../contextual-question-store.js";
import {
  categoryPromptCodes,
  categoryPromptReasons,
  type FinanceReviewExecutor,
  isCategoryPrompt,
  type MutationContext,
  maintenanceAuditAttribution,
  type Options,
  reviewAuditSnapshot,
} from "./support.js";

/** Opens the questions a person sees about a transaction. */
export function createFinanceReviewQuestions(options: Options) {
  const { db, now } = options;
  async function putInReview(
    transactionId: string,
    userId: string,
    reason:
      | "ambiguous_merchant"
      | "low_confidence"
      | "one_time"
      | "possible_duplicate"
      | "possible_reimbursement"
      | "possible_transfer"
      | "unknown_merchant",
    suggestedCategoryId: string | null,
    rationale: string | null,
    executor: FinanceReviewExecutor = db,
    context?: MutationContext,
    source?: MaterialSourceReference,
    reviewPolicy?: "preserve_open_context_rationale",
  ) {
    const existingQuery = executor
      .select()
      .from(financeReviewCases)
      .where(
        and(
          eq(financeReviewCases.transactionId, transactionId),
          eq(financeReviewCases.userId, userId),
          inArray(financeReviewCases.status, ["deferred", "open"]),
          // Match the question as well as its parent. A transaction can
          // need a provider correction, a receipt and a category at once.
          isCategoryPrompt(reason)
            ? and(
                inArray(financeReviewCases.reason, categoryPromptReasons),
                inArray(financeReviewCases.reasonCode, categoryPromptCodes),
                isNull(financeReviewCases.economicEventId),
              )
            : eq(financeReviewCases.reason, reason),
        ),
      )
      .orderBy(desc(financeReviewCases.updatedAt))
      .limit(1);
    const [existing] = await existingQuery.for("update");
    if (existing) {
      if (existing.status === "deferred" || existing.humanAction.state !== "absent")
        return existing;
      if (
        existing.reason === reason &&
        existing.suggestedCategoryId === suggestedCategoryId &&
        existing.rationale === rationale
      ) {
        return existing;
      }
      if (
        reviewPolicy === "preserve_open_context_rationale" &&
        existing.reason === reason &&
        existing.suggestedCategoryId === suggestedCategoryId
      ) {
        // The background caller already holds owner/account/transaction locks in canonical order.
        // Hold review and exact native ownership through commit, including the absent-question case.
        const [openContext] = await executor
          .select({ id: financeContextualQuestions.id })
          .from(financeContextualQuestions)
          .innerJoin(
            financeTransactions,
            and(
              eq(financeTransactions.id, transactionId),
              eq(financeTransactions.userId, userId),
              eq(financeContextualQuestions.accountId, financeTransactions.accountId),
            ),
          )
          .where(
            and(
              eq(financeContextualQuestions.userId, userId),
              eq(financeContextualQuestions.transactionId, transactionId),
              eq(financeContextualQuestions.reviewCaseId, existing.id),
              eq(financeContextualQuestions.subtype, contextualSubtype),
              eq(financeContextualQuestions.state, "open"),
            ),
          )
          .limit(1)
          .for("share");
        if (openContext) return existing;
      }
      const [updated] = await executor
        .update(financeReviewCases)
        .set({ rationale, reason, suggestedCategoryId, updatedAt: now() })
        .where(eq(financeReviewCases.id, existing.id))
        .returning();
      const saved = requireDatabaseRecord(updated, "The finance review case could not be saved.");
      if (context?.maintenance && source) {
        await executor.insert(auditEvents).values(
          auditValues({
            action: "finance.review_queued",
            after: {
              ...reviewAuditSnapshot(saved),
              ...maintenanceAuditAttribution(context, source),
            },
            before: reviewAuditSnapshot(existing),
            entityId: saved.id,
            entityType: "finance_review_case",
            ...context,
          }),
        );
      }
      return saved;
    }
    const [review] = await executor
      .insert(financeReviewCases)
      .values({
        rationale,
        reason,
        status: "open",
        suggestedCategoryId,
        transactionId,
        userId,
      })
      .returning();
    const saved = requireDatabaseRecord(review, "The finance review case could not be saved.");
    if (context?.maintenance && source) {
      await executor.insert(auditEvents).values(
        auditValues({
          action: "finance.review_queued",
          after: {
            ...reviewAuditSnapshot(saved),
            ...maintenanceAuditAttribution(context, source),
          },
          before: null,
          entityId: saved.id,
          entityType: "finance_review_case",
          ...context,
        }),
      );
    }
    return saved;
  }
  async function putReimbursementQuestion(
    transactionId: string,
    userId: string,
    kind: "credit_match" | "expense_reimbursement",
    source: MaterialSourceReference,
    why: string,
    candidate: Record<string, unknown>,
    context?: MutationContext,
  ) {
    const fingerprint = sha256Json({ candidate, kind, transactionId });
    const expectedAnswer = [
      {
        example:
          kind === "expense_reimbursement"
            ? '{"kind":"reimbursable","amount":220,"payer":"Alex","dueDate":null,"rationale":"Alex owes their share."}'
            : '{"kind":"match","matches":[{"reimbursementId":"…","amount":220}]}',
        name: "answer",
        required: true,
        type: "object" as const,
      },
    ];
    const question = {
      actionKind: "reimbursement" as const,
      choices: [],
      expectedAnswer,
      id: "pending",
      prompt:
        kind === "expense_reimbursement"
          ? "Is this expense personal or reimbursable?"
          : "Does this incoming credit reimburse one or more recorded expenses?",
      sourceRefs: [source],
      why,
    };
    await db
      .insert(financeAgentActionReviews)
      .values({
        actionKind: "question",
        expectedRevision: fingerprint,
        fingerprint,
        maintenanceRunId: context?.maintenance?.runId ?? null,
        privatePayload: {
          candidate,
          maintenanceAnswerAuthority: "same_user_finances_write",
          original: { actionKind: "reimbursement", input: { operation: "answer_question" } },
          question,
        },
        requestingAgentId: context?.principal.actorId ?? "finance-maintenance",
        safeChanges: [
          {
            entityId: transactionId,
            entityType: "finance_transaction",
            summary: "Answer reimbursement evidence without changing a categorization review.",
          },
        ],
        semanticTargetKeys: [`transaction:${transactionId}`, `reimbursement-question:${kind}`],
        sourceRefs: [source],
        userId,
      })
      .onConflictDoNothing();
  }
  return {
    putInReview,
    putReimbursementQuestion,
  };
}

export type FinanceReviewQuestions = ReturnType<typeof createFinanceReviewQuestions>;
