import { resolve } from "node:path";
import {
  createDatabaseClient,
  type DatabaseClient,
  executionPolicySettings,
  financeBudgetVersions,
  financeCategories,
  financeSetupSessions,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { loadFinanceAuthorization } from "./context.js";
import { createProfileBudgetService } from "./profile-budget-service.js";
import { createSetupService } from "./setup-service.js";

type SetupService = ReturnType<typeof createSetupService>;
type SetupContext = Awaited<ReturnType<typeof loadFinanceAuthorization>>;
type SetupResponse = Awaited<ReturnType<SetupService["setupFinances"]>>;

async function skipRemaining(service: SetupService, initial: SetupResponse, context: SetupContext) {
  let result = initial;
  for (let count = 0; result.data.question && count < 20; count++)
    result = await service.setupFinances(
      {
        operation: "skip",
        sessionId: result.data.sessionId,
        expectedVersion: result.data.version,
        questionId: result.data.question.id,
        idempotencyKey: `skip:${result.data.sessionId}:${result.data.version}`,
      },
      context,
    );
  return result;
}

describe.sequential("Finance setup lifecycle edges", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine")
      .withDatabase("personal_os")
      .withUsername("personal_os")
      .withPassword("personal_os")
      .start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
  }, 120_000);

  afterAll(async () => {
    await database.close();
    await container.stop();
  });

  async function fixture(label: string) {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: label,
        email: `${label}-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
      })
      .returning();
    if (!owner) throw new Error("Missing setup owner");
    await database.db
      .insert(executionPolicySettings)
      .values({ reviewBypassEnabled: true, userId: owner.id });
    const now = () => new Date("2026-09-18T12:00:00Z");
    const planning = createProfileBudgetService({ db: database.db, now });
    const context = await loadFinanceAuthorization({
      db: database.db,
      principal: {
        actorId: owner.id,
        actorType: "user",
        userId: owner.id,
        scopes: new Set(["finances:write"]),
      },
      requestId: label,
    });
    const service = createSetupService({ db: database.db, now, planning });
    /** Rewrites the current proposal into a balanced one, as Plan would. */
    const balance = async (amount = 4000) => {
      const current = (await planning.getFinanceBudget(owner.id)).data;
      if (!current) throw new Error("Missing setup budget");
      return (
        await planning.reviseFinanceBudget(
          {
            planId: current.planId,
            expectedVersion: current.version,
            idempotencyKey: `balance-${crypto.randomUUID()}`,
            effectiveFrom: current.effectiveFrom,
            name: "Balanced plan",
            resources: [{ amount, key: "income", kind: "income" }],
            allocations: [{ amount, key: "buffer", kind: "buffer" }],
            assumptions: current.assumptions,
            rationale: "Balanced in Plan.",
          },
          context,
        )
      ).data;
    };
    const session = async (id: string) => {
      const row = await database.db.query.financeSetupSessions.findFirst({
        where: eq(financeSetupSessions.id, id),
      });
      if (!row) throw new Error("Missing setup session");
      return row;
    };
    return { owner, planning, context, service, balance, session };
  }

  it("approves the setup budget only while that exact proposal awaits approval", async () => {
    const { owner, planning, context, service, balance } = await fixture("setup-approve");
    await planning.updateFinancialProfile(
      {
        expectedVersion: 0,
        idempotencyKey: "approve-profile",
        changes: { jurisdiction: "US-NY", householdSize: 1, expectedMonthlyTakeHome: 4000 },
      },
      context,
    );
    const proposed = await skipRemaining(
      service,
      await service.setupFinances({ operation: "start" }, context),
      context,
    );
    expect(proposed.data.stage).toBe("budget_proposal");
    const original = proposed.data.budgetVersionId;
    if (!original) throw new Error("Missing first plan");
    const approve = (budgetVersionId: string, expectedVersion: number) =>
      service.setupFinances(
        {
          operation: "approve_budget",
          approvalSource: "user_instruction",
          budgetVersionId,
          expectedVersion,
          idempotencyKey: `approve-${crypto.randomUUID()}`,
          sessionId: proposed.data.sessionId,
        },
        context,
      );
    await expect(approve(original, proposed.data.version)).rejects.toMatchObject({
      code: "conflict",
      message: "That budget is not awaiting approval in this setup session.",
    });

    const revised = await balance();
    const awaiting = await service.setupFinances(
      { operation: "resume", sessionId: proposed.data.sessionId },
      context,
    );
    expect(awaiting.data).toMatchObject({ stage: "budget_approval", budgetVersionId: revised.id });
    await expect(approve(original, awaiting.data.version)).rejects.toMatchObject({
      code: "conflict",
      message: "That budget is not awaiting approval in this setup session.",
    });

    // Plan revised it again before setup saw the change: approving the stale version is refused.
    const newer = await balance(4100);
    await expect(approve(revised.id, awaiting.data.version)).rejects.toMatchObject({
      code: "conflict",
      message: "Reload the current budget proposal before approving.",
    });
    expect((await planning.getFinanceBudget(owner.id)).data).toMatchObject({
      id: newer.id,
      status: "proposed",
    });

    const current = await service.setupFinances(
      { operation: "resume", sessionId: proposed.data.sessionId },
      context,
    );
    expect(current.data).toMatchObject({ stage: "budget_approval", budgetVersionId: newer.id });
    const input = {
      operation: "approve_budget" as const,
      approvalSource: "user_instruction" as const,
      budgetVersionId: newer.id,
      expectedProfileVersionId: newer.profileVersionId,
      expectedVersion: current.data.version,
      idempotencyKey: "approve-current",
      sessionId: proposed.data.sessionId,
    };
    const approved = await service.setupFinances(input, context);
    expect(approved).toMatchObject({
      data: {
        budgetVersionId: newer.id,
        stage: "initial_maintenance",
        version: current.data.version + 1,
      },
      nextAction: {
        tool: "maintain_finances",
        arguments: { operation: "start", scope: { type: "all_outstanding" } },
      },
    });
    expect(await service.setupFinances(input, context)).toEqual(approved);
    expect((await planning.getFinanceBudget(owner.id)).data).toMatchObject({
      id: newer.id,
      status: "active",
    });
  });

  it("reopens a legacy settled setup into maintenance unless another setup is active", async () => {
    const legacy = await fixture("setup-legacy-settled");
    const [settled] = await database.db
      .insert(financeSetupSessions)
      .values({ userId: legacy.owner.id, status: "settled" })
      .returning();
    if (!settled) throw new Error("Missing settled setup");
    const reopened = await legacy.service.setupFinances(
      { operation: "resume", sessionId: settled.id },
      legacy.context,
    );
    expect(reopened.data).toMatchObject({
      sessionId: settled.id,
      stage: "initial_maintenance",
      version: settled.version + 1,
    });
    expect(reopened.nextAction?.tool).toBe("maintain_finances");
    expect(await legacy.session(settled.id)).toMatchObject({
      status: "initial_maintenance",
      version: settled.version + 1,
    });

    const busy = await fixture("setup-legacy-busy");
    const [older, active] = await database.db
      .insert(financeSetupSessions)
      .values([
        { userId: busy.owner.id, status: "settled" },
        {
          userId: busy.owner.id,
          status: "collecting_profile",
          currentQuestionKey: "profile:location",
        },
      ])
      .returning();
    if (!older || !active) throw new Error("Missing setup history");
    const resumed = await busy.service.setupFinances(
      { operation: "resume", sessionId: older.id },
      busy.context,
    );
    expect(resumed.data).toMatchObject({ sessionId: active.id, stage: "collecting_profile" });
    expect(resumed.data.question).not.toBeNull();
    expect((await busy.session(older.id)).status).toBe("settled");
  });

  it("re-plans when an incomplete plan replaced the one setup saved", async () => {
    const { owner, context, service, session } = await fixture("setup-replaced-incomplete");
    const prepared = await service.setupFinances({ operation: "prepare_budget" }, context);
    expect(prepared.data.stage).toBe("budget_proposal");
    await database.db
      .update(financeSetupSessions)
      .set({ budgetVersionId: null })
      .where(eq(financeSetupSessions.id, prepared.data.sessionId));
    const resumed = await service.setupFinances(
      { operation: "resume", sessionId: prepared.data.sessionId },
      context,
    );
    expect(resumed).toMatchObject({
      outcome: "user_input_required",
      data: { stage: "collecting_profile", question: { id: "profile:location" } },
    });
    expect((await session(prepared.data.sessionId)).status).toBe("collecting_profile");
    expect(
      await database.db
        .select()
        .from(financeBudgetVersions)
        .where(eq(financeBudgetVersions.userId, owner.id)),
    ).toHaveLength(1);
  });

  it("adopts a balanced plan without a profile, then refuses one retired in Plan", async () => {
    const { context, service, balance, session } = await fixture("setup-no-profile-plan");
    const prepared = await service.setupFinances({ operation: "prepare_budget" }, context);
    const original = prepared.data.budgetVersionId;
    if (!original) throw new Error("Missing first plan");
    const revised = await balance();
    expect(revised.profileVersionId).toBeNull();
    const adopted = await service.setupFinances(
      { operation: "resume", sessionId: prepared.data.sessionId },
      context,
    );
    expect(adopted.data).toMatchObject({
      stage: "budget_approval",
      budgetVersionId: revised.id,
      profileVersionId: null,
      question: { id: "budget:approval", answerType: "approval" },
    });
    expect(await session(prepared.data.sessionId)).toMatchObject({
      budgetVersionId: revised.id,
      proposalProfileVersionId: null,
      status: "budget_approval",
    });

    // Plan retired that proposal and setup still points at the first draft.
    await database.db
      .update(financeBudgetVersions)
      .set({ status: "retired" })
      .where(eq(financeBudgetVersions.id, revised.id));
    await database.db
      .update(financeSetupSessions)
      .set({ budgetVersionId: original })
      .where(eq(financeSetupSessions.id, prepared.data.sessionId));
    await expect(
      service.setupFinances({ operation: "resume", sessionId: prepared.data.sessionId }, context),
    ).rejects.toMatchObject({
      code: "conflict",
      message: "Create a current proposal in Plan, then resume financial setup.",
    });
    expect((await session(prepared.data.sessionId)).status).toBe("budget_approval");
  });

  it("asks again when a plan approved elsewhere predates the current profile", async () => {
    const { owner, planning, context, service, balance, session } =
      await fixture("setup-stale-active");
    const prepared = await service.setupFinances({ operation: "prepare_budget" }, context);
    const revised = await balance();
    const profile = await planning.updateFinancialProfile(
      { expectedVersion: 0, idempotencyKey: "later-profile", changes: { householdSize: 2 } },
      context,
    );
    // The plan became active for the profile it was made with, before this profile existed.
    await database.db
      .update(financeBudgetVersions)
      .set({ status: "active", approvedAt: new Date("2026-09-18T11:00:00Z") })
      .where(eq(financeBudgetVersions.id, revised.id));
    await database.db
      .update(financeSetupSessions)
      .set({ status: "budget_approval", proposalProfileVersionId: profile.data.id })
      .where(eq(financeSetupSessions.id, prepared.data.sessionId));
    const resumed = await service.setupFinances(
      { operation: "resume", sessionId: prepared.data.sessionId },
      context,
    );
    expect(resumed.data).toMatchObject({ stage: "collecting_profile" });
    expect(resumed.data.question?.id).toBe("profile:location");
    expect(resumed.data.availableQuestions?.map((question) => question.id)).not.toContain(
      "profile:household_size",
    );
    expect((await session(prepared.data.sessionId)).status).toBe("collecting_profile");
    expect((await planning.getFinanceBudget(owner.id)).data?.status).toBe("active");
  });

  it("refuses an answer once the profile changed and carries skips through a first answer", async () => {
    const stale = await fixture("setup-stale-question");
    const first = await stale.service.setupFinances({ operation: "start" }, stale.context);
    await stale.planning.updateFinancialProfile(
      { expectedVersion: 0, idempotencyKey: "outside-household", changes: { householdSize: 3 } },
      stale.context,
    );
    await expect(
      stale.service.setupFinances(
        {
          operation: "answer",
          answer: "New York",
          expectedVersion: first.data.version,
          questionId: "profile:location",
          sessionId: first.data.sessionId,
          idempotencyKey: "stale-location",
        },
        stale.context,
      ),
    ).rejects.toMatchObject({
      code: "conflict",
      message: "Your financial profile changed. Resume setup before answering.",
    });

    const fresh = await fixture("setup-first-answer");
    const started = await fresh.service.setupFinances({ operation: "start" }, fresh.context);
    const skipped = await fresh.service.setupFinances(
      {
        operation: "skip",
        expectedVersion: started.data.version,
        questionId: "profile:household_size",
        sessionId: started.data.sessionId,
        idempotencyKey: "skip-before-profile",
      },
      fresh.context,
    );
    const answered = await fresh.service.setupFinances(
      {
        operation: "answer",
        answer: "New York",
        expectedVersion: skipped.data.version,
        questionId: "profile:location",
        sessionId: started.data.sessionId,
        idempotencyKey: "first-answer",
      },
      fresh.context,
    );
    const remaining = answered.data.availableQuestions?.map((question) => question.id) ?? [];
    expect(remaining).not.toContain("profile:location");
    expect(remaining).not.toContain("profile:household_size");
    expect((await fresh.session(started.data.sessionId)).skippedQuestions).toEqual([
      { questionId: "profile:household_size", profileVersion: 1 },
    ]);
    expect((await fresh.planning.getFinancialProfile(fresh.owner.id)).data).toMatchObject({
      jurisdiction: "US-NY",
      householdSize: null,
    });
  });

  it("files a stated priority under the category the owner chose", async () => {
    const { owner, planning, context, service } = await fixture("setup-priority-category");
    const [dining] = await database.db
      .insert(financeCategories)
      .values({ userId: owner.id, name: "Dining", slug: "dining", group: "food" })
      .returning();
    if (!dining) throw new Error("Missing category");
    const provenance = {
      actorId: owner.id,
      actorType: "user" as const,
      confidence: 1,
      evidence: {},
      maintenanceRunId: null,
      observedAt: "2026-09-18T12:00:00Z",
      requestId: "priority-category",
      sourceId: null,
    };
    await planning.updateFinancialProfile(
      {
        expectedVersion: 0,
        idempotencyKey: "priority-category",
        changes: {
          planning: {
            recurringIncome: null,
            uncertainIncome: null,
            exceptionalResources: null,
            obligations: null,
            contributions: null,
            priorities: [
              {
                id: crypto.randomUUID(),
                name: "Eating out",
                amountCents: 25_000,
                dueDay: null,
                provenance,
                categoryId: dining.id,
                protected: true,
              },
            ],
          },
        },
      },
      context,
    );
    await service.setupFinances({ operation: "prepare_budget" }, context);
    const draft = (await planning.getFinanceBudget(owner.id)).data;
    expect(draft?.allocations).toEqual([
      expect.objectContaining({
        amount: 250,
        categoryId: dining.id,
        description: "Eating out (protected)",
        kind: "spending",
      }),
    ]);
    expect(
      await database.db
        .select()
        .from(financeCategories)
        .where(eq(financeCategories.userId, owner.id)),
    ).toHaveLength(1);
  });
});
