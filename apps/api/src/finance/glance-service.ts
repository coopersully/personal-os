import {
  type Database,
  financeBalanceSnapshots,
  financeCategories,
  financeGlanceVerdicts,
  financeGoals,
  financeOnboardingStates,
  financeProviderItems,
  financesWorkspaceSettings,
  financeVerdictPredictions,
} from "@personal-os/database";
import {
  type FinanceGlance,
  type FinanceGlanceBudgetLine,
  financeGlanceSchema,
  projectFinanceGlanceLeftToSpend,
  projectFinanceGlanceVerdict,
  projectFinanceLeftToSpend,
  scoreFinanceVerdict,
  selectFinanceGlanceCategories,
  selectFinanceGlanceGoal,
  selectFinanceGlanceNextBill,
} from "@personal-os/domain";
import { and, eq, inArray, isNull, lt, lte, sql } from "drizzle-orm";
import type { createFinanceService } from "../finance-service.js";
import { readFinanceAttentionSnapshot } from "./attention-read.js";
import { readBudgetPlanContext } from "./budget-plan-projection.js";
import { readFinanceLeftToSpendRows, readFinancePlanningDate } from "./setup-draft-service.js";

type BudgetStatusReader = Pick<
  ReturnType<typeof createFinanceService>,
  "getBudgetStatus" | "getSafeToSpendBasis" | "reconcileAccounts"
>;

const toCents = (amount: number) => Math.round(amount * 100);

/**
 * The Finances glance: one owner-bound answer to "Am I okay?" for widgets and Siri. It reuses
 * the guided setup's left-to-spend verdict, the approved budget status and the attention count.
 * Reading it never writes: `recordFinanceGlanceVerdict` stores a change when inputs change.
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
  /** Scores each stored prediction whose period has ended, from the bank's own balances. */
  async function scoreDue(userId: string, today: string) {
    const due = await db
      .select()
      .from(financeVerdictPredictions)
      .where(
        and(
          eq(financeVerdictPredictions.userId, userId),
          isNull(financeVerdictPredictions.scoredAt),
          lt(financeVerdictPredictions.untilDate, today),
        ),
      );
    for (const prediction of due) {
      const snapshots = prediction.accountIds.length
        ? await db
            .select({
              accountId: financeBalanceSnapshots.accountId,
              balanceCents: financeBalanceSnapshots.balanceCents,
              observedOn: financeBalanceSnapshots.observedOn,
            })
            .from(financeBalanceSnapshots)
            .where(
              and(
                eq(financeBalanceSnapshots.userId, userId),
                inArray(financeBalanceSnapshots.accountId, prediction.accountIds),
                lte(financeBalanceSnapshots.observedOn, prediction.untilDate),
              ),
            )
            .orderBy(financeBalanceSnapshots.observedAt)
        : [];
      const score = scoreFinanceVerdict({ ...prediction, snapshots });
      await db
        .update(financeVerdictPredictions)
        .set({ ...score, scoredAt: now() })
        .where(eq(financeVerdictPredictions.id, prediction.id));
    }
  }

  const service = {
    /**
     * Stores the verdict when it differs from the last one, so a flip is recorded when inputs
     * change (a sync or a resolution), not when someone looks.
     */
    async recordFinanceGlanceVerdict(userId: string) {
      const glance = await service.getFinanceGlance(userId);
      const at = now();
      await db
        .insert(financeGlanceVerdicts)
        .values({ userId, state: glance.state, previousState: null, changedAt: at })
        .onConflictDoUpdate({
          target: financeGlanceVerdicts.userId,
          set: {
            previousState: sql`${financeGlanceVerdicts.state}`,
            state: glance.state,
            changedAt: at,
          },
          setWhere: sql`${financeGlanceVerdicts.state} <> ${glance.state}`,
        });
      // Keep what this verdict predicts, once a day, so it can be scored when payday passes.
      const today = at.toISOString().slice(0, 10);
      if ((glance.state === "okay" || glance.state === "heads_up") && glance.leftToSpend) {
        const basis = await budgets.getSafeToSpendBasis(userId);
        await db
          .insert(financeVerdictPredictions)
          .values({
            userId,
            recordedOn: today,
            untilDate: glance.leftToSpend.untilDate,
            state: glance.state,
            predictedCents: glance.leftToSpend.amountCents,
            accountIds: basis.spendingAccounts.map((account) => account.id),
          })
          .onConflictDoNothing();
      }
      await scoreDue(userId, today);
      return glance.state;
    },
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
      const brokenAccountIds = new Set(
        (
          await budgets.reconcileAccounts(
            userId,
            spendingAccounts
              .filter((account) => account.provider !== "manual")
              .map((account) => account.id),
          )
        )
          .filter((result) => result.state === "broken")
          .map((result) => result.accountId),
      );
      const read = await db.transaction(async (tx) => {
        const asOf = await readFinancePlanningDate(tx, userId, at);
        // One connection serves this transaction, so reads run one after another.
        const facts = await readFinanceLeftToSpendRows(tx, userId);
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
        const verdict = projectFinanceGlanceVerdict({
          asOf,
          unreconciledAccounts: spendingAccounts
            .filter((account) => brokenAccountIds.has(account.id))
            .map((account) => account.name),
          // Not set up means onboarding is unfinished and no bank was ever connected.
          setUp: Boolean(onboarding[0]?.completedAt) || facts.synced.length > 0,
          reconnectInstitutions,
          leftToSpend: projectFinanceGlanceLeftToSpend({
            asOf,
            horizon: basis.horizon,
            spendingAccounts: spendingAccounts.map((account) => ({
              balanceCents: account.balance,
              currencyCode: account.currencyCode,
              syncCurrent: account.provider === "manual" || account.syncState === "current",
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
        const [stored] = await tx
          .select()
          .from(financeGlanceVerdicts)
          .where(eq(financeGlanceVerdicts.userId, userId));
        return {
          asOf,
          verdict,
          leftToSpend,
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
        nextBill: selectFinanceGlanceNextBill(read.leftToSpend, read.verdict, read.asOf),
        openQuestions: read.openQuestions,
        goal: read.goal,
        // When the oldest spending balance was read, not when this request ran.
        computedAt: balancesAsOf.toISOString(),
        lastVerdictChange: read.lastVerdictChange,
      });
    },
  };
  return service;
}
