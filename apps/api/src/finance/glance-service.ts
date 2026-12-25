import {
  type Database,
  financeCategories,
  financeGlanceVerdicts,
  financeGoals,
  financeOnboardingStates,
  financePlanningEvidence,
  financeProviderItems,
  financesWorkspaceSettings,
  users,
  workspaceDecisionDeferrals,
} from "@personal-os/database";
import {
  type FinanceGlance,
  type FinanceGlanceBudgetLine,
  type FinanceGlanceNeedsYou,
  financeGlanceNeedsYouSchema,
  financeGlanceSchema,
  localDateAt,
  localDateToIso,
  projectFinanceGlanceVerdict,
  selectFinanceGlanceCategories,
  selectFinanceGlanceGoal,
  selectFinanceGlanceNextBill,
  selectFinanceGlanceQuestion,
} from "@personal-os/domain";
import { and, eq, sql } from "drizzle-orm";
import type { createFinanceService } from "../finance-service.js";
import { transactionWithRetry } from "../transaction-retry.js";
import { readFinanceAttentionSnapshot } from "./attention-read.js";
import { readBudgetPlanContext } from "./budget-plan-projection.js";

type BudgetStatusReader = Pick<
  ReturnType<typeof createFinanceService>,
  "getBudgetStatus" | "getFinanceInbox" | "getSafeToSpendBasis"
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
    /** The next question a widget can settle with yes or no. Reading it changes nothing. */
    async getFinanceNeedsYou(userId: string): Promise<FinanceGlanceNeedsYou> {
      const at = now();
      return db.transaction(
        async (tx) => {
          const attention = await readFinanceAttentionSnapshot(db, userId, at, tx);
          const inbox = await budgets.getFinanceInbox(userId, tx);
          const categories = await tx
            .select({ id: financeCategories.id, name: financeCategories.name })
            .from(financeCategories)
            .where(eq(financeCategories.userId, userId));
          const [owner] = await tx
            .select({ timeZone: users.planningTimezone })
            .from(users)
            .where(eq(users.id, userId));
          // "Not now" puts one revision off for the person's own day, as it does in the app.
          const deferred = owner
            ? await tx
                .select({
                  id: workspaceDecisionDeferrals.id,
                  revision: workspaceDecisionDeferrals.revision,
                })
                .from(workspaceDecisionDeferrals)
                .where(
                  and(
                    eq(workspaceDecisionDeferrals.userId, userId),
                    eq(workspaceDecisionDeferrals.workspace, "finances"),
                    eq(
                      workspaceDecisionDeferrals.planningDate,
                      localDateToIso(localDateAt(at, owner.timeZone)),
                    ),
                  ),
                )
            : [];
          return financeGlanceNeedsYouSchema.parse({
            question: selectFinanceGlanceQuestion(
              inbox.data,
              new Map(categories.map((row) => [row.id, row.name])),
              new Map(deferred.map((row) => [row.id, row.revision])),
            ),
            openQuestions: attention.activeDecisionCount,
          });
        },
        { isolationLevel: "repeatable read" },
      );
    },
    async getFinanceGlance(userId: string): Promise<FinanceGlance> {
      const at = now();
      // Today and widgets can notice a new verdict at the same time. If another
      // read records it first, retry the whole snapshot with that change visible.
      const read = await transactionWithRetry(
        db,
        async (tx) => {
          const basis = await budgets.getSafeToSpendBasis(userId, tx, at);
          const { today: asOf, facts, spendingAccounts } = basis;
          const balanceTimes = spendingAccounts.map((row) =>
            row.provider === "manual" ? row.updatedAt : (row.lastSyncedAt ?? row.updatedAt),
          );
          const balancesAsOf = balanceTimes.length
            ? new Date(Math.min(...balanceTimes.map((time) => time.getTime())))
            : at;
          const [owner] = await tx
            .select({ timeZone: users.planningTimezone })
            .from(users)
            .where(eq(users.id, userId));
          const onboarding = await tx
            .select({ completedAt: financeOnboardingStates.completedAt })
            .from(financeOnboardingStates)
            .where(eq(financeOnboardingStates.userId, userId));
          const items = await tx
            .select()
            .from(financeProviderItems)
            .where(eq(financeProviderItems.userId, userId));
          const goals = await tx.select().from(financeGoals).where(eq(financeGoals.userId, userId));
          const statements = await tx
            .selectDistinct({ goalId: financePlanningEvidence.goalId })
            .from(financePlanningEvidence)
            .where(eq(financePlanningEvidence.userId, userId));
          const confirmedGoals = new Set(statements.map((row) => row.goalId));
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
          const leftToSpend = basis.left;
          const accountCurrencies = new Map(
            basis.accounts.map((account) => [account.id, account.currencyCode]),
          );
          const billCurrencies = new Map(
            facts.obligations.map((bill) => [
              bill.id,
              bill.accountId && accountCurrencies.get(bill.accountId) === bill.currencyCode
                ? bill.currencyCode
                : null,
            ]),
          );
          const verdict = projectFinanceGlanceVerdict({
            asOf,
            // Not set up means onboarding is unfinished and no bank was ever connected.
            setUp: Boolean(onboarding[0]?.completedAt) || facts.synced.length > 0,
            reconnectInstitutions,
            leftToSpend,
            unreconciledAccounts: basis.unreconciledAccounts,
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
            balancesAsOf,
            timeZone: owner?.timeZone,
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
                // A new goal is stored at zero. That is an amount only once someone confirms it.
                currentAmountCents:
                  row.currentAmount || confirmedGoals.has(row.id) ? row.currentAmount : null,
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
        },
        "repeatable read",
      );

      // Spent this month counts pending charges and subtracts refunds; no approved budget, no lines.
      const lines: FinanceGlanceBudgetLine[] = [];
      if (read.planContext.state === "approved") {
        const byId = new Map(read.categories.map((row) => [row.id, row]));
        for (const status of await budgets.getBudgetStatus(userId, read.planContext.month, {
          includePending: true,
        })) {
          const legacy = status.budget.categoryId
            ? []
            : read.categories.filter((row) => row.name === status.budget.category);
          const category = status.budget.categoryId
            ? byId.get(status.budget.categoryId)
            : legacy.length === 1
              ? legacy[0]
              : undefined;
          if (!category) continue;
          lines.push({
            categoryId: category.id,
            name: category.name,
            group: category.group,
            slug: category.slug,
            budgetCents: toCents(status.budget.limit) + toCents(status.carry?.confirmed ?? 0),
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
        computedAt: read.balancesAsOf.toISOString(),
        timeZone: read.timeZone,
        lastVerdictChange: read.lastVerdictChange,
      });
    },
  };
}
