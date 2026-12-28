import { randomUUID } from "node:crypto";
import {
  auditEvents,
  financeAccounts,
  financeCategories,
  financeCategoryRules,
  financeClassificationDecisions,
  financeMerchants,
  financeMutationRecords,
  financeReviewCases,
  financeTransactionAllocations,
  financeTransactions,
} from "@personal-os/database";
import {
  type CreateFinanceTransactionInput,
  type FinanceCreationIntent,
  type FinanceCreationReceipt,
  type FinanceCsvImportInput,
  type FinanceReceiptReview,
  type FinanceReceiptReviewInput,
  financePlanningEvidenceCurrencySchema,
  idSchema,
  type MergeFinanceMerchantsInput,
  type SetFinanceTransactionBreakdownInput,
  toCents,
  type UpdateFinanceMerchantInput,
  type UpdateFinanceTransactionInput,
} from "@personal-os/domain";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { auditValues } from "../../audit.js";
import { requireDatabaseRecord } from "../../database.js";
import { AppError } from "../../errors.js";
import type { Principal } from "../../types.js";
import { requireWorkspaceExecution } from "../../workspace-execution.js";
import {
  executeFinanceIdempotently,
  type FinanceMutationContext,
  financeMutationLock,
  requireFinanceExecution,
  requireFinanceMutation,
} from "../context.js";
import { prepareFinanceImport } from "../csv.js";
import {
  assertSimpleClassification,
  clearActiveAllocations,
  prepareBreakdown,
} from "../ledger-allocations.js";
import { evaluateMerchantEvidence } from "../merchant-evidence.js";
import { normalizedMerchant } from "../merchant-identity.js";
import { receiptAccess } from "../receipt-access.js";
import { lockReimbursementTopology } from "../reimbursement-locks.js";
import { confirmRule, nextRuleVersion } from "../rule-preview.js";
import { checkEditRevision, hasManualEntryReceipt, transaction } from "../transaction-edit.js";
import type { FinanceCashflowIntelligence } from "./cashflow-intelligence.js";
import type { FinanceCategories } from "./categories.js";
import type { FinanceCategorization } from "./categorization.js";
import type { FinanceRecords } from "./records.js";
import type { FinanceSubservices } from "./subservices.js";
import {
  canonicalResult,
  type FinanceActionWriteExecutor,
  type FinanceWriteExecutor,
  legacyMutationContext,
  type MutationContext,
  type Options,
  transactionAuditSnapshot,
} from "./support.js";

/** Creates, imports and edits transactions and merchants. */
export function createFinanceTransactions(
  options: Options,
  {
    subservices,
    records,
    categories,
    cashflowIntelligence,
    categorization,
  }: {
    subservices: FinanceSubservices;
    records: FinanceRecords;
    categories: FinanceCategories;
    cashflowIntelligence: FinanceCashflowIntelligence;
    categorization: FinanceCategorization;
  },
) {
  const { db, log, now, searchReceiptCandidates } = options;
  const { merchants } = subservices;
  const { ownedTransaction, enrichTransaction, checkCreationOwner, ownedAccount, createOnce } =
    records;
  const { automaticCategorization, merchantFor, categoryForName, learnCategoryRule } = categories;
  const { refreshCashflowIntelligence } = cashflowIntelligence;
  const { applyCategorization } = categorization;

  return {
    async reviewReceipt(
      principal: Principal,
      transactionId: string,
      input: FinanceReceiptReviewInput,
    ): Promise<FinanceReceiptReview> {
      const userId = principal.userId;
      const row = await ownedTransaction(userId, transactionId);
      const transaction = await enrichTransaction(row);
      const question = `What did you buy or pay for at ${transaction.merchant}?`;
      const empty = (
        status: "not_requested" | "mail_disabled" | "unavailable",
      ): FinanceReceiptReview => ({
        evidence: { confidence: 0, matches: [], nextAction: "ask_person", question, status },
        transaction,
      });
      if (!input.searchMail) return empty("not_requested");
      const mailAccountIds = input.mailAccountIds ?? [];
      const allowed = () => receiptAccess(db, principal, mailAccountIds, now);
      if (!(await allowed())) return empty("mail_disabled");
      const currencyCode = financePlanningEvidenceCurrencySchema.safeParse(row.currencyCode).data;
      if (!searchReceiptCandidates || !currencyCode || !row.merchant.trim())
        return empty("unavailable");
      const start = new Date(`${transaction.date}T00:00:00.000Z`);
      start.setUTCDate(start.getUTCDate() - input.windowDays);
      try {
        const matches = await searchReceiptCandidates(userId, {
          amountCents: Math.abs(row.amount),
          currencyCode,
          mailAccountIds,
          from: start.toISOString().slice(0, 10),
          merchant: transaction.merchant,
          to: transaction.date,
        });
        if (!(await allowed())) return empty("mail_disabled");
        const status =
          matches.length === 1 ? "matched" : matches.length > 1 ? "conflicting" : "no_match";
        return {
          evidence: {
            // Text matches require review. They carry no calibrated confidence.
            confidence: 0,
            matches,
            nextAction: status === "matched" ? "review_evidence" : "ask_person",
            question,
            status,
          },
          transaction,
        };
      } catch (error) {
        if (error instanceof AppError && error.code === "forbidden") throw error;
        log?.({
          durationMs: 0,
          event: "finance_receipt_mail_search_failed",
          method: "INTERNAL",
          path: "/v1/finances/transactions/receipt-review",
          requestId: randomUUID(),
          status: 503,
        });
        return empty("unavailable");
      }
    },
    async listMerchants(userId: string, limit = 50) {
      return merchants.listMerchants(userId, limit);
    },
    async updateMerchant(
      id: string,
      input: UpdateFinanceMerchantInput,
      context: MutationContext,
      executor: FinanceWriteExecutor = db,
    ) {
      return merchants.updateMerchant(id, input, context, executor);
    },
    async mergeMerchants(
      input: MergeFinanceMerchantsInput,
      context: MutationContext,
      executor?: FinanceActionWriteExecutor,
    ) {
      return merchants.mergeMerchants(input, context, executor);
    },
    async recoverFinanceCreation(
      intent: FinanceCreationIntent,
      context: FinanceMutationContext,
    ): Promise<FinanceCreationReceipt> {
      requireFinanceMutation(context);
      if (
        context.actorType !== "user" ||
        context.actorId !== context.userId ||
        intent.expectedOwnerId !== context.userId
      )
        throw new AppError("forbidden", "Only the account owner can check an earlier creation.");
      return db.transaction(async (tx) => {
        // Wait for a writer that already acquired the key. A missing record is
        // still ambiguous, so a retry must use this key even after a reload.
        await tx.execute(financeMutationLock(context.userId, intent.idempotencyKey));
        const row = await tx.query.financeMutationRecords.findFirst({
          where: and(
            eq(financeMutationRecords.userId, context.userId),
            eq(financeMutationRecords.actorId, context.actorId),
            eq(financeMutationRecords.actorType, "user"),
            eq(financeMutationRecords.operation, `finance.${intent.kind}.create`),
            eq(financeMutationRecords.idempotencyKey, intent.idempotencyKey),
          ),
        });
        if (!row) return { state: "unknown" } as const;
        if (row.status === "failed") return { state: "failed" } as const;
        if (row.status !== "completed") return { state: "pending" } as const;
        const id = idSchema.parse(row.response?.id);
        const table = intent.kind === "account" ? financeAccounts : financeTransactions;
        const [live] = await tx
          .select({ id: table.id })
          .from(table)
          .where(and(eq(table.userId, context.userId), eq(table.id, id)))
          .limit(1);
        return live ? ({ state: "completed", id } as const) : ({ state: "removed" } as const);
      });
    },
    async createTransaction(
      input: CreateFinanceTransactionInput,
      context: MutationContext,
      executor?: FinanceActionWriteExecutor,
    ) {
      checkCreationOwner(input, context);
      const write = async (tx: FinanceActionWriteExecutor) => {
        await lockReimbursementTopology(tx, context.principal.userId);
        const target = await ownedAccount(context.principal.userId, input.accountId, tx);
        if (target.provider !== "manual")
          throw new AppError("invalid_request", "Choose a manual account for this entry.");
        const automatic =
          input.category === null
            ? await automaticCategorization(context.principal.userId, input.merchant, tx)
            : {
                category: input.category,
                confidence:
                  input.categoryConfidence === null
                    ? 10_000
                    : Math.round(input.categoryConfidence * 10_000),
                needsReview: input.categoryConfidence !== null && input.categoryConfidence < 0.8,
              };
        const merchantRecord = await merchantFor(
          context.principal.userId,
          input.merchant,
          "user",
          tx,
        );
        const categoryRecord = automatic.category
          ? await categoryForName(context.principal.userId, automatic.category, tx)
          : null;
        if (input.category !== null && categoryRecord) {
          await tx
            .select({ id: financeCategories.id })
            .from(financeCategories)
            .where(eq(financeCategories.userId, context.principal.userId))
            .orderBy(financeCategories.id)
            .for("update");
        }
        const created = requireDatabaseRecord(
          (
            await tx
              .insert(financeTransactions)
              .values({
                accountId: input.accountId,
                amount: toCents(input.amount),
                currencyCode: target.currencyCode,
                category: automatic.category,
                categoryId: categoryRecord?.id ?? null,
                categoryConfidence: automatic.confidence,
                categorySource:
                  input.category === null ? (automatic.category ? "rule" : null) : "user",
                categoryDecidedAt: input.category === null ? null : now(),
                direction: input.direction,
                merchant: input.merchant,
                merchantId: merchantRecord.id,
                needsReview: automatic.needsReview,
                notes: input.notes,
                transactionDate: input.date,
                userId: context.principal.userId,
              })
              .returning()
          )[0],
          "The transaction could not be created.",
        );
        if (categoryRecord && !created.pending) {
          await tx.insert(financeTransactionAllocations).values({
            allocationOrder: 0,
            amount: created.amount,
            categoryId: categoryRecord.id,
            rationale: "Initial transaction category.",
            transactionId: created.id,
            treatment: "personal",
            userId: context.principal.userId,
          });
        }
        await tx.insert(auditEvents).values(
          auditValues({
            action: "finance.transaction_created",
            after: transactionAuditSnapshot(transaction(created)),
            before: null,
            entityId: created.id,
            entityType: "finance_transaction",
            ...context,
          }),
        );
        if (input.category !== null && categoryRecord) {
          await tx.insert(financeClassificationDecisions).values({
            categoryId: categoryRecord.id,
            categoryName: categoryRecord.name,
            confidence: 10_000,
            merchantId: merchantRecord.id,
            outcome: "confirmed",
            rationale: "Categorized directly by the user.",
            source: "user",
            transactionId: created.id,
            userId: context.principal.userId,
          });
        }
        await refreshCashflowIntelligence(context.principal.userId, tx);
        return enrichTransaction(created, tx);
      };
      if (!executor && input.idempotencyKey)
        return createOnce(
          { kind: "transaction", idempotencyKey: input.idempotencyKey },
          input,
          context,
          write,
          async (id) => enrichTransaction(await ownedTransaction(context.principal.userId, id)),
        );
      return executor ? write(executor) : db.transaction(write);
    },
    async previewCsv(userId: string, input: FinanceCsvImportInput) {
      return db.transaction(
        async (tx) => (await prepareFinanceImport(tx, userId, input, false)).summary,
        { isolationLevel: "repeatable read", accessMode: "read only" },
      );
    },
    async importCsv(
      input: FinanceCsvImportInput,
      context: MutationContext,
      executor?: FinanceActionWriteExecutor,
    ) {
      const write = async (tx: FinanceActionWriteExecutor) => {
        await lockReimbursementTopology(tx, context.principal.userId);
        const { destination, records, repairs, summary } = await prepareFinanceImport(
          tx,
          context.principal.userId,
          input,
          true,
        );
        let imported = 0;
        for (const repair of repairs) {
          const [updated] = await tx
            .update(financeTransactions)
            .set({ providerDirection: repair.direction, updatedAt: now() })
            .where(
              and(
                eq(financeTransactions.userId, context.principal.userId),
                eq(financeTransactions.accountId, destination.id),
                eq(financeTransactions.id, repair.id),
                eq(financeTransactions.contextualRevision, repair.revision),
                isNull(financeTransactions.providerDirection),
                eq(financeTransactions.direction, "transfer"),
              ),
            )
            .returning({ id: financeTransactions.id });
          if (!updated)
            throw new AppError("conflict", "Transfer evidence changed. Preview this file again.");
        }
        for (const record of records) {
          const automatic = await automaticCategorization(
            context.principal.userId,
            record.merchant,
            tx,
          );
          const merchantRecord = await merchantFor(
            context.principal.userId,
            record.merchant,
            "provider",
            tx,
          );
          const categoryRecord = automatic.category
            ? await categoryForName(context.principal.userId, automatic.category, tx)
            : null;
          const providerTransactionId = record.providerTransactionId;
          const [created] = await tx
            .insert(financeTransactions)
            .values({
              accountId: destination.id,
              amount: toCents(record.amount),
              currencyCode: record.currencyCode,
              category: automatic.category,
              categoryId: categoryRecord?.id ?? null,
              categoryConfidence: automatic.confidence,
              categorySource: automatic.category ? "rule" : null,
              direction: record.direction,
              providerDirection: record.providerDirection ?? null,
              merchant: record.merchant,
              merchantId: merchantRecord.id,
              needsReview: automatic.needsReview,
              notes: record.notes,
              providerTransactionId,
              transactionDate: record.date,
              userId: context.principal.userId,
            })
            .onConflictDoNothing({
              target: [financeTransactions.accountId, financeTransactions.providerTransactionId],
            })
            .returning({ id: financeTransactions.id });
          if (!created)
            throw new AppError(
              "conflict",
              "An imported transaction ID already exists outside this date range. Review the original entry.",
            );
          imported += 1;
        }
        const result = {
          imported,
          skipped: summary.duplicates + summary.unsupported + summary.ambiguous,
          ...(repairs.length ? { directionRepairs: repairs.length } : {}),
          ...(summary.unsupported ? { unsupported: summary.unsupported } : {}),
          ...(summary.ambiguous ? { ambiguous: summary.ambiguous } : {}),
        };
        await tx.insert(auditEvents).values(
          auditValues({
            action: "finance.csv_imported",
            after: {
              ...result,
              provider: input.provider,
              ...(repairs.length
                ? { repairs: repairs.map(({ id, direction }) => ({ id, direction })) }
                : {}),
            },
            before: null,
            entityId: destination.id,
            entityType: "finance_account",
            ...context,
          }),
        );
        await refreshCashflowIntelligence(context.principal.userId, tx);
        return result;
      };
      return executor ? write(executor) : db.transaction(write);
    },
    async setTransactionBreakdown(
      id: string,
      input: SetFinanceTransactionBreakdownInput,
      context: MutationContext,
      executor?: FinanceActionWriteExecutor,
    ) {
      if (context.principal.actorType === "agent" && context.financePreparedAction !== true) {
        throw new AppError(
          "forbidden",
          "Finance transaction breakdowns require an explicitly prepared Finance action.",
        );
      }
      const write = async (tx: FinanceActionWriteExecutor) => {
        await lockReimbursementTopology(tx, context.principal.userId);
        const [before] = await tx
          .select()
          .from(financeTransactions)
          .where(
            and(
              eq(financeTransactions.id, id),
              eq(financeTransactions.userId, context.principal.userId),
            ),
          )
          .for("update")
          .limit(1);
        if (!before) throw new AppError("not_found", "The finance transaction was not found.");
        if (before.updatedAt.toISOString() !== input.expectedTransactionUpdatedAt) {
          throw new AppError("conflict", "The transaction changed before its breakdown was saved.");
        }
        await checkEditRevision(tx, before, input);
        const { existingAllocations, categoryById, save } = await prepareBreakdown(
          tx,
          before,
          input,
          context.principal.actorType === "agent" ? "agent" : "user",
          now,
        );
        let priorFutureRule: typeof financeCategoryRules.$inferSelect | null = null;
        let futureRuleEvidence: Record<string, unknown> | null = null;
        if (input.futureRule) {
          const proposedCategoryIds = new Set(
            input.allocations.map((allocation) => allocation.categoryId),
          );
          if (
            proposedCategoryIds.size !== 1 ||
            !proposedCategoryIds.has(input.futureRule.categoryId)
          ) {
            throw new AppError(
              "invalid_request",
              "A reusable merchant rule requires a single-category breakdown; save this mixed split one-off instead.",
            );
          }
          if (!before.merchantId)
            throw new AppError(
              "invalid_request",
              "A reusable merchant rule needs an identified merchant. Save this breakdown as one-off instead.",
            );
          const [merchant] = await tx
            .select()
            .from(financeMerchants)
            .where(
              and(
                eq(financeMerchants.id, before.merchantId),
                eq(financeMerchants.userId, context.principal.userId),
              ),
            )
            .for("update")
            .limit(1);
          if (!merchant)
            throw new AppError("not_found", "The reusable-rule merchant was not found.");
          const decisions = await tx
            .select({
              categoryName: financeClassificationDecisions.categoryName,
              outcome: financeClassificationDecisions.outcome,
            })
            .from(financeClassificationDecisions)
            .where(
              and(
                isNull(financeClassificationDecisions.retractedAt),
                eq(financeClassificationDecisions.userId, context.principal.userId),
                eq(financeClassificationDecisions.merchantId, merchant.id),
                inArray(financeClassificationDecisions.outcome, ["confirmed", "corrected"]),
              ),
            )
            .orderBy(financeClassificationDecisions.id)
            .for("update");
          const evaluation = evaluateMerchantEvidence({
            behavior: merchant.behavior,
            merchantName: merchant.displayName,
            observations: decisions.map((decision) => ({
              category: decision.categoryName,
              outcome: decision.outcome as "confirmed" | "corrected",
            })),
          });
          const futureCategory = categoryById.get(input.futureRule.categoryId);
          if (
            !futureCategory ||
            !evaluation.merchantOnlyEligible ||
            evaluation.category !== futureCategory.name
          ) {
            throw new AppError(
              "invalid_request",
              "This merchant history is not eligible for a reusable category rule. Save the breakdown as one-off instead.",
            );
          }
          await confirmRule(
            tx,
            before.userId,
            { operation: "create", merchant: before.merchant, category: futureCategory.name },
            input.futureRule.rulePreviewRevision,
          );
          priorFutureRule =
            (
              await tx
                .select()
                .from(financeCategoryRules)
                .where(
                  and(
                    eq(financeCategoryRules.userId, context.principal.userId),
                    eq(
                      financeCategoryRules.merchantNormalized,
                      normalizedMerchant(before.merchant),
                    ),
                  ),
                )
                .for("update")
                .limit(1)
            )[0] ?? null;
          futureRuleEvidence = {
            behavior: evaluation.behavior,
            category: evaluation.category,
            confirmationCount: decisions.filter(
              (decision) =>
                decision.outcome === "confirmed" && decision.categoryName === evaluation.category,
            ).length,
            sourceTransactionId: before.id,
          };
        }
        const { saved } = await save();
        if (input.futureRule) {
          const category = categoryById.get(input.futureRule.categoryId);
          if (!category) throw new AppError("not_found", "The future rule category was not found.");
          await tx
            .insert(financeCategoryRules)
            .values({
              category: category.name,
              evidence: futureRuleEvidence ?? {},
              merchantNormalized: normalizedMerchant(before.merchant),
              rationale: input.futureRule.rationale,
              userId: context.principal.userId,
            })
            .onConflictDoUpdate({
              set: {
                category: category.name,
                evidence: futureRuleEvidence ?? {},
                rationale: input.futureRule.rationale,
                updatedAt: nextRuleVersion,
              },
              target: [financeCategoryRules.userId, financeCategoryRules.merchantNormalized],
            });
        }
        if (before.merchantId) {
          const allocationEvidence: Array<typeof financeClassificationDecisions.$inferInsert> = [
            ...new Map(
              input.allocations.map((allocation) => [
                allocation.categoryId,
                categoryById.get(allocation.categoryId),
              ]),
            ).entries(),
          ].flatMap(([categoryId, category]) =>
            category
              ? [
                  {
                    categoryId,
                    categoryName: category.name,
                    confidence: 10_000,
                    merchantId: before.merchantId,
                    outcome:
                      context.principal.actorType === "user"
                        ? ("confirmed" as const)
                        : ("applied" as const),
                    rationale: input.rationale,
                    source:
                      context.principal.actorType === "user"
                        ? ("user" as const)
                        : ("agent" as const),
                    transactionId: before.id,
                    userId: context.principal.userId,
                  },
                ]
              : [],
          );
          const replacementCategoryIds = new Set(
            input.allocations.map((allocation) => allocation.categoryId),
          );
          const activeCategoryIds = existingAllocations
            .filter((allocation) => allocation.state === "active")
            .map((allocation) => allocation.categoryId);
          // Invalidated rows are durable prior-breakdown evidence. Only a row
          // with no allocation history at all may fall back to its legacy
          // transaction category when recording a replacement correction.
          const oldCategoryIds =
            activeCategoryIds.length > 0
              ? activeCategoryIds
              : existingAllocations.length === 0 && before.categoryId
                ? [before.categoryId]
                : [];
          const removedCategoryIds = [
            ...new Set(
              oldCategoryIds.filter((categoryId) => !replacementCategoryIds.has(categoryId)),
            ),
          ];
          if (removedCategoryIds.length > 0) {
            const removedCategories = await tx
              .select({ id: financeCategories.id, name: financeCategories.name })
              .from(financeCategories)
              .where(
                and(
                  eq(financeCategories.userId, context.principal.userId),
                  inArray(financeCategories.id, removedCategoryIds),
                ),
              );
            allocationEvidence.push(
              ...removedCategories.map((category) => ({
                categoryId: category.id,
                categoryName: category.name,
                confidence: 10_000,
                merchantId: before.merchantId,
                outcome: "corrected" as const,
                rationale: input.rationale,
                source:
                  context.principal.actorType === "user" ? ("user" as const) : ("agent" as const),
                transactionId: before.id,
                userId: context.principal.userId,
              })),
            );
          }
          if (allocationEvidence.length > 0) {
            await tx.insert(financeClassificationDecisions).values(allocationEvidence);
          }
          const [merchant] = await tx
            .select()
            .from(financeMerchants)
            .where(
              and(
                eq(financeMerchants.id, before.merchantId),
                eq(financeMerchants.userId, context.principal.userId),
              ),
            )
            .for("update")
            .limit(1);
          const decisions = await tx
            .select({
              categoryName: financeClassificationDecisions.categoryName,
              outcome: financeClassificationDecisions.outcome,
            })
            .from(financeClassificationDecisions)
            .where(
              and(
                eq(financeClassificationDecisions.merchantId, before.merchantId),
                isNull(financeClassificationDecisions.retractedAt),
              ),
            );
          const evaluation = evaluateMerchantEvidence({
            ...(merchant ? { behavior: merchant.behavior } : {}),
            merchantName: before.merchant,
            observations: decisions
              .filter(
                (decision) => decision.outcome === "confirmed" || decision.outcome === "corrected",
              )
              .map((decision) => ({
                category: decision.categoryName,
                outcome: decision.outcome as "confirmed" | "corrected",
              })),
          });
          const splitCategoryIds = new Set(
            input.allocations.map((allocation) => allocation.categoryId),
          );
          await tx
            .update(financeMerchants)
            .set({
              behavior:
                splitCategoryIds.size > 1 || merchant?.behavior === "mixed"
                  ? "mixed"
                  : evaluation.behavior,
              updatedAt: now(),
            })
            .where(
              and(
                eq(financeMerchants.id, before.merchantId),
                eq(financeMerchants.userId, context.principal.userId),
              ),
            );
        }
        const value = await enrichTransaction(saved, tx);
        const savedAllocations = (value.allocations ?? []).filter(
          (item) => item.state === "active",
        );
        await tx.insert(auditEvents).values(
          auditValues({
            action: "finance.transaction_breakdown_set",
            after: {
              allocationCount: savedAllocations.length,
              reimbursableAllocationCount: savedAllocations.filter(
                (item) => item.treatment === "reimbursable",
              ).length,
              futureRule: input.futureRule
                ? {
                    category: categoryById.get(input.futureRule.categoryId)?.name ?? null,
                    evidence: futureRuleEvidence,
                    rationaleProvided: true,
                    scope: "normalized_merchant",
                  }
                : null,
            },
            before: {
              allocationCount: existingAllocations.filter((item) => item.state === "active").length,
              reimbursableAllocationCount: existingAllocations.filter(
                (item) => item.state === "active" && item.treatment === "reimbursable",
              ).length,
              futureRule: priorFutureRule
                ? { category: priorFutureRule.category, scope: "normalized_merchant" }
                : null,
              transactionUpdatedAt: before.updatedAt.toISOString(),
            },
            entityId: before.id,
            entityType: "finance_transaction",
            ...context,
          }),
        );
        return value;
      };
      return executor ? write(executor) : db.transaction(write);
    },
    async importFinanceTransactions(
      input: FinanceCsvImportInput & { idempotencyKey: string },
      context: FinanceMutationContext,
    ) {
      return executeFinanceIdempotently(
        db,
        context,
        {
          idempotencyKey: input.idempotencyKey,
          lockLedgerTopology: true,
          operation: "finance.transactions.import",
          payload: input,
        },
        async (tx) => {
          const { idempotencyKey: _idempotencyKey, ...legacyInput } = input;
          const data = await this.importCsv(legacyInput, legacyMutationContext(context), tx);
          return canonicalResult(
            data,
            `${data.imported} transactions imported. ${data.skipped} skipped.`,
          );
        },
      );
    },
    async updateFinanceTransaction(
      id: string,
      input: UpdateFinanceTransactionInput & { idempotencyKey: string },
      context: FinanceMutationContext,
    ) {
      return executeFinanceIdempotently(
        db,
        context,
        {
          idempotencyKey: input.idempotencyKey,
          lockLedgerTopology: true,
          operation: "finance.transaction.update",
          payload: { id, ...input },
        },
        async (tx) => {
          const { idempotencyKey: _idempotencyKey, ...legacyInput } = input;
          await requireFinanceExecution(tx, context, now());
          const data = await this.updateTransaction(
            id,
            legacyInput,
            { ...legacyMutationContext(context), financeReviewedExecution: true },
            tx,
          );
          return canonicalResult(data, "Transaction updated.");
        },
      );
    },
    async updateFinanceMerchant(
      id: string,
      input: UpdateFinanceMerchantInput & { idempotencyKey: string },
      context: FinanceMutationContext,
    ) {
      return executeFinanceIdempotently(
        db,
        context,
        {
          idempotencyKey: input.idempotencyKey,
          operation: "finance.merchant.update",
          payload: { id, ...input },
        },
        async (tx) => {
          const { idempotencyKey: _idempotencyKey, ...legacyInput } = input;
          const data = await this.updateMerchant(
            id,
            legacyInput,
            legacyMutationContext(context),
            tx,
          );
          return canonicalResult(data, "Merchant updated.");
        },
      );
    },
    async mergeFinanceMerchantRecords(
      input: MergeFinanceMerchantsInput & { idempotencyKey: string },
      context: FinanceMutationContext,
    ) {
      return executeFinanceIdempotently(
        db,
        context,
        {
          idempotencyKey: input.idempotencyKey,
          operation: "finance.merchant.merge",
          payload: input,
        },
        async (tx) => {
          const { idempotencyKey: _idempotencyKey, ...legacyInput } = input;
          const data = await this.mergeMerchants(legacyInput, legacyMutationContext(context), tx);
          return canonicalResult(data, "Merchants merged.");
        },
      );
    },
    async updateTransaction(
      id: string,
      input: UpdateFinanceTransactionInput,
      context: MutationContext,
      executor?: FinanceActionWriteExecutor,
    ) {
      if (
        context.principal.actorType === "agent" &&
        context.financePreparedAction !== true &&
        context.financeReviewedExecution !== true
      ) {
        throw new AppError(
          "forbidden",
          "Finance transaction edits require an interactive user session.",
        );
      }
      const write = async (tx: FinanceActionWriteExecutor) => {
        await lockReimbursementTopology(tx, context.principal.userId);
        const before = await ownedTransaction(context.principal.userId, id, tx);
        if (input.date !== undefined) {
          // A date is ledger evidence: only a manually entered transaction's date
          // may change, and only against the revision the editor displayed.
          if (input.expectedTransactionUpdatedAt === undefined)
            throw new AppError(
              "invalid_request",
              "A date change needs the transaction's current revision.",
            );
          if (context.principal.actorType === "agent" && input.category !== undefined)
            throw new AppError(
              "invalid_request",
              "Change a transaction's date separately from an agent categorization.",
            );
          const [source] = await tx
            .select({ provider: financeAccounts.provider })
            .from(financeAccounts)
            .where(eq(financeAccounts.id, before.accountId))
            .limit(1);
          if (
            source?.provider !== "manual" &&
            !(await hasManualEntryReceipt(tx, before.id, before.userId))
          )
            throw new AppError("invalid_request", "Dates on synced transactions can't be changed.");
          if (before.updatedAt.toISOString() !== input.expectedTransactionUpdatedAt)
            throw new AppError("conflict", "The transaction changed; reload it before editing.");
        }
        if (context.financeReviewedExecution) {
          await requireWorkspaceExecution(tx, context.principal, "finances", now());
          if (
            context.principal.actorType === "agent" &&
            input.category !== undefined &&
            input.expectedTransactionUpdatedAt === undefined
          )
            throw new AppError(
              "invalid_request",
              "expectedTransactionUpdatedAt is required when changing or clearing a category.",
            );
          if (
            input.expectedTransactionUpdatedAt !== undefined &&
            before.updatedAt.toISOString() !== input.expectedTransactionUpdatedAt
          )
            throw new AppError("conflict", "The transaction changed; reload it before editing.");
        }
        if (
          context.principal.actorType === "agent" &&
          input.category !== undefined &&
          !(context.financeReviewedExecution && input.category === null)
        ) {
          if (
            (context.financePreparedAction !== true && context.financeReviewedExecution !== true) ||
            input.category === null ||
            input.confidence === undefined ||
            input.expectedTransactionUpdatedAt === undefined ||
            input.rationale === undefined
          ) {
            throw new AppError(
              "forbidden",
              "Agent transaction categorization requires an explicitly prepared Finance action.",
            );
          }
          const category = await categoryForName(context.principal.userId, input.category, tx);
          if (!category) throw new AppError("not_found", "The Finance category was not found.");
          const categorized = await applyCategorization(
            {
              categoryId: category.id,
              confidence: input.confidence,
              expectedEditRevision: input.expectedEditRevision,
              expectedTransactionUpdatedAt: input.expectedTransactionUpdatedAt,
              learnMerchant: input.learnMerchant ? "always" : "suggest",
              rulePreviewRevision: input.rulePreviewRevision,
              rationale: input.rationale,
              transactionId: before.id,
            },
            context,
            input.suggestionBasis === "merchant_rule" ? "rule" : "agent",
            "confirmed",
            { reviewedExecution: context.financeReviewedExecution === true },
            tx,
          );
          if (input.notes === undefined) return categorized;
          const [noted] = await tx
            .update(financeTransactions)
            .set({ notes: input.notes, updatedAt: now() })
            .where(eq(financeTransactions.id, before.id))
            .returning();
          if (!noted)
            throw new AppError("conflict", "The transaction changed while updating its note.");
          return enrichTransaction(noted, tx);
        }
        const categoryRecord =
          input.category === undefined || input.category === null
            ? null
            : await categoryForName(context.principal.userId, input.category, tx);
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
        if (!current) throw new AppError("not_found", "The transaction was not found.");
        await checkEditRevision(tx, current, input);
        if (current.pending && input.category !== undefined && input.learnMerchant === true) {
          throw new AppError(
            "invalid_request",
            "Pending transactions cannot create permanent categorization evidence.",
          );
        }
        if (input.category && input.learnMerchant === true)
          await confirmRule(
            tx,
            current.userId,
            { operation: "create", merchant: current.merchant, category: input.category },
            input.rulePreviewRevision,
          );
        if (input.category !== undefined && !current.pending) {
          await assertSimpleClassification(tx, current, now);
        }
        if (input.category !== undefined) {
          await tx
            .select({ id: financeCategories.id })
            .from(financeCategories)
            .where(eq(financeCategories.userId, context.principal.userId))
            .orderBy(financeCategories.id)
            .for("update");
        }
        // The request names the date `date`; the column is `transactionDate`.
        const { date, ...fields } = input;
        const dateChange =
          date === undefined || date === current.transactionDate
            ? null
            : { after: date, before: current.transactionDate };
        const updated = requireDatabaseRecord(
          (
            await tx
              .update(financeTransactions)
              .set({
                ...fields,
                transactionDate: date,
                categoryConfidence:
                  input.category === undefined
                    ? undefined
                    : input.category === null
                      ? null
                      : 10_000,
                categoryDecidedAt: input.category === undefined ? undefined : now(),
                categoryId:
                  input.category === undefined
                    ? undefined
                    : input.category === null
                      ? null
                      : categoryRecord?.id,
                categoryRationale:
                  input.category === undefined
                    ? undefined
                    : input.category === null
                      ? null
                      : "Categorized directly by the user.",
                categorySource:
                  input.category === undefined
                    ? undefined
                    : context.principal.actorType === "agent"
                      ? "agent"
                      : "user",
                needsReview: input.category === undefined ? undefined : input.category === null,
                updatedAt: new Date(Math.max(now().getTime(), current.updatedAt.getTime() + 1)),
              })
              .where(eq(financeTransactions.id, before.id))
              .returning()
          )[0],
          "The transaction could not be updated.",
        );
        if (input.category !== undefined && !updated.pending) {
          await clearActiveAllocations(tx, updated, categoryRecord !== null, now);
          if (categoryRecord) {
            await tx.insert(financeTransactionAllocations).values({
              allocationOrder: 0,
              amount: updated.amount,
              categoryId: categoryRecord.id,
              rationale: "Categorized directly by the user.",
              transactionId: updated.id,
              treatment: "personal",
              userId: context.principal.userId,
            });
          }
        }
        await tx.insert(auditEvents).values(
          auditValues({
            action:
              input.category === undefined
                ? "finance.transaction_updated"
                : "finance.transaction_categorized",
            after:
              input.category === undefined
                ? {
                    changedFields: [
                      ...(input.notes === undefined ? [] : ["notes"]),
                      ...(dateChange ? ["date"] : []),
                    ],
                    ...(dateChange ? { date: dateChange.after } : {}),
                  }
                : {
                    ...transactionAuditSnapshot(transaction(updated)),
                    ...(dateChange ? { date: dateChange.after } : {}),
                  },
            before:
              input.category === undefined
                ? dateChange
                  ? { date: dateChange.before }
                  : null
                : {
                    ...transactionAuditSnapshot(transaction(current)),
                    ...(dateChange ? { date: dateChange.before } : {}),
                  },
            entityId: updated.id,
            entityType: "finance_transaction",
            ...context,
          }),
        );
        if (input.category !== undefined) {
          if (input.category !== null && !current.pending) {
            await tx.insert(financeClassificationDecisions).values({
              categoryId: categoryRecord?.id ?? null,
              categoryName: input.category,
              confidence: 10_000,
              merchantId: current.merchantId,
              outcome:
                current.categoryId !== null && current.categoryId !== categoryRecord?.id
                  ? "corrected"
                  : "confirmed",
              rationale: "Categorized directly by the user.",
              source: "user",
              transactionId: current.id,
              userId: context.principal.userId,
            });
            await tx
              .update(financeReviewCases)
              .set({ resolvedAt: now(), status: "resolved", updatedAt: now() })
              .where(
                and(
                  eq(financeReviewCases.transactionId, current.id),
                  inArray(financeReviewCases.status, ["deferred", "open"]),
                ),
              );
          }
          if (!current.pending && input.category !== null && input.learnMerchant === true) {
            await learnCategoryRule(tx, {
              category: input.category,
              merchantNormalized: normalizedMerchant(current.merchant),
              userId: context.principal.userId,
            });
          }
        }
        if (dateChange) await refreshCashflowIntelligence(context.principal.userId, tx);
        return enrichTransaction(updated, tx);
      };
      return executor ? write(executor) : db.transaction(write);
    },
  };
}

export type FinanceTransactions = ReturnType<typeof createFinanceTransactions>;
