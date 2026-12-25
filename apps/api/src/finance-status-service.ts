import { createHash } from "node:crypto";
import {
  type Database,
  domainProfileApprovals,
  executionPolicySettings,
  financeAccounts,
  financeAgentActionReviews,
  financeBudgetPlans,
  financeBudgets,
  financeCategoryRules,
  financeIncomeStreams,
  financePeriodReviews,
  financeProfiles,
  financeProfileVersions,
  financeProviderItems,
  financeRecurringObligations,
  financeReimbursementMatches,
  financeReimbursements,
  financeReviewCases,
  financeTransactionAllocations,
  financeTransactionCoverage,
  financeTransactions,
  goals as goalRows,
  motives as motiveRows,
  workspaceMaintenanceRuns,
} from "@personal-os/database";
import {
  type FinanceStatus,
  financeAccountDropped,
  financeAccountDroppedCode,
  financeAccountFeedsSpending,
  financeDomainProfileSchema,
  financeGuidedPreferencesSchema,
  financeStatusSchema,
  isFinanceExportProvider,
  type MaintenanceScope,
} from "@personal-os/domain";
import { and, desc, eq, getTableColumns, gte, inArray, lte, or } from "drizzle-orm";
import type { createAssistantService } from "./assistant-service.js";
import { AppError } from "./errors.js";
import {
  effectiveFinanceAccountSync,
  effectiveSynchronization,
  isFinanceAccountSourceIdentified,
  serializeFinanceAccount,
} from "./finance/account-source-current.js";
import { withConfirmedBillTerms } from "./finance/confirmed-bill-terms.js";
import { possibleDuplicatePostings } from "./finance/duplicate-postings.js";
import { financePostingDay, ownerTransactionColumns } from "./finance/posting-day.js";
import { spendingPeriodVerification } from "./finance/spending-coverage.js";

export { effectiveSynchronization, synchronization } from "./finance/account-source-current.js";

import {
  financeAccountDuplicateEvidence,
  financeProviderDuplicateGroups,
} from "./finance/account-duplicate-service.js";
import { summarizeFinanceAccounts } from "./finance/account-semantics.js";
import {
  projectFinanceActionQuestion,
  type UnreadableFinanceQuestion,
  unreadableFinanceQuestion,
} from "./finance/action-question-projection.js";
import { readFinanceAttentionSnapshot } from "./finance/attention-read.js";
import { budgetPlanningDate, readBudgetPlanContext } from "./finance/budget-plan-projection.js";
import { findUnverifiedLegacyFinanceEffects } from "./finance/legacy-maintenance-evidence.js";
import { readPaydayBasis } from "./finance/payday-read.js";
import { financeQuestionLimit } from "./finance/question-limit.js";
import { resolveFinanceSpendingEvidence } from "./finance/recognition.js";
import { projectFinanceSpending } from "./finance/spending-contributions.js";
import { loadFinanceSpendingEvidence } from "./finance/spending-evidence.js";
import { localPostingDates } from "./finance/spending-local-date.js";
import { matchedReimbursementCentsByCredit } from "./finance-allocation-projections.js";
import { assessFinanceHealth } from "./finance-health.js";
import {
  monthlyAmount,
  observedNetDeposits,
  observedPurchaseCents,
  profileMonthlyNet,
  reliableMonthlyCapacity,
  reliableMonthlyIncome,
} from "./finance-planning.js";
import { selectPlausibleReimbursementCredits } from "./finance-reimbursement-candidates.js";
import { receiptEligibility, reimbursementTimezone } from "./finance-reimbursement-eligibility.js";
import { deriveReimbursementStatus } from "./finance-reimbursement-service.js";
import type { createFinanceService } from "./finance-service.js";
import { serializeGoal, serializeMotive } from "./goal-serializers.js";
import type { createGoalsService } from "./goals-service.js";
import type { WorkspaceMaintenanceService } from "./workspace-maintenance-service.js";

type Options = {
  assistant?: ReturnType<typeof createAssistantService>;
  db: Database;
  finances?: ReturnType<typeof createFinanceService>;
  goals?: ReturnType<typeof createGoalsService>;
  maintenance?: WorkspaceMaintenanceService;
  now: () => Date;
};

const openRunStatuses = [
  "queued",
  "running",
  "awaiting_approval",
  "awaiting_agent_challenge",
  "blocked",
  "failed_recoverable",
] as const;
const outstandingReviewStatuses = ["deferred", "open"] as const;
const financeTargetTypes = [
  "finance_account",
  "finance_review_case",
  "finance_transaction",
] as const;
type FinanceTargetType = (typeof financeTargetTypes)[number];

export function isFinanceTargetType(value: string): value is FinanceTargetType {
  return financeTargetTypes.includes(value as FinanceTargetType);
}

export function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, nested: unknown) => {
    if (nested !== null && typeof nested === "object" && !Array.isArray(nested)) {
      const record = nested as Record<string, unknown>;
      return Object.fromEntries(
        Object.keys(record)
          .sort()
          .map((key) => [key, record[key]]),
      );
    }
    return nested;
  });
}

export function nextMonth(month: string): string {
  const [year = 0, monthNumber = 0] = month.split("-").map(Number);
  return new Date(Date.UTC(year, monthNumber, 1)).toISOString().slice(0, 7);
}

export function transactionIsInScope(
  row: typeof financeTransactions.$inferSelect,
  scope: MaintenanceScope,
  _defaultMonth: string,
  targetReviewTransactionId: string | null,
): boolean {
  if (scope.type === "window") {
    return row.transactionDate >= scope.start && row.transactionDate <= scope.end;
  }
  if (scope.type === "target") {
    if (scope.entityType === "finance_transaction") return row.id === scope.id;
    if (scope.entityType === "finance_account") return row.accountId === scope.id;
    if (scope.entityType === "finance_review_case") return row.id === targetReviewTransactionId;
    return false;
  }
  return true;
}

export function latestProfile(rows: Array<typeof financeProfiles.$inferSelect>, date: string) {
  return rows
    .filter((row) => row.effectiveDate <= date)
    .toSorted((left, right) => right.effectiveDate.localeCompare(left.effectiveDate))[0];
}

function questionId(code: string) {
  const hash = createHash("sha256").update(code).digest("hex");
  return `00000000-0000-4000-8000-${hash.slice(0, 12)}`;
}

function planningQuestion(code: string, prompt: string, why: string) {
  return {
    actionKind: "budget_plan" as const,
    choices: [],
    id: questionId(code),
    prompt,
    sourceRefs: [],
    why,
  };
}

/** Posted spending as every Finance screen counts it, or null when the ledger can't be reconciled. */
async function postedSpending(
  tx: Pick<Database, "select">,
  userId: string,
  asOf: string,
  accounts: (typeof financeAccounts.$inferSelect)[],
  period: { from: string; through: string; timezone: string },
) {
  const scope = {
    ...period,
    accountIds: null,
    categoryIds: null,
    basis: "personal_cost" as const,
    includePending: false,
    subtractRefunds: true,
  };
  try {
    const evidence = await loadFinanceSpendingEvidence(tx, userId, asOf, scope, { accounts });
    const { contributions } = projectFinanceSpending(evidence, scope);
    const net = contributions.reduce((sum, row) => sum + row.netCents, 0);
    const { evidence: recognized } = resolveFinanceSpendingEvidence({
      ...evidence,
      transactions: localPostingDates(evidence.transactions, period.timezone),
    });
    return {
      // More refunds than spending in a month is nothing spent, not a larger limit.
      cents: Math.max(0, net),
      count: contributions.length,
      moved: new Set([...recognized.excludedTransactionIds, ...recognized.transferTransactionIds]),
    };
  } catch (error) {
    if (error instanceof AppError && error.code === "conflict") return null;
    throw error;
  }
}

export function createFinanceStatusService({ db, now }: Options) {
  return {
    async getFinanceStatus(
      userId: string,
      scope: MaintenanceScope,
      executor?: Parameters<Parameters<Database["transaction"]>[0]>[0],
      includeArtwork = false,
    ): Promise<FinanceStatus> {
      const asOfDate = now();
      const asOf = asOfDate.toISOString();

      if (scope.type === "target" && !isFinanceTargetType(scope.entityType)) {
        throw new AppError("invalid_request", "The Finance target type is not supported.");
      }
      const read = async (tx: Parameters<Parameters<Database["transaction"]>[0]>[0]) => {
        const planContext = await readBudgetPlanContext(tx, userId, asOfDate);
        const currentMonth = planContext.month;
        const accounts = await tx
          .select()
          .from(financeAccounts)
          .where(eq(financeAccounts.userId, userId))
          .orderBy(financeAccounts.id);
        const providerItems = await tx
          .select()
          .from(financeProviderItems)
          .where(eq(financeProviderItems.userId, userId))
          .orderBy(financeProviderItems.id);
        const [latestPeriodReview] = await tx
          .select({
            completedAt: financePeriodReviews.createdAt,
            id: financePeriodReviews.id,
            status: financePeriodReviews.status,
          })
          .from(financePeriodReviews)
          .where(eq(financePeriodReviews.userId, userId))
          .orderBy(desc(financePeriodReviews.createdAt), desc(financePeriodReviews.id))
          .limit(1);
        const budgets = await tx
          .select()
          .from(financeBudgets)
          .where(and(eq(financeBudgets.userId, userId), eq(financeBudgets.month, currentMonth)))
          .orderBy(financeBudgets.id);
        const [latestBudgetPlan] = await tx
          .select()
          .from(financeBudgetPlans)
          .where(eq(financeBudgetPlans.userId, userId))
          .orderBy(desc(financeBudgetPlans.updatedAt), desc(financeBudgetPlans.version))
          .limit(1);
        const [automationSettings] = await tx
          .select({ reviewBypassEnabled: executionPolicySettings.reviewBypassEnabled })
          .from(executionPolicySettings)
          .where(eq(executionPolicySettings.userId, userId))
          .limit(1);
        const incomeStreams = await tx
          .select()
          .from(financeIncomeStreams)
          .where(
            and(eq(financeIncomeStreams.userId, userId), eq(financeIncomeStreams.status, "active")),
          )
          .orderBy(financeIncomeStreams.id);
        const activeBills = await tx
          .select()
          .from(financeRecurringObligations)
          .where(
            and(
              eq(financeRecurringObligations.userId, userId),
              eq(financeRecurringObligations.status, "active"),
            ),
          )
          .orderBy(financeRecurringObligations.id);
        const recurringObligations = await withConfirmedBillTerms(
          tx,
          userId,
          activeBills,
          budgetPlanningDate(asOfDate, planContext.timezone),
        );
        const reviews = await tx
          .select()
          .from(financeReviewCases)
          .where(
            and(
              eq(financeReviewCases.userId, userId),
              or(
                inArray(financeReviewCases.status, outstandingReviewStatuses),
                scope.type === "target" && scope.entityType === "finance_review_case"
                  ? eq(financeReviewCases.id, scope.id)
                  : undefined,
              ),
            ),
          )
          .orderBy(financeReviewCases.createdAt);
        const actionQuestions = await tx
          .select()
          .from(financeAgentActionReviews)
          .where(
            and(
              eq(financeAgentActionReviews.userId, userId),
              eq(financeAgentActionReviews.actionKind, "question"),
              eq(financeAgentActionReviews.status, "pending"),
            ),
          )
          .orderBy(financeAgentActionReviews.createdAt, financeAgentActionReviews.id);
        const targetReview =
          scope.type === "target" && scope.entityType === "finance_review_case"
            ? reviews.find((review) => review.id === scope.id)
            : null;
        const currentMonthStart = `${currentMonth}-01`;
        const lowerBound =
          scope.type === "window" && scope.start < currentMonthStart
            ? scope.start
            : currentMonthStart;
        const explicitlyRequiredTransactionIds = [
          ...reviews.map((review) => review.transactionId),
          ...(scope.type === "target" && scope.entityType === "finance_transaction"
            ? [scope.id]
            : []),
          ...(targetReview ? [targetReview.transactionId] : []),
        ];
        const postingDay = financePostingDay(planContext.timezone);
        const transactions = await tx
          .select({ ...getTableColumns(financeTransactions), transactionDate: postingDay })
          .from(financeTransactions)
          .where(
            and(
              eq(financeTransactions.userId, userId),
              scope.type === "all_outstanding"
                ? undefined
                : or(
                    gte(postingDay, lowerBound),
                    inArray(financeTransactions.id, explicitlyRequiredTransactionIds),
                    scope.type === "target" && scope.entityType === "finance_account"
                      ? eq(financeTransactions.accountId, scope.id)
                      : undefined,
                  ),
            ),
          )
          .orderBy(postingDay, financeTransactions.id);
        const allocationRows = transactions.length
          ? await tx
              .select()
              .from(financeTransactionAllocations)
              .where(
                and(
                  eq(financeTransactionAllocations.userId, userId),
                  inArray(
                    financeTransactionAllocations.transactionId,
                    transactions.map((transaction) => transaction.id),
                  ),
                ),
              )
          : [];
        const [reimbursementRows, reimbursementMatches] = await Promise.all([
          tx.select().from(financeReimbursements).where(eq(financeReimbursements.userId, userId)),
          tx
            .select()
            .from(financeReimbursementMatches)
            .where(eq(financeReimbursementMatches.userId, userId)),
        ]);
        // A review counts claims by the date of their expense. Keep all linked
        // receipts for recognition even when the credit belongs to another period.
        const through = budgetPlanningDate(asOfDate, planContext.timezone);
        const periodIds = new Set(
          scope.type === "window"
            ? transactions
                .filter(
                  (row) =>
                    row.transactionDate >= scope.start &&
                    row.transactionDate <= scope.end &&
                    row.transactionDate <= through,
                )
                .map((row) => row.id)
            : [],
        );
        const periodAllocationIds = new Set(
          allocationRows.filter((row) => periodIds.has(row.transactionId)).map((row) => row.id),
        );
        const reportedClaims =
          scope.type === "window"
            ? reimbursementRows.filter((row) => periodAllocationIds.has(row.allocationId))
            : reimbursementRows;
        const openAllocationIds = reportedClaims
          .filter((row) => row.status !== "cancelled" && row.status !== "received")
          .map((row) => row.allocationId);
        const openAllocations = openAllocationIds.length
          ? await tx
              .select({ transactionId: financeTransactionAllocations.transactionId })
              .from(financeTransactionAllocations)
              .where(
                and(
                  eq(financeTransactionAllocations.userId, userId),
                  inArray(financeTransactionAllocations.id, openAllocationIds),
                ),
              )
          : [];
        const openTransactionIds = openAllocations.map((row) => row.transactionId);
        const openExpenseDates = openTransactionIds.length
          ? await tx
              .select({ date: postingDay })
              .from(financeTransactions)
              .where(
                and(
                  eq(financeTransactions.userId, userId),
                  inArray(financeTransactions.id, openTransactionIds),
                ),
              )
          : [];
        const oldestOpenReimbursementAnchor = openExpenseDates.map((row) => row.date).toSorted()[0];
        const incomeCredits = oldestOpenReimbursementAnchor
          ? await tx
              .select({
                amount: financeTransactions.amount,
                category: financeTransactions.category,
                date: postingDay,
                id: financeTransactions.id,
                merchant: financeTransactions.merchant,
                pending: financeTransactions.pending,
              })
              .from(financeTransactions)
              .where(
                and(
                  eq(financeTransactions.userId, userId),
                  eq(financeTransactions.direction, "income"),
                  gte(postingDay, oldestOpenReimbursementAnchor),
                ),
              )
              .orderBy(desc(postingDay), desc(financeTransactions.id))
              .limit(500)
          : [];
        const timezone = await reimbursementTimezone(tx, userId);
        const { compatible } = await receiptEligibility(
          tx,
          userId,
          openAllocationIds,
          incomeCredits.map((item) => item.id),
        );
        const reimbursementStatus = reportedClaims.map((row) =>
          deriveReimbursementStatus({
            timezone,
            cancelledAt: row.cancelledAt,
            dueDate: row.dueDate,
            expectedCents: row.expectedAmount,
            receivedCents: row.receivedAmount,
            now: new Date(asOf),
            status: row.status,
          }),
        );
        const matchedCreditAmounts = matchedReimbursementCentsByCredit(reimbursementMatches);
        const unmatchedCredits = selectPlausibleReimbursementCredits({
          compatible,
          credits:
            scope.type === "window"
              ? incomeCredits.filter((credit) => periodIds.has(credit.id))
              : incomeCredits,
          matches: reimbursementMatches,
          reimbursements: reportedClaims,
        }).length;
        const profiles = await tx
          .select()
          .from(financeProfiles)
          .where(eq(financeProfiles.userId, userId));
        const [canonicalProfile] = await tx
          .select()
          .from(financeProfileVersions)
          .where(eq(financeProfileVersions.userId, userId))
          .orderBy(desc(financeProfileVersions.version))
          .limit(1);
        const approvals = await tx
          .select()
          .from(domainProfileApprovals)
          .where(
            and(
              eq(domainProfileApprovals.userId, userId),
              eq(domainProfileApprovals.domain, "finances"),
            ),
          );
        const goals = await tx
          .select()
          .from(goalRows)
          .where(and(eq(goalRows.userId, userId), eq(goalRows.status, "active")))
          .orderBy(goalRows.id);
        const motives = await tx
          .select()
          .from(motiveRows)
          .where(and(eq(motiveRows.userId, userId), eq(motiveRows.isActive, true)))
          .orderBy(motiveRows.id);
        const categoryRules = await tx
          .select()
          .from(financeCategoryRules)
          .where(eq(financeCategoryRules.userId, userId))
          .orderBy(financeCategoryRules.id);
        const maintenanceRuns = await tx
          .select()
          .from(workspaceMaintenanceRuns)
          .where(
            and(
              eq(workspaceMaintenanceRuns.userId, userId),
              eq(workspaceMaintenanceRuns.domain, "finances"),
            ),
          )
          .orderBy(desc(workspaceMaintenanceRuns.createdAt))
          .limit(1);
        const goalsById = new Map(goals.map((goal) => [goal.id, goal]));
        const prioritizedGoals = (latestBudgetPlan?.goalIds ?? []).flatMap((goalId, index) => {
          const goal = goalsById.get(goalId);
          return goal ? [{ goal: serializeGoal(goal), priority: index + 1 }] : [];
        });
        const hasStatedGoalPriority = prioritizedGoals.length > 0;

        const approvedProfile = approvals
          .toSorted((left, right) => right.approvedAt.getTime() - left.approvedAt.getTime())
          .map((approval) => {
            const profile = financeDomainProfileSchema.safeParse(approval.profile);
            if (
              !profile.success ||
              profile.data.id !== approval.profileId ||
              profile.data.version !== approval.profileVersion ||
              profile.data.status !== "active"
            )
              return null;
            const preferences = financeGuidedPreferencesSchema.safeParse(profile.data.preferences);
            return preferences.success
              ? { preferences: preferences.data, profile: profile.data }
              : null;
          })
          .find((profile) => profile !== null);
        const profilePolicy = approvedProfile?.preferences ?? null;
        const outstandingReviews = reviews.filter((review) =>
          outstandingReviewStatuses.includes(
            review.status as (typeof outstandingReviewStatuses)[number],
          ),
        );
        if (
          scope.type === "target" &&
          ((scope.entityType === "finance_account" &&
            !accounts.some((account) => account.id === scope.id)) ||
            (scope.entityType === "finance_transaction" &&
              !transactions.some((transaction) => transaction.id === scope.id)) ||
            (scope.entityType === "finance_review_case" && targetReview === null))
        ) {
          throw new AppError("not_found", "The Finance target was not found.");
        }
        // Backlog coverage is independent of the current accounting month.
        const currentTransactions = transactions.filter(
          (row) => row.transactionDate >= currentMonthStart && row.transactionDate <= through,
        );
        const scopedTransactions = transactions.filter((row) =>
          transactionIsInScope(row, scope, currentMonth, targetReview?.transactionId ?? null),
        );
        const transactionById = new Map(transactions.map((row) => [row.id, row]));
        const scopedReviews = outstandingReviews.filter((review) => {
          if (scope.type === "target" && scope.entityType === "finance_review_case")
            return review.id === scope.id;
          const transaction = transactionById.get(review.transactionId);
          return transaction
            ? transactionIsInScope(
                transaction,
                scope,
                currentMonth,
                targetReview?.transactionId ?? null,
              )
            : false;
        });
        const postedIncome = observedNetDeposits(
          accounts,
          currentTransactions,
          matchedCreditAmounts,
        );
        const posted = await postedSpending(tx, userId, asOf, accounts, {
          from: currentMonthStart,
          through,
          timezone: planContext.timezone,
        });
        const spending = posted && posted.cents / 100;
        const purchases =
          posted && observedPurchaseCents(accounts, currentTransactions, posted.moved) / 100;
        const incomeObserved = postedIncome.reduce((sum, row) => sum + row.amount, 0) / 100;
        const activeProfile = latestProfile(profiles, through);
        const incomeProfile = canonicalProfile ?? activeProfile;
        const householdSize = canonicalProfile
          ? canonicalProfile.householdSize
          : activeProfile?.householdSize;
        // An explicit canonical null must never resurrect stale legacy income.
        const statedMonthlyIncome = profileMonthlyNet(canonicalProfile, activeProfile);
        const observedIncome = incomeObserved > 0 ? incomeObserved : null;
        const categoryLimitTotal =
          budgets.length > 0 ? budgets.reduce((sum, row) => sum + row.limit, 0) / 100 : null;
        // Only spending allocations are comparable to forecast spending. Savings and buffers
        // never become category limits; legacy limits remain separately disclosed.
        const budgetTotal = planContext.current?.spendingTotal ?? null;
        const selectedDay = Number(budgetPlanningDate(asOfDate, planContext.timezone).slice(8, 10));
        const daysInMonth = new Date(
          Date.UTC(Number(currentMonth.slice(0, 4)), Number(currentMonth.slice(5, 7)), 0),
        ).getUTCDate();
        // Calendar boundaries alone cannot establish deposit coverage or recurrence.
        const reliableIncomeInput = {
          expectedNetPay: statedMonthlyIncome,
          expectedNetPayFrequency: "monthly",
          grossAnnualIncome: null,
          observedMonthlyIncome: null,
        };
        const monthlyIncome = reliableMonthlyIncome(reliableIncomeInput);
        const forecast =
          posted?.count && selectedDay > 0
            ? (posted.cents / 100 / selectedDay) * daysInMonth
            : null;
        const providerItemById = new Map(providerItems.map((item) => [item.id, item]));
        if (
          accounts.some((account) => {
            if (!account.providerItemRecordId) return false;
            const item = providerItemById.get(account.providerItemRecordId);
            return !item || account.provider !== "plaid" || item.provider !== "plaid";
          })
        ) {
          throw new AppError("conflict", "The Plaid connection topology is inconsistent.");
        }
        const accountIdsByItem = new Map<string, string[]>();
        for (const account of accounts) {
          if (!account.providerItemRecordId) continue;
          const linked = accountIdsByItem.get(account.providerItemRecordId) ?? [];
          linked.push(account.id);
          accountIdsByItem.set(account.providerItemRecordId, linked);
        }
        const providerItemSynchronizationById = new Map(
          providerItems.map((item) => [item.id, effectiveSynchronization(item, asOfDate)]),
        );
        const providerItemSynchronization = (itemId: string) => {
          const value = providerItemSynchronizationById.get(itemId);
          if (!value)
            throw new AppError("conflict", "The Plaid connection topology is inconsistent.");
          return value;
        };
        // A legacy Plaid account with a current replacement is a duplicate to resolve, not a
        // blocked source: one stale leftover must not stop upkeep for the whole workspace.
        // Exactly one eligible keeper must match, the same keeper duplicate resolution accepts,
        // so a name-only match among several look-alikes never hides a real blocker.
        // The keeper must be current by the same rule its own serialized state uses.
        const isCurrentKeeper = (replacement: (typeof accounts)[number]) =>
          replacement.provider === "plaid" &&
          replacement.status === "connected" &&
          replacement.providerItemRecordId !== null &&
          effectiveFinanceAccountSync(
            replacement,
            providerItemById.get(replacement.providerItemRecordId),
            asOfDate,
          ).state === "current";
        const supersededAccountIds = new Set(
          accounts
            .filter(
              (legacy) =>
                legacy.provider === "plaid" &&
                legacy.providerItemRecordId === null &&
                accounts.filter(
                  (replacement) =>
                    replacement.id !== legacy.id &&
                    isCurrentKeeper(replacement) &&
                    financeAccountDuplicateEvidence(legacy, replacement) !== null,
                ).length === 1,
            )
            .map((account) => account.id),
        );
        const serializedAccounts = accounts.map((account) =>
          serializeFinanceAccount(
            account,
            providerItemById.get(account.providerItemRecordId ?? ""),
            asOfDate,
            includeArtwork,
            supersededAccountIds.has(account.id),
          ),
        );
        const { totals: planningAccountTotals, accountSemantics } = summarizeFinanceAccounts(
          serializedAccounts,
          financeProviderDuplicateGroups(accounts),
        );
        const planningDebtAccounts = serializedAccounts.filter(
          (account) => account.includeInPlanning && account.kind === "debt",
        );
        // Verification may cover the report window without establishing a
        // live balance. Keep the account and all live metrics stale.
        const verifiedExports = new Map<string, string>();
        const exports = accounts.filter(
          (row) =>
            row.includeInPlanning &&
            isFinanceExportProvider(row.provider) &&
            isFinanceAccountSourceIdentified(row, undefined),
        );
        if (scope.type === "window" && exports.length) {
          const end = scope.end < through ? scope.end : through;
          const c = financeTransactionCoverage;
          const intervals = await tx
            .select()
            .from(c)
            .where(
              and(
                eq(c.userId, userId),
                inArray(
                  c.accountId,
                  exports.map((row) => row.id),
                ),
                lte(c.fromDate, end),
                gte(c.throughDate, scope.start),
                eq(c.timezone, planContext.timezone),
              ),
            );
          for (const account of exports) {
            const at = spendingPeriodVerification({
              account,
              userId,
              from: scope.start,
              through: end,
              timezone: planContext.timezone,
              asOf,
              intervals,
            });
            if (at) verifiedExports.set(account.id, at);
          }
        }
        // Count a shared failure once, but split a missing sibling from healthy
        // members. Retired records remain inspectable without gating planning.
        const grouped = new Map<
          string,
          {
            accountIds: string[];
            synchronization: FinanceStatus["details"]["accounts"]["items"][number]["synchronization"];
          }
        >();
        for (const account of serializedAccounts) {
          const { synchronization } = account;
          if (
            !account.includeInPlanning &&
            synchronization.failureCode !== "finance_provider_item_migration_required"
          )
            continue;
          const key = JSON.stringify([
            account.providerConnectionId ?? account.id,
            synchronization.state,
            synchronization.failureCode,
          ]);
          const group = grouped.get(key);
          if (!group) grouped.set(key, { accountIds: [account.id], synchronization });
          else {
            group.accountIds.push(account.id);
            if (
              synchronization.lastSuccessAt &&
              (!group.synchronization.lastSuccessAt ||
                synchronization.lastSuccessAt < group.synchronization.lastSuccessAt)
            )
              group.synchronization = synchronization;
          }
        }
        // An account the bank stopped sharing waits on one answer: closed, or reconnect. It
        // stays blocked itself, but the sources still working must not wait with it.
        const working = [...grouped.values()].filter(
          (source) => source.synchronization.failureCode !== financeAccountDroppedCode,
        );
        const droppedAccounts = serializedAccounts.filter(
          (account) => account.includeInPlanning && financeAccountDropped(account),
        );
        const sourceSynchronizations = (working.length ? working : [...grouped.values()]).sort(
          (left, right) =>
            Number(
              left.synchronization.failureCode === "finance_provider_item_migration_required",
            ) -
            Number(
              right.synchronization.failureCode === "finance_provider_item_migration_required",
            ),
        );
        const evidenceCutoff =
          sourceSynchronizations
            .filter(
              (source) =>
                source.synchronization.state === "current" ||
                source.accountIds.every((id) => verifiedExports.has(id)),
            )
            .map((source) => {
              if (source.synchronization.lastSuccessAt !== null)
                return source.synchronization.lastSuccessAt;
              const verified = verifiedExports.get(source.accountIds[0] ?? "");
              if (verified) return verified;
              // Manual sources have no provider success timestamp. Their local record revision is
              // the only honest cutoff, and the oldest account revision remains conservative.
              return (
                source.accountIds
                  .map(
                    (accountId) => accounts.find((account) => account.id === accountId)?.updatedAt,
                  )
                  .filter((value): value is Date => value !== undefined)
                  .toSorted((left, right) => left.getTime() - right.getTime())[0]
                  ?.toISOString() ?? null
              );
            })
            .filter((value): value is string => value !== null)
            .toSorted()
            .at(0) ?? null;
        const health = assessFinanceHealth(
          {
            accounts: serializedAccounts
              .filter((account) => account.includeInPlanning)
              .map((account) => ({
                balance: account.balance,
                kind: account.kind,
                lastSuccessAt: account.synchronization.lastSuccessAt,
                provider: account.provider,
                synchronizationState: account.synchronization.state,
              })),
            activeGoalCount: goals.length,
            approvedBudget: budgetTotal,
            forecastSpending: forecast,
            investmentAllocationKnown: false,
            monthlyIncome,
            postedSpending: spending,
            profile: profilePolicy,
            totalDebt: planningDebtAccounts.some((account) => account.balance !== null)
              ? planningAccountTotals.debt
              : planningDebtAccounts.length > 0
                ? null
                : 0,
            unknownDebtAprCount: planningDebtAccounts.length,
          },
          asOfDate,
        );
        const currentCount = sourceSynchronizations.filter(
          (source) => source.synchronization.state === "current",
        ).length;
        const blockedSources = sourceSynchronizations.filter(
          (source) => source.synchronization.state === "blocked",
        );
        const blockedCount = blockedSources.length;
        const retryingCount = sourceSynchronizations.filter(
          (source) => source.synchronization.state === "retrying",
        ).length;
        const staleCount =
          sourceSynchronizations.length - currentCount - blockedCount - retryingCount;
        const usableCount = sourceSynchronizations.filter(
          (source) =>
            source.synchronization.state !== "blocked" &&
            source.accountIds.some(
              (accountId) =>
                verifiedExports.has(accountId) ||
                accounts.find((account) => account.id === accountId)?.balance !== null,
            ),
        ).length;
        const reportCurrentCount = currentCount + verifiedExports.size;
        const freshnessState =
          usableCount === 0
            ? "unavailable"
            : reportCurrentCount === sourceSynchronizations.length
              ? "current"
              : reportCurrentCount > 0
                ? "partial"
                : "stale";
        const legacyEffects = await findUnverifiedLegacyFinanceEffects(tx, userId, scope);
        const firstLegacyEffect = legacyEffects[0];
        const blockers: FinanceStatus["freshness"]["blockers"] = blockedSources.map((source) => ({
          code: source.synchronization.failureCode ?? "finance_account_blocked",
          message: source.synchronization.message ?? "A Finance account is blocked.",
          recovery: source.synchronization.recovery,
        }));
        // Every effect is returned; a blocker never names only a representative item.
        const effectTransactionIds = [
          ...new Set(legacyEffects.flatMap((effect) => effect.transactionIds)),
        ];
        const effectTransactions = new Map(
          (effectTransactionIds.length
            ? await tx
                // The owner's local posting day, as Finances shows it; a bank
                // timestamp never reaches the date-only contract.
                .select(ownerTransactionColumns(userId))
                .from(financeTransactions)
                .where(
                  and(
                    eq(financeTransactions.userId, userId),
                    inArray(financeTransactions.id, effectTransactionIds),
                  ),
                )
            : []
          ).map((row) => [row.id, row]),
        );
        const unverifiedEffects = legacyEffects
          .map((effect) => ({
            acceptsStatedDecision: effect.kind === "classification",
            code: effect.code,
            effectId: effect.effectId,
            kind: effect.kind,
            legacyRunId: effect.legacyRunId,
            repair: effect.repair,
            transactionIds: effect.transactionIds,
            transactions: effect.transactionIds.flatMap((id) => {
              const row = effectTransactions.get(id);
              return row
                ? [
                    {
                      amount: row.amount / 100,
                      category: row.category,
                      categoryId: row.categoryId,
                      currencyCode: row.currencyCode,
                      // Null only when the stored date is not a valid date or timestamp.
                      date: (row.transactionDate as string | null) ?? null,
                      id: row.id,
                      merchant: row.merchant,
                      updatedAt: row.updatedAt.toISOString(),
                    },
                  ]
                : [];
            }),
          }))
          .toSorted(
            (a, b) =>
              (a.transactions[0]?.date ?? "").localeCompare(b.transactions[0]?.date ?? "") ||
              a.effectId.localeCompare(b.effectId),
          );
        for (const code of [
          "legacy_maintenance_unverified",
          "finance_maintenance_evidence_missing",
        ] as const) {
          const effects = unverifiedEffects.filter((effect) => effect.code === code);
          if (effects.length === 0) continue;
          const stated = effects.filter((effect) => effect.acceptsStatedDecision).length;
          blockers.push({
            code,
            message: `${effects.length} Finance effect(s) ${code === "finance_maintenance_evidence_missing" ? "have unresolved maintenance provenance" : "still need an explicit financial decision"}. Every affected transaction is listed in details.unverifiedEffects.items.`,
            recovery: `Review all ${effects.length} in Finances Review (/finances/transactions)${stated > 0 ? `, or record the categories the person states for the ${stated} category change(s) with record_finance_stated_decisions` : ""}. Notes and clarifications do not verify this financial change.`,
          });
        }
        const byReason: Record<string, number> = {};
        for (const review of scopedReviews)
          byReason[review.reason] = (byReason[review.reason] ?? 0) + 1;
        const needsFirstBudgetFacts =
          latestBudgetPlan === undefined &&
          !planContext.current &&
          !planContext.previous &&
          !planContext.upcoming;
        const missingFacts = needsFirstBudgetFacts
          ? [
              ...(monthlyIncome === null ? ["reliable_monthly_income"] : []),
              ...(activeProfile?.monthlyHousingCost == null ? ["monthly_housing_cost"] : []),
              ...(householdSize == null ? ["household_size"] : []),
              ...(recurringObligations.length === 0 ? ["recurring_obligations"] : []),
              ...(!hasStatedGoalPriority ? ["goal_priority"] : []),
            ]
          : [];
        const goalQuestions =
          needsFirstBudgetFacts && !hasStatedGoalPriority
            ? [
                planningQuestion(
                  "goal_priority",
                  "Which financial goal should this budget prioritize first?",
                  "A first budget needs one goal priority to guide tradeoffs.",
                ),
              ]
            : [];
        const planningQuestions = [
          ...(needsFirstBudgetFacts && monthlyIncome === null
            ? [
                planningQuestion(
                  "reliable_monthly_income",
                  "What reliable monthly take-home income should this plan use?",
                  "A first budget needs a monthly income baseline.",
                ),
              ]
            : []),
          ...(needsFirstBudgetFacts && activeProfile?.monthlyHousingCost == null
            ? [
                planningQuestion(
                  "monthly_housing_cost",
                  "What is your monthly housing cost?",
                  "Housing is needed to assess available budget capacity.",
                ),
              ]
            : []),
          // Ask about existing goals before general setup can fill the interview.
          ...(goals.length > 0 ? goalQuestions : []),
          ...(needsFirstBudgetFacts && householdSize == null
            ? [
                planningQuestion(
                  "household_size",
                  "How many people does this budget support?",
                  "Household size makes spending and goal recommendations comparable.",
                ),
              ]
            : []),
          ...(needsFirstBudgetFacts && recurringObligations.length === 0
            ? [
                planningQuestion(
                  "recurring_obligations",
                  "Which recurring bills or obligations should the plan reserve for?",
                  "Recurring obligations are needed before allocating available income.",
                ),
              ]
            : []),
          ...(goals.length === 0 ? goalQuestions : []),
        ];
        // Classify every pending action question so counts and unreadable items stay complete;
        // only the interview prompts are bounded, pending actions first.
        const unreadableQuestions: UnreadableFinanceQuestion[] = [];
        const readableActionQuestions = (
          await Promise.all(
            actionQuestions.map(async (row) => {
              const unreadable = unreadableFinanceQuestion(row);
              if (!unreadable) return [await projectFinanceActionQuestion(tx, row)];
              // Surface it rather than drop it: the person still owes this answer.
              unreadableQuestions.push(unreadable);
              return [];
            }),
          )
        ).flat();
        const pendingQuestionCount = readableActionQuestions.length + planningQuestions.length;
        const questions = [...readableActionQuestions, ...planningQuestions].slice(
          0,
          financeQuestionLimit,
        );
        const latestRun = maintenanceRuns[0];
        const activeRun =
          latestRun &&
          openRunStatuses.includes(latestRun.status as (typeof openRunStatuses)[number])
            ? {
                id: latestRun.id,
                domain: latestRun.domain,
                scope: latestRun.scope,
                status: latestRun.status,
                rulebookVersion: latestRun.rulebookVersion,
                updatedAt: latestRun.updatedAt.toISOString(),
              }
            : null;
        const rulebookInput = {
          accountRoles: { available: false, revisions: [] },
          activeBudgets: planContext.current
            ? [
                {
                  id: planContext.current.id,
                  month: planContext.current.effectiveFrom,
                  updatedAt: planContext.current.approvedAt,
                },
              ]
            : [],
          activeGoals: goals.map((row) => ({
            id: row.id,
            revision: row.updatedAt.toISOString(),
          })),
          activeMotives: motives.map((row) => ({
            id: row.id,
            revision: row.updatedAt.toISOString(),
          })),
          approvedFinanceProfile: approvedProfile
            ? { id: approvedProfile.profile.id, version: approvedProfile.profile.version }
            : null,
          categoryRules: categoryRules.map((row) => ({
            id: row.id,
            revision: row.updatedAt.toISOString(),
          })),
        };
        const rulebookVersion = `sha256:${createHash("sha256").update(stableJson(rulebookInput)).digest("hex")}`;
        const duplicateGroups = await possibleDuplicatePostings(
          tx,
          userId,
          scopedTransactions,
          accounts,
        );
        const duplicateIds = new Set(
          duplicateGroups.flatMap((group) => group.map((row) => row.id)),
        );
        const reviewTransactionIds = new Set(scopedReviews.map((review) => review.transactionId));
        const unresolvedTransactions = scopedTransactions.filter((row) => {
          return (
            row.needsReview ||
            row.pending ||
            row.reconciliationStatus === "candidate" ||
            duplicateIds.has(row.id) ||
            (row.category !== null && row.categorySource === null) ||
            (row.direction !== "transfer" && row.category === null) ||
            reviewTransactionIds.has(row.id)
          );
        });
        const earliestUnresolvedDate = unresolvedTransactions
          .map((row) => row.transactionDate)
          .toSorted()[0];
        const reconciledThrough =
          legacyEffects.length > 0
            ? null
            : (scopedTransactions
                .filter(
                  (row) =>
                    !unresolvedTransactions.some((unresolved) => unresolved.id === row.id) &&
                    (earliestUnresolvedDate === undefined ||
                      row.transactionDate < earliestUnresolvedDate),
                )
                .at(-1)?.transactionDate ?? null);
        const oldestOutstandingAt = outstandingReviews[0]?.createdAt.toISOString() ?? null;
        const work = {
          // Review rows are separate obligations; add flags without a corresponding row.
          actionable:
            scopedReviews.length +
            scopedTransactions.filter((row) => row.needsReview && !reviewTransactionIds.has(row.id))
              .length,
          awaitingApproval: latestRun?.status === "awaiting_approval" ? 1 : 0,
          awaitingInput: pendingQuestionCount + unreadableQuestions.length + droppedAccounts.length,
          blocked: blockedCount + legacyEffects.length + (latestRun?.status === "blocked" ? 1 : 0),
          oldestOutstandingAt,
        };
        // Spending and income figures stay withheld while an account that feeds them is missing.
        const sourcesCurrent =
          freshnessState === "current" && !droppedAccounts.some(financeAccountFeedsSpending);
        const evidenceCurrent = sourcesCurrent && verifiedExports.size === 0;
        const state =
          blockers.length > 0
            ? "blocked"
            : accounts.length === 0
              ? "needs_input"
              : work.actionable + work.awaitingApproval + work.awaitingInput > 0 ||
                  freshnessState !== "current" ||
                  health.month.rating === "watch" ||
                  health.month.rating === "off_track"
                ? "needs_work"
                : "clean";
        const metricCurrent = (kind: (typeof serializedAccounts)[number]["kind"]) => {
          const sources = serializedAccounts.filter(
            (account) => account.includeInPlanning && account.kind === kind,
          );
          return sources.length
            ? sources.every((account) => account.synchronization.state === "current")
            : evidenceCurrent;
        };
        const cash = metricCurrent("cash") ? planningAccountTotals.cash : null;
        const debt = metricCurrent("debt") ? planningAccountTotals.debt : null;
        const investments = metricCurrent("investment") ? planningAccountTotals.investments : null;
        const cashflowProjection =
          evidenceCurrent && cash !== null && incomeStreams.some((row) => row.setupPayReviewedAt)
            ? (await readPaydayBasis(db, tx, userId, asOfDate)).forecast
            : null;
        const recurringMonthlyTotal = recurringObligations
          // Money moved to savings is still cash, so it does not use the reserve up.
          .filter((obligation) => obligation.kind !== "savings")
          .reduce(
            (sum, obligation) =>
              sum + (monthlyAmount(obligation.expectedAmount, obligation.cadence) ?? 0) / 100,
            0,
          );
        const reserveMonthlyOutflow =
          recurringMonthlyTotal > 0
            ? recurringMonthlyTotal
            : activeProfile?.monthlyHousingCost != null
              ? activeProfile.monthlyHousingCost / 100
              : null;
        const statedIncomeEvidence = {
          asOf: incomeProfile?.updatedAt.toISOString() ?? null,
          basis: statedMonthlyIncome === null ? "missing" : "user_stated",
          confidence: statedMonthlyIncome === null ? null : "high",
          sourceRefs:
            incomeProfile === undefined
              ? []
              : [
                  {
                    accountId: null,
                    provider: "local" as const,
                    remoteId: incomeProfile.id,
                    revision: incomeProfile.updatedAt.toISOString(),
                    sourceType: "local" as const,
                  },
                ],
          value: statedMonthlyIncome,
        };
        const observedIncomeEvidence = {
          asOf: evidenceCurrent && observedIncome !== null ? asOf : null,
          basis: observedIncome === null ? "missing" : "ledger_observed",
          confidence: observedIncome === null ? null : evidenceCurrent ? "medium" : "low",
          sourceRefs:
            observedIncome === null
              ? []
              : postedIncome.slice(0, 100).flatMap((transaction) => {
                  const account = accounts.find((item) => item.id === transaction.accountId);
                  const provider =
                    account?.provider === "manual" ? "local" : (account?.provider ?? "local");
                  if (provider !== "local" && transaction.providerTransactionId === null) return [];
                  return [
                    {
                      accountId: transaction.accountId,
                      provider,
                      remoteId: transaction.providerTransactionId ?? transaction.id,
                      revision: transaction.updatedAt.toISOString(),
                      sourceType: "finance_transaction" as const,
                    },
                  ];
                }),
          value: evidenceCurrent ? observedIncome : null,
        };
        const budgetCapacity = reliableMonthlyCapacity({
          ...reliableIncomeInput,
          recurring: recurringObligations.map((item) => ({
            amount: item.expectedAmount / 100,
            cadence: item.cadence,
          })),
        });
        const recommendedNextOperation = firstLegacyEffect
          ? legacyEffects.length === 1
            ? firstLegacyEffect.repair
            : {
                href: "/finances/transactions",
                label: `Review ${legacyEffects.length} unverified Finance change(s)`,
                operation: "review_finance_unverified_effects",
              }
          : blockers.some((blocker) => blocker.code !== financeAccountDroppedCode)
            ? {
                href: "/finances/accounts",
                label: "Reconnect Finance account",
                operation: "reconnect_finance",
              }
            : droppedAccounts[0]
              ? {
                  href: "/finances/accounts",
                  label:
                    droppedAccounts.length === 1
                      ? `Closed or reconnect? ${droppedAccounts[0].name}`
                      : `Closed or reconnect? ${droppedAccounts.length} accounts`,
                  operation: "answer_finance_dropped_account",
                }
              : questions.length > 0
                ? {
                    href: "/finances",
                    label: "Answer Finance question",
                    operation: "answer_finance_question",
                  }
                : {
                    href: "/finances",
                    label: "Maintain finances",
                    operation: "maintain_finances",
                  };
        return financeStatusSchema.parse({
          attention: await readFinanceAttentionSnapshot(db, userId, asOfDate, tx),
          activeRun,
          asOf,
          details: {
            accountRoles: { missingInputs: ["account_roles"], state: "unavailable" },
            accounts: {
              blocked: blockedCount,
              current: currentCount,
              items: serializedAccounts,
              semantics: accountSemantics,
              providerItems: providerItems.map((item) => ({
                accountIds: (accountIdsByItem.get(item.id) ?? []).toSorted(),
                id: item.id,
                provider: item.provider,
                synchronization: providerItemSynchronization(item.id),
              })),
              retrying: retryingCount,
              stale: staleCount,
              tracked: accounts.length,
            },
            activeGoals: goals.map((goal) => serializeGoal(goal)),
            activeMotives: motives.map(serializeMotive),
            budget: {
              approved: planContext.current !== null,
              planContext,
              categoryLimitTotal: evidenceCurrent ? categoryLimitTotal : null,
              month: currentMonth,
              total: evidenceCurrent ? budgetTotal : null,
            },
            cashFlow: {
              net: evidenceCurrent && purchases !== null ? incomeObserved - purchases : null,
              projectedLowestBalance: cashflowProjection
                ? cashflowProjection.lowestBalance / 100
                : null,
              projectedLowestBalanceDate: cashflowProjection?.lowestDate ?? null,
              reserveRunwayMonths:
                cash !== null && reserveMonthlyOutflow !== null && reserveMonthlyOutflow > 0
                  ? cash / reserveMonthlyOutflow
                  : null,
            },
            closeReadiness: {
              missingProvenance: scopedTransactions.filter(
                (row) => row.category !== null && row.categorySource === null,
              ).length,
              possibleDuplicates: duplicateGroups.length,
              ready:
                legacyEffects.length === 0 &&
                scopedReviews.length === 0 &&
                unresolvedTransactions.length === 0,
              reconciledThrough,
              unansweredExceptions: scopedReviews.length,
              uncategorized: scopedTransactions.filter(
                (row) => !row.pending && row.direction !== "transfer" && row.category === null,
              ).length,
              unmatchedTransfers: scopedTransactions.filter(
                (row) => row.reconciliationStatus === "candidate",
              ).length,
            },
            evidence: {
              cutoff: sourcesCurrent ? evidenceCutoff : null,
              current: sourcesCurrent,
            },
            health,
            income: {
              monthly: evidenceCurrent ? monthlyIncome : null,
              observed: observedIncomeEvidence,
              stated: statedIncomeEvidence,
            },
            interview: questions,
            ledger: {
              candidateTransfers: scopedTransactions.filter(
                (row) => row.reconciliationStatus === "candidate",
              ).length,
              missingProvenance: scopedTransactions.filter(
                (row) => row.category !== null && row.categorySource === null,
              ).length,
              pendingTransactions: scopedTransactions.filter((row) => row.pending).length,
              possibleDuplicates: duplicateGroups.length,
            },
            month: {
              forecast: evidenceCurrent ? forecast : null,
              spending: evidenceCurrent ? spending : null,
            },
            latestReview: latestPeriodReview
              ? {
                  completedAt: latestPeriodReview.completedAt.toISOString(),
                  id: latestPeriodReview.id,
                  status: latestPeriodReview.status,
                }
              : null,
            missingFacts,
            plan: {
              budgetVariance:
                budgetCapacity === null || budgetTotal === null
                  ? null
                  : budgetCapacity - budgetTotal,
              capacity: budgetCapacity,
              overAllocated:
                budgetCapacity !== null && budgetTotal !== null && budgetTotal > budgetCapacity,
            },
            prioritizedGoals,
            proposals: [],
            questions,
            reimbursements: {
              open: reimbursementStatus.filter(
                (status) =>
                  status === "expected" ||
                  status === "partially_received" ||
                  status === "needs_input",
              ).length,
              overdue: reimbursementStatus.filter((status) => status === "overdue").length,
              expected: reimbursementStatus.filter((status) => status === "expected").length,
              needsInput: reimbursementStatus.filter((status) => status === "needs_input").length,
              anomalies:
                scopedReviews.filter((review) => review.reason === "possible_reimbursement")
                  .length +
                actionQuestions.filter((row) => {
                  const payload = row.privatePayload as { question?: { actionKind?: unknown } };
                  return payload.question?.actionKind === "reimbursement";
                }).length,
              outstanding:
                reportedClaims.reduce(
                  (sum, row) =>
                    row.status === "cancelled" || row.status === "received"
                      ? sum
                      : sum + Math.max(0, row.expectedAmount - row.receivedAmount),
                  0,
                ) / 100,
              received: reimbursementStatus.filter((status) => status === "received").length,
              unresolved: reimbursementStatus.filter(
                (status) =>
                  status === "expected" ||
                  status === "partially_received" ||
                  status === "overdue" ||
                  status === "needs_input",
              ).length,
              unmatchedCredits,
            },
            reviewMode: { reviewBypassEnabled: automationSettings?.reviewBypassEnabled ?? false },
            review: {
              byReason,
              total: scopedReviews.length,
              coverage: {
                scope,
                complete: true,
                flaggedTransactions: scopedTransactions.filter((row) => row.needsReview).length,
                outstandingReviewRows: scopedReviews.length,
                transactionsWithOutstandingReviews: reviewTransactionIds.size,
              },
            },
            rulebookVersion,
            unreadableQuestions: {
              items: unreadableQuestions,
              total: unreadableQuestions.length,
            },
            unverifiedEffects: { items: unverifiedEffects, total: unverifiedEffects.length },
            wealth: {
              cash,
              debt,
              investments,
              netWorth:
                cash === null || debt === null || investments === null || !metricCurrent("other")
                  ? null
                  : planningAccountTotals.netWorth,
              otherAssets: metricCurrent("other") ? planningAccountTotals.otherAssets : null,
            },
          },
          domain: "finances",
          freshness: { blockers, observedAt: asOf, state: freshnessState },
          recommendedNextOperation,
          state,
          validNextOperations: [
            recommendedNextOperation,
            ...(unverifiedEffects.some((effect) => effect.acceptsStatedDecision)
              ? [
                  {
                    href: null,
                    label: "Record categories the person stated",
                    operation: "record_finance_stated_decisions",
                  },
                ]
              : []),
          ],
          work,
        });
      };
      return executor
        ? read(executor)
        : db.transaction(read, { accessMode: "read only", isolationLevel: "repeatable read" });
    },
  };
}

export type FinanceStatusService = ReturnType<typeof createFinanceStatusService>;
