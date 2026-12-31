import { randomUUID } from "node:crypto";
import {
  auditEvents,
  financeAccounts,
  financeCategories,
  financeClassificationDecisions,
  financeReviewCases,
  financeTransactionAllocations,
  financeTransactions,
} from "@personal-os/database";
import {
  type ApplyFinanceCategorizationsInput,
  type FinanceCategorizationApplyResult,
  type FinanceCategorizationProposal,
  type FinanceCategorizationProposalPage,
  financeReviewBatchDecisionSchema,
  financeTransferPairDecisionSchema,
  type MaintenanceScope,
  type MaterialSourceReference,
} from "@personal-os/domain";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { auditValues } from "../../audit.js";
import { requireDatabaseRecord } from "../../database.js";
import { AppError } from "../../errors.js";
import { requireWorkspaceExecution } from "../../workspace-execution.js";
import { assertSimpleClassification, clearActiveAllocations } from "../ledger-allocations.js";
import { assertTransferLegsAvailable } from "../ledger-relationships.js";
import { normalizedMerchant } from "../merchant-identity.js";
import { lockReimbursementTopology } from "../reimbursement-locks.js";
import { confirmRule, loadRulePreviews } from "../rule-preview.js";
import { checkEditRevision, transaction } from "../transaction-edit.js";
import { readTransferPairEvidence } from "../transfer-pair-evidence.js";
import type { FinanceCategories } from "./categories.js";
import type { FinanceRecords } from "./records.js";
import {
  categorizationApplyError,
  type DecisionSource,
  type FinanceActionWriteExecutor,
  type FinanceReadExecutor,
  type FinanceSyncProgress,
  type MutationContext,
  maintenanceAuditAttribution,
  mapWithConcurrency,
  type Options,
  type RuleBatch,
  type TransactionListQuery,
  transactionAuditSnapshot,
  transferCategory,
} from "./support.js";
import type { FinanceTransactionLists } from "./transaction-lists.js";

/** Proposes and applies categories. */
export function createFinanceCategorization(
  options: Options,
  {
    records,
    categories,
    transactionLists,
  }: {
    records: FinanceRecords;
    categories: FinanceCategories;
    transactionLists: FinanceTransactionLists;
  },
) {
  const { db, now, onProposalSnapshotRead } = options;
  const {
    ownedTransaction,
    financeTransactionSource,
    assertMaintenanceClaim,
    enrichTransaction,
    financeTransactionSourceValue,
    ownedAccount,
  } = records;
  const {
    categoryForId,
    merchantConfidenceThreshold,
    categorizationProposal,
    learnCategoryRule,
    categoryForName,
  } = categories;
  const { listTransactionsPage } = transactionLists;
  async function applyCategorization(
    decision: ApplyFinanceCategorizationsInput["decisions"][number],
    context: MutationContext,
    source: DecisionSource,
    userOutcome: "confirmed" | "corrected" = "confirmed",
    options: {
      auditAction?: "finance.transaction_categorized" | "finance.transfer_confirmed";
      direction?: "expense" | "income" | "transfer";
      reconciliationStatus?: "confirmed" | "not_applicable";
      requiredReviewId?: string;
      reviewedExecution?: boolean;
      ruleBatch?: RuleBatch;
      /** A confirmed rule names a purchase the bank labelled a transfer, and nothing pairs with it. */
      unpairedRule?: boolean;
    } = {},
    executor?: FinanceActionWriteExecutor,
  ) {
    const batchScope = context.financeReviewBatchScope;
    if (
      batchScope &&
      (!executor ||
        batchScope.transactionId !== decision.transactionId ||
        batchScope.reviewId !== (options.requiredReviewId ?? null))
    )
      throw new AppError(
        "invalid_request",
        "The internal Finance batch scope does not match the writer.",
      );
    const readExecutor = executor ?? db;
    // Direct ledger editing has its own prepared-action contract. Resolving a
    // categorization review must still match current server-owned evidence.
    const exactTransferReviewExecution =
      options.reviewedExecution === true &&
      batchScope?.transferReview === true &&
      !!options.requiredReviewId;
    const directLedgerExecution = options.reviewedExecution === true && !options.requiredReviewId;
    const explicitExecution = directLedgerExecution || exactTransferReviewExecution;
    if (options.reviewedExecution)
      await requireWorkspaceExecution(readExecutor, context.principal, "finances", now());
    const before = await ownedTransaction(
      context.principal.userId,
      decision.transactionId,
      readExecutor,
    );
    const maintenanceSource = context.maintenance
      ? await financeTransactionSource(context.principal.userId, before, readExecutor)
      : null;
    const category = await categoryForId(
      context.principal.userId,
      decision.categoryId,
      context,
      readExecutor,
    );
    const beforeValue = transaction(before);
    if (beforeValue.updatedAt !== decision.expectedTransactionUpdatedAt) {
      throw new AppError("conflict", "The transaction changed after the proposal was prepared.", {
        currentUpdatedAt: beforeValue.updatedAt,
      });
    }
    let threshold = await merchantConfidenceThreshold(
      context.principal.userId,
      before.merchantId,
      category.id,
      readExecutor,
    );
    let confidence = decision.confidence;
    let agentProposal: FinanceCategorizationProposal | null = null;
    if (!explicitExecution && (source === "agent" || source === "rule")) {
      const proposal = await categorizationProposal(
        context.principal.userId,
        beforeValue,
        undefined,
        readExecutor,
      );
      const requiredBasis = source === "rule" ? "merchant_rule" : "transaction_evidence";
      if (
        proposal.suggestedCategory?.id !== category.id ||
        proposal.confidence !== decision.confidence ||
        proposal.suggestionBasis !== requiredBasis
      ) {
        throw new AppError(
          "conflict",
          "The accepted categorization no longer matches the server proposal.",
        );
      }
      confidence = proposal.confidence;
      threshold = proposal.threshold;
      if (source === "agent") agentProposal = proposal;
    }
    const canApply =
      explicitExecution || source !== "agent" || agentProposal?.meetsPolicyThreshold === true;
    // A batch cannot rewrite an unrelated question into a categorization question.
    // Its durable item receipt carries the policy-required follow-up instead.
    if (!canApply && batchScope)
      return { applied: false, replayed: false, threshold, transaction: beforeValue };
    if (!canApply) {
      const defer = async (tx: FinanceActionWriteExecutor) => {
        await assertMaintenanceClaim(tx, context);
        const [current] = await tx
          .select()
          .from(financeTransactions)
          .where(
            and(
              eq(financeTransactions.id, before.id),
              eq(financeTransactions.userId, context.principal.userId),
            ),
          )
          .for("update")
          .limit(1);
        if (!current || current.updatedAt.toISOString() !== decision.expectedTransactionUpdatedAt) {
          throw new AppError("conflict", "The transaction changed while it was being reviewed.");
        }
        if (options.requiredReviewId) {
          const [requiredReview] = await tx
            .select({ status: financeReviewCases.status })
            .from(financeReviewCases)
            .where(
              and(
                eq(financeReviewCases.id, options.requiredReviewId),
                eq(financeReviewCases.userId, context.principal.userId),
              ),
            )
            .for("update")
            .limit(1);
          if (!requiredReview || !["deferred", "open"].includes(requiredReview.status)) {
            throw new AppError(
              "conflict",
              "The finance review case changed before the decision was applied.",
            );
          }
        }
        await tx
          .select({ id: financeCategories.id })
          .from(financeCategories)
          .where(eq(financeCategories.userId, context.principal.userId))
          .orderBy(financeCategories.id)
          .for("update");
        if (source === "agent") {
          const currentProposal = await categorizationProposal(
            context.principal.userId,
            transaction(current),
            undefined,
            tx,
          );
          if (
            currentProposal.suggestedCategory?.id !== category.id ||
            currentProposal.confidence !== decision.confidence ||
            currentProposal.meetsPolicyThreshold !== canApply
          ) {
            throw new AppError(
              "conflict",
              "The categorization policy changed after the proposal was prepared.",
            );
          }
          confidence = currentProposal.confidence;
          threshold = currentProposal.threshold;
        }
        const [protectedReview] =
          source === "agent"
            ? await tx
                .select({ id: financeReviewCases.id })
                .from(financeReviewCases)
                .where(
                  and(
                    eq(financeReviewCases.transactionId, before.id),
                    eq(financeReviewCases.userId, context.principal.userId),
                    eq(financeReviewCases.reason, "possible_transfer"),
                    inArray(financeReviewCases.status, ["deferred", "open"]),
                  ),
                )
                .limit(1)
            : [];
        if (
          source === "agent" &&
          (current.reconciliationStatus === "candidate" || protectedReview)
        ) {
          throw new AppError(
            "forbidden",
            "Confirming an ambiguous transfer requires an interactive user session.",
          );
        }
        const [existingReview] = await tx
          .select()
          .from(financeReviewCases)
          .where(
            and(
              eq(financeReviewCases.transactionId, before.id),
              eq(financeReviewCases.userId, context.principal.userId),
              inArray(financeReviewCases.status, ["deferred", "open"]),
            ),
          )
          .orderBy(desc(financeReviewCases.updatedAt))
          .limit(1);
        const [existingDecision] = await tx
          .select({ id: financeClassificationDecisions.id })
          .from(financeClassificationDecisions)
          .where(
            and(
              isNull(financeClassificationDecisions.retractedAt),
              eq(financeClassificationDecisions.transactionId, before.id),
              eq(financeClassificationDecisions.userId, context.principal.userId),
              eq(financeClassificationDecisions.categoryId, category.id),
              eq(financeClassificationDecisions.confidence, Math.round(confidence * 10_000)),
              eq(financeClassificationDecisions.outcome, "deferred"),
              eq(financeClassificationDecisions.rationale, decision.rationale),
              eq(financeClassificationDecisions.source, source),
            ),
          )
          .limit(1);
        if (
          existingReview?.status === "open" &&
          existingReview.reason === "low_confidence" &&
          existingReview.suggestedCategoryId === category.id &&
          existingReview.rationale === decision.rationale &&
          existingDecision
        ) {
          return true;
        }
        const review = existingReview
          ? requireDatabaseRecord(
              (
                await tx
                  .update(financeReviewCases)
                  .set({
                    rationale: decision.rationale,
                    reason: "low_confidence",
                    resolvedAt: null,
                    status: "open",
                    suggestedCategoryId: category.id,
                    updatedAt: now(),
                  })
                  .where(eq(financeReviewCases.id, existingReview.id))
                  .returning()
              )[0],
              "The finance review case could not be updated.",
            )
          : requireDatabaseRecord(
              (
                await tx
                  .insert(financeReviewCases)
                  .values({
                    rationale: decision.rationale,
                    reason: "low_confidence",
                    status: "open",
                    suggestedCategoryId: category.id,
                    transactionId: before.id,
                    userId: context.principal.userId,
                  })
                  .returning()
              )[0],
              "The finance review case could not be created.",
            );
        await tx.insert(financeClassificationDecisions).values({
          categoryId: category.id,
          categoryName: category.name,
          confidence: Math.round(confidence * 10_000),
          merchantId: before.merchantId,
          outcome: "deferred",
          rationale: decision.rationale,
          source,
          transactionId: before.id,
          userId: context.principal.userId,
        });
        await tx.insert(auditEvents).values(
          auditValues({
            action: "finance.categorization_deferred",
            after: {
              categoryId: category.id,
              confidence,
              reviewId: review.id,
              status: "review_required",
              threshold,
            },
            before: {
              categoryId: beforeValue.categoryId ?? null,
              needsReview: beforeValue.needsReview,
              updatedAt: beforeValue.updatedAt,
            },
            entityId: before.id,
            entityType: "finance_transaction",
            ...context,
          }),
        );
        return false;
      };
      const replayed = executor ? await defer(executor) : await db.transaction(defer);
      return { applied: false, replayed, threshold, transaction: beforeValue };
    }
    const apply = async (tx: FinanceActionWriteExecutor) => {
      await lockReimbursementTopology(tx, context.principal.userId);
      if (options.reviewedExecution)
        await requireWorkspaceExecution(tx, context.principal, "finances", now());
      await assertMaintenanceClaim(tx, context);
      const [current] = await tx
        .select()
        .from(financeTransactions)
        .where(
          and(
            eq(financeTransactions.id, before.id),
            eq(financeTransactions.userId, context.principal.userId),
          ),
        )
        .for("update")
        .limit(1);
      if (!current || current.updatedAt.toISOString() !== decision.expectedTransactionUpdatedAt) {
        throw new AppError("conflict", "The transaction changed while it was being categorized.");
      }
      if (options.direction === "transfer") {
        await assertTransferLegsAvailable(tx, context.principal.userId, [
          current.id,
          ...(batchScope?.transferCounterpart
            ? [batchScope.transferCounterpart.transactionId]
            : []),
        ]);
      }
      await checkEditRevision(tx, current, decision);
      if (options.requiredReviewId) {
        const [requiredReview] = await tx
          .select({ status: financeReviewCases.status })
          .from(financeReviewCases)
          .where(
            and(
              eq(financeReviewCases.id, options.requiredReviewId),
              eq(financeReviewCases.transactionId, before.id),
              eq(financeReviewCases.userId, context.principal.userId),
            ),
          )
          .for("update")
          .limit(1);
        if (!requiredReview || !["deferred", "open"].includes(requiredReview.status)) {
          throw new AppError(
            "conflict",
            "The finance review case changed before the decision was applied.",
          );
        }
      }
      await tx
        .select({ id: financeCategories.id })
        .from(financeCategories)
        .where(eq(financeCategories.userId, context.principal.userId))
        .orderBy(financeCategories.id)
        .for("update");
      if (!explicitExecution && (source === "agent" || source === "rule")) {
        const currentProposal = await categorizationProposal(
          context.principal.userId,
          transaction(current),
          undefined,
          tx,
        );
        const requiredBasis = source === "rule" ? "merchant_rule" : "transaction_evidence";
        if (
          currentProposal.suggestedCategory?.id !== category.id ||
          currentProposal.confidence !== decision.confidence ||
          currentProposal.meetsPolicyThreshold !== canApply ||
          currentProposal.suggestionBasis !== requiredBasis
        ) {
          throw new AppError(
            "conflict",
            "The categorization policy changed after the proposal was prepared.",
          );
        }
        confidence = currentProposal.confidence;
        threshold = currentProposal.threshold;
      }
      const mustProtectAmbiguousTransfer =
        !explicitExecution &&
        (source === "agent" ||
          (source === "rule" && !(options.unpairedRule && category.name !== transferCategory)));
      const [protectedReview] = mustProtectAmbiguousTransfer
        ? await tx
            .select({ id: financeReviewCases.id })
            .from(financeReviewCases)
            .where(
              and(
                eq(financeReviewCases.transactionId, before.id),
                eq(financeReviewCases.userId, context.principal.userId),
                eq(financeReviewCases.reason, "possible_transfer"),
                inArray(financeReviewCases.status, ["deferred", "open"]),
              ),
            )
            .limit(1)
        : [];
      if (
        mustProtectAmbiguousTransfer &&
        (current.reconciliationStatus === "candidate" || protectedReview)
      ) {
        throw new AppError(
          "forbidden",
          "Confirming an ambiguous transfer requires an interactive user session.",
        );
      }
      if (current.pending && decision.learnMerchant === "always") {
        throw new AppError(
          "invalid_request",
          "Pending transactions cannot create permanent categorization evidence.",
        );
      }
      if (decision.learnMerchant === "always")
        await confirmRule(
          tx,
          current.userId,
          { operation: "create", merchant: current.merchant, category: category.name },
          decision.rulePreviewRevision,
          options.ruleBatch?.snapshot,
        );
      if (!current.pending) {
        await assertSimpleClassification(tx, current, now);
      }
      // A decision about one review must not clear other evidence on the same transaction.
      const targetReviewId = options.requiredReviewId;
      const outstandingReviews =
        batchScope || targetReviewId
          ? await tx
              .select({ id: financeReviewCases.id })
              .from(financeReviewCases)
              .where(
                and(
                  eq(financeReviewCases.userId, context.principal.userId),
                  eq(financeReviewCases.transactionId, before.id),
                  inArray(financeReviewCases.status, ["deferred", "open"]),
                ),
              )
              .orderBy(financeReviewCases.id)
              .for("update")
          : [];
      const preserveReviewFlag = outstandingReviews.some((review) => review.id !== targetReviewId);
      const [updated] = await tx
        .update(financeTransactions)
        .set({
          category: category.name,
          categoryConfidence: Math.round(confidence * 10_000),
          categoryDecidedAt: now(),
          categoryId: category.id,
          categoryRationale: decision.rationale,
          categorySource: source,
          direction: options.direction,
          needsReview: preserveReviewFlag,
          reconciliationStatus: options.reconciliationStatus,
          transferGroupId: options.reconciliationStatus === "not_applicable" ? null : undefined,
          updatedAt: now(),
        })
        .where(
          and(
            eq(financeTransactions.id, before.id),
            eq(financeTransactions.userId, context.principal.userId),
          ),
        )
        .returning();
      if (!updated) {
        throw new AppError("conflict", "The transaction changed while it was being categorized.");
      }
      if (!updated.pending) {
        await clearActiveAllocations(tx, updated, true, now);
        await tx.insert(financeTransactionAllocations).values({
          allocationOrder: 0,
          amount: updated.amount,
          categoryId: category.id,
          rationale: decision.rationale,
          transactionId: updated.id,
          treatment: "personal",
          userId: context.principal.userId,
        });
      }
      if (!current.pending) {
        await tx.insert(financeClassificationDecisions).values({
          categoryId: category.id,
          categoryName: category.name,
          confidence: Math.round(confidence * 10_000),
          merchantId: before.merchantId,
          outcome: source === "user" ? userOutcome : "applied",
          rationale: decision.rationale,
          source,
          transactionId: before.id,
          userId: context.principal.userId,
        });
      }
      await tx
        .update(financeReviewCases)
        .set({ resolvedAt: now(), status: "resolved", updatedAt: now() })
        .where(
          and(
            eq(financeReviewCases.transactionId, before.id),
            eq(financeReviewCases.userId, context.principal.userId),
            targetReviewId
              ? eq(financeReviewCases.id, targetReviewId)
              : batchScope
                ? sql`false`
                : undefined,
            inArray(financeReviewCases.status, ["deferred", "open"]),
          ),
        );
      if (!current.pending && decision.learnMerchant === "always") {
        const rule = {
          category: category.name,
          merchantNormalized: normalizedMerchant(before.merchant),
          userId: context.principal.userId,
        };
        if (options.ruleBatch) options.ruleBatch.pending.push(rule);
        else await learnCategoryRule(tx, rule);
      }
      const after = await enrichTransaction(updated, tx);
      await tx.insert(auditEvents).values(
        auditValues({
          action: options.auditAction ?? "finance.transaction_categorized",
          after: {
            ...transactionAuditSnapshot(after),
            ...(options.auditAction === "finance.transfer_confirmed" &&
            batchScope?.transferCounterpart
              ? {
                  confirmedTransferPair: {
                    transactionRevision: updated.contextualRevision.toString(),
                    counterpartTransactionId: batchScope.transferCounterpart.transactionId,
                    counterpartRevision: batchScope.transferCounterpart.revision,
                  },
                }
              : {}),
            ...(maintenanceSource ? maintenanceAuditAttribution(context, maintenanceSource) : {}),
          },
          before: transactionAuditSnapshot(beforeValue),
          entityId: updated.id,
          entityType: "finance_transaction",
          ...context,
        }),
      );
      return after;
    };
    const value = executor ? await apply(executor) : await db.transaction(apply);
    return { applied: true, replayed: false, threshold, transaction: value };
  }
  return {
    applyCategorization,
    operations: {
      async applyVerifiedTransferPair(
        raw: unknown,
        context: MutationContext,
        executor: FinanceActionWriteExecutor,
      ) {
        if (!context.financeReviewBatchScope || !executor)
          throw new AppError("forbidden", "An exact Finance batch is required.");
        const decision = financeTransferPairDecisionSchema.parse(raw);
        const owner =
          context.principal.actorType === "user" &&
          context.principal.actorId === context.principal.userId;
        if (
          (!owner && context.principal.actorType !== "agent") ||
          !context.financeReviewBatchScope.ownerConfirmedTransferPair
        )
          throw new AppError(
            "forbidden",
            "A matching candidate is not proof of an internal transfer. Confirm both displayed legs from an exact batch.",
          );
        await requireWorkspaceExecution(executor, context.principal, "finances", now());
        const proof = await readTransferPairEvidence(
          executor,
          context.principal.userId,
          decision,
          now(),
          true,
        );
        const category = await categoryForName(context.principal.userId, "Transfers", executor);
        for (const review of proof.cases.filter((row) => row.reason === "possible_transfer")) {
          await executor
            .update(financeReviewCases)
            .set({ status: "resolved", resolvedAt: now(), updatedAt: now() })
            .where(eq(financeReviewCases.id, review.id));
          await executor.insert(auditEvents).values(
            auditValues({
              action: "finance.review_resolved",
              entityType: "finance_review_case",
              entityId: review.id,
              before: { status: review.status, reason: review.reason },
              after: {
                status: "resolved",
                reason: review.reason,
                pair: proof.pair.map((row) => row.id),
              },
              ...context,
            }),
          );
        }
        const result = [];
        const transferGroupId = randomUUID();
        for (const leg of proof.pair) {
          const other = proof.pair.find((row) => row.id !== leg.id);
          if (!other) throw new AppError("internal_error", "The transfer counterpart is missing.");
          result.push(
            await applyCategorization(
              {
                transactionId: leg.id,
                expectedTransactionUpdatedAt: leg.updatedAt.toISOString(),
                categoryId: category.id,
                confidence: 1,
                learnMerchant: "never",
                rationale: decision.rationale,
              },
              {
                ...context,
                financeReviewBatchScope: {
                  transactionId: leg.id,
                  reviewId: null,
                  transferReview: true,
                  transferCounterpart: {
                    transactionId: other.id,
                    revision: other.contextualRevision.toString(),
                  },
                },
              },
              context.principal.actorType === "user" ? "user" : "agent",
              "confirmed",
              {
                auditAction: "finance.transfer_confirmed",
                direction: "transfer",
                reconciliationStatus: "confirmed",
                reviewedExecution: true,
              },
              executor,
            ),
          );
        }
        await executor
          .update(financeTransactions)
          .set({ transferGroupId })
          .where(
            and(
              eq(financeTransactions.userId, context.principal.userId),
              inArray(
                financeTransactions.id,
                proof.pair.map((leg) => leg.id),
              ),
            ),
          );
        return result;
      },
      async qualifyBatchCategorization(
        raw: unknown,
        userId: string,
        executor: FinanceReadExecutor,
      ) {
        const decision = financeReviewBatchDecisionSchema.parse(raw);
        if (decision.kind !== "categorization") return false;
        const row = await ownedTransaction(userId, decision.transactionId, executor);
        if (
          row.contextualRevision.toString() !== decision.expectedTransactionRevision ||
          row.updatedAt.toISOString() !== decision.expectedTransactionUpdatedAt
        )
          return false;
        const proposal = await categorizationProposal(
          userId,
          transaction(row),
          undefined,
          executor,
        );
        return (
          proposal.meetsPolicyThreshold &&
          proposal.suggestionBasis === "transaction_evidence" &&
          proposal.suggestedCategory?.id === decision.categoryId &&
          proposal.confidence === decision.confidence
        );
      },
      async proposeCategorizations(
        userId: string,
        query: TransactionListQuery,
      ): Promise<FinanceCategorizationProposalPage> {
        return db.transaction(async (tx) => {
          await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ`);
          const transactions = await listTransactionsPage(
            userId,
            { ...query, review: "needs_review" },
            tx,
          );
          await onProposalSnapshotRead?.();
          const sourceByTransaction = new Map<string, MaterialSourceReference>();
          if (transactions.items.length > 0) {
            const sourceRows = await tx
              .select({ account: financeAccounts, item: financeTransactions })
              .from(financeTransactions)
              .innerJoin(financeAccounts, eq(financeAccounts.id, financeTransactions.accountId))
              .where(
                and(
                  eq(financeTransactions.userId, userId),
                  eq(financeAccounts.userId, userId),
                  inArray(
                    financeTransactions.id,
                    transactions.items.map((item) => item.id),
                  ),
                ),
              );
            for (const row of sourceRows) {
              sourceByTransaction.set(
                row.item.id,
                financeTransactionSourceValue(row.account, row.item),
              );
            }
          }
          return {
            items: await Promise.all(
              transactions.items.map((item) => {
                const source = sourceByTransaction.get(item.id);
                if (!source) {
                  throw new AppError(
                    "conflict",
                    "The transaction source changed while proposals were being prepared.",
                  );
                }
                return categorizationProposal(userId, item, source);
              }),
            ),
            nextCursor: transactions.nextCursor,
          };
        });
      },
      async proposeOutstandingCategorizations(
        userId: string,
        scope: MaintenanceScope,
        cursor?: string,
        onProgress?: FinanceSyncProgress,
      ): Promise<FinanceCategorizationProposalPage> {
        await onProgress?.();
        if (scope.type === "target" && scope.entityType === "finance_transaction") {
          const row = await ownedTransaction(userId, scope.id);
          if (!row.needsReview) return { items: [], nextCursor: null };
          const value = await enrichTransaction(row);
          return {
            items: [await categorizationProposal(userId, value)],
            nextCursor: null,
          };
        }
        if (scope.type === "target" && scope.entityType === "finance_review_case") {
          const [review] = await db
            .select({ transactionId: financeReviewCases.transactionId })
            .from(financeReviewCases)
            .where(and(eq(financeReviewCases.id, scope.id), eq(financeReviewCases.userId, userId)))
            .limit(1);
          if (!review) throw new AppError("not_found", "The finance review case was not found.");
          const row = await ownedTransaction(userId, review.transactionId);
          if (!row.needsReview) return { items: [], nextCursor: null };
          return {
            items: [await categorizationProposal(userId, await enrichTransaction(row))],
            nextCursor: null,
          };
        }
        if (
          scope.type === "target" &&
          scope.entityType !== "finance_account" &&
          scope.entityType !== "finance_transaction" &&
          scope.entityType !== "finance_review_case"
        ) {
          throw new AppError("invalid_request", "The Finance target type is not supported.");
        }
        if (scope.type === "target" && scope.entityType === "finance_account") {
          await ownedAccount(userId, scope.id);
        }
        return this.proposeCategorizations(userId, {
          ...(scope.type === "window" ? { from: scope.start, to: scope.end } : {}),
          ...(scope.type === "target" && scope.entityType === "finance_account"
            ? { accountId: scope.id }
            : {}),
          ...(cursor ? { cursor } : {}),
          limit: 50,
          review: "needs_review",
          // A settled transaction can still have a transfer case open. Transfer matching closes
          // it. As a question it reads as changed evidence, and the run starts over every time.
          flaggedOnly: true,
        });
      },
      async preparedCategorizationBasis(
        decision: ApplyFinanceCategorizationsInput["decisions"][number],
        userId: string,
        executor: FinanceReadExecutor = db,
      ): Promise<"merchant_rule" | "transaction_evidence" | null> {
        const item = await ownedTransaction(userId, decision.transactionId, executor);
        if (item.updatedAt.toISOString() !== decision.expectedTransactionUpdatedAt) return null;
        if (item.reconciliationStatus === "candidate") return null;
        const [transferReview] = await executor
          .select({ id: financeReviewCases.id })
          .from(financeReviewCases)
          .where(
            and(
              eq(financeReviewCases.transactionId, item.id),
              eq(financeReviewCases.userId, userId),
              eq(financeReviewCases.reason, "possible_transfer"),
              inArray(financeReviewCases.status, ["deferred", "open"]),
            ),
          )
          .limit(1);
        if (transferReview) return null;
        const proposal = await categorizationProposal(
          userId,
          transaction(item),
          undefined,
          executor,
        );
        if (
          proposal.suggestedCategory?.id !== decision.categoryId ||
          proposal.confidence !== decision.confidence ||
          !proposal.meetsPolicyThreshold ||
          !["merchant_rule", "transaction_evidence"].includes(proposal.suggestionBasis ?? "")
        )
          return null;
        return proposal.suggestionBasis;
      },
      async validatePreparedCategorizations(
        input: ApplyFinanceCategorizationsInput,
        userId: string,
        executor: FinanceReadExecutor = db,
      ) {
        for (const decision of input.decisions) {
          if (!(await this.preparedCategorizationBasis(decision, userId, executor))) return false;
        }
        return true;
      },
      async applyCategorizations(
        input: ApplyFinanceCategorizationsInput,
        context: MutationContext,
        executor?: FinanceActionWriteExecutor,
      ): Promise<FinanceCategorizationApplyResult[]> {
        if (
          context.principal.actorType === "agent" &&
          context.financePreparedAction !== true &&
          input.decisions.some((decision) => decision.learnMerchant === "always")
        ) {
          throw new AppError(
            "forbidden",
            "Permanent merchant rules require review or an explicitly prepared Finance action.",
          );
        }
        // An action-review approval is all-or-nothing: letting the legacy batch
        // result wrapper convert one writer error into a returned `failed` item
        // would terminalize the review after a partial ledger mutation.
        if (executor) {
          // One approval can include two purchases at the same merchant. Resolve
          // the rule against the locked pre-write history, never the first edit
          // made by this very batch. Each target still checks its own token.
          let ruleBatch: RuleBatch | undefined;
          if (input.decisions.some((row) => row.learnMerchant === "always")) {
            await lockReimbursementTopology(executor, context.principal.userId);
            ruleBatch = {
              snapshot: await loadRulePreviews(executor, context.principal.userId),
              pending: [],
            };
          }
          const results: FinanceCategorizationApplyResult[] = [];
          for (const decision of input.decisions) {
            const result = await applyCategorization(
              decision,
              context,
              context.principal.actorType === "user" ? "user" : "agent",
              "confirmed",
              ruleBatch ? { ruleBatch } : {},
              executor,
            );
            results.push({
              ...result,
              error: null,
              status: result.applied ? "applied" : "review_required",
              transactionId: decision.transactionId,
            });
          }
          // A new rule would otherwise change a later purchase’s proposal
          // from transaction evidence to a merchant rule mid-approval.
          for (const rule of ruleBatch?.pending ?? []) await learnCategoryRule(executor, rule);
          return results;
        }
        return mapWithConcurrency(input.decisions, 4, async (decision) => {
          try {
            const result = await applyCategorization(
              decision,
              context,
              context.principal.actorType === "user" ? "user" : "agent",
              "confirmed",
              {},
              executor,
            );
            return {
              ...result,
              error: null,
              status: result.applied ? ("applied" as const) : ("review_required" as const),
              transactionId: decision.transactionId,
            };
          } catch (error) {
            return {
              applied: false,
              error: categorizationApplyError(error, context.requestId),
              replayed: false,
              status: "failed" as const,
              threshold: null,
              transaction: null,
              transactionId: decision.transactionId,
            };
          }
        });
      },
      async applyApprovedRules(
        input: ApplyFinanceCategorizationsInput,
        context: MutationContext,
      ): Promise<FinanceCategorizationApplyResult[]> {
        if (context.principal.actorType !== "agent") {
          throw new AppError("forbidden", "Finance maintenance rules require an agent principal.");
        }
        if (input.decisions.some((decision) => decision.learnMerchant !== "never")) {
          throw new AppError(
            "invalid_request",
            "Applying an approved Finance rule does not create or alter merchant rules.",
          );
        }
        for (const decision of input.decisions) {
          const row = await ownedTransaction(context.principal.userId, decision.transactionId);
          if (row.pending) {
            throw new AppError(
              "invalid_request",
              "Pending transactions cannot be categorized by maintenance.",
            );
          }
          const [protectedReview] = await db
            .select({ id: financeReviewCases.id })
            .from(financeReviewCases)
            .where(
              and(
                eq(financeReviewCases.transactionId, row.id),
                eq(financeReviewCases.userId, context.principal.userId),
                eq(financeReviewCases.reason, "possible_transfer"),
                inArray(financeReviewCases.status, ["deferred", "open"]),
              ),
            )
            .limit(1);
          if (row.reconciliationStatus === "candidate" || protectedReview) {
            throw new AppError(
              "forbidden",
              "Confirming an ambiguous transfer requires an interactive user session.",
            );
          }
        }
        return mapWithConcurrency(input.decisions, 4, async (decision) => {
          try {
            const result = await applyCategorization(decision, context, "rule");
            return {
              ...result,
              error: null,
              status: "applied" as const,
              transactionId: decision.transactionId,
            };
          } catch (error) {
            return {
              applied: false,
              error: categorizationApplyError(error, context.requestId),
              replayed: false,
              status: "failed" as const,
              threshold: null,
              transaction: null,
              transactionId: decision.transactionId,
            };
          }
        });
      },
      async applyApprovedOneOffs(
        input: ApplyFinanceCategorizationsInput,
        context: MutationContext,
      ): Promise<FinanceCategorizationApplyResult[]> {
        if (context.principal.actorType !== "agent") {
          throw new AppError(
            "forbidden",
            "Finance maintenance one-offs require an agent principal.",
          );
        }
        if (input.decisions.some((decision) => decision.learnMerchant !== "never")) {
          throw new AppError(
            "invalid_request",
            "Finance maintenance never creates reusable merchant rules from one-off decisions.",
          );
        }
        for (const decision of input.decisions) {
          const row = await ownedTransaction(context.principal.userId, decision.transactionId);
          if (row.pending) {
            throw new AppError(
              "invalid_request",
              "Pending transactions cannot be categorized by maintenance.",
            );
          }
          const [protectedReview] = await db
            .select({ id: financeReviewCases.id })
            .from(financeReviewCases)
            .where(
              and(
                eq(financeReviewCases.transactionId, row.id),
                eq(financeReviewCases.userId, context.principal.userId),
                eq(financeReviewCases.reason, "possible_transfer"),
                inArray(financeReviewCases.status, ["deferred", "open"]),
              ),
            )
            .limit(1);
          if (row.reconciliationStatus === "candidate" || protectedReview) {
            throw new AppError(
              "forbidden",
              "Confirming an ambiguous transfer requires an interactive user session.",
            );
          }
        }
        return this.applyCategorizations(input, context);
      },
    },
  };
}

export type FinanceCategorization = ReturnType<typeof createFinanceCategorization>;
