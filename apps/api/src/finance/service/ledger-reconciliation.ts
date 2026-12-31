import {
  auditEvents,
  type Database,
  financeAccounts,
  financeCategoryRules,
  financeReviewCases,
  financeTransactionAllocations,
  financeTransactions,
} from "@personal-os/database";
import type { MaintenanceScope, ReconcileFinanceReimbursementInput } from "@personal-os/domain";
import { and, eq, gt, gte, inArray, isNull, like, lte, or, sql } from "drizzle-orm";
import { auditValues } from "../../audit.js";
import { requireDatabaseRecord } from "../../database.js";
import { AppError } from "../../errors.js";
import { tidyFinanceReviews } from "../answered-reviews.js";
import { observesCardPurchases, settleCardPayments } from "../card-payment.js";
import type { FinanceMutationContext } from "../context.js";
import { internalTransferPairs } from "../internal-transfer.js";
import {
  linkLedgerTransactions,
  reservedLedgerTransactions,
  settleLinkedTransferReviews,
  transferAnswers,
} from "../ledger-relationships.js";
import { normalizedMerchant } from "../merchant-identity.js";
import { misfiledPersonPayments } from "../person-payment.js";
import { financePostingDay } from "../posting-day.js";
import { lockReimbursementTopology } from "../reimbursement-locks.js";
import { closeSettledReimbursementQuestions } from "../reimbursement-questions.js";
import { returnedPaymentPairs } from "../returned-payment.js";
import { financeSpendingLocalDate } from "../spending-contributions.js";
import { transaction } from "../transaction-edit.js";
import type { FinanceCategories } from "./categories.js";
import type { FinanceCategorization } from "./categorization.js";
import type { FinanceRecords } from "./records.js";
import type { FinanceReviewQuestions } from "./review-questions.js";
import type { FinanceSubservices } from "./subservices.js";
import {
  type FinanceSyncProgress,
  isCardPayment,
  isProviderTransfer,
  isSoFiVaultTransfer,
  type MutationContext,
  maintenanceAuditAttribution,
  type Options,
  transactionAuditSnapshot,
  transferCategory,
} from "./support.js";

/** Matches transfers and payments, and repairs earlier matches. */
export function createFinanceLedgerReconciliation(
  options: Options,
  {
    subservices,
    records,
    categories,
    reviewQuestions,
    categorization,
  }: {
    subservices: FinanceSubservices;
    records: FinanceRecords;
    categories: FinanceCategories;
    reviewQuestions: FinanceReviewQuestions;
    categorization: FinanceCategorization;
  },
) {
  const { db, now } = options;
  const { reimbursements } = subservices;
  const {
    assertMaintenanceScopeOwned,
    assertMaintenanceClaim,
    financeTransactionSourceValue,
    planningTimezone,
  } = records;
  const { ensureCategories, categorizationProposal } = categories;
  const { putInReview } = reviewQuestions;
  const { applyCategorization } = categorization;
  async function reconcileBudgetTransfers(
    userId: string,
    scope: MaintenanceScope = { type: "all_outstanding" },
    context?: MutationContext,
    onProgress?: FinanceSyncProgress,
    exactOnly = false,
  ) {
    await onProgress?.();
    await assertMaintenanceScopeOwned(userId, scope);
    return db.transaction(async (tx) => {
      await lockReimbursementTopology(tx, userId);
      await assertMaintenanceClaim(tx, context);
      // Account locks serialize reconciliation runs for one user. Transaction
      // locks then ensure decisions are evaluated from current rows and cannot
      // be overwritten between matching and persistence.
      const lockedAccounts = await tx
        .select()
        .from(financeAccounts)
        .where(eq(financeAccounts.userId, userId))
        .orderBy(financeAccounts.id)
        .for("update");
      await ensureCategories(userId, tx);
      const accountById = new Map(lockedAccounts.map((account) => [account.id, account]));
      const sourceFor = (item: typeof financeTransactions.$inferSelect) => {
        const sourceAccount = accountById.get(item.accountId);
        if (!sourceAccount) throw new AppError("not_found", "The financial account was not found.");
        return financeTransactionSourceValue(sourceAccount, item);
      };
      const hasExplicitDecision = (item: typeof financeTransactions.$inferSelect) =>
        item.categoryDecidedAt !== null &&
        (item.categorySource === "user" || item.categorySource === "agent");
      const targetReviewTransactionId =
        scope.type === "target" && scope.entityType === "finance_review_case"
          ? ((
              await tx
                .select({ transactionId: financeReviewCases.transactionId })
                .from(financeReviewCases)
                .where(
                  and(eq(financeReviewCases.id, scope.id), eq(financeReviewCases.userId, userId)),
                )
                .limit(1)
            )[0]?.transactionId ?? null)
          : null;
      const timezone = await planningTimezone(userId, tx);
      const inScope = (item: typeof financeTransactions.$inferSelect) => {
        if (scope.type === "window" && timezone) {
          const day = financeSpendingLocalDate(item.transactionDate, timezone);
          return day >= scope.start && day <= scope.end;
        }
        if (scope.type !== "target") return true;
        if (scope.entityType === "finance_transaction") return item.id === scope.id;
        if (scope.entityType === "finance_account") return item.accountId === scope.id;
        if (scope.entityType === "finance_review_case") {
          return item.id === targetReviewTransactionId;
        }
        return false;
      };
      const movementDirection = (item: typeof financeTransactions.$inferSelect) =>
        item.direction === "transfer" ? item.providerDirection : item.direction;
      const isMovementCandidate = (item: typeof financeTransactions.$inferSelect) =>
        !item.transferGroupId &&
        item.reconciliationStatus !== "matched" &&
        item.reconciliationStatus !== "confirmed" &&
        // A confirmed merchant rule already said this is a purchase, whatever the bank calls it.
        !(item.categorySource === "rule" && item.category !== transferCategory) &&
        (item.direction === "transfer" ||
          isProviderTransfer(item.providerCategory) ||
          isProviderTransfer(item.providerCategoryDetailed) ||
          isCardPayment(item.merchant) ||
          isSoFiVaultTransfer(item.merchant));
      // Provider syncs take the same account locks, so merchant/direction fields
      // are stable while this reconciliation runs. Discover possible rule or
      // pairing rows without locking the full ledger, then lock only that
      // semantic subset before making decisions.
      const candidateRows = await tx
        .select()
        .from(financeTransactions)
        .where(eq(financeTransactions.userId, userId))
        .orderBy(financeTransactions.id);
      const candidateIds = candidateRows
        .filter(inScope)
        .filter((item) => !hasExplicitDecision(item))
        .filter((item) => isMovementCandidate(item))
        .map((item) => item.id);
      const transactions: Array<typeof financeTransactions.$inferSelect> = [];
      for (let offset = 0; offset < candidateIds.length; offset += 1_000) {
        const locked = await tx
          .select()
          .from(financeTransactions)
          .where(
            and(
              eq(financeTransactions.userId, userId),
              inArray(financeTransactions.id, candidateIds.slice(offset, offset + 1_000)),
            ),
          )
          .orderBy(financeTransactions.id)
          .for("update");
        transactions.push(...locked);
      }
      const movementCandidates = transactions.filter(
        (item) => !item.pending && !hasExplicitDecision(item) && isMovementCandidate(item),
      );
      const reserved = await reservedLedgerTransactions(
        tx,
        userId,
        movementCandidates.map((row) => row.id),
      );
      const allCandidates = [
        ...movementCandidates,
        ...candidateRows.filter(
          (item) =>
            !inScope(item) &&
            !item.pending &&
            !hasExplicitDecision(item) &&
            isMovementCandidate(item),
        ),
      ];
      const compatibleCounterparts = (item: typeof financeTransactions.$inferSelect) =>
        allCandidates.filter(
          (candidate) =>
            candidate.id !== item.id &&
            candidate.accountId !== item.accountId &&
            movementDirection(candidate) !== null &&
            movementDirection(item) !== null &&
            movementDirection(candidate) !== movementDirection(item) &&
            candidate.amount === item.amount &&
            item.currencyCode !== null &&
            candidate.currencyCode === item.currencyCode &&
            Math.abs(
              Date.parse(financeSpendingLocalDate(candidate.transactionDate, timezone)) -
                Date.parse(financeSpendingLocalDate(item.transactionDate, timezone)),
            ) <=
              3 * 24 * 60 * 60 * 1000,
        );
      // Matching evidence can prompt review. Only an approved, revision-bound
      // decision may exclude a pair from spending or resolve either review.
      // Examine the whole candidate set for ambiguity, then scope writes only.
      for (const item of movementCandidates) {
        if (!inScope(item) || reserved.has(item.id)) continue;
        if (exactOnly) {
          const matches = compatibleCounterparts(item);
          const counterpart = matches[0];
          if (
            matches.length !== 1 ||
            !counterpart ||
            reserved.has(counterpart.id) ||
            !inScope(counterpart) ||
            compatibleCounterparts(counterpart).length !== 1
          )
            continue;
        }
        const source = sourceFor(item);
        if (!item.needsReview || item.reconciliationStatus !== "candidate") {
          const [updated] = await tx
            .update(financeTransactions)
            .set({ needsReview: true, reconciliationStatus: "candidate", updatedAt: now() })
            .where(and(eq(financeTransactions.id, item.id), eq(financeTransactions.userId, userId)))
            .returning();
          if (updated && context?.maintenance) {
            await tx.insert(auditEvents).values(
              auditValues({
                action: "finance.transfer_candidate_queued",
                after: {
                  ...transactionAuditSnapshot(transaction(updated)),
                  ...maintenanceAuditAttribution(context, source),
                },
                before: transactionAuditSnapshot(transaction(item)),
                entityId: item.id,
                entityType: "finance_transaction",
                ...context,
              }),
            );
          }
        }
        await putInReview(
          item.id,
          userId,
          "possible_transfer",
          null,
          "Provider marked this movement as a transfer, but no internal counterpart is confirmed.",
          tx,
          context,
          source,
          "preserve_open_context_rationale",
        );
      }
      return { paired: 0, transfers: 0 };
    });
  }
  /**
   * Links each card payment to the one receipt that matches it, and each payment the bank sent back
   * to the credit that returned it. Then takes linked rows out of review.
   */
  async function settleLinkedPayments(userId: string, context: MutationContext) {
    return db.transaction(async (tx) => {
      await lockReimbursementTopology(tx, userId);
      await assertMaintenanceClaim(tx, context);
      const accounts = await tx
        .select()
        .from(financeAccounts)
        .where(eq(financeAccounts.userId, userId))
        .orderBy(financeAccounts.id)
        .for("update");
      const accountById = new Map(accounts.map((account) => [account.id, account]));
      const timezone = await planningTimezone(userId, tx);
      const rows = await tx
        .select()
        .from(financeTransactions)
        .where(and(eq(financeTransactions.userId, userId), eq(financeTransactions.pending, false)))
        .orderBy(financeTransactions.id);
      const rowById = new Map(rows.map((row) => [row.id, row]));
      const planned = rows
        .filter((row) => accountById.get(row.accountId)?.includeInPlanning)
        .map((row) => ({
          ...row,
          currencyCode: row.currencyCode ?? accountById.get(row.accountId)?.currencyCode ?? null,
          transactionDate: financeSpendingLocalDate(row.transactionDate, timezone),
        }));
      const cards = settleCardPayments(
        planned,
        new Set(accounts.filter(observesCardPurchases).map((account) => account.id)),
      ).pairs.map((pair) => ({
        ids: [pair.payment, pair.receipt],
        proof: "exact_card_payment" as const,
        rationale: "The card received this exact payment.",
        relationship: "transfer" as const,
      }));
      const cardIds = new Set(cards.flatMap((pair) => pair.ids));
      const returns = returnedPaymentPairs(planned.filter((row) => !cardIds.has(row.id))).map(
        (pair) => ({
          ids: [pair.payment, pair.returned],
          proof: "returned_payment" as const,
          rationale: "The bank returned this exact payment to the same account.",
          relationship: "reversal" as const,
        }),
      );
      const settledIds = new Set([...cardIds, ...returns.flatMap((pair) => pair.ids)]);
      const pairs = [
        ...cards,
        ...returns,
        ...internalTransferPairs(
          planned.filter(
            (row) =>
              !settledIds.has(row.id) &&
              !row.transferGroupId &&
              row.reconciliationStatus !== "matched",
          ),
          (id) => accountById.get(id)?.providerItemRecordId,
        ).map((pair) => ({
          ids: [pair.sent, pair.received],
          proof: "internal_transfer" as const,
          rationale: "The bank names both sides of this move between your own accounts.",
          relationship: "transfer" as const,
        })),
      ];
      // Entries already linked, split, reimbursable or given another category keep that choice.
      const ids = pairs.flatMap((pair) => pair.ids);
      const reserved = await reservedLedgerTransactions(tx, userId, ids);
      const allocations = ids.length
        ? await tx
            .select({
              id: financeTransactionAllocations.transactionId,
              treatment: financeTransactionAllocations.treatment,
            })
            .from(financeTransactionAllocations)
            .where(
              and(
                eq(financeTransactionAllocations.userId, userId),
                inArray(financeTransactionAllocations.transactionId, ids),
                eq(financeTransactionAllocations.state, "active"),
              ),
            )
        : [];
      const broken = new Set(
        allocations
          .filter(
            (part, index) =>
              part.treatment === "reimbursable" ||
              allocations.findIndex((other) => other.id === part.id) !== index,
          )
          .map((part) => part.id),
      );
      const linkContext: FinanceMutationContext = {
        actorId: context.principal.actorId,
        actorType: context.principal.actorType,
        bypassEnabled: false,
        canMutate: true,
        canSelfApprove: false,
        requestId: context.requestId,
        userId,
      };
      let paired = 0;
      for (const pair of pairs) {
        const legs = pair.ids.map((id) => rowById.get(id));
        if (
          legs.some(
            (row) =>
              !row ||
              reserved.has(row.id) ||
              broken.has(row.id) ||
              row.transferGroupId ||
              row.reconciliationStatus === "matched" ||
              row.reconciliationStatus === "confirmed" ||
              (row.categoryDecidedAt &&
                row.categorySource === "user" &&
                row.category !== transferCategory),
          )
        )
          continue;
        await linkLedgerTransactions(
          tx,
          linkContext,
          {
            rationale: pair.rationale,
            relationship: pair.relationship,
            transactionIds: pair.ids,
          },
          now(),
          { source: pair.proof },
        );
        paired += 1;
        for (const row of legs as Array<typeof financeTransactions.$inferSelect>) {
          const account = accountById.get(row.accountId) as typeof financeAccounts.$inferSelect;
          await tx.insert(auditEvents).values(
            auditValues({
              action: "finance.transfer_reconciled",
              after: {
                reconciliationStatus: "matched",
                transactionIds: pair.ids,
                ...maintenanceAuditAttribution(
                  context,
                  financeTransactionSourceValue(account, row),
                ),
              },
              before: transactionAuditSnapshot(transaction(row)),
              entityId: row.id,
              entityType: "finance_transaction",
              ...context,
            }),
          );
        }
      }
      const linkedNow = new Set(ids);
      await settleLinkedTransferReviews(
        tx,
        userId,
        rows
          .filter((row) => row.reconciliationStatus === "matched" || linkedNow.has(row.id))
          .map((row) => row.id),
        now(),
      );
      return paired;
    });
  }
  /** Counts older payments held as transfers as money out or in. What each was for stays a question. */
  async function countPersonPayments(userId: string, context: MutationContext) {
    await db.transaction(async (tx) => {
      await lockReimbursementTopology(tx, userId);
      await assertMaintenanceClaim(tx, context);
      const accounts = await tx
        .select()
        .from(financeAccounts)
        .where(eq(financeAccounts.userId, userId))
        .orderBy(financeAccounts.id)
        .for("update");
      const accountById = new Map(accounts.map((account) => [account.id, account]));
      const rows = await tx
        .select()
        .from(financeTransactions)
        .where(and(eq(financeTransactions.userId, userId), eq(financeTransactions.pending, false)))
        .orderBy(financeTransactions.id);
      const found = misfiledPersonPayments(rows, accounts, now().toISOString());
      const reserved = await reservedLedgerTransactions(
        tx,
        userId,
        found.map((row) => row.id),
      );
      for (const row of found) {
        if (reserved.has(row.id)) continue;
        const [updated] = await tx
          .update(financeTransactions)
          .set({
            direction: row.providerDirection as "expense" | "income",
            updatedAt: now(),
          })
          .where(
            and(
              eq(financeTransactions.id, row.id),
              eq(financeTransactions.userId, userId),
              eq(financeTransactions.direction, "transfer"),
              eq(financeTransactions.reconciliationStatus, "candidate"),
              isNull(financeTransactions.categoryDecidedAt),
            ),
          )
          .returning();
        // The person sorted it since it was read.
        if (!updated) continue;
        await tx.insert(auditEvents).values(
          auditValues({
            action: "finance.transfer_heuristic_repaired",
            after: {
              ...transactionAuditSnapshot(transaction(updated)),
              ...maintenanceAuditAttribution(
                context,
                financeTransactionSourceValue(
                  accountById.get(row.accountId) as typeof financeAccounts.$inferSelect,
                  updated,
                ),
              ),
            },
            before: transactionAuditSnapshot(transaction(row)),
            entityId: row.id,
            entityType: "finance_transaction",
            ...context,
          }),
        );
      }
    });
  }
  /**
   * Confirmed merchant rules already settle new transactions as they arrive. This settles the ones
   * that were waiting before the rule existed, or that the bank had labelled a transfer.
   */
  async function applyConfirmedRules(
    userId: string,
    context: MutationContext,
    onProgress?: FinanceSyncProgress,
  ) {
    const rules = new Set(
      (
        await db
          .select({ merchant: financeCategoryRules.merchantNormalized })
          .from(financeCategoryRules)
          .where(eq(financeCategoryRules.userId, userId))
      ).map((rule) => rule.merchant),
    );
    if (!rules.size) return;
    const rows = await db
      .select()
      .from(financeTransactions)
      .where(and(eq(financeTransactions.userId, userId), eq(financeTransactions.pending, false)))
      .orderBy(financeTransactions.id);
    const waiting = rows.filter(
      (row) =>
        row.needsReview &&
        !row.transferGroupId &&
        (row.reconciliationStatus === "candidate" ||
          row.reconciliationStatus === "not_applicable") &&
        !(
          row.categoryDecidedAt &&
          (row.categorySource === "user" || row.categorySource === "agent")
        ) &&
        rules.has(normalizedMerchant(row.merchant)),
    );
    if (!waiting.length) return;
    const ids = waiting.map((row) => row.id);
    const reserved = await reservedLedgerTransactions(db, userId, ids);
    // A question about anything other than what this is, or one the person has started to answer.
    const separate = new Set(
      (
        await db
          .select({
            evidence: financeReviewCases.evidence,
            id: financeReviewCases.transactionId,
            reason: financeReviewCases.reason,
            resolution: financeReviewCases.resolution,
          })
          .from(financeReviewCases)
          .where(
            and(
              eq(financeReviewCases.userId, userId),
              inArray(financeReviewCases.transactionId, ids),
              inArray(financeReviewCases.status, ["deferred", "open"]),
            ),
          )
      )
        .filter(
          (review) =>
            !(transferAnswers as readonly string[]).includes(review.reason) ||
            review.resolution?.type === "clarify" ||
            typeof review.evidence.clarification === "string",
        )
        .map((review) => review.id),
    );
    const moved = (row: typeof financeTransactions.$inferSelect) =>
      row.providerDirection ?? row.direction;
    const mayBeTransfer = (row: typeof financeTransactions.$inferSelect) =>
      moved(row) === "transfer" ||
      rows.some(
        (other) =>
          other.accountId !== row.accountId &&
          other.amount === row.amount &&
          moved(other) !== moved(row) &&
          Math.abs(Date.parse(other.transactionDate) - Date.parse(row.transactionDate)) <=
            6 * 86_400_000,
      );
    for (const [index, row] of waiting.entries()) {
      if (index % 25 === 0) await onProgress?.();
      if (reserved.has(row.id) || separate.has(row.id)) continue;
      const candidate = row.reconciliationStatus === "candidate" || row.direction === "transfer";
      if (candidate && mayBeTransfer(row)) continue;
      const proposal = await categorizationProposal(userId, transaction(row));
      if (proposal.suggestionBasis !== "merchant_rule" || !proposal.suggestedCategory) continue;
      if (candidate && proposal.suggestedCategory.name === transferCategory) continue;
      try {
        await applyCategorization(
          {
            categoryId: proposal.suggestedCategory.id,
            confidence: proposal.confidence,
            expectedTransactionUpdatedAt: proposal.transaction.updatedAt,
            learnMerchant: "never",
            rationale: proposal.rationale,
            transactionId: row.id,
          },
          context,
          "rule",
          "confirmed",
          candidate
            ? {
                direction: moved(row) as "expense" | "income",
                reconciliationStatus: "not_applicable",
                unpairedRule: true,
              }
            : {},
        );
      } catch (error) {
        // It changed or was split since it was read. The next run looks at it again.
        if (!(error instanceof AppError)) throw error;
      }
    }
  }
  async function repairHeuristicTransfers(
    userId: string,
    scope: MaintenanceScope,
    cursor: string | undefined,
    context: MutationContext,
    onProgress?: FinanceSyncProgress,
  ) {
    const sliceLimit = 100;
    await onProgress?.();
    await assertMaintenanceScopeOwned(userId, scope);
    const targetReviewTransactionId =
      scope.type === "target" && scope.entityType === "finance_review_case"
        ? (
            await db
              .select({ transactionId: financeReviewCases.transactionId })
              .from(financeReviewCases)
              .where(
                and(eq(financeReviewCases.id, scope.id), eq(financeReviewCases.userId, userId)),
              )
              .limit(1)
          )[0]?.transactionId
        : undefined;
    return db.transaction(async (tx) => {
      await lockReimbursementTopology(tx, userId);
      await assertMaintenanceClaim(tx, context);
      const lockedAccounts = await tx
        .select()
        .from(financeAccounts)
        .where(eq(financeAccounts.userId, userId))
        .orderBy(financeAccounts.id)
        .for("update");
      const accountById = new Map(lockedAccounts.map((account) => [account.id, account]));
      const plaidAccountIds = lockedAccounts
        .filter((account) => account.provider === "plaid")
        .map((account) => account.id);
      if (plaidAccountIds.length === 0) {
        return { complete: true, inspected: 0, nextCursor: null, repaired: 0 };
      }
      const postingDay =
        scope.type === "window" ? financePostingDay(await planningTimezone(userId, tx)) : undefined;
      const scopeCondition =
        scope.type === "window" && postingDay
          ? and(gte(postingDay, scope.start), lte(postingDay, scope.end))
          : scope.type === "target" && scope.entityType === "finance_account"
            ? eq(financeTransactions.accountId, scope.id)
            : scope.type === "target" && scope.entityType === "finance_transaction"
              ? eq(financeTransactions.id, scope.id)
              : scope.type === "target" && scope.entityType === "finance_review_case"
                ? eq(financeTransactions.id, targetReviewTransactionId as string)
                : undefined;
      const rows = await tx
        .select()
        .from(financeTransactions)
        .where(
          and(
            eq(financeTransactions.userId, userId),
            inArray(financeTransactions.accountId, plaidAccountIds),
            cursor ? gt(financeTransactions.id, cursor) : undefined,
            scopeCondition,
            sql`${financeTransactions.providerDirection} IS NOT NULL`,
            isNull(financeTransactions.transferGroupId),
            or(
              eq(financeTransactions.direction, "transfer"),
              eq(financeTransactions.reconciliationStatus, "confirmed"),
            ),
            or(
              eq(financeTransactions.providerCategory, "TRANSFER_IN"),
              eq(financeTransactions.providerCategory, "TRANSFER_OUT"),
              eq(financeTransactions.providerCategoryDetailed, "TRANSFER_IN"),
              eq(financeTransactions.providerCategoryDetailed, "TRANSFER_OUT"),
              sql`${financeTransactions.merchant} ~* ${String.raw`\y(?:to|from|2x)\y.*\yvault\y`}`,
            ),
            sql`(${financeTransactions.categoryDecidedAt} IS NULL OR ${financeTransactions.categorySource} IS NULL OR ${financeTransactions.categorySource} NOT IN ('user', 'agent'))`,
          ),
        )
        .orderBy(financeTransactions.id)
        .for("update")
        .limit(sliceLimit);
      const reserved = await reservedLedgerTransactions(
        tx,
        userId,
        rows.map((row) => row.id),
      );
      let repaired = 0;
      for (const [index, item] of rows.entries()) {
        if (reserved.has(item.id)) continue;
        if (index > 0 && index % 25 === 0) await assertMaintenanceClaim(tx, context);
        // The fenced query above selects only rows from the locked Plaid
        // account set with a non-null provider direction and the exact legacy
        // heuristic signature. Do not maintain a second eligibility predicate
        // that can drift from the authoritative SQL selection.
        const account = accountById.get(item.accountId) as typeof financeAccounts.$inferSelect;
        const updated = requireDatabaseRecord(
          (
            await tx
              .update(financeTransactions)
              .set({
                direction: item.providerDirection as "expense" | "income",
                needsReview: true,
                reconciliationStatus: "candidate",
                transferGroupId: null,
                updatedAt: now(),
              })
              .where(
                and(eq(financeTransactions.id, item.id), eq(financeTransactions.userId, userId)),
              )
              .returning()
          )[0],
          "The legacy transfer changed before it could be repaired.",
        );
        const source = financeTransactionSourceValue(account, item);
        await tx.insert(auditEvents).values(
          auditValues({
            action: "finance.transfer_heuristic_repaired",
            after: {
              ...transactionAuditSnapshot(transaction(updated)),
              ...maintenanceAuditAttribution(context, source),
            },
            before: transactionAuditSnapshot(transaction(item)),
            entityId: item.id,
            entityType: "finance_transaction",
            ...context,
          }),
        );
        if (!item.pending) {
          await putInReview(
            item.id,
            userId,
            "possible_transfer",
            null,
            "A previous provider or merchant heuristic marked this as a transfer without authoritative matching evidence.",
            tx,
            context,
            source,
          );
        }
        repaired += 1;
      }
      const complete = rows.length < sliceLimit;
      return {
        complete,
        inspected: rows.length,
        nextCursor: complete
          ? null
          : (rows[sliceLimit - 1] as typeof financeTransactions.$inferSelect).id,
        repaired,
      };
    });
  }
  return {
    reconcileBudgetTransfers,
    operations: {
      async reconcileReimbursement(
        input: ReconcileFinanceReimbursementInput,
        context: MutationContext,
        executor?: Parameters<Parameters<Database["transaction"]>[0]>[0],
      ) {
        if (context.principal.actorType === "agent" && context.financePreparedAction !== true) {
          throw new AppError(
            "forbidden",
            "Finance reimbursements require an explicitly prepared Finance action.",
          );
        }
        return reimbursements.reconcile(input, context, executor);
      },
      async reconcileTransfers(userId: string) {
        return reconcileBudgetTransfers(userId);
      },
      async reconcileTransfersForUser(
        userId: string,
        scope: MaintenanceScope,
        context?: MutationContext,
        onProgress?: FinanceSyncProgress,
      ) {
        return reconcileBudgetTransfers(userId, scope, context, onProgress);
      },
      async reconcileExactTransfersForUser(
        userId: string,
        scope: MaintenanceScope,
        context?: MutationContext,
        onProgress?: FinanceSyncProgress,
      ) {
        const reconciled = await reconcileBudgetTransfers(userId, scope, context, onProgress, true);
        if (!context || scope.type !== "all_outstanding") return reconciled;
        const paired = await settleLinkedPayments(userId, context);
        await closeSettledReimbursementQuestions(db, userId, now());
        await onProgress?.();
        await applyConfirmedRules(userId, context, onProgress);
        await onProgress?.();
        await countPersonPayments(userId, context);
        await tidyFinanceReviews(
          db,
          userId,
          now(),
          async (tx) => {
            await lockReimbursementTopology(tx, userId);
            await assertMaintenanceClaim(tx, context);
          },
          onProgress,
        );
        return { ...reconciled, paired: reconciled.paired + paired };
      },
      async repairHeuristicTransfersForUser(
        userId: string,
        scope: MaintenanceScope,
        cursor: string | undefined,
        context: MutationContext,
        onProgress?: FinanceSyncProgress,
      ) {
        return repairHeuristicTransfers(userId, scope, cursor, context, onProgress);
      },
      async summarizeMaintenanceEffectsForRun(userId: string, runId: string) {
        const rows = await db
          .select({
            action: auditEvents.action,
            before: auditEvents.before,
            entityId: auditEvents.entityId,
            requestId: auditEvents.requestId,
          })
          .from(auditEvents)
          .where(
            and(
              eq(auditEvents.userId, userId),
              like(auditEvents.requestId, `maintenance:${runId}:%`),
            ),
          );
        const distinct = new Set(rows.map((row) => `${row.action}:${row.entityId}`));
        const distinctRows = rows.filter(
          (row, index) =>
            rows.findIndex(
              (candidate) => candidate.action === row.action && candidate.entityId === row.entityId,
            ) === index,
        );
        return {
          categorizations: distinctRows.filter((row) =>
            ["finance.rent_rule_applied", "finance.transaction_categorized"].includes(row.action),
          ).length,
          duplicateActions: rows.length - distinct.size,
          heuristicTransfersRepaired: distinctRows.filter(
            (row) => row.action === "finance.transfer_heuristic_repaired",
          ).length,
          questionStepCreations: new Set(
            rows
              .filter(
                (row) =>
                  row.action === "finance.review_queued" &&
                  row.before === null &&
                  row.requestId === `maintenance:${runId}:questions`,
              )
              .map((row) => row.entityId),
          ).size,
          questions: distinctRows.filter(
            (row) => row.action === "finance.review_queued" && row.before === null,
          ).length,
          transfers: distinctRows.filter((row) => row.action === "finance.transfer_reconciled")
            .length,
        };
      },
    },
  };
}

export type FinanceLedgerReconciliation = ReturnType<typeof createFinanceLedgerReconciliation>;
