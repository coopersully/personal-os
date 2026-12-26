import {
  auditEvents,
  financeBudgetBucketCategories,
  financeBudgetBuckets,
  financeBudgetPlans,
  financeBudgets,
  financeCategories,
  financeProfiles,
  financeProfileVersions,
  financeRecurringObligations,
  goals,
  users,
} from "@personal-os/database";
import {
  type CreateFinanceBudgetInput,
  type FinanceBudgetPace,
  type FinanceBudgetPacePeriod,
  type FinanceBudgetPlan,
  financeCheckInDayIndex,
  type SetFinanceBudgetPlanInput,
  toCents,
} from "@personal-os/domain";
import { and, desc, eq, inArray, lte, sql } from "drizzle-orm";
import { auditValues } from "../../audit.js";
import { requireDatabaseRecord } from "../../database.js";
import { AppError } from "../../errors.js";
import { requireActiveBudgetAuthority } from "../budget-authority.js";
import { monthlyBudgetImpact } from "../budget-impact.js";
import { readFinanceRolloverSettings } from "../budget-rollover-service.js";
import { categoryBudget as budget, categoryBudgetStatus } from "../category-budget-status.js";
import { profileMonthlyNet, reliableMonthlyCapacity } from "../planning.js";
import { financeSpendingLocalDate, projectFinanceSpending } from "../spending-contributions.js";
import { loadFinanceSpendingEvidence } from "../spending-evidence.js";
import type { FinanceCategories } from "./categories.js";
import {
  budgetPaceDates,
  dateAfter,
  daysInCalendarMonth,
  type FinanceActionWriteExecutor,
  type MutationContext,
  type Options,
} from "./support.js";

/** Budgets and their pace. */
export function createFinanceBudgets(
  options: Options,
  { categories }: { categories: FinanceCategories },
) {
  const { db, now } = options;
  const { ensureCategories } = categories;

  return {
    async getBudgetStatus(
      userId: string,
      month?: string,
      options: { includePending?: boolean } = {},
    ) {
      return db.transaction(
        async (tx) =>
          (await categoryBudgetStatus(db, tx, userId, now(), month, options)).map(
            ({ contributions: _shares, ...status }) => status,
          ),
        { isolationLevel: "repeatable read", accessMode: "read only" },
      );
    },
    async createBudget(
      input: CreateFinanceBudgetInput,
      context: MutationContext,
      executor?: FinanceActionWriteExecutor,
    ) {
      const approval = await requireActiveBudgetAuthority(input, context, executor);
      if (!executor) {
        throw new AppError(
          "forbidden",
          "Submit this budget allocation as an exact prepared action before applying it.",
        );
      }
      const write = async (tx: FinanceActionWriteExecutor) => {
        // A single category budget shares the monthly replacement/capacity
        // surface with a complete plan. Use the same transaction-scoped lock
        // so an approved plan cannot race a direct human budget edit.
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${`finance-budget-plan:${context.principal.userId}:${input.month}`}, 0))`,
        );
        if (input.bucketId)
          await tx.execute(
            sql`select pg_advisory_xact_lock(hashtextextended(${`finance-budget-buckets:${context.principal.userId}`}, 0))`,
          );
        const candidates = await tx
          .select({ id: financeCategories.id, name: financeCategories.name })
          .from(financeCategories)
          .where(
            and(
              eq(financeCategories.userId, context.principal.userId),
              sql`lower(${financeCategories.name}) = lower(${input.category})`,
            ),
          )
          .limit(2);
        const category = candidates.length === 1 ? candidates[0] : undefined;
        let categoryName = input.category;
        if (input.bucketId) {
          const [bucket] = await tx
            .select()
            .from(financeBudgetBuckets)
            .where(
              and(
                eq(financeBudgetBuckets.id, input.bucketId),
                eq(financeBudgetBuckets.userId, context.principal.userId),
              ),
            )
            .limit(1);
          if (!bucket) throw new AppError("not_found", "The budget bucket was not found.");
          if (!category) throw new AppError("not_found", "The budget category was not found.");
          categoryName = category.name;
          const [membership] = await tx
            .select({ id: financeBudgetBucketCategories.id })
            .from(financeBudgetBucketCategories)
            .where(
              and(
                eq(financeBudgetBucketCategories.bucketId, bucket.id),
                eq(financeBudgetBucketCategories.categoryId, category.id),
              ),
            )
            .limit(1);
          if (!membership)
            throw new AppError("invalid_request", "The budget category is not in that bucket.");
        }
        const [before] = input.budgetId
          ? await tx
              .select()
              .from(financeBudgets)
              .where(
                and(
                  eq(financeBudgets.id, input.budgetId),
                  eq(financeBudgets.userId, context.principal.userId),
                  eq(financeBudgets.month, input.month),
                  eq(financeBudgets.category, categoryName),
                ),
              )
              .limit(1)
          : [];
        if (
          input.budgetId &&
          (!before || before.updatedAt.toISOString() !== input.expectedBudgetUpdatedAt)
        )
          throw new AppError(
            "conflict",
            "This budget changed. Reload it before editing the limit.",
          );
        const created = requireDatabaseRecord(
          (before
            ? await tx
                .update(financeBudgets)
                .set({
                  categoryId: before.categoryId ?? category?.id ?? null,
                  limit: toCents(input.limit),
                  updatedAt: now(),
                })
                .where(eq(financeBudgets.id, before.id))
                .returning()
            : await tx
                .insert(financeBudgets)
                .values({
                  bucketId: input.bucketId,
                  category: categoryName,
                  categoryId: category?.id ?? null,
                  limit: toCents(input.limit),
                  month: input.month,
                  userId: context.principal.userId,
                })
                .returning())[0],
          "The budget could not be saved.",
        );
        await tx.insert(auditEvents).values(
          auditValues({
            action: before ? "finance.budget_updated" : "finance.budget_created",
            after: {
              ...approval,
              id: created.id,
              category: created.category,
              limitCents: created.limit,
              month: created.month,
              updatedAt: created.updatedAt.toISOString(),
            },
            before: before ? budget(before) : null,
            entityId: created.id,
            entityType: "finance_budget",
            ...context,
          }),
        );
        return created;
      };
      const row = await write(executor);
      return budget(row);
    },
    async setBudgetPlan(
      input: SetFinanceBudgetPlanInput,
      context: MutationContext,
      executor?: FinanceActionWriteExecutor,
    ): Promise<FinanceBudgetPlan> {
      const approval = await requireActiveBudgetAuthority(input, context, executor);
      if (!executor) {
        throw new AppError(
          "forbidden",
          "Submit this budget plan as an exact prepared action before applying it.",
        );
      }
      const write = async (tx: FinanceActionWriteExecutor) => {
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${`finance-budget-plan:${context.principal.userId}:${input.month}`}, 0))`,
        );
        await ensureCategories(context.principal.userId, tx);
        const categoryIds = input.allocations.map((allocation) => allocation.categoryId);
        const categoryRows = await tx
          .select()
          .from(financeCategories)
          .where(
            and(
              eq(financeCategories.userId, context.principal.userId),
              inArray(financeCategories.id, categoryIds),
            ),
          )
          .orderBy(financeCategories.id)
          .for("update");
        if (categoryRows.length !== categoryIds.length)
          throw new AppError("not_found", "A Finance budget category was not found.");
        if (input.goalIds.length > 0) {
          const goalRows = await tx
            .select({ id: goals.id })
            .from(goals)
            .where(
              and(eq(goals.userId, context.principal.userId), inArray(goals.id, input.goalIds)),
            )
            .orderBy(goals.id)
            .for("update");
          if (goalRows.length !== input.goalIds.length)
            throw new AppError("not_found", "A referenced Finance goal was not found.");
        }
        const currentBudgets = await tx
          .select()
          .from(financeBudgets)
          .where(
            and(
              eq(financeBudgets.userId, context.principal.userId),
              eq(financeBudgets.month, input.month),
            ),
          )
          .orderBy(financeBudgets.id)
          .for("update");
        const effectiveProfile = (
          await tx
            .select()
            .from(financeProfiles)
            .where(
              and(
                eq(financeProfiles.userId, context.principal.userId),
                lte(financeProfiles.effectiveDate, `${input.month}-31`),
              ),
            )
            .orderBy(desc(financeProfiles.effectiveDate))
            .limit(1)
            .for("update")
        )[0];
        const obligations = await tx
          .select({
            amount: financeRecurringObligations.expectedAmount,
            cadence: financeRecurringObligations.cadence,
          })
          .from(financeRecurringObligations)
          .where(
            and(
              eq(financeRecurringObligations.userId, context.principal.userId),
              eq(financeRecurringObligations.status, "active"),
            ),
          );
        const [canonicalIncome] = await tx
          .select()
          .from(financeProfileVersions)
          .where(eq(financeProfileVersions.userId, context.principal.userId))
          .orderBy(desc(financeProfileVersions.version))
          .limit(1)
          .for("update");
        const capacity = reliableMonthlyCapacity({
          expectedNetPay: profileMonthlyNet(canonicalIncome, effectiveProfile),
          expectedNetPayFrequency: "monthly",
          grossAnnualIncome: null,
          observedMonthlyIncome: null,
          recurring: obligations.map((item) => ({
            amount: item.amount / 100,
            cadence: item.cadence,
          })),
        });
        const { total } = monthlyBudgetImpact(
          input.month,
          input.replace,
          input.allocations,
          categoryRows,
          currentBudgets,
        );
        if (capacity !== null && total > capacity && !input.acknowledgeOverAllocation) {
          throw new AppError(
            "invalid_request",
            "Budget allocations exceed reliable monthly income. Explain the intentional over-allocation in the rationale to continue.",
          );
        }
        if (input.replace) {
          await tx
            .delete(financeBudgets)
            .where(
              and(
                eq(financeBudgets.userId, context.principal.userId),
                eq(financeBudgets.month, input.month),
              ),
            );
        }
        const [storedPlan] = await tx
          .insert(financeBudgetPlans)
          .values({
            assumptions: input.assumptions,
            goalIds: input.goalIds,
            month: input.month,
            rationale: input.rationale,
            replace: input.replace,
            scenarioFingerprint: input.scenarioFingerprint,
            userId: context.principal.userId,
          })
          .onConflictDoUpdate({
            set: {
              assumptions: input.assumptions,
              goalIds: input.goalIds,
              rationale: input.rationale,
              replace: input.replace,
              scenarioFingerprint: input.scenarioFingerprint,
              updatedAt: now(),
              version: sql`${financeBudgetPlans.version} + 1`,
            },
            target: [financeBudgetPlans.userId, financeBudgetPlans.month],
          })
          .returning();
        if (!storedPlan) throw new AppError("conflict", "The Finance budget plan was not saved.");
        const categoryById = new Map(categoryRows.map((category) => [category.id, category]));
        for (const allocation of input.allocations) {
          const category = categoryById.get(allocation.categoryId);
          if (!category)
            throw new AppError("not_found", "A Finance budget category was not found.");
          await tx
            .insert(financeBudgets)
            .values({
              category: category.name,
              categoryId: category.id,
              limit: toCents(allocation.limit),
              month: input.month,
              userId: context.principal.userId,
            })
            .onConflictDoUpdate({
              set: { categoryId: category.id, limit: toCents(allocation.limit), updatedAt: now() },
              target: [financeBudgets.userId, financeBudgets.category, financeBudgets.month],
            });
        }
        await tx.insert(auditEvents).values(
          auditValues({
            action: "finance.budget_plan_set",
            after: {
              ...approval,
              allocations: input.allocations.map(({ categoryId, limit }) => ({
                categoryId,
                limitCents: toCents(limit),
              })),
              allocationCount: input.allocations.length,
              assumptionsCount: input.assumptions.length,
              goalCount: input.goalIds.length,
              month: input.month,
              rationaleProvided: true,
              scenarioFingerprint: input.scenarioFingerprint,
              planVersion: storedPlan.version,
            },
            before: {
              allocations: currentBudgets.map(({ category, limit }) => ({
                category,
                limitCents: limit,
              })),
              allocationCount: currentBudgets.length,
              month: input.month,
              priorAllocationCount: currentBudgets.length,
            },
            entityId: context.principal.userId,
            entityType: "finance_budget_plan",
            principal: context.principal,
            requestId: context.requestId,
          }),
        );
      };
      await write(executor);
      return input;
    },
    async getBudgetPace(
      userId: string,
      period: FinanceBudgetPacePeriod,
    ): Promise<FinanceBudgetPace> {
      return db.transaction(
        async (tx) => {
          const asOf = now().toISOString();
          const [owner] = await tx
            .select({ timezone: users.planningTimezone })
            .from(users)
            .where(eq(users.id, userId));
          if (!owner) throw new AppError("not_found", "The user was not found.");
          const today = financeSpendingLocalDate(asOf, owner.timezone);
          const { checkInDay } = await readFinanceRolloverSettings(tx, userId);
          const dates = budgetPaceDates(period, today, financeCheckInDayIndex(checkInDay));
          const months = new Set(dates.map((date) => date.slice(0, 7)));
          const startDate = `${[...months].toSorted()[0] ?? today.slice(0, 7)}-01`;
          const budgets = await tx
            .select()
            .from(financeBudgets)
            .where(eq(financeBudgets.userId, userId));
          const scope = {
            from: startDate,
            through: today,
            timezone: owner.timezone,
            accountIds: null,
            categoryIds: null,
            basis: "personal_cost" as const,
            includePending: false,
            subtractRefunds: true,
          };
          const evidence = await loadFinanceSpendingEvidence(tx, userId, asOf, scope);
          const projection = projectFinanceSpending(evidence, scope);
          const categories = await tx
            .select({ id: financeCategories.id, name: financeCategories.name })
            .from(financeCategories)
            .where(eq(financeCategories.userId, userId));
          const budgetByMonth = new Map<string, number>();
          const limitedByMonth = new Map<string, Set<string>>();
          for (const item of budgets) {
            if (!months.has(item.month)) continue;
            budgetByMonth.set(item.month, (budgetByMonth.get(item.month) ?? 0) + item.limit);
            // Matched the way category budgets are: a legacy limit may carry only a label.
            const named = categories.filter((category) => category.name === item.category);
            const id = item.categoryId ?? (named.length === 1 ? named[0]?.id : undefined);
            const label = categories.find((category) => category.id === item.categoryId)?.name;
            const limited = limitedByMonth.get(item.month) ?? new Set<string>();
            if (id) limited.add(id);
            limited.add(`label:${label ?? item.category}`);
            limitedByMonth.set(item.month, limited);
          }
          const unlinked = new Map(evidence.transactions.map((row) => [row.id, row.category]));
          const spendingByDate = new Map<string, number>();
          for (const item of projection.contributions) {
            // Rent with no limit says nothing about whether the limits are on pace.
            const limited = limitedByMonth.get(item.date.slice(0, 7));
            if (
              limited &&
              !(item.categoryId
                ? limited.has(item.categoryId)
                : !item.allocationId && limited.has(`label:${unlinked.get(item.transactionId)}`))
            )
              continue;
            spendingByDate.set(item.date, (spendingByDate.get(item.date) ?? 0) + item.netCents);
          }
          const visibleDates = new Set(dates);
          const cumulativeSpendingByMonth = new Map<string, number>();
          const cellsByDate = new Map<string, FinanceBudgetPace["cells"][number]>();
          for (let date = startDate; date <= today; date = dateAfter(date, 1)) {
            const month = date.slice(0, 7);
            const budget = budgetByMonth.get(month) ?? 0;
            const spent =
              (cumulativeSpendingByMonth.get(month) ?? 0) + (spendingByDate.get(date) ?? 0);
            cumulativeSpendingByMonth.set(month, spent);
            if (!visibleDates.has(date)) continue;
            const dayOfMonth = Number(date.slice(-2));
            const planned = Math.round((budget * dayOfMonth) / daysInCalendarMonth(month));
            const variance = spent - planned;
            const tolerance = Math.max(100, Math.round(planned * 0.05));
            cellsByDate.set(date, {
              date,
              planned: planned / 100,
              spent: Math.max(0, spent) / 100,
              status:
                budget === 0 || !spendingByDate.has(date)
                  ? ("blank" as const)
                  : variance > tolerance
                    ? ("behind" as const)
                    : variance < -tolerance
                      ? ("ahead" as const)
                      : ("neutral" as const),
            });
          }
          return {
            asOf: today,
            cells: dates.map(
              (date) =>
                cellsByDate.get(date) ?? {
                  date,
                  planned: 0,
                  spent: 0,
                  status: "blank" as const,
                },
            ),
            period,
            coverage: projection.coverage,
            qualifications: projection.qualifications,
          };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
      );
    },
  };
}

export type FinanceBudgets = ReturnType<typeof createFinanceBudgets>;
