import {
  auditEvents,
  type Database,
  financeAccounts,
  financeBudgetAllocations,
  financeBudgetPlans,
  financeBudgetVersions,
  financeCategories,
  financeGoals,
  financeMutationRecords,
  financeProfileVersions,
  financeRecurringObligations,
} from "@personal-os/database";
import type {
  ApproveFinanceBudgetInput,
  CreateFinanceBudgetVersionInput,
  FinanceBudgetAllocation,
  FinanceBudgetReadResult,
  FinanceBudgetResource,
  FinanceBudgetVersion,
  FinanceChange,
  FinanceGoal,
  FinanceProvenance,
  FinanceSetupBudgetIntent,
  FinanceSetupBudgetRecovery,
  FinanceToolResult,
  ManageFinanceGoalInput,
  ReviseFinanceBudgetInput,
  UpdateFinancialProfileInput,
} from "@personal-os/domain";
import {
  financeBudgetLineIdentity,
  financeBudgetRolloverResponseSchema,
  financePlanningEvidenceApplicability,
  financeSetupBudgetStart,
  getFinanceBudgetApprovalReadiness,
  idSchema,
  selectedBudgetPayday,
  setupBudgetResources,
  setupGoalProgress,
  setupGoalReview,
} from "@personal-os/domain";
import { and, desc, eq, inArray } from "drizzle-orm";
import { auditValues } from "../audit.js";
import { AppError } from "../errors.js";
import { stableFinanceActionInput } from "./action-identity.js";
import { decimalToCents } from "./amounts.js";
import { applyApprovedCategoryLimits } from "./approved-category-limits.js";
import { createFinanceBudgetBaselineQualificationService } from "./baseline-qualification-service.js";
import { requireBudgetApproval } from "./budget-authority.js";
import { readBudgetPlanContext } from "./budget-plan-projection.js";
import { readFinanceBudgetRollover, shiftFinanceMonth } from "./budget-rollover-service.js";
import { budgetRoomCommunication } from "./budget-room.js";
import { readFinanceBudgetRoom } from "./budget-room-service.js";
import {
  executeFinanceIdempotently,
  type FinanceMutationContext,
  requireFinanceExecution,
  requireFinanceMutation,
} from "./context.js";
import {
  createFinancePlanningEvidenceService,
  requirePlanningConfirmation,
} from "./planning-evidence-service.js";
import { withFinanceBudgetPresentation } from "./presentation-service.js";
import { lockFinanceProfileVersion } from "./profile-version-lock.js";
import { appendFinanceProfile, profileValue } from "./profile-writer.js";
import {
  createFinanceSetupDraftService,
  lockSetupSources,
  readFinancePlanningDate,
} from "./setup-draft-service.js";

type FinanceTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Options = { db: Database; now: () => Date; executor?: FinanceTransaction };
type FinanceExecutor = Pick<Database, "insert" | "query" | "select" | "update" | "execute">;

function fromCents(amount: number): number {
  return Math.round(amount) / 100;
}

function formatMoney(amount: number): string {
  return new Intl.NumberFormat("en-US", { currency: "USD", style: "currency" }).format(amount);
}

function result<T>(input: {
  changes?: FinanceChange[];
  data: T;
  disclosures?: string[];
  headline: string;
}): FinanceToolResult<T> {
  return {
    changes: input.changes ?? [],
    communication: {
      headline: input.headline,
      optionalDetails: [],
      requiredDisclosures: (input.disclosures ?? []).map((message) => ({
        importance: "important" as const,
        message,
      })),
    },
    data: input.data,
    outcome: "completed",
    remainingWork: { categories: [], count: 0 },
    schemaVersion: 1,
  };
}

function goalValue(row: typeof financeGoals.$inferSelect): FinanceGoal {
  return {
    createdAt: row.createdAt.toISOString(),
    currentAmount: fromCents(row.currentAmount),
    deadline: row.deadline,
    id: row.id,
    name: row.name,
    priority: row.priority,
    status: row.status,
    targetAmount: fromCents(row.targetAmount),
    updatedAt: row.updatedAt.toISOString(),
    version: row.version,
  };
}

export function createProfileBudgetService({ db, now, executor: transaction }: Options) {
  const planningEvidence = createFinancePlanningEvidenceService({ db, now });
  async function latestProfile(userId: string, reader: Pick<Database, "query"> = db) {
    return reader.query.financeProfileVersions.findFirst({
      orderBy: [desc(financeProfileVersions.version)],
      where: eq(financeProfileVersions.userId, userId),
    });
  }

  /** Notes, employment and insurance change the profile version but not what a budget is built from. */
  async function budgetFactsUnchanged(
    tx: Pick<Database, "query">,
    userId: string,
    budgetProfileId: string | null,
    current: typeof financeProfileVersions.$inferSelect | undefined,
  ) {
    if (!budgetProfileId || !current || budgetProfileId === current.id) return false;
    const used = await tx.query.financeProfileVersions.findFirst({
      where: and(
        eq(financeProfileVersions.userId, userId),
        eq(financeProfileVersions.id, budgetProfileId),
      ),
    });
    const facts = (row: typeof current) =>
      JSON.stringify([
        row.jurisdiction,
        row.householdSize,
        row.dependents,
        row.expectedMonthlyTakeHome,
        row.incomeStability,
        row.liquidReserves,
        row.debts,
        row.planning,
        row.preferences.bufferTarget ?? null,
        row.preferences.debtPriority ?? null,
        row.preferences.emergencyReserveMonths ?? null,
      ]);
    return !!used && facts(used) === facts(current);
  }

  async function ownedGoal(executor: FinanceExecutor, userId: string, goalId: string) {
    const row = await executor.query.financeGoals.findFirst({
      where: and(eq(financeGoals.userId, userId), eq(financeGoals.id, goalId)),
    });
    if (!row) throw new AppError("not_found", "That financial goal was not found.");
    return row;
  }

  async function validateAllocations(
    executor: FinanceExecutor,
    userId: string,
    allocations: FinanceBudgetAllocation[],
  ) {
    const bills = allocations.flatMap((row) =>
      row.kind === "spending" && row.obligationId ? [row.obligationId] : [],
    );
    if (bills.length) {
      const rows = await executor
        .select({ id: financeRecurringObligations.id })
        .from(financeRecurringObligations)
        .where(
          and(
            eq(financeRecurringObligations.userId, userId),
            inArray(financeRecurringObligations.id, bills),
            inArray(financeRecurringObligations.cadence, ["quarterly", "yearly"]),
            eq(financeRecurringObligations.status, "active"),
          ),
        );
      if (
        rows.length !== bills.length ||
        allocations.some((row) => row.kind === "spending" && row.obligationId && !row.setAside)
      )
        throw new AppError(
          "invalid_request",
          "Choose a distinct active yearly or quarterly bill for each linked set-aside.",
        );
    }
    const categoryIds = allocations.flatMap((allocation) =>
      allocation.kind === "spending" && allocation.categoryId ? [allocation.categoryId] : [],
    );
    if (
      allocations.some(
        (allocation) =>
          allocation.kind === "spending" && !allocation.categoryId && !allocation.obligationId,
      )
    ) {
      throw new AppError("invalid_request", "Every new spending allocation needs a category.");
    }
    if (categoryIds.length > 0) {
      const rows = await executor
        .select({ id: financeCategories.id })
        .from(financeCategories)
        .where(
          and(eq(financeCategories.userId, userId), inArray(financeCategories.id, categoryIds)),
        );
      if (new Set(rows.map((row) => row.id)).size !== new Set(categoryIds).size) {
        throw new AppError("invalid_request", "A budget category does not belong to this user.");
      }
    }
    const accountIds = allocations.flatMap((allocation) =>
      allocation.kind === "debt" ? [allocation.accountId] : [],
    );
    if (accountIds.length > 0) {
      const rows = await executor
        .select({ id: financeAccounts.id })
        .from(financeAccounts)
        .where(and(eq(financeAccounts.userId, userId), inArray(financeAccounts.id, accountIds)));
      if (new Set(rows.map((row) => row.id)).size !== new Set(accountIds).size) {
        throw new AppError("invalid_request", "A budget account does not belong to this user.");
      }
    }
    const goalIds = allocations.flatMap((allocation) => {
      if (allocation.kind === "goal") return [allocation.goalId];
      if (allocation.kind === "savings" && allocation.goalId) return [allocation.goalId];
      return [];
    });
    if (goalIds.length > 0) {
      const rows = await executor
        .select({ id: financeGoals.id })
        .from(financeGoals)
        .where(and(eq(financeGoals.userId, userId), inArray(financeGoals.id, goalIds)));
      if (new Set(rows.map((row) => row.id)).size !== new Set(goalIds).size) {
        throw new AppError("invalid_request", "A budget goal does not belong to this user.");
      }
    }
  }

  async function budgetValue(
    row: typeof financeBudgetVersions.$inferSelect,
    executor: Pick<Database, "select"> = db,
  ) {
    const allocationRows = await executor
      .select()
      .from(financeBudgetAllocations)
      .where(eq(financeBudgetAllocations.budgetVersionId, row.id));
    const allocations = allocationRows.map((allocation): FinanceBudgetAllocation => {
      const base = {
        amount: fromCents(allocation.amount),
        ...(allocation.description ? { description: allocation.description } : {}),
        ...(allocation.lineGroup ? { group: allocation.lineGroup } : {}),
        key: allocation.allocationKey,
      };
      if (allocation.kind === "spending") {
        return {
          ...base,
          ...(allocation.categoryId ? { categoryId: allocation.categoryId } : {}),
          kind: "spending",
          ...(allocation.legacyCategory ? { legacyCategory: allocation.legacyCategory } : {}),
          ...(allocation.setAside ? { setAside: true } : {}),
          ...(allocation.obligationId ? { obligationId: allocation.obligationId } : {}),
        };
      }
      if (allocation.kind === "debt") {
        if (!allocation.accountId)
          throw new AppError("internal_error", "A debt allocation lost its account.");
        return { ...base, accountId: allocation.accountId, kind: "debt" };
      }
      if (allocation.kind === "goal") {
        if (!allocation.goalId)
          throw new AppError("internal_error", "A goal allocation lost its goal.");
        return { ...base, goalId: allocation.goalId, kind: "goal" };
      }
      if (allocation.kind === "savings") {
        return {
          ...base,
          ...(allocation.goalId ? { goalId: allocation.goalId } : {}),
          kind: "savings",
        };
      }
      return { ...base, kind: "buffer" };
    });
    return {
      allocatedTotal: fromCents(row.allocatedTotal),
      allocations,
      approvedAt: row.approvedAt?.toISOString() ?? null,
      assumptions: row.assumptions,
      balanceDelta: fromCents(row.balanceDelta),
      createdAt: row.createdAt.toISOString(),
      createdByActorType: row.createdByActorType ?? null,
      effectiveFrom: row.effectiveFrom,
      expectedResources: fromCents(row.expectedResources),
      id: row.id,
      profileVersionId: row.profileVersionId,
      planId: row.planId,
      rationale: row.rationale,
      resources: (row.resources as FinanceBudgetResource[]).map((resource) => ({
        ...resource,
        amount: fromCents(resource.amount),
      })),
      status: row.status,
      version: row.version,
    } satisfies FinanceBudgetVersion;
  }

  async function readGoals(
    tx: FinanceTransaction,
    userId: string,
    today: string,
  ): Promise<FinanceGoal[]> {
    const rows = await tx
      .select()
      .from(financeGoals)
      .where(eq(financeGoals.userId, userId))
      .orderBy(desc(financeGoals.updatedAt));
    const latest = await planningEvidence.listLatestEvidence(
      userId,
      { goalIds: rows.map((row) => row.id), obligationIds: [] },
      tx,
    );
    const statements = new Map(
      latest.flatMap((entry) => (entry.kind === "goal" ? [[entry.goalId, entry] as const] : [])),
    );
    return rows.map((row) => {
      const evidence = statements.get(row.id) ?? null;
      const state = financePlanningEvidenceApplicability({
        ownerUserId: userId,
        today,
        evidence,
        source: {
          kind: "goal",
          ownerUserId: row.userId,
          id: row.id,
          version: row.version,
          status: row.status,
          progressAmountCents: row.currentAmount,
          currencyCode: null,
        },
      });
      return {
        ...goalValue(row),
        planningEvidence: evidence,
        progress:
          state.state === "unknown"
            ? state
            : evidence
              ? {
                  state: "applicable",
                  version: evidence.goalVersion,
                  evidenceId: evidence.evidenceId,
                  asOf: evidence.asOf,
                  amountCents: evidence.progressAmountCents,
                  currencyCode: evidence.currencyCode,
                }
              : { state: "unknown", reason: "missing_evidence" },
      };
    });
  }

  async function checkSetupBudget(
    tx: FinanceTransaction,
    userId: string,
    resources: FinanceBudgetResource[],
    month: string,
    allocations: FinanceBudgetAllocation[],
  ) {
    if (!resources.some((row) => row.setupRevision || row.setupGoals)) return;
    await lockSetupSources(tx, userId);
    const draft = await createFinanceSetupDraftService({ db, now }).readReviewedDraft(tx, userId);
    const start = financeSetupBudgetStart(draft.asOf);
    const expected = setupBudgetResources(draft, selectedBudgetPayday(resources));
    if (
      (month !== start.thisMonth && month !== start.nextMonth) ||
      !expected ||
      resources.length !== expected.length ||
      expected.some((row, index) => {
        const actual = resources[index];
        return (
          !actual ||
          row.sourceId !== actual.sourceId ||
          row.kind !== actual.kind ||
          row.setupRevision !== actual.setupRevision ||
          row.payday !== actual.payday ||
          row.amount !== actual.amount ||
          row.key !== actual.key ||
          row.description !== actual.description
        );
      })
    )
      throw new AppError(
        "conflict",
        "The pay or account evidence changed. Review setup before approving this plan.",
      );

    // Setup stores its reviewed basis with the first income component only.
    // No amount may be inferred from an unavailable read or stale progress.
    const presented = resources[0]?.setupGoals;
    const allocationsByGoal = allocations.flatMap((line) =>
      (line.kind === "goal" || line.kind === "savings") && line.goalId ? [line.goalId] : [],
    );
    if (resources.slice(1).some((row) => row.setupGoals))
      throw new AppError("invalid_request", "Review goals once per setup budget.");
    if (presented?.mode === "without_goals") {
      if (allocationsByGoal.length)
        throw new AppError("conflict", "Remove goal allocations before continuing without goals.");
      return;
    }
    const goals = await readGoals(tx, userId, draft.asOf);
    const current = setupGoalReview(goals, draft.asOf);
    // Older setup proposals can be approved only when there was no goal to fund.
    if (!presented && !goals.some((goal) => goal.status === "active") && !allocationsByGoal.length)
      return;
    const eligible = new Set(
      goals
        .filter((goal) => {
          const progress = setupGoalProgress(goal, draft.asOf);
          return (
            goal.status === "active" &&
            goal.deadline &&
            progress.state === "applicable" &&
            progress.amountCents < decimalToCents(goal.targetAmount)
          );
        })
        .map((goal) => goal.id),
    );
    if (
      !presented ||
      stableFinanceActionInput(current) !== stableFinanceActionInput(presented) ||
      allocationsByGoal.some((id) => !eligible.has(id))
    )
      throw new AppError(
        "conflict",
        "Goal progress changed or is unconfirmed. Review the current plan before approving.",
      );
  }

  async function insertBudgetVersion(
    executor: FinanceTransaction,
    input: CreateFinanceBudgetVersionInput,
    context: FinanceMutationContext,
    existingPlan?: { id: string; latestVersion: number },
  ) {
    await lockFinanceProfileVersion(executor, context.userId);
    const currentProfile = await executor.query.financeProfileVersions.findFirst({
      orderBy: [desc(financeProfileVersions.version)],
      where: eq(financeProfileVersions.userId, context.userId),
    });
    await checkSetupBudget(
      executor,
      context.userId,
      input.resources,
      input.effectiveFrom,
      input.allocations,
    );
    await validateAllocations(executor, context.userId, input.allocations);
    if (
      [...input.resources, ...input.allocations].some(
        (item) =>
          !Number.isFinite(item.amount) ||
          item.amount < 0 ||
          Math.abs(item.amount * 100 - Math.round(item.amount * 100)) > 0.000001,
      )
    )
      throw new AppError("invalid_request", "Plan amounts must be non-negative exact cents.");
    const resourceTotal = input.resources.reduce(
      (sum, item) => sum + decimalToCents(item.amount),
      0,
    );
    const allocatedTotal = input.allocations.reduce(
      (sum, item) => sum + decimalToCents(item.amount),
      0,
    );
    if (resourceTotal > 2_147_483_647 || allocatedTotal > 2_147_483_647)
      throw new AppError("invalid_request", "The monthly plan exceeds the supported amount range.");
    if (
      input.status !== "incomplete" &&
      (resourceTotal !== allocatedTotal ||
        input.resources.length === 0 ||
        input.allocations.length === 0)
    ) {
      throw new AppError(
        "invalid_request",
        "A complete budget must assign every expected resource or show an explicit funding source.",
      );
    }
    const row = await (async () => {
      let planId = existingPlan?.id;
      if (!planId) {
        const [plan] = await executor
          .insert(financeBudgetPlans)
          .values({ name: input.name, userId: context.userId })
          .returning();
        if (!plan) throw new AppError("internal_error", "The budget plan was not created.");
        planId = plan.id;
      }
      const [version] = await executor
        .insert(financeBudgetVersions)
        .values({
          allocatedTotal,
          assumptions: input.assumptions,
          balanceDelta: resourceTotal - allocatedTotal,
          createdByActorId: context.actorId,
          createdByActorType: context.actorType,
          effectiveFrom: input.effectiveFrom,
          expectedResources: resourceTotal,
          planId,
          rationale: input.rationale,
          resources: input.resources.map((resource) => ({
            ...resource,
            amount: decimalToCents(resource.amount),
          })),
          status: input.status ?? "proposed",
          profileVersionId: currentProfile?.id ?? null,
          userId: context.userId,
          version: (existingPlan?.latestVersion ?? 0) + 1,
        })
        .returning();
      if (!version) throw new AppError("internal_error", "The budget version was not created.");
      if (input.allocations.length)
        await executor.insert(financeBudgetAllocations).values(
          input.allocations.map((allocation) => ({
            accountId: allocation.kind === "debt" ? allocation.accountId : null,
            allocationKey: allocation.key,
            lineIdentity: financeBudgetLineIdentity(allocation),
            obligationId: allocation.kind === "spending" ? (allocation.obligationId ?? null) : null,
            amount: decimalToCents(allocation.amount),
            budgetVersionId: version.id,
            categoryId: allocation.kind === "spending" ? (allocation.categoryId ?? null) : null,
            description: allocation.description ?? null,
            lineGroup: allocation.group ?? null,
            goalId:
              allocation.kind === "goal" || allocation.kind === "savings"
                ? (allocation.goalId ?? null)
                : null,
            kind: allocation.kind,
            legacyCategory:
              allocation.kind === "spending" ? (allocation.legacyCategory ?? null) : null,
            setAside: allocation.kind === "spending" && allocation.setAside === true,
            userId: context.userId,
          })),
        );
      await executor.insert(auditEvents).values(
        auditValues({
          action: existingPlan ? "finance.budget.revised" : "finance.budget.created",
          after: { planId, version: version.version },
          before: existingPlan ? { version: existingPlan.latestVersion } : null,
          entityId: version.id,
          entityType: "finance_budget_version",
          principal: context,
          requestId: context.requestId,
        }),
      );
      return version;
    })();
    return budgetValue(row, executor);
  }

  function budgetDisclosures(budget: FinanceBudgetVersion): string[] {
    return [
      `Expected resources: ${formatMoney(budget.expectedResources)}. Total allocated: ${formatMoney(budget.allocatedTotal)}. Balance: ${formatMoney(budget.balanceDelta)}.`,
      ...(budget.assumptions.length > 0
        ? [
            `Material assumptions: ${budget.assumptions.join("; ").slice(0, 1800)}${budget.assumptions.join("; ").length > 1800 ? "… Read the full assumptions on the plan." : ""}`,
          ]
        : []),
    ];
  }

  return {
    async getFinancialProfile(userId: string) {
      const row = await latestProfile(userId);
      return result({
        data: row ? profileValue(row) : null,
        headline: row ? "Your financial profile is current." : "No financial profile exists yet.",
      });
    },

    async updateFinancialProfile(
      input: UpdateFinancialProfileInput,
      context: FinanceMutationContext,
      source?: Pick<FinanceProvenance, "sourceId" | "evidence">,
    ) {
      return executeFinanceIdempotently(
        db,
        context,
        {
          idempotencyKey: input.idempotencyKey,
          operation: "update_financial_profile",
          lockIdentities: [`finance-profile:${context.userId}`],
          payload: source ? { ...input, source } : input,
        },
        async (tx) => {
          const data = await appendFinanceProfile(tx, input, context, now(), source);
          return result({
            changes: [
              {
                affectedEntityId: data.id,
                description: `Saved profile version ${data.version}.`,
                reversible: true,
                type: "profile_updated",
              },
            ],
            data,
            headline: "I saved that answer to your financial profile.",
          });
        },
        transaction,
      );
    },

    async recoverFinanceSetupBudget(
      intent: FinanceSetupBudgetIntent,
      context: FinanceMutationContext,
    ): Promise<FinanceSetupBudgetRecovery> {
      if (context.actorType !== "user" || context.actorId !== context.userId)
        throw new AppError("forbidden", "Only the account owner can resume budget setup.");
      const { userId } = context;
      return db.transaction(async (tx): Promise<FinanceSetupBudgetRecovery> => {
        // Wait for an in-flight creation/approval before looking for its receipt.
        // Read the live version, never the status cached in a mutation response.
        await lockFinanceProfileVersion(tx, userId);
        const receipt = (key: string) =>
          tx.query.financeMutationRecords.findFirst({
            where: and(
              eq(financeMutationRecords.userId, userId),
              eq(financeMutationRecords.actorType, "user"),
              eq(financeMutationRecords.actorId, context.actorId),
              eq(financeMutationRecords.idempotencyKey, key),
            ),
          });
        let versionId: string;
        if ("create" in intent) {
          const creation = await receipt(intent.create);
          if (creation?.operation !== "create_finance_budget" || creation.status === "failed")
            return { state: "missing" };
          const saved = creation.response as { data?: { id?: unknown } } | null;
          const id = idSchema.safeParse(saved?.data?.id);
          if (creation.status !== "completed" || !id.success)
            throw new AppError("conflict", "Check this budget again before continuing setup.");
          versionId = id.data;
        } else versionId = intent.agentVersionId;
        const row = await tx.query.financeBudgetVersions.findFirst({
          where: and(
            eq(financeBudgetVersions.id, versionId),
            eq(financeBudgetVersions.userId, userId),
          ),
        });
        if (
          !row ||
          ("agentVersionId" in intent
            ? row.createdByActorType !== "agent"
            : row.createdByActorType !== "user")
        )
          return { state: "missing" };
        if (row.status === "active") return { state: "active", month: row.effectiveFrom };
        const changed = { state: "changed" as const, versionId };
        if (row.status !== "proposed" || (await receipt(intent.approve))) return changed;
        const latest = await tx.query.financeBudgetVersions.findFirst({
          where: and(
            eq(financeBudgetVersions.userId, userId),
            eq(financeBudgetVersions.planId, row.planId),
          ),
          orderBy: [desc(financeBudgetVersions.version)],
        });
        const profile = await latestProfile(userId, tx);
        const budget = await budgetValue(row, tx);
        if (
          !getFinanceBudgetApprovalReadiness({
            budget,
            currentProfileVersionId: profile?.id ?? null,
            latestBudgetVersionId: latest?.id ?? null,
            budgetFactsUnchanged: await budgetFactsUnchanged(
              tx,
              userId,
              row.profileVersionId,
              profile,
            ),
          }).ready
        )
          return changed;
        try {
          await checkSetupBudget(
            tx,
            userId,
            budget.resources,
            budget.effectiveFrom,
            budget.allocations,
          );
        } catch (error) {
          if (error instanceof AppError && error.code === "conflict") return changed;
          throw error;
        }
        return { state: "proposal", budget };
      });
    },

    async getFinanceBudget(userId: string, planId?: string): Promise<FinanceBudgetReadResult> {
      return db.transaction(
        async (tx) => {
          const row = await tx.query.financeBudgetVersions.findFirst({
            orderBy: planId
              ? [desc(financeBudgetVersions.version)]
              : [desc(financeBudgetVersions.createdAt), desc(financeBudgetVersions.version)],
            where: planId
              ? and(
                  eq(financeBudgetVersions.userId, userId),
                  eq(financeBudgetVersions.planId, planId),
                )
              : eq(financeBudgetVersions.userId, userId),
          });
          const data = row ? await budgetValue(row, tx) : null;
          const profile = await latestProfile(userId, tx);
          return {
            ...withFinanceBudgetPresentation(
              result({
                data,
                disclosures: data ? budgetDisclosures(data) : [],
                headline: data
                  ? `Budget version ${data.version} is ${data.status}.`
                  : "No budget exists yet.",
              }),
            ),
            planContext: await readBudgetPlanContext(tx, userId, now()),
            approvalReadiness: getFinanceBudgetApprovalReadiness({
              budget: data,
              currentProfileVersionId: profile?.id ?? null,
              latestBudgetVersionId: row?.id ?? null,
              budgetFactsUnchanged: await budgetFactsUnchanged(
                tx,
                userId,
                row?.profileVersionId ?? null,
                profile,
              ),
            }),
          };
        },
        { accessMode: "read only", isolationLevel: "repeatable read" },
      );
    },

    async createFinanceBudget(
      input: CreateFinanceBudgetVersionInput,
      context: FinanceMutationContext,
    ) {
      return executeFinanceIdempotently(
        db,
        context,
        {
          idempotencyKey: input.idempotencyKey,
          operation: "create_finance_budget",
          lockIdentities: [`finance-profile:${context.userId}`],
          payload: input,
        },
        async (tx) => {
          const data = await insertBudgetVersion(tx, input, context);
          return withFinanceBudgetPresentation(
            result({
              changes: [
                {
                  affectedEntityId: data.id,
                  description: `Created proposed budget version ${data.version}.`,
                  reversible: true,
                  type: "budget_proposed",
                },
              ],
              data,
              disclosures: budgetDisclosures(data),
              headline:
                data.status === "incomplete"
                  ? "I saved an incomplete first plan with unknowns and unfunded needs."
                  : "I created a balanced budget proposal.",
            }),
          );
        },
        transaction,
      );
    },

    async reviseFinanceBudget(input: ReviseFinanceBudgetInput, context: FinanceMutationContext) {
      return executeFinanceIdempotently(
        db,
        context,
        {
          idempotencyKey: input.idempotencyKey,
          operation: "revise_finance_budget",
          lockIdentities: [`finance-profile:${context.userId}`],
          payload: input,
        },
        async (tx) => {
          const plan = await tx.query.financeBudgetPlans.findFirst({
            where: and(
              eq(financeBudgetPlans.id, input.planId),
              eq(financeBudgetPlans.userId, context.userId),
            ),
          });
          if (!plan) throw new AppError("not_found", "That budget plan was not found.");
          const latest = await tx.query.financeBudgetVersions.findFirst({
            orderBy: [desc(financeBudgetVersions.version)],
            where: eq(financeBudgetVersions.planId, plan.id),
          });
          if (!latest || latest.version !== input.expectedVersion) {
            throw new AppError(
              "conflict",
              `The budget is at version ${latest?.version ?? 0}; reload it before revising.`,
            );
          }
          const data = await insertBudgetVersion(tx, input, context, {
            id: plan.id,
            latestVersion: latest.version,
          });
          return withFinanceBudgetPresentation(
            result({
              changes: [
                {
                  affectedEntityId: data.id,
                  description: `Created budget revision ${data.version}.`,
                  reversible: true,
                  type: "budget_revised",
                },
              ],
              data,
              disclosures: budgetDisclosures(data),
              headline:
                data.status === "incomplete"
                  ? "I revised the incomplete first plan; it still needs qualified evidence."
                  : "I revised the budget and kept it balanced.",
            }),
          );
        },
        transaction,
      );
    },

    async approveFinanceBudget(input: ApproveFinanceBudgetInput, context: FinanceMutationContext) {
      requireFinanceMutation(context, { approvalSource: input.approvalSource });
      requireBudgetApproval(
        {
          ...context,
          scopes:
            context.actorType === "agent"
              ? (context.executionPrincipal?.scopes ?? new Set())
              : new Set(context.canMutate ? ["finances:write"] : []),
        },
        context.bypassEnabled,
      );
      if (
        input.approvalSource !==
        (context.actorType === "agent" ? "agent_self_approval" : "user_instruction")
      )
        throw new AppError(
          "forbidden",
          "Budget approval source must match the authenticated actor.",
        );
      if (context.actorType === "agent") context.requiresApprovalBypass = true;
      return executeFinanceIdempotently(
        db,
        context,
        {
          idempotencyKey: input.idempotencyKey,
          operation: "approve_finance_budget",
          lockIdentities: [`finance-profile:${context.userId}`],
          payload: input,
        },
        async (tx) => {
          await lockFinanceProfileVersion(tx, context.userId);
          await requireFinanceExecution(tx, context, now());
          const currentProfile = await tx.query.financeProfileVersions.findFirst({
            orderBy: [desc(financeProfileVersions.version)],
            where: eq(financeProfileVersions.userId, context.userId),
          });
          const approvedAt = now();
          const row = await (async () => {
            const version = await tx.query.financeBudgetVersions.findFirst({
              where: and(
                eq(financeBudgetVersions.id, input.budgetVersionId),
                eq(financeBudgetVersions.userId, context.userId),
              ),
            });
            if (!version) throw new AppError("not_found", "That budget version was not found.");
            const latest = await tx.query.financeBudgetVersions.findFirst({
              orderBy: [desc(financeBudgetVersions.version)],
              where: eq(financeBudgetVersions.planId, version.planId),
            });
            const presented = await budgetValue(version, tx);
            await checkSetupBudget(
              tx,
              context.userId,
              presented.resources,
              version.effectiveFrom,
              presented.allocations,
            );
            const readiness = getFinanceBudgetApprovalReadiness({
              budget: presented,
              currentProfileVersionId: currentProfile?.id ?? null,
              latestBudgetVersionId: latest?.id ?? null,
              budgetFactsUnchanged: await budgetFactsUnchanged(
                tx,
                context.userId,
                version.profileVersionId,
                currentProfile,
              ),
            });
            if (!readiness.ready) {
              throw new AppError(
                readiness.code === "profile_changed" || readiness.code === "superseded"
                  ? "conflict"
                  : "invalid_request",
                readiness.message,
                { approvalReadiness: readiness },
              );
            }
            if (
              version.version !== input.expectedVersion ||
              version.profileVersionId !== (input.expectedProfileVersionId ?? null)
            ) {
              throw new AppError(
                "conflict",
                "The displayed budget or profile revision changed. Refresh and review before approving.",
                { code: "approval_input_changed", recovery: "refresh_plan" },
              );
            }
            const replaced = await tx
              .update(financeBudgetVersions)
              .set({ status: "retired", updatedAt: approvedAt })
              .where(
                and(
                  eq(financeBudgetVersions.userId, context.userId),
                  eq(financeBudgetVersions.effectiveFrom, version.effectiveFrom),
                  eq(financeBudgetVersions.status, "active"),
                ),
              )
              .returning({ id: financeBudgetVersions.id });
            const [active] = await tx
              .update(financeBudgetVersions)
              .set({
                approvedAt,
                approvedByActorId: context.actorId,
                approvedByActorType: context.actorType,
                status: "active",
                updatedAt: approvedAt,
              })
              .where(eq(financeBudgetVersions.id, version.id))
              .returning();
            if (!active) throw new AppError("internal_error", "The budget was not activated.");
            await applyApprovedCategoryLimits(tx, active, replaced, approvedAt);
            await tx.insert(auditEvents).values(
              auditValues({
                action:
                  context.actorType === "agent"
                    ? "finance.budget.agent_self_approved"
                    : "finance.budget.user_instruction_approved",
                after: {
                  approvalSource: input.approvalSource,
                  status: "active",
                  profileVersionId: version.profileVersionId,
                  budgetVersionId: version.id,
                  budgetVersion: version.version,
                },
                before: { status: version.status },
                entityId: active.id,
                entityType: "finance_budget_version",
                principal: context,
                requestId: context.requestId,
              }),
            );
            return active;
          })();
          const data = await budgetValue(row, tx);
          return withFinanceBudgetPresentation(
            result({
              changes: [
                {
                  affectedEntityId: data.id,
                  description: `Activated budget version ${data.version}.`,
                  reversible: true,
                  type: "budget_approved",
                },
              ],
              data,
              disclosures: budgetDisclosures(data),
              headline: "The balanced budget is now active.",
            }),
          );
        },
        transaction,
      );
    },

    async getFinanceBudgetStatus(userId: string) {
      return db.transaction(
        async (tx) => {
          const asOf = now();
          const planContext = await readBudgetPlanContext(tx, userId, asOf);
          const row = planContext.current
            ? await tx.query.financeBudgetVersions.findFirst({
                where: and(
                  eq(financeBudgetVersions.userId, userId),
                  eq(financeBudgetVersions.id, planContext.current.id),
                ),
              })
            : null;
          const data = row ? await budgetValue(row, tx) : null;
          const room = data
            ? budgetRoomCommunication(
                await readFinanceBudgetRoom({
                  db,
                  tx,
                  userId,
                  asOf,
                  context: planContext,
                  budget: data,
                }),
              )
            : { optionalDetails: [], disclosures: [] };
          const status = result({
            data,
            disclosures: [...(data ? budgetDisclosures(data) : []), ...room.disclosures],
            headline: data
              ? `Your approved budget for ${planContext.month} is balanced.`
              : `There is no approved budget for ${planContext.month}.`,
          });
          status.communication.optionalDetails.push(...room.optionalDetails);
          return {
            ...withFinanceBudgetPresentation(status),
            planContext,
          };
        },
        { accessMode: "read only", isolationLevel: "repeatable read" },
      );
    },

    /** A closed month by the person's rollover settings; defaults to last month. */
    async getFinanceBudgetRollover(userId: string, month?: string) {
      return db.transaction(
        async (tx) => {
          const asOf = now();
          const planContext = await readBudgetPlanContext(tx, userId, asOf);
          const qualification = await createFinanceBudgetBaselineQualificationService({
            db,
            now: () => asOf,
          }).getQualification(userId, planContext.month, tx);
          const read = await readFinanceBudgetRollover({
            db,
            tx,
            userId,
            asOf,
            accountIds:
              qualification.state === "qualified" ? qualification.qualification.accountIds : null,
          });
          const selected = month ?? shiftFinanceMonth(read.currentMonth, -1);
          if (selected >= read.currentMonth)
            throw new AppError("invalid_request", "Choose a month that has already closed.");
          return financeBudgetRolloverResponseSchema.parse({
            ...read,
            month: selected,
            close: read.months.find((row) => row.month === selected) ?? null,
          });
        },
        { accessMode: "read only", isolationLevel: "repeatable read" },
      );
    },

    async listFinanceGoals(userId: string) {
      const read = async (tx: FinanceTransaction) => {
        const goals = await readGoals(tx, userId, await readFinancePlanningDate(tx, userId, now()));
        return result({ data: goals, headline: `Found ${goals.length} financial goals.` });
      };
      return transaction
        ? read(transaction)
        : db.transaction(read, { accessMode: "read only", isolationLevel: "repeatable read" });
    },

    async manageFinanceGoal(input: ManageFinanceGoalInput, context: FinanceMutationContext) {
      if (input.operation === "confirm_progress") requirePlanningConfirmation(context);
      return executeFinanceIdempotently(
        db,
        context,
        {
          idempotencyKey: input.idempotencyKey,
          operation: `manage_finance_goal:${input.operation}`,
          lockIdentities: [`finance-profile:${context.userId}`],
          payload: input,
        },
        async (tx) => {
          if (input.operation === "confirm_progress") {
            const { operation: _operation, idempotencyKey: _key, ...statement } = input;
            const { source, evidence } = await planningEvidence.confirmGoal({
              tx,
              context,
              input: statement,
            });
            return result({
              data: {
                ...goalValue(source),
                planningEvidence: evidence.kind === "goal" ? evidence : null,
              },
              headline: "Goal progress was recorded.",
            });
          }
          if (input.operation === "create") {
            const [row] = await tx
              .insert(financeGoals)
              .values({
                deadline: input.deadline,
                name: input.name,
                priority: input.priority,
                targetAmount: decimalToCents(input.targetAmount),
                userId: context.userId,
              })
              .returning();
            if (!row) throw new AppError("internal_error", "The financial goal was not created.");
            await tx.insert(auditEvents).values(
              auditValues({
                action: "finance.goal.created",
                after: {
                  changedFields: ["deadline", "name", "priority", "targetAmount"],
                  status: row.status,
                  version: row.version,
                },
                before: null,
                entityId: row.id,
                entityType: "finance_goal",
                principal: context,
                requestId: context.requestId,
              }),
            );
            return result({
              changes: [
                {
                  affectedEntityId: row.id,
                  description: `Created financial goal “${row.name}”.`,
                  reversible: true,
                  type: "goal_created",
                },
              ],
              data: goalValue(row),
              headline: "I created the financial goal.",
            });
          }
          const before = await ownedGoal(tx, context.userId, input.goalId);
          if (before.version !== input.expectedVersion) {
            throw new AppError(
              "conflict",
              `The financial goal is at version ${before.version}; reload it before changing it.`,
            );
          }
          const changes =
            input.operation === "update"
              ? {
                  ...(input.changes.deadline !== undefined
                    ? { deadline: input.changes.deadline }
                    : {}),
                  ...(input.changes.name !== undefined ? { name: input.changes.name } : {}),
                  ...(input.changes.priority !== undefined
                    ? { priority: input.changes.priority }
                    : {}),
                  ...(input.changes.targetAmount !== undefined
                    ? { targetAmount: decimalToCents(input.changes.targetAmount) }
                    : {}),
                }
              : {
                  status:
                    input.operation === "complete"
                      ? ("completed" as const)
                      : input.operation === "pause"
                        ? ("paused" as const)
                        : input.operation === "remove"
                          ? ("removed" as const)
                          : ("active" as const),
                };
          const [row] = await tx
            .update(financeGoals)
            .set({ ...changes, updatedAt: now(), version: before.version + 1 })
            .where(and(eq(financeGoals.id, before.id), eq(financeGoals.version, before.version)))
            .returning();
          if (!row)
            throw new AppError("conflict", "The financial goal changed in another request.");
          await tx.insert(auditEvents).values(
            auditValues({
              action: `finance.goal.${input.operation}`,
              after: { status: row.status, version: row.version },
              before: { status: before.status, version: before.version },
              entityId: row.id,
              entityType: "finance_goal",
              principal: context,
              requestId: context.requestId,
            }),
          );
          return result({
            changes: [
              {
                affectedEntityId: row.id,
                description: `Applied ${input.operation} to financial goal “${row.name}”.`,
                reversible: input.operation !== "complete",
                type: `goal_${input.operation}`,
              },
            ],
            data: goalValue(row),
            headline: "I updated the financial goal.",
          });
        },
        transaction,
      );
    },
  };
}
