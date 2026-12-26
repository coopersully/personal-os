import {
  auditEvents,
  financeCategories,
  financeReviewCases,
  financeTransactions,
} from "@personal-os/database";
import type { FinanceReviewDecisionInput } from "@personal-os/domain";
import { and, eq, inArray } from "drizzle-orm";
import { auditValues } from "../../audit.js";
import { AppError } from "../../errors.js";
import { requireWorkspaceExecution } from "../../workspace-execution.js";
import { activeAllocationEvidence } from "../allocation-evidence.js";
import { guardFinanceExecutionTransaction } from "../execution-owner-guard.js";
import { lockReimbursementTopology } from "../reimbursement-locks.js";
import { checkEditRevision, transaction, transactionAllocation } from "../transaction-edit.js";
import type { FinanceCategories } from "./categories.js";
import type { FinanceCategorization } from "./categorization.js";
import type { FinanceRecords } from "./records.js";
import {
  type FinanceActionWriteExecutor,
  type MutationContext,
  maintenanceAuditAttribution,
  type Options,
  transactionAuditSnapshot,
} from "./support.js";

/** Applies the answer to a review question. */
export function createFinanceReviewResolution(
  options: Options,
  {
    records,
    categories,
    categorization,
  }: {
    records: FinanceRecords;
    categories: FinanceCategories;
    categorization: FinanceCategorization;
  },
) {
  const { db, now } = options;
  const { ownedTransaction, assertMaintenanceClaim, enrichTransaction, financeTransactionSource } =
    records;
  const { categorizationProposal, categoryForName } = categories;
  const { applyCategorization } = categorization;

  return {
    async resolveReview(
      id: string,
      input: FinanceReviewDecisionInput,
      context: MutationContext,
      executor?: FinanceActionWriteExecutor,
    ) {
      const readExecutor = executor ?? db;
      const reviewedExecution =
        context.principal.actorType === "agent" && context.principal.scopes.has("finances:execute");
      if (reviewedExecution)
        await requireWorkspaceExecution(readExecutor, context.principal, "finances", now());
      const [review] = await readExecutor
        .select()
        .from(financeReviewCases)
        .where(
          and(
            eq(financeReviewCases.id, id),
            eq(financeReviewCases.userId, context.principal.userId),
            inArray(financeReviewCases.status, ["deferred", "open"]),
          ),
        )
        .limit(1);
      if (!review) throw new AppError("not_found", "The finance review case was not found.");
      if (
        !reviewedExecution &&
        context.principal.actorType === "agent" &&
        input.learnMerchant === "always"
      ) {
        throw new AppError(
          "forbidden",
          "Permanent merchant rules require review in an interactive user session.",
        );
      }
      if (
        !reviewedExecution &&
        context.principal.actorType === "agent" &&
        input.action === "confirm_transfer"
      ) {
        throw new AppError(
          "forbidden",
          "Confirming an ambiguous transfer requires an interactive user session.",
        );
      }
      if (input.action === "confirm_transfer" && review.reason !== "possible_transfer") {
        throw new AppError(
          "invalid_request",
          "Only a possible-transfer review can be confirmed as a transfer.",
        );
      }
      if (review.reason === "possible_transfer" && input.action === "approve") {
        throw new AppError(
          "invalid_request",
          "Confirm or recategorize an ambiguous transfer explicitly.",
        );
      }
      if (
        context.principal.actorType === "agent" &&
        input.action !== "defer" &&
        (input.confidence === undefined || input.expectedTransactionUpdatedAt === undefined)
      ) {
        throw new AppError(
          "invalid_request",
          "Agent review decisions require the accepted proposal confidence and transaction revision.",
        );
      }
      if (input.action === "defer") {
        if (review.status === "deferred") return { deferred: true };
        const defer = async (tx: FinanceActionWriteExecutor) => {
          if (reviewedExecution)
            await requireWorkspaceExecution(tx, context.principal, "finances", now());
          const [updated] = await tx
            .update(financeReviewCases)
            .set({ status: "deferred", updatedAt: now() })
            .where(and(eq(financeReviewCases.id, review.id), eq(financeReviewCases.status, "open")))
            .returning();
          if (!updated) {
            const [current] = await tx
              .select({ status: financeReviewCases.status })
              .from(financeReviewCases)
              .where(eq(financeReviewCases.id, review.id))
              .limit(1);
            if (current?.status === "deferred") return;
            throw new AppError(
              "conflict",
              "The finance review case changed before it was deferred.",
            );
          }
          await tx.insert(auditEvents).values(
            auditValues({
              action: "finance.review_deferred",
              after: { id: updated.id, status: updated.status },
              before: { id: review.id, status: review.status },
              entityId: review.id,
              entityType: "finance_review_case",
              ...context,
            }),
          );
        };
        if (executor) await defer(executor);
        else await db.transaction(defer);
        return { deferred: true };
      }
      if (input.expectedTransactionUpdatedAt === undefined) {
        throw new AppError(
          "invalid_request",
          "Resolving a Finance review requires the displayed transaction revision.",
        );
      }
      const current = await ownedTransaction(
        context.principal.userId,
        review.transactionId,
        readExecutor,
      );
      if (input.action === "approve") {
        const existing = await activeAllocationEvidence(readExecutor, current);
        if (existing.hasHistory) {
          // An accepted single-category proposal cannot authorize an existing multi-category split.
          if (
            !["agent", "user"].includes(context.principal.actorType) ||
            !context.principal.scopes.has("finances:write")
          )
            throw new AppError(
              "forbidden",
              "Approving a saved breakdown requires a user or scoped agent session.",
            );
          if (input.learnMerchant === "always")
            throw new AppError(
              "invalid_request",
              "A saved breakdown cannot become a single merchant category rule.",
            );
          const scope = context.financeReviewBatchScope;
          if (
            scope &&
            (!executor ||
              scope.transactionId !== current.id ||
              scope.reviewId !== review.id ||
              scope.transferReview)
          )
            throw new AppError(
              "invalid_request",
              "The internal Finance batch scope does not match the saved breakdown review.",
            );
          const approve = async (tx: FinanceActionWriteExecutor) => {
            await lockReimbursementTopology(tx, context.principal.userId);
            if (reviewedExecution)
              await requireWorkspaceExecution(tx, context.principal, "finances", now());
            await assertMaintenanceClaim(tx, context);
            const [parent] = await tx
              .select()
              .from(financeTransactions)
              .where(
                and(
                  eq(financeTransactions.id, current.id),
                  eq(financeTransactions.userId, context.principal.userId),
                ),
              )
              .for("update")
              .limit(1);
            if (!parent || parent.updatedAt.toISOString() !== input.expectedTransactionUpdatedAt)
              throw new AppError(
                "conflict",
                "The transaction changed while its saved breakdown was being reviewed.",
              );
            await checkEditRevision(tx, parent, input);
            const reviews = await tx
              .select()
              .from(financeReviewCases)
              .where(
                and(
                  eq(financeReviewCases.userId, context.principal.userId),
                  eq(financeReviewCases.transactionId, parent.id),
                  inArray(financeReviewCases.status, ["deferred", "open"]),
                ),
              )
              .orderBy(financeReviewCases.id)
              .for("update");
            const target = reviews.find((item) => item.id === review.id);
            if (!target || target.contextualRevision !== review.contextualRevision)
              throw new AppError(
                "conflict",
                "The finance review case changed before the decision was applied.",
              );
            if (
              ![
                "ambiguous_merchant",
                "card_purpose_mismatch",
                "low_confidence",
                "unknown_merchant",
              ].includes(target.reason) ||
              ![
                "card_purpose_mismatch",
                "category_ambiguity",
                "merchant_identity",
                "missing_provenance",
              ].includes(target.reasonCode)
            )
              throw new AppError(
                "invalid_request",
                "This review needs its own evidence-specific resolution.",
              );
            const evidence = await activeAllocationEvidence(tx, parent);
            if (!evidence.complete)
              throw new AppError(
                "invalid_request",
                "A complete current saved breakdown is required before this review can be approved.",
              );
            let threshold = 1;
            if (context.principal.actorType === "agent") {
              const allocation = evidence.allocations[0];
              if (
                evidence.allocations.length !== 1 ||
                !allocation ||
                parent.categoryId !== allocation.categoryId ||
                reviews.some((item) => item.reason === "possible_transfer")
              )
                throw new AppError(
                  "forbidden",
                  "An agent category proposal cannot approve a multi-category or ambiguous-transfer breakdown.",
                );
              await tx
                .select({ id: financeCategories.id })
                .from(financeCategories)
                .where(eq(financeCategories.userId, context.principal.userId))
                .orderBy(financeCategories.id)
                .for("update");
              const proposal = await categorizationProposal(
                context.principal.userId,
                transaction(parent),
                undefined,
                tx,
              );
              if (
                proposal.suggestedCategory?.id !== allocation.categoryId ||
                proposal.confidence !== input.confidence ||
                proposal.suggestionBasis !== "transaction_evidence"
              )
                throw new AppError(
                  "conflict",
                  "The accepted categorization no longer matches the server proposal.",
                );
              threshold = proposal.threshold;
              if (!proposal.meetsPolicyThreshold)
                return {
                  applied: false,
                  replayed: false,
                  threshold,
                  transaction: await enrichTransaction(parent, tx),
                };
            }
            await tx
              .update(financeReviewCases)
              .set({ resolvedAt: now(), status: "resolved", updatedAt: now() })
              .where(eq(financeReviewCases.id, target.id));
            const [updated] = await tx
              .update(financeTransactions)
              .set({ needsReview: reviews.some((item) => item.id !== target.id), updatedAt: now() })
              .where(eq(financeTransactions.id, parent.id))
              .returning();
            if (!updated)
              throw new AppError(
                "conflict",
                "The transaction changed while its saved breakdown was being reviewed.",
              );
            const after = await enrichTransaction(updated, tx);
            const source = context.maintenance
              ? await financeTransactionSource(context.principal.userId, parent, tx)
              : null;
            await tx.insert(auditEvents).values(
              auditValues({
                action: "finance.transaction_categorized",
                before: transactionAuditSnapshot(transaction(parent)),
                after: {
                  ...transactionAuditSnapshot(after),
                  reviewId: target.id,
                  allocations: evidence.allocations.map(transactionAllocation),
                  rationale: input.rationale,
                  ...(source ? maintenanceAuditAttribution(context, source) : {}),
                },
                entityId: parent.id,
                entityType: "finance_transaction",
                ...context,
              }),
            );
            return { applied: true, replayed: false, threshold, transaction: after };
          };
          // Supplied executors retain their caller's admission/guard contract, as above.
          return executor
            ? approve(executor)
            : db.transaction(async (tx) => {
                await guardFinanceExecutionTransaction(tx, context.principal.userId, {
                  actorIds:
                    context.principal.actorType === "agent" ? [context.principal.actorId] : [],
                  connectionIds: context.principal.authorizationConnectionId
                    ? [context.principal.authorizationConnectionId]
                    : [],
                });
                return approve(tx);
              });
        }
      }
      // Signed provider direction is authoritative when available; the user
      // choice is only the fallback for legacy/manual rows without provenance.
      const nonTransferDirection =
        review.reason === "possible_transfer" && input.action === "recategorize"
          ? (current.providerDirection ?? input.nonTransferDirection)
          : undefined;
      if (
        review.reason === "possible_transfer" &&
        input.action === "recategorize" &&
        nonTransferDirection === undefined
      ) {
        throw new AppError(
          "invalid_request",
          "Choose whether this non-transfer transaction is income or an expense.",
        );
      }
      const categoryId =
        input.action === "approve"
          ? (current.categoryId ?? review.suggestedCategoryId)
          : input.action === "confirm_transfer"
            ? (await categoryForName(context.principal.userId, "Transfers", readExecutor)).id
            : input.categoryId;
      if (!categoryId)
        throw new AppError("invalid_request", "Choose a category before resolving this review.");
      const result = await applyCategorization(
        {
          categoryId,
          confidence: context.principal.actorType === "agent" ? (input.confidence ?? 0) : 1,
          expectedEditRevision: input.expectedEditRevision,
          expectedTransactionUpdatedAt: input.expectedTransactionUpdatedAt,
          learnMerchant: input.learnMerchant,
          rulePreviewRevision: input.rulePreviewRevision,
          rationale:
            input.rationale ??
            (context.principal.actorType === "user"
              ? "Reviewed in an interactive user session."
              : "Reviewed through a scoped agent action."),
          transactionId: current.id,
        },
        context,
        context.principal.actorType === "user" ? "user" : "agent",
        input.action === "recategorize" && current.categoryId !== categoryId
          ? "corrected"
          : "confirmed",
        input.action === "confirm_transfer"
          ? {
              auditAction: "finance.transfer_confirmed",
              direction: "transfer",
              reconciliationStatus: "confirmed",
              requiredReviewId: review.id,
              reviewedExecution,
            }
          : review.reason === "possible_transfer"
            ? {
                direction: nonTransferDirection as "expense" | "income",
                reconciliationStatus: "not_applicable",
                requiredReviewId: review.id,
                reviewedExecution,
              }
            : { requiredReviewId: review.id, reviewedExecution },
        executor,
      );
      return result;
    },
  };
}

export type FinanceReviewResolution = ReturnType<typeof createFinanceReviewResolution>;
