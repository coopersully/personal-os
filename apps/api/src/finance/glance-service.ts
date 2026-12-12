import {
  type Database,
  financeCategories,
  financeGlanceVerdicts,
  financeGoals,
  financeOnboardingStates,
  financeProviderItems,
  financesWorkspaceSettings,
} from "@personal-os/database";
import {
  type FinanceGlance,
  type FinanceGlanceBudgetLine,
  financeGlanceSchema,
  projectFinanceGlanceLeftToSpend,
  projectFinanceGlanceVerdict,
  projectFinanceLeftToSpend,
  selectFinanceGlanceCategories,
  selectFinanceGlanceGoal,
  selectFinanceGlanceNextBill,
} from "@personal-os/domain";
import { eq, sql } from "drizzle-orm";
import type { createFinanceService } from "../finance-service.js";
import { effectiveFinanceAccountSync } from "./account-source-current.js";
import { readFinanceAttentionSnapshot } from "./attention-read.js";
import { readBudgetPlanContext } from "./budget-plan-projection.js";
import { readFinanceLeftToSpendRows, readFinancePlanningDate } from "./setup-draft-service.js";

type BudgetStatusReader = Pick<
  ReturnType<typeof createFinanceService>,
  "getBudgetStatus" | "getSafeToSpendBasis"
>;

const toCents = (amount: number) => Math.round(amount * 100);

/**
 * The Finances glance: one owner-bound answer to "Am I okay?" for widgets and Siri. It reuses
 * the guided setup's left-to-spend verdict, the approved budget status and the attention count,
 * and records a verdict change in the same transaction that read it.
 */
export function createFinanceGlanceService({
  db,
  now,
  budgets,
}: {
  db: Database;
  now: () => Date;
  budgets: BudgetStatusReader;
}) {
  return {
    async getFinanceGlance(userId: string): Promise<FinanceGlance> {
      const at = now();
      // Safe to spend's own basis, so the glance and the Finances page give the same number.
      const basis = await budgets.getSafeToSpendBasis(userId);
      // A bank account still being linked adds nothing to Safe to spend and isn't waited on.
      const spendingAccounts = basis.spendingAccounts.filter(
        (account) => account.provider === "manual" || account.status === "connected",
      );
      // A balance is as old as its account's last sync; a manual one, its last edit.
      const balanceTimes = spendingAccounts.map((account) =>
        account.provider === "manual"
          ? account.updatedAt
          : (account.lastSyncedAt ?? account.updatedAt),
      );
      const balancesAsOf = balanceTimes.length
        ? new Date(Math.min(...balanceTimes.map((time) => time.getTime())))
        : at;
      const read = await db.transaction(async (tx) => {
        const asOf = await readFinancePlanningDate(tx, userId, at);
        // One connection serves this transaction, so reads run one after another.
        const facts = await readFinanceLeftToSpendRows(tx, userId, at);
        const onboarding = await tx
          .select({ completedAt: financeOnboardingStates.completedAt })
          .from(financeOnboardingStates)
          .where(eq(financeOnboardingStates.userId, userId));
        const items = await tx
          .select()
          .from(financeProviderItems)
          .where(eq(financeProviderItems.userId, userId));
        const goals = await tx.select().from(financeGoals).where(eq(financeGoals.userId, userId));
        const settings = await tx
          .select({ chosen: financesWorkspaceSettings.financeGlanceCategoryIds })
          .from(financesWorkspaceSettings)
          .where(eq(financesWorkspaceSettings.userId, userId));
        const categories = await tx
          .select({
            id: financeCategories.id,
            name: financeCategories.name,
            group: financeCategories.group,
            slug: financeCategories.slug,
          })
          .from(financeCategories)
          .where(eq(financeCategories.userId, userId));
        const planContext = await readBudgetPlanContext(tx, userId, at);
        const attention = await readFinanceAttentionSnapshot(db, userId, at, tx);
        const itemsById = new Map(items.map((item) => [item.id, item]));
        // Only a bank connection that failed in a way reconnecting repairs asks for sign-in.
        // An account's own needs_reauth status also covers a Plaid link not yet completed.
        const reconnectInstitutions = facts.synced
          .filter(
            (account) =>
              account.includeInPlanning &&
              account.providerItemRecordId !== null &&
              itemsById.get(account.providerItemRecordId)?.syncRecovery === "reconnect",
          )
          .map((account) => account.institution);
        // The bill list for the next bill; the amount comes from Safe to spend's forecast.
        const leftToSpend = projectFinanceLeftToSpend({
          asOf,
          incomeStreams: facts.incomeStreams,
          obligations: facts.obligations,
          accounts: facts.accounts,
        });
        const accountCurrencies = new Map(
          basis.accounts.map((account) => [account.id, account.currencyCode]),
        );
        const billCurrencies = new Map(
          facts.obligationRecords.map((bill) => [
            bill.id,
            bill.accountId ? (accountCurrencies.get(bill.accountId) ?? null) : null,
          ]),
        );
        const verdict = projectFinanceGlanceVerdict({
          asOf,
          // Not set up means onboarding is unfinished and no bank was ever connected.
          setUp: Boolean(onboarding[0]?.completedAt) || facts.synced.length > 0,
          reconnectInstitutions,
          leftToSpend: projectFinanceGlanceLeftToSpend({
            asOf,
            horizon: basis.horizon,
            spendingAccounts: spendingAccounts.map((account) => ({
              balanceCents: account.balance,
              currencyCode: account.currencyCode,
              syncCurrent:
                effectiveFinanceAccountSync(
                  account,
                  itemsById.get(account.providerItemRecordId ?? ""),
                  at,
                ).state === "current",
            })),
            cashAccountCount: basis.accounts.filter(
              (account) => account.kind === "cash" && account.includeInPlanning,
            ).length,
            lowestBalanceCents: basis.forecast.lowestBalance,
            billsBeforePaydayCount: basis.obligationsBeforeHorizon,
            billsBeforePaydayCents: basis.forecast.upcomingObligations,
            cardBalancesExcluded: basis.accounts.some(
              (account) =>
                account.includeInPlanning &&
                account.kind === "debt" &&
                account.providerType === "credit",
            ),
            assumptions: basis.split.assumptions,
          }),
        });
        // One row per person: a different state moves the stored one to previous_state.
        const [changed] = await tx
          .insert(financeGlanceVerdicts)
          .values({ userId, state: verdict.state, previousState: null, changedAt: at })
          .onConflictDoUpdate({
            target: financeGlanceVerdicts.userId,
            set: {
              previousState: sql`${financeGlanceVerdicts.state}`,
              state: verdict.state,
              changedAt: at,
            },
            setWhere: sql`${financeGlanceVerdicts.state} <> ${verdict.state}`,
          })
          .returning();
        const stored =
          changed ??
          (
            await tx
              .select()
              .from(financeGlanceVerdicts)
              .where(eq(financeGlanceVerdicts.userId, userId))
          )[0];
        return {
          asOf,
          verdict,
          leftToSpend,
          billCurrencies,
          planContext,
          categories,
          chosen: settings[0]?.chosen ?? null,
          openQuestions: attention.activeDecisionCount,
          goal: selectFinanceGlanceGoal(
            goals.map((row) => ({
              id: row.id,
              name: row.name,
              currentAmountCents: row.currentAmount,
              targetAmountCents: row.targetAmount,
              deadline: row.deadline,
              priority: row.priority,
              status: row.status,
              createdAt: row.createdAt.toISOString(),
            })),
          ),
          lastVerdictChange: stored
            ? {
                from: stored.previousState,
                to: stored.state,
                changedAt: stored.changedAt.toISOString(),
              }
            : null,
        };
      });

      // Spent this month counts pending charges and subtracts refunds; no approved budget, no lines.
      const lines: FinanceGlanceBudgetLine[] = [];
      if (read.planContext.state === "approved") {
        const byName = new Map(read.categories.map((row) => [row.name.toLowerCase(), row]));
        for (const status of await budgets.getBudgetStatus(userId, read.planContext.month, {
          includePending: true,
        })) {
          const category = byName.get(status.budget.category.toLowerCase());
          if (!category) continue;
          lines.push({
            categoryId: category.id,
            name: category.name,
            group: category.group,
            slug: category.slug,
            budgetCents: toCents(status.budget.limit),
            spentCents: toCents(status.spent),
          });
        }
      }

      return financeGlanceSchema.parse({
        ...read.verdict,
        categories: selectFinanceGlanceCategories(lines, read.chosen),
        nextBill: selectFinanceGlanceNextBill(
          read.leftToSpend,
          read.verdict,
          read.asOf,
          read.billCurrencies,
        ),
        openQuestions: read.openQuestions,
        goal: read.goal,
        // When the oldest spending balance was read, not when this request ran.
        computedAt: balancesAsOf.toISOString(),
        lastVerdictChange: read.lastVerdictChange,
      });
    },
  };
}
