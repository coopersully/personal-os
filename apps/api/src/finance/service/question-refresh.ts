import {
  financeAccounts,
  financeBudgets,
  financeRecurringObligations,
  financeReimbursementMatches,
  financeReimbursements,
  financeReviewCases,
  financeTransactionAllocations,
  financeTransactions,
} from "@personal-os/database";
import type { MaintenanceScope } from "@personal-os/domain";
import { and, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { detectFinanceAnomalies } from "../anomaly-service.js";
import { possibleDuplicatePostings } from "../duplicate-postings.js";
import { reservedLedgerTransactions } from "../ledger-relationships.js";
import { normalizedMerchant } from "../merchant-identity.js";
import { isIncomeCategory } from "../planning.js";
import { financePostingDay, ownerTransactionColumns } from "../posting-day.js";
import { selectPlausibleReimbursementCredits } from "../reimbursement-candidates.js";
import { receiptEligibility } from "../reimbursement-eligibility.js";
import { lockReimbursementTopology } from "../reimbursement-locks.js";
import { financeSpendingLocalDate } from "../spending-contributions.js";
import type { FinanceCategories } from "./categories.js";
import type { FinanceRecords } from "./records.js";
import type { FinanceReviewQuestions } from "./review-questions.js";
import {
  canRefreshCategory,
  type FinanceSyncProgress,
  isProviderTransfer,
  isRefundOrReversal,
  type MutationContext,
  type Options,
} from "./support.js";

/** Keeps open questions in step with the ledger. */
export function createFinanceQuestionRefresh(
  options: Options,
  {
    records,
    categories,
    reviewQuestions,
  }: {
    records: FinanceRecords;
    categories: FinanceCategories;
    reviewQuestions: FinanceReviewQuestions;
  },
) {
  const { db, now } = options;
  const {
    assertMaintenanceScopeOwned,
    planningTimezone,
    assertMaintenanceClaim,
    financeTransactionSource,
    enrichTransaction,
    financeTransactionSourceValue,
  } = records;
  const { categorizationProposal } = categories;
  const { putInReview, putReimbursementQuestion } = reviewQuestions;

  return {
    async refreshMaintenanceQuestionsForUser(
      userId: string,
      scope: MaintenanceScope,
      context?: MutationContext,
      onProgress?: FinanceSyncProgress,
    ) {
      await onProgress?.();
      await assertMaintenanceScopeOwned(userId, scope);
      const reviewsBefore = await db
        .select()
        .from(financeReviewCases)
        .where(
          and(
            eq(financeReviewCases.userId, userId),
            inArray(financeReviewCases.status, ["deferred", "open"]),
          ),
        );
      const targetReviewTransactionId =
        scope.type === "target" && scope.entityType === "finance_review_case"
          ? (reviewsBefore.find((review) => review.id === scope.id)?.transactionId ?? null)
          : null;
      const timezone = await planningTimezone(userId);
      const inScope = (row: typeof financeTransactions.$inferSelect) => {
        if (scope.type === "window" && timezone) {
          const day = financeSpendingLocalDate(row.transactionDate, timezone);
          return day >= scope.start && day <= scope.end;
        }
        if (scope.type !== "target") return true;
        if (scope.entityType === "finance_transaction") return row.id === scope.id;
        if (scope.entityType === "finance_account") return row.accountId === scope.id;
        if (scope.entityType === "finance_review_case") return row.id === targetReviewTransactionId;
        return false;
      };
      const rows = (
        await db
          .select(ownerTransactionColumns(userId))
          .from(financeTransactions)
          .where(eq(financeTransactions.userId, userId))
          .orderBy(financeTransactions.id)
      ).filter(inScope);
      const openByTransaction = new Map<string, typeof reviewsBefore>();
      for (const review of reviewsBefore) {
        const entries = openByTransaction.get(review.transactionId) ?? [];
        entries.push(review);
        openByTransaction.set(review.transactionId, entries);
      }
      const accounts = await db
        .select()
        .from(financeAccounts)
        .where(eq(financeAccounts.userId, userId));
      // Discovery is advisory. Revalidate live legs, links and the exact
      // question generations under the same owner lock as human decisions.
      // A maintenance run must not reopen something answered mid-scan.
      const refresh = async (group: typeof rows, duplicate: boolean) => {
        await onProgress?.();
        const ids = group.map((row) => row.id);
        const observed = group.flatMap((row) => openByTransaction.get(row.id) ?? []);
        const review = await db.transaction(async (tx) => {
          await lockReimbursementTopology(tx, userId);
          await assertMaintenanceClaim(tx, context);
          const current = await tx
            .select(ownerTransactionColumns(userId))
            .from(financeTransactions)
            .where(
              and(
                eq(financeTransactions.userId, userId),
                sql`${financeTransactions.id} = ANY(${sql.param(ids)}::uuid[])`,
              ),
            )
            .orderBy(financeTransactions.id)
            .for("update");
          const revisions = new Map(group.map((row) => [row.id, row.contextualRevision]));
          if (
            current.length !== ids.length ||
            current.some((row) => revisions.get(row.id) !== row.contextualRevision || row.pending)
          )
            return;
          const active = await tx
            .select()
            .from(financeReviewCases)
            .where(
              and(
                eq(financeReviewCases.userId, userId),
                sql`${financeReviewCases.transactionId} = ANY(${sql.param(ids)}::uuid[])`,
                inArray(financeReviewCases.status, ["deferred", "open"]),
              ),
            )
            .orderBy(financeReviewCases.id)
            .for("update");
          const seen = new Map(observed.map((row) => [row.id, row]));
          if (
            active.length !== observed.length ||
            active.some(
              (row) =>
                seen.get(row.id)?.contextualRevision !== row.contextualRevision ||
                seen.get(row.id)?.actionRevision !== row.actionRevision,
            )
          )
            return;
          if (duplicate) {
            if (active.some((row) => row.reason === "possible_duplicate")) return;
            const [remaining] = await possibleDuplicatePostings(tx, userId, current, accounts);
            const candidate = remaining?.find((row) => !openByTransaction.has(row.id));
            if (!candidate) return;
            return putInReview(
              candidate.id,
              userId,
              "possible_duplicate",
              null,
              "Another posted transaction has the same account, date, merchant, amount, and direction.",
              tx,
              context,
              await financeTransactionSource(userId, candidate, tx),
            );
          }
          const row = current[0];
          if (!row?.needsReview || (active.length && !active.some(canRefreshCategory))) return;
          const source = await financeTransactionSource(userId, row, tx);
          const proposal = await categorizationProposal(
            userId,
            await enrichTransaction(row, tx),
            source,
            tx,
          );
          return putInReview(
            row.id,
            userId,
            proposal.suggestedCategory ? "low_confidence" : "unknown_merchant",
            proposal.suggestedCategory?.id ?? null,
            proposal.rationale,
            tx,
            context,
            source,
            "preserve_open_context_rationale",
          );
        });
        if (review && !openByTransaction.has(review.transactionId))
          openByTransaction.set(review.transactionId, [review]);
      };
      const duplicateTransactionIds = new Set<string>();
      for (const group of await possibleDuplicatePostings(db, userId, rows, accounts)) {
        for (const row of group) duplicateTransactionIds.add(row.id);
        if (
          group.some((row) =>
            openByTransaction.get(row.id)?.some((review) => review.reason === "possible_duplicate"),
          )
        )
          continue;
        if (group.some((row) => !openByTransaction.has(row.id))) await refresh(group, true);
      }
      for (const row of rows) {
        if (!row.needsReview || row.pending || duplicateTransactionIds.has(row.id)) continue;
        const existing = openByTransaction.get(row.id);
        if (!existing || existing.some(canRefreshCategory)) await refresh([row], false);
      }
      const today = financeSpendingLocalDate(now().toISOString(), timezone);
      const trailingHistoryStart = new Date(today);
      trailingHistoryStart.setUTCFullYear(trailingHistoryStart.getUTCFullYear() - 1);
      const [
        budgets,
        allocations,
        reimbursementRows,
        reimbursementMatches,
        obligations,
        trailingHistory,
      ] = await Promise.all([
        db.select().from(financeBudgets).where(eq(financeBudgets.userId, userId)),
        db
          .select()
          .from(financeTransactionAllocations)
          .where(eq(financeTransactionAllocations.userId, userId)),
        db.select().from(financeReimbursements).where(eq(financeReimbursements.userId, userId)),
        db
          .select()
          .from(financeReimbursementMatches)
          .where(eq(financeReimbursementMatches.userId, userId)),
        db
          .select()
          .from(financeRecurringObligations)
          .where(
            and(
              eq(financeRecurringObligations.userId, userId),
              eq(financeRecurringObligations.status, "active"),
            ),
          ),
        db
          .select()
          .from(financeTransactions)
          .where(
            and(
              eq(financeTransactions.userId, userId),
              eq(financeTransactions.direction, "expense"),
              eq(financeTransactions.pending, false),
              gte(financePostingDay(timezone), trailingHistoryStart.toISOString().slice(0, 10)),
              lte(financePostingDay(timezone), today),
            ),
          )
          .orderBy(desc(financePostingDay(timezone)), desc(financeTransactions.id))
          .limit(500),
      ]);
      const accountById = new Map(accounts.map((account) => [account.id, account]));
      const allocationsByTransaction = new Map<string, typeof allocations>();
      for (const allocation of allocations) {
        const items = allocationsByTransaction.get(allocation.transactionId) ?? [];
        items.push(allocation);
        allocationsByTransaction.set(allocation.transactionId, items);
      }
      const currentMonth = today.slice(0, 7);
      const budgetByCategory = new Map(
        budgets
          .filter((budget) => budget.month === currentMonth)
          .map((budget) => [budget.category, budget]),
      );
      const sourceFor = (item: typeof financeTransactions.$inferSelect) => {
        const account = accountById.get(item.accountId);
        return account ? financeTransactionSourceValue(account, item) : null;
      };
      const postedExpenses = rows.filter(
        (item) =>
          !item.pending &&
          item.direction === "expense" &&
          financeSpendingLocalDate(item.transactionDate, timezone) <= today,
      );
      const reservedExpenses = await reservedLedgerTransactions(
        db,
        userId,
        postedExpenses.map((row) => row.id),
      );
      for (const row of postedExpenses) {
        if (openByTransaction.has(row.id)) continue;
        const activeAllocations = (allocationsByTransaction.get(row.id) ?? []).filter(
          (allocation) => allocation.state === "active",
        );
        // Include settled, partially paid cancelled and older-generation
        // claims as well as active ledger links. An answer replaces the entire
        // allocation, so only ask when one exact allocation can be replaced.
        if (
          reservedExpenses.has(row.id) ||
          row.transferGroupId ||
          activeAllocations.length !== 1 ||
          activeAllocations[0]?.amount !== row.amount
        )
          continue;
        const source = sourceFor(row);
        if (!source) continue;
        const recurring = obligations.find(
          (obligation) =>
            normalizedMerchant(obligation.merchant) === normalizedMerchant(row.merchant),
        );
        const anomaly = detectFinanceAnomalies({
          budgetMaterialityCents: Math.round(
            (budgetByCategory.get(row.category ?? "")?.limit ?? 0) * 0.1,
          ),
          ...(recurring
            ? {
                expectedRecurring: {
                  expectedAmountCents: recurring.expectedAmount,
                  // The charge that paid the bill already moved its next date a cycle on.
                  expectedDate:
                    recurring.lastObservedDate === row.transactionDate
                      ? row.transactionDate
                      : recurring.nextExpectedDate,
                  toleranceCents: recurring.amountTolerance,
                  windowDays:
                    recurring.cadence === "weekly" ? 2 : recurring.cadence === "biweekly" ? 3 : 5,
                },
              }
            : {}),
          history: trailingHistory
            .filter(
              (item) =>
                item.accountId === row.accountId &&
                item.id !== row.id &&
                financeSpendingLocalDate(item.transactionDate, timezone) <
                  financeSpendingLocalDate(row.transactionDate, timezone),
            )
            .flatMap((item) => {
              const historySource = sourceFor(item);
              return historySource
                ? [
                    {
                      amountCents: item.amount,
                      category: item.category,
                      date: financeSpendingLocalDate(item.transactionDate, timezone),
                      id: item.id,
                      merchant: item.merchant,
                      sourceRef: historySource,
                    },
                  ]
                : [];
            }),
          reimbursementExpectedCents: 0,
          transaction: {
            amountCents: row.amount,
            category: row.category,
            date: financeSpendingLocalDate(row.transactionDate, timezone),
            id: row.id,
            merchant: row.merchant,
            sourceRef: source,
          },
        });
        if (!anomaly) continue;
        await putReimbursementQuestion(
          row.id,
          userId,
          "expense_reimbursement",
          source,
          anomaly.rationale,
          {
            allocationIds: activeAllocations.map((item) => item.id),
            transactionId: row.id,
          },
          context,
        );
      }

      const outstanding = reimbursementRows.filter(
        (reimbursement) =>
          reimbursement.status !== "cancelled" &&
          reimbursement.status !== "received" &&
          reimbursement.expectedAmount > reimbursement.receivedAmount,
      );
      const { compatible } = await receiptEligibility(
        db,
        userId,
        outstanding.map((item) => item.allocationId),
        rows.filter((item) => item.direction === "income").map((item) => item.id),
      );
      const plausibleCredits = new Map(
        selectPlausibleReimbursementCredits({
          compatible,
          credits: rows
            .filter((item) => item.direction === "income")
            .map((item) => ({
              amount: item.amount,
              category: item.category,
              date: financeSpendingLocalDate(item.transactionDate, timezone),
              id: item.id,
              merchant: item.merchant,
              pending: item.pending,
            })),
          matches: reimbursementMatches,
          reimbursements: reimbursementRows,
        }).map((candidate) => [candidate.transactionId, candidate]),
      );
      for (const credit of rows) {
        const candidate = plausibleCredits.get(credit.id);
        if (
          !candidate ||
          openByTransaction.has(credit.id) ||
          isProviderTransfer(credit.category) ||
          isIncomeCategory(credit.category) ||
          isRefundOrReversal(credit)
        )
          continue;
        const { reimbursementIds, remainingAmount: unmatchedAmount } = candidate;
        const source = sourceFor(credit);
        if (!source) continue;
        await putReimbursementQuestion(
          credit.id,
          userId,
          "credit_match",
          source,
          `This incoming payment has ${reimbursementIds.length} plausible outstanding reimbursement candidate${reimbursementIds.length === 1 ? "" : "s"}. Match only supported cents; combined credits may settle more than one case.`,
          {
            reimbursementIds,
            transactionId: credit.id,
            unmatchedAmount,
          },
          context,
        );
      }
      const scopedIds = new Set(rows.map((row) => row.id));
      const scopedReviews = (
        await db
          .select({ id: financeReviewCases.id, transactionId: financeReviewCases.transactionId })
          .from(financeReviewCases)
          .where(
            and(
              eq(financeReviewCases.userId, userId),
              inArray(financeReviewCases.status, ["open", "deferred"]),
            ),
          )
      ).filter((review) => scopedIds.has(review.transactionId));
      const beforeIds = new Set(reviewsBefore.map((review) => review.id));
      return {
        created: scopedReviews.filter((review) => !beforeIds.has(review.id)).length,
        total: scopedReviews.length,
      };
    },
  };
}

export type FinanceQuestionRefresh = ReturnType<typeof createFinanceQuestionRefresh>;
