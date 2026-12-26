import { randomUUID } from "node:crypto";
import {
  type Database,
  financeTransactions,
  workspaceMaintenanceRuns,
} from "@personal-os/database";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { AppError } from "../errors.js";
import { requireWorkspaceExecution } from "../workspace-execution.js";
import { createWorkspaceSettingsService } from "../workspace-settings/service.js";
import { createFinanceAccountService } from "./account-service.js";
import { restoreFinanceBatchEffect } from "./batch-effect-state.js";
import { readFinanceConfiguration } from "./configuration-service.js";
import { assertAllocationsMayBeReplaced } from "./ledger-allocations.js";
import { createProfileBudgetService } from "./profile-budget-service.js";
import { createFinanceAccounts } from "./service/accounts.js";
import { createFinanceBackfills } from "./service/backfills.js";
import { createFinanceBudgets } from "./service/budgets.js";
import { createFinanceCandidateProjection } from "./service/candidate-projection.js";
import { createFinanceCandidateQuestions } from "./service/candidate-questions.js";
import { createFinanceCandidates } from "./service/candidates.js";
import { createFinanceCashflowIntelligence } from "./service/cashflow-intelligence.js";
import { createFinanceCategories } from "./service/categories.js";
import { createFinanceCategorization } from "./service/categorization.js";
import { createFinanceLedgerReconciliation } from "./service/ledger-reconciliation.js";
import { createFinancePlanningRecords } from "./service/planning-records.js";
import { createFinanceProviderSync } from "./service/provider-sync.js";
import { createFinanceQuestionRefresh } from "./service/question-refresh.js";
import { createFinanceRecords } from "./service/records.js";
import { createFinanceReports } from "./service/reports.js";
import { createFinanceReviewQuestions } from "./service/review-questions.js";
import { createFinanceReviewResolution } from "./service/review-resolution.js";
import { createFinanceRules } from "./service/rules.js";
import { createFinanceSourceAdmission } from "./service/source-admission.js";
import { createFinanceSubservices } from "./service/subservices.js";
import type {
  FinanceActionWriteExecutor,
  FinanceReadExecutor,
  MutationContext,
  Options,
} from "./service/support.js";
import { createFinanceTransactionLists } from "./service/transaction-lists.js";
import { createFinanceTransactions } from "./service/transactions.js";

/** Composes the Finance service from its parts in ./service. */
export function createFinanceService(options: Options) {
  const { db, log, now } = options;
  const subservices = createFinanceSubservices(options);
  const sourceAdmission = createFinanceSourceAdmission(options, { subservices });
  const records = createFinanceRecords(options);
  const categories = createFinanceCategories(options, { subservices, records });
  const transactionLists = createFinanceTransactionLists(options, { records, categories });
  const reviewQuestions = createFinanceReviewQuestions(options);
  const cashflowIntelligence = createFinanceCashflowIntelligence(options, { records });
  const candidateProjection = createFinanceCandidateProjection(options, { records });
  const categorization = createFinanceCategorization(options, {
    records,
    categories,
    transactionLists,
  });
  const ledgerReconciliation = createFinanceLedgerReconciliation(options, {
    subservices,
    records,
    categories,
    reviewQuestions,
    categorization,
  });
  const accounts = createFinanceAccounts(options, { records, categories });
  const providerSync = createFinanceProviderSync(options, {
    subservices,
    records,
    categories,
    cashflowIntelligence,
    ledgerReconciliation,
  });
  const planningRecords = createFinancePlanningRecords(options, {
    subservices,
    records,
    cashflowIntelligence,
  });
  const backfills = createFinanceBackfills(options, {
    categories,
    reviewQuestions,
    ledgerReconciliation,
  });
  const rules = createFinanceRules(options);
  const candidateQuestions = createFinanceCandidateQuestions(options, { subservices, records });
  const candidates = createFinanceCandidates(options, { candidateProjection });
  const questionRefresh = createFinanceQuestionRefresh(options, {
    records,
    categories,
    reviewQuestions,
  });
  const reviewResolution = createFinanceReviewResolution(options, {
    records,
    categories,
    categorization,
  });
  const budgets = createFinanceBudgets(options, { categories });
  const transactions = createFinanceTransactions(options, {
    subservices,
    records,
    categories,
    cashflowIntelligence,
    categorization,
  });
  const reports = createFinanceReports(options, { records, categories, planningRecords });
  const {
    canonicalAccounts,
    budgetBuckets,
    canonicalLedger,
    reimbursements,
    inbox,
    planning,
    recurringSchedules,
    recurringOccurrences,
    balanceBases,
    setup,
  } = subservices;
  const { enrichTransactions } = records;
  return {
    ...inbox,
    ...planning,
    ...recurringSchedules,
    ...recurringOccurrences,
    ...balanceBases,
    ...setup,
    ...sourceAdmission,
    ...categories.operations,
    ...transactionLists.operations,
    ...categorization.operations,
    ...ledgerReconciliation.operations,
    ...accounts,
    ...providerSync,
    ...planningRecords,
    ...backfills,
    ...rules,
    ...candidateQuestions,
    ...candidates,
    ...questionRefresh,
    ...reviewResolution,
    ...budgets,
    ...transactions,
    ...reports,
    listFinanceAccounts: canonicalAccounts.list,
    listFinanceBudgetBuckets: budgetBuckets.list,
    mutateFinanceBudgetBucket: budgetBuckets.mutate,
    updateFinanceAccount: canonicalAccounts.update,
    disconnectFinanceAccount: canonicalAccounts.disconnect,
    previewFinanceAccountDuplicate: canonicalAccounts.previewDuplicate,
    resolveFinanceAccountDuplicate: canonicalAccounts.resolveDuplicate,
    getFinanceTransaction: canonicalLedger.getTransaction,
    async getSpendingTransactions(userId: string, ids: string[], tx: FinanceReadExecutor) {
      if (!ids.length) return [];
      const rows = await tx
        .select()
        .from(financeTransactions)
        .where(and(eq(financeTransactions.userId, userId), inArray(financeTransactions.id, ids)));
      return enrichTransactions(rows, tx);
    },
    removeFinanceTransaction: canonicalLedger.removeTransaction,
    splitFinanceTransaction: canonicalLedger.splitTransaction,
    classifyFinanceTransactions: canonicalLedger.classifyTransactions,
    linkFinanceTransactions: canonicalLedger.linkTransactions,
    async restoreReviewBatchEffect(
      before: unknown,
      after: unknown,
      context: MutationContext,
      executor: FinanceActionWriteExecutor,
    ) {
      if (!context.financeReviewBatchScope)
        throw new AppError("forbidden", "An exact Finance batch is required.");
      await requireWorkspaceExecution(executor, context.principal, "finances", now());
      return restoreFinanceBatchEffect(executor, before, after, context, now(), (id) =>
        assertAllocationsMayBeReplaced(executor, context.principal.userId, id, now),
      );
    },
    async getFinanceConfiguration(userId: string, requestId: string = randomUUID()) {
      const boundedRead = <T>(read: (executor: Database) => Promise<T>) =>
        db.transaction(async (tx) => {
          // Cancel SQL on the server; a caller-side race would leave blocked work running.
          // These deadlines begin after pool acquisition, whose policy belongs to the pool.
          await tx.execute(sql`SET LOCAL statement_timeout = '2000ms'`);
          await tx.execute(sql`SET LOCAL transaction_timeout = '2500ms'`);
          return read(tx as unknown as Database);
        });
      return readFinanceConfiguration(
        {
          execution: () =>
            boundedRead(async (executor) => {
              const run = await executor.query.workspaceMaintenanceRuns.findFirst({
                where: and(
                  eq(workspaceMaintenanceRuns.userId, userId),
                  eq(workspaceMaintenanceRuns.domain, "finances"),
                ),
                orderBy: [desc(workspaceMaintenanceRuns.createdAt)],
              });
              return run ? { id: run.id, status: run.status } : null;
            }),
          profile: () =>
            boundedRead(
              async (executor) =>
                (
                  await createProfileBudgetService({ db: executor, now }).getFinancialProfile(
                    userId,
                  )
                ).data,
            ),
          preferences: () =>
            boundedRead((executor) =>
              createWorkspaceSettingsService(executor).get(userId, "finances"),
            ),
          income: () => boundedRead((executor) => this.getProfile(userId, undefined, executor)),
          budget: () =>
            boundedRead(
              async (executor) =>
                (await createProfileBudgetService({ db: executor, now }).getFinanceBudget(userId))
                  .data,
            ),
          accounts: () =>
            boundedRead((executor) =>
              createFinanceAccountService({ db: executor, now }).list(userId, {
                includeExcluded: true,
              }),
            ),
          guidance: () =>
            boundedRead((executor) =>
              createFinanceService({ db: executor, now }).getGuidedSetupContext(userId),
            ),
        },
        (section, failure) =>
          log?.({
            event: "finance_configuration_section_failed",
            section,
            durationMs: failure.durationMs,
            category: failure.category,
            method: "GET",
            path: "/v1/finances/configuration",
            requestId,
            status: 503,
          }),
      );
    },
    async listReimbursements(userId: string) {
      return reimbursements.list(userId);
    },
  };
}
