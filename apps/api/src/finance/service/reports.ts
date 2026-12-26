import {
  financeAccounts,
  financeBudgets,
  financeProfileVersions,
  financeReimbursementMatches,
  financeTransactions,
  users,
} from "@personal-os/database";
import {
  type FinanceExport,
  type FinanceOverview,
  type FinanceWealthSummary,
  toCents,
} from "@personal-os/domain";
import { and, desc, eq, gt, lte } from "drizzle-orm";
import { AppError } from "../../errors.js";
import { financeProviderDuplicateGroups } from "../account-duplicate-service.js";
import { summarizeFinanceAccounts } from "../account-semantics.js";
import { serializeFinanceAccountRows } from "../account-service.js";
import { matchedReimbursementCentsByCredit } from "../allocation-projections.js";
import { selectApplicableBudgetVersion } from "../applicable-budget.js";
import { categoryBudget as budget } from "../category-budget-status.js";
import { observedNetDeposits, profileMonthlyNet } from "../planning.js";
import { ownerPostingDay } from "../posting-day.js";
import { financeSpendingLocalDate, projectFinanceSpending } from "../spending-contributions.js";
import { loadFinanceSpendingEvidence } from "../spending-evidence.js";
import type { FinanceCategories } from "./categories.js";
import type { FinancePlanningRecords } from "./planning-records.js";
import type { FinanceRecords } from "./records.js";
import { dateAfter, nextMonth, type Options } from "./support.js";

/** Overview, wealth summary and export. */
export function createFinanceReports(
  options: Options,
  {
    records,
    categories,
    planningRecords,
  }: {
    records: FinanceRecords;
    categories: FinanceCategories;
    planningRecords: FinancePlanningRecords;
  },
) {
  const { db, now } = options;
  const { listCategories } = categories.operations;
  const { enrichTransactions, planningDate, serializeAccounts } = records;

  return {
    async listOverview(
      userId: string,
      requestedMonth?: string,
      accountIds?: string[],
    ): Promise<FinanceOverview> {
      return db.transaction(
        async (tx) => {
          const asOf = now();
          const [owner] = await tx
            .select({ timezone: users.planningTimezone })
            .from(users)
            .where(eq(users.id, userId));
          if (!owner) throw new AppError("not_found", "The user was not found.");
          const month =
            requestedMonth ??
            financeSpendingLocalDate(asOf.toISOString(), owner.timezone).slice(0, 7);
          const scope = {
            from: `${month}-01`,
            through: dateAfter(`${nextMonth(month)}-01`, -1),
            timezone: owner.timezone,
            accountIds: accountIds ?? null,
            categoryIds: null,
            basis: "personal_cost" as const,
            includePending: true,
            subtractRefunds: true,
          };
          const evidence = await loadFinanceSpendingEvidence(tx, userId, asOf.toISOString(), scope);
          const projection = projectFinanceSpending(evidence, scope);
          const budgets = await tx
            .select()
            .from(financeBudgets)
            .where(and(eq(financeBudgets.userId, userId), eq(financeBudgets.month, month)))
            .orderBy(financeBudgets.category);
          const posted = projection.contributions.filter((item) => !item.pending);
          const monthly = evidence.transactions
            .filter((item) => {
              const day = financeSpendingLocalDate(item.transactionDate, scope.timezone);
              return (
                day >= scope.from &&
                day <= scope.through &&
                (!accountIds || accountIds.includes(item.accountId))
              );
            })
            .sort(
              (a, b) =>
                b.transactionDate.localeCompare(a.transactionDate) ||
                b.createdAt.getTime() - a.createdAt.getTime() ||
                a.id.localeCompare(b.id),
            );
          return {
            accounts: await serializeFinanceAccountRows(tx, evidence.accounts, asOf),
            budgets: budgets.map(budget),
            reviewCount: monthly.filter((row) => row.needsReview).length,
            spendingThisMonth: posted.reduce((sum, row) => sum + row.netCents, 0) / 100,
            refundCreditsThisMonth:
              posted.reduce((sum, row) => sum + row.refundAdjustmentCents, 0) / 100,
            pendingSpendThisMonth:
              projection.contributions.reduce(
                (sum, row) => sum + (row.pending ? row.netCents : 0),
                0,
              ) / 100,
            coverage: projection.coverage,
            qualifications: projection.qualifications,
            transactions: await enrichTransactions(monthly.slice(0, 200), tx),
          };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
      );
    },
    async getWealthSummary(userId: string): Promise<FinanceWealthSummary> {
      return db.transaction(
        async (tx) => {
          const nowDate = now();
          const through = await planningDate(userId, tx);
          const month = through.slice(0, 7);
          const trailingStart = new Date(through);
          trailingStart.setUTCFullYear(trailingStart.getUTCFullYear() - 1);
          const accounts = await tx
            .select()
            .from(financeAccounts)
            .where(eq(financeAccounts.userId, userId));
          const budgets = await tx
            .select()
            .from(financeBudgets)
            .where(and(eq(financeBudgets.userId, userId), eq(financeBudgets.month, month)));
          const income = await tx
            .select()
            .from(financeTransactions)
            .where(
              and(
                eq(financeTransactions.userId, userId),
                gt(ownerPostingDay(userId), trailingStart.toISOString().slice(0, 10)),
                lte(ownerPostingDay(userId), through),
                eq(financeTransactions.pending, false),
                eq(financeTransactions.direction, "income"),
              ),
            );
          const matches = await tx
            .select({
              amount: financeReimbursementMatches.amount,
              creditTransactionId: financeReimbursementMatches.creditTransactionId,
            })
            .from(financeReimbursementMatches)
            .where(eq(financeReimbursementMatches.userId, userId));
          const profile = await planningRecords.getProfile(userId, through, tx);
          const [canonical] = await tx
            .select()
            .from(financeProfileVersions)
            .where(eq(financeProfileVersions.userId, userId))
            .orderBy(desc(financeProfileVersions.version))
            .limit(1);
          const approved = await selectApplicableBudgetVersion(tx, userId, month);
          const { accountSemantics, totals } = summarizeFinanceAccounts(
            await serializeFinanceAccountRows(tx, accounts, nowDate),
            financeProviderDuplicateGroups(accounts),
          );
          const matchedCredit = matchedReimbursementCentsByCredit(matches);
          const observedAnnualIncome =
            observedNetDeposits(accounts, income, matchedCredit).reduce(
              (sum, item) => sum + item.amount,
              0,
            ) / 100;
          const statedAnnualIncome = profile?.grossAnnualIncome ?? null;
          const annualIncome = statedAnnualIncome ?? observedAnnualIncome;
          const incomeBasis =
            statedAnnualIncome !== null ? "stated" : annualIncome > 0 ? "observed" : "none";
          const plannedThisMonth = approved
            ? approved.allocatedTotal / 100
            : budgets.reduce((sum, item) => sum + item.limit, 0) / 100;
          const monthlyIncome = profileMonthlyNet(
            canonical,
            profile
              ? {
                  expectedNetPay:
                    profile.expectedNetPay === null ? null : toCents(profile.expectedNetPay),
                  payFrequency: profile.payFrequency,
                }
              : undefined,
          );
          return {
            ...totals,
            accountSemantics,
            annualIncome,
            incomeBasis,
            monthlyIncome,
            plannedThisMonth,
            monthlyPlanRemaining:
              monthlyIncome === null
                ? null
                : Math.round((monthlyIncome - plannedThisMonth) * 100) / 100,
            observedAnnualIncome,
            statedAnnualIncome,
          };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
      );
    },
    async exportData(userId: string): Promise<FinanceExport> {
      const [
        accounts,
        budgets,
        categories,
        transactions,
        profile,
        incomeStreams,
        recurringObligations,
        alerts,
      ] = await Promise.all([
        db
          .select()
          .from(financeAccounts)
          .where(eq(financeAccounts.userId, userId))
          .orderBy(financeAccounts.institution, financeAccounts.name),
        db
          .select()
          .from(financeBudgets)
          .where(eq(financeBudgets.userId, userId))
          .orderBy(desc(financeBudgets.month), financeBudgets.category),
        listCategories(userId),
        db
          .select()
          .from(financeTransactions)
          .where(eq(financeTransactions.userId, userId))
          .orderBy(desc(financeTransactions.transactionDate), desc(financeTransactions.createdAt)),
        planningRecords.getProfile(userId),
        planningRecords.listIncomeStreams(userId),
        planningRecords.listRecurringObligations(userId),
        planningRecords.listAlerts(userId),
      ]);
      return {
        accounts: await serializeAccounts(accounts),
        alerts,
        asOf: now().toISOString(),
        budgets: budgets.map(budget),
        categories,
        incomeStreams,
        profile,
        recurringObligations,
        transactions: await enrichTransactions(transactions),
      };
    },
  };
}

export type FinanceReports = ReturnType<typeof createFinanceReports>;
