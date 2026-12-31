import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  accessTokens,
  auditEvents,
  automationHostSchedules,
  createDatabaseClient,
  type DatabaseClient,
  financeAccounts,
  financeAgentActionReviews,
  financeAnswerContinuations,
  financeBudgetStartPolicies,
  financeConversationBatches,
  financeConversationBatchMessages,
  financeConversations,
  financeEconomicEvents,
  financeLedgerChallenges,
  financeMaintenanceCandidates,
  financeMaintenanceExecutionBindings,
  financeMaintenanceRuns,
  financePeriodReviews,
  financeSetupSessions,
  financeTransactionRelationships,
  financeTransactionRevisions,
  financeTransactions,
  migrateDatabase,
  users,
  workspaceMaintenanceRuns,
  workspaceMaintenanceSteps,
} from "@personal-os/database";
import { type FinanceStatus, financeMaintenancePayloadSchema } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq, sql } from "drizzle-orm";
import { createAutomationHostService } from "../agents/automation-host-service.js";
import type { Principal } from "../types.js";
import { answerContextualWork } from "./answer-service.js";
import { createFinanceChallengeExpiry } from "./challenge-expiry.js";
import { insertFinanceChatMessages } from "./chat-messages.js";
import { createFinanceContextualQuestionService } from "./contextual-question-service.js";
import { reconcileFinanceContinuations } from "./continuation-reconciliation.js";
import { postgresConversationBatchStore } from "./conversation-service.js";
import { createFinanceDiagnosticsService } from "./diagnostics-service.js";
import { createFinanceHostDispatcher } from "./host-dispatcher.js";
import { legacyMaintenanceScope } from "./legacy-maintenance-service.js";
import { createFinanceMaintenanceIntentService } from "./maintenance-intent-service.js";
import type { FinanceMaintenanceService } from "./maintenance-service.js";
import { createFinancePersonFactQuestions } from "./person-fact-questions.js";
import { createFinancePersonFactsService } from "./person-facts-service.js";
import type { FinanceStatusService } from "./status-service.js";

function required<T>(value: T | null | undefined): T {
  if (value == null) throw new Error("Missing fixture value");
  return value;
}

const now = () => new Date("2026-09-15T12:00:00Z");

describe("historical scope conversion", () => {
  it("preserves exact account/date boundaries and blocks ambiguous scopes", () => {
    const id = randomUUID();
    expect(
      legacyMaintenanceScope({ type: "accounts", accountIds: [id] }, "2026-09-15").scope,
    ).toEqual({ type: "target", entityType: "finance_account", id });
    expect(
      legacyMaintenanceScope({ type: "accounts", accountIds: [id, randomUUID()] }, "2026-09-15")
        .scope,
    ).toBeNull();
    expect(
      legacyMaintenanceScope({ type: "since", from: "2026-09-01" }, "2026-09-15"),
    ).toMatchObject({
      scope: { type: "window", start: "2026-09-01", end: "2026-09-15" },
      throughDate: "2026-09-15",
    });
    expect(
      legacyMaintenanceScope({ type: "since", from: "2026-10-01" }, "2026-09-15").scope,
    ).toBeNull();
    expect(legacyMaintenanceScope({ type: "unknown" }, "2026-09-15").scope).toBeNull();
  });
});

describe.sequential("canonical Finance intent and historical adoption", () => {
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
  }, 120000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });
  async function fixture(options?: { now?: () => Date; planningTimezone?: string }) {
    const [user] = await database.db
      .insert(users)
      .values({
        displayName: "Recovery",
        email: `${randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: options?.planningTimezone,
      })
      .returning();
    if (!user) throw new Error("Missing user");
    const principal: Principal = {
      userId: user.id,
      actorId: "test-agent",
      actorType: "agent",
      scopes: new Set(["finances:maintain"]),
    };
    const dispatchRun = vi.fn(async () => null);
    const recoverHandoff = vi.fn(async () => ({ recovered: false }));
    const getFinanceStatus = vi.fn(
      async () =>
        ({
          details: { rulebookVersion: "test-v1" },
          state: "maintained",
          freshness: { blockers: [] },
        }) as unknown as FinanceStatus,
    );
    const service = createFinanceMaintenanceIntentService({
      db: database.db,
      now: options?.now ?? now,
      maintenance: { dispatchRun } as unknown as FinanceMaintenanceService,
      recoverHandoff,
      status: { getFinanceStatus } as unknown as FinanceStatusService,
    });
    return { userId: user.id, principal, service, dispatchRun, recoverHandoff, getFinanceStatus };
  }
  it.each([
    ["2026-12-01T04:59:59Z", "2026-11", "2026-11-30"],
    ["2026-12-01T05:00:00Z", "2026-12", "2026-12-31"],
    ["2027-01-01T05:00:00Z", "2027-01", "2027-01-31"],
    ["2027-03-14T07:01:00Z", "2027-03", "2027-03-31"],
  ])(
    "projects the current owner month independently of a historical blocked run at %s",
    async (at, month, end) => {
      const f = await fixture({ now: () => new Date(at), planningTimezone: "America/New_York" });
      await database.db.insert(financeBudgetStartPolicies).values({
        userId: f.userId,
        firstMonth: "2026-11",
        revision: 1,
        timezone: "America/New_York",
        approvedBy: f.userId,
        previewId: randomUUID(),
        approvedAt: new Date(at),
      });
      const [old] = await database.db
        .insert(workspaceMaintenanceRuns)
        .values({
          userId: f.userId,
          domain: "finances",
          scope: { type: "all_outstanding" },
          rulebookVersion: "test-v1",
          status: "blocked",
          settledResult: { code: "historical_source_missing" },
        })
        .returning();
      f.getFinanceStatus.mockResolvedValue({
        details: { rulebookVersion: "test-v1" },
        state: "blocked",
        freshness: { blockers: [] },
      } as unknown as FinanceStatus);
      const result = await f.service.maintainFinances(
        { operation: "start", scope: { type: "all_outstanding" } },
        f.principal,
      );
      expect(result.data.run?.id).toBe(old?.id);
      expect(result.data.run?.status).toBe("blocked");
      expect(result.data.monthlyWork).toMatchObject({
        enabled: true,
        period: month,
        scope: { type: "window", start: `${month}-01`, end },
        // Goal lines and set-asides carry over by default; nothing has closed yet.
        carryover: "by_settings",
        rollover: {
          currentMonth: month,
          settings: { flexible: "reset", goals: "carry_over", leftover: "savings" },
          lastClosed: null,
          carriedIntoCurrent: { budget: null, lines: [], unplacedCents: 0 },
        },
        budget: { month, recovery: "create_proposal" },
        attention: {
          policy: { firstMonth: "2026-11" },
          activeDecisionCount: 0,
          budgetReady: false,
        },
      });
      expect(result.outcome).toBe("work_remaining");
      expect(result.remainingWork.categories).toContain("current_month_budget");
      expect(
        result.communication.requiredDisclosures.map((item) => item.message).join(" "),
      ).toContain("not budget-ready");
    },
  );
  it("does not enable a future starting month and respects an owner policy reversal", async () => {
    const f = await fixture({
      now: () => new Date("2026-11-12T12:00:00Z"),
      planningTimezone: "America/New_York",
    });
    const input = { operation: "start", scope: { type: "all_outstanding" } } as const;
    expect((await f.service.maintainFinances(input, f.principal)).data.monthlyWork).toBeNull();
    await database.db.insert(financeBudgetStartPolicies).values({
      userId: f.userId,
      firstMonth: "2026-12",
      revision: 1,
      timezone: "America/New_York",
      approvedBy: f.userId,
      previewId: randomUUID(),
      approvedAt: now(),
    });
    expect((await f.service.maintainFinances(input, f.principal)).data.monthlyWork).toMatchObject({
      enabled: false,
      period: "2026-11",
    });
    await database.db.insert(financeBudgetStartPolicies).values({
      userId: f.userId,
      firstMonth: null,
      revision: 2,
      timezone: "America/New_York",
      approvedBy: f.userId,
      previewId: randomUUID(),
      approvedAt: now(),
    });
    expect((await f.service.maintainFinances(input, f.principal)).data.monthlyWork).toBeNull();
  });
  async function legacy(
    userId: string,
    scope: Record<string, unknown>,
    stage: "agent_audit" | "settled" = "agent_audit",
  ) {
    const [run] = await database.db
      .insert(financeMaintenanceRuns)
      .values({ userId, scope, stage })
      .returning();
    if (!run) throw new Error("Missing old run");
    return run;
  }
  it("continues a saved answer only through its bound live grant and replays the same bounded run", async () => {
    const f = await fixture();
    const encryptionKey = Buffer.alloc(32, 7).toString("base64");
    const connectionId = randomUUID();
    const [token] = await database.db
      .insert(accessTokens)
      .values({
        userId: f.userId,
        name: "Host",
        authorizationConnectionId: connectionId,
        tokenHash: randomUUID(),
        scopes: ["finances:maintain"],
      })
      .returning();
    if (!token) throw new Error("token");
    const human: Principal = {
      userId: f.userId,
      actorId: f.userId,
      actorType: "user",
      scopes: new Set(["finances:read", "finances:write"]),
    };
    const agent: Principal = {
      ...f.principal,
      actorId: token.id,
      authorizationConnectionId: connectionId,
    };
    const hosts = createAutomationHostService({ db: database.db, now, encryptionKey });
    const schedule = await hosts.create(human, {
      tenantAuthorizationConnectionId: connectionId,
      label: "Routine",
      requestedScopes: ["finances:maintain"],
      hostSurface: "claude_code_routine",
      trigger: { type: "event", expectedMaximumLatencyMinutes: 15 },
    });
    await hosts.bind(human, schedule.schedule.id, {
      expectedVersion: 1,
      expectedState: "setup_pending",
      hostSurface: "claude_code_routine",
      hostAutomationId: "trig_01ABCDEFGHJKLMNOPQRSTUVW",
    });
    await hosts.saveFireToken(human, schedule.schedule.id, "sk-ant-oat01-abcdefghijklmno", 2);
    const [account] = await database.db
      .insert(financeAccounts)
      .values({ userId: f.userId, name: "Cash", institution: "Cash", provider: "manual" })
      .returning();
    if (!account) throw new Error("account");
    const [transaction] = await database.db
      .insert(financeTransactions)
      .values({
        userId: f.userId,
        accountId: account.id,
        merchant: "Merchant",
        transactionDate: "2026-09-15",
        amount: 1200,
        direction: "expense",
      })
      .returning();
    if (!transaction) throw new Error("transaction");
    const context = { principal: human, requestId: "host-answer" };
    const question = await createFinanceContextualQuestionService({
      db: database.db,
    }).createQuestion(transaction.id, { operationId: randomUUID() }, context);
    if (question.state !== "available") throw new Error("question");
    const operationId = randomUUID();
    expect(
      (
        await answerContextualWork(
          { db: database.db },
          {
            operationId,
            work: question.question.work,
            text: "Lunch",
            source: { kind: "app", messageId: null },
          },
          context,
        )
      ).state,
    ).toBe("accepted");
    const [outbox] = await database.db
      .select()
      .from(financeAnswerContinuations)
      .where(eq(financeAnswerContinuations.operationId, operationId));
    if (!outbox) throw new Error("outbox");
    expect(outbox.automationScheduleId).toBeNull();
    await expect(
      f.service.maintainFinances(
        {
          operation: "continue",
          continuationId: outbox.id,
          automationScheduleId: schedule.schedule.id,
        },
        agent,
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    const binding = {
      scheduleId: schedule.schedule.id,
      expectedScheduleId: null,
      expectedFireState: outbox.fireState,
      expectedUpdatedAt: outbox.updatedAt.toISOString(),
    };
    await hosts.bindAnswer(human, outbox.id, binding);
    expect(await hosts.continuations(agent, schedule.schedule.id)).toMatchObject({
      schedule: { id: schedule.schedule.id, version: 3 },
      continuations: [
        { id: outbox.id, state: "pending", answer: { text: "Lunch", sourceKind: "app" } },
      ],
    });
    await expect(hosts.bindAnswer(human, outbox.id, binding)).resolves.toEqual({
      id: outbox.id,
    });
    const fetch = vi.fn(
      async (_input: Parameters<typeof globalThis.fetch>[0], _init?: RequestInit) =>
        Response.json({
          type: "routine_fire",
          claude_code_session_id: "session_01HJKLMNOPQRSTUVWXYZ",
        }),
    );
    const dispatch = createFinanceHostDispatcher({ db: database.db, now, encryptionKey, fetch });
    expect(await dispatch()).toEqual({ processed: 1 });
    await expect(hosts.bindAnswer(human, outbox.id, binding)).rejects.toMatchObject({
      code: "conflict",
    });
    expect(await dispatch()).toEqual({ processed: 0 });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]?.[0]).toBe(
      "https://api.anthropic.com/v1/claude_code/routines/trig_01ABCDEFGHJKLMNOPQRSTUVW/fire",
    );
    const input = {
      operation: "continue" as const,
      continuationId: outbox.id,
      automationScheduleId: schedule.schedule.id,
    };
    await expect(
      f.service.maintainFinances(input, { ...agent, authorizationConnectionId: randomUUID() }),
    ).rejects.toMatchObject({ code: "forbidden" });
    const [existingRun] = await database.db
      .insert(workspaceMaintenanceRuns)
      .values({
        userId: f.userId,
        domain: "finances",
        rulebookVersion: "test-v1",
        scope: {
          type: "target",
          entityType: "finance_review_case",
          id: question.question.reviewCaseId,
        },
        status: "queued",
      })
      .returning();
    if (!existingRun) throw new Error("existing run");
    await expect(f.service.maintainFinances(input, agent)).rejects.toMatchObject({
      code: "conflict",
    });
    await database.db
      .update(workspaceMaintenanceRuns)
      .set({
        authorizationConnectionId: randomUUID(),
        automationScheduleId: schedule.schedule.id,
      })
      .where(eq(workspaceMaintenanceRuns.id, existingRun.id));
    await expect(f.service.maintainFinances(input, agent)).rejects.toMatchObject({
      code: "forbidden",
    });
    expect(
      (
        await database.db
          .select()
          .from(financeAnswerContinuations)
          .where(eq(financeAnswerContinuations.id, outbox.id))
      )[0]?.maintenanceRunId,
    ).toBeNull();
    await database.db
      .update(workspaceMaintenanceRuns)
      .set({
        authorizationConnectionId: connectionId,
        automationScheduleId: schedule.schedule.id,
      })
      .where(eq(workspaceMaintenanceRuns.id, existingRun.id));
    // A contextual answer that drifted after acceptance cannot continue, and its
    // continuation is retired so no later host invocation replays stale work.
    const [savedContinuation] = await database.db
      .select()
      .from(financeAnswerContinuations)
      .where(eq(financeAnswerContinuations.id, outbox.id));
    if (!savedContinuation) throw new Error("saved continuation");
    await database.db
      .update(financeAnswerContinuations)
      .set({ resultingWorkRevision: savedContinuation.resultingWorkRevision + 1n })
      .where(eq(financeAnswerContinuations.id, outbox.id));
    await expect(f.service.maintainFinances(input, agent)).rejects.toMatchObject({
      code: "conflict",
      message: "The accepted contextual answer is no longer current.",
    });
    expect(
      (
        await database.db
          .select()
          .from(financeAnswerContinuations)
          .where(eq(financeAnswerContinuations.id, outbox.id))
      )[0],
    ).toMatchObject({ state: "unavailable", maintenanceRunId: null });
    await expect(f.service.maintainFinances(input, agent)).rejects.toMatchObject({
      code: "conflict",
      message: "The answer's source is no longer current.",
    });
    await database.db
      .update(financeAnswerContinuations)
      .set({ resultingWorkRevision: savedContinuation.resultingWorkRevision, state: "pending" })
      .where(eq(financeAnswerContinuations.id, outbox.id));
    const first = await f.service.maintainFinances(input, agent),
      replay = await f.service.maintainFinances(input, agent);
    expect(first.data.run?.scope).toEqual({
      type: "target",
      entityType: "finance_review_case",
      id: question.question.reviewCaseId,
    });
    expect(first.data.run?.id).toBe(existingRun.id);
    expect(replay.data.run?.id).toBe(first.data.run?.id);
    expect(
      (
        await database.db
          .select()
          .from(financeAnswerContinuations)
          .where(eq(financeAnswerContinuations.id, outbox.id))
      )[0],
    ).toMatchObject({
      state: "accepted",
      maintenanceRunId: first.data.run?.id,
      fireState: "accepted",
      hostSessionId: "session_01HJKLMNOPQRSTUVWXYZ",
    });
  });
  it("starts/resumes one canonical run, exposes durable progress and denies read-only callers", async () => {
    const f = await fixture();
    const [left, right] = await Promise.all([
      f.service.maintainFinances(
        { operation: "start", scope: { type: "all_outstanding" } },
        f.principal,
      ),
      f.service.maintainFinances(
        { operation: "start", scope: { type: "all_outstanding" } },
        f.principal,
      ),
    ]);
    expect(left.data.run?.id).toBe(right.data.run?.id);
    expect(left).toMatchObject({
      outcome: "work_remaining",
      data: { run: { status: "queued" }, nextAction: { tool: "maintain_finances" } },
    });
    expect(await f.service.history(f.userId, { limit: 10 })).toMatchObject({
      items: [expect.objectContaining({ run: { ...left.data.run } })],
      nextCursor: null,
    });
    await expect(
      f.service.maintainFinances(
        { operation: "resume", runId: required(left.data.run).id },
        { ...f.principal, scopes: new Set(["finances:read"]) },
      ),
    ).rejects.toThrow("finances:maintain");
    const other = await fixture();
    await expect(other.service.getRun(other.userId, required(left.data.run).id)).rejects.toThrow(
      "not found",
    );
  });
  it("adopts an in-flight account once and preserves the old scope/stage without replay", async () => {
    const f = await fixture();
    const [account] = await database.db
      .insert(financeAccounts)
      .values({ userId: f.userId, name: "Checking", institution: "Fixture", provider: "manual" })
      .returning();
    const old = await legacy(f.userId, { type: "accounts", accountIds: [required(account).id] });
    const [a, b] = await Promise.all([
      f.service.maintainFinances({ operation: "resume", runId: old.id }, f.principal),
      f.service.maintainFinances({ operation: "resume", runId: old.id }, f.principal),
    ]);
    expect(a.data.run?.id).toBe(b.data.run?.id);
    expect(a.data).toMatchObject({
      recovery: { state: "adopted", originalScope: old.scope },
      run: { scope: { type: "target", entityType: "finance_account", id: required(account).id } },
    });
    const saved = await database.db.query.financeMaintenanceRuns.findFirst({
      where: eq(financeMaintenanceRuns.id, old.id),
    });
    expect(saved).toMatchObject({
      stage: "superseded",
      scope: old.scope,
      canonicalRunId: required(a.data.run).id,
      recovery: { originalStage: "agent_audit" },
    });
  });
  it("freezes since cutoff and durably blocks multiple accounts without widening", async () => {
    const f = await fixture();
    const accounts = await database.db
      .insert(financeAccounts)
      .values(
        ["One", "Two"].map((name) => ({
          userId: f.userId,
          name,
          institution: "Fixture",
          provider: "manual" as const,
        })),
      )
      .returning();
    const old = await legacy(f.userId, { type: "accounts", accountIds: accounts.map((a) => a.id) });
    const a = await f.service.maintainFinances({ operation: "resume", runId: old.id }, f.principal);
    const b = await f.service.maintainFinances({ operation: "resume", runId: old.id }, f.principal);
    expect(b.data).toEqual(a.data);
    expect(a).toMatchObject({
      outcome: "user_input_required",
      data: {
        run: null,
        recovery: {
          state: "blocked",
          originalScope: old.scope,
          reason: expect.stringContaining("each account"),
        },
      },
    });
    expect(f.dispatchRun).not.toHaveBeenCalled();
    const since = await legacy(f.userId, { type: "since", from: "2026-09-01" });
    const adopted = await f.service.maintainFinances(
      { operation: "resume", runId: since.id },
      f.principal,
    );
    expect(adopted.data).toMatchObject({
      run: { scope: { type: "window", start: "2026-09-01", end: "2026-09-15" } },
      recovery: { throughDate: "2026-09-15" },
    });
  });
  it("freezes a legacy since cutoff in the owner's planning timezone", async () => {
    const f = await fixture({
      now: () => new Date("2026-09-16T02:00:00Z"),
      planningTimezone: "America/New_York",
    });
    const since = await legacy(f.userId, { type: "since", from: "2026-09-01" });
    await expect(
      f.service.maintainFinances({ operation: "resume", runId: since.id }, f.principal),
    ).resolves.toMatchObject({
      data: {
        recovery: { throughDate: "2026-09-15" },
        run: { scope: { type: "window", start: "2026-09-01", end: "2026-09-15" } },
      },
    });
  });
  it("never adopts a legacy terminal stage as canonical completion", async () => {
    const f = await fixture();
    const old = await legacy(f.userId, { type: "all_outstanding" }, "settled");
    expect(
      await f.service.maintainFinances({ operation: "resume", runId: old.id }, f.principal),
    ).toMatchObject({
      outcome: "user_input_required",
      data: { run: null, recovery: { state: "historical" } },
    });
    expect(f.dispatchRun).not.toHaveBeenCalled();
    expect(
      await database.db
        .select()
        .from(financePeriodReviews)
        .where(eq(financePeriodReviews.userId, f.userId)),
    ).toHaveLength(0);
  });
  it("pages canonical and unverified history chronologically without leaking another user", async () => {
    const f = await fixture();
    const other = await fixture();
    const old = await legacy(f.userId, { type: "all_outstanding" }, "settled");
    await database.db
      .update(financeMaintenanceRuns)
      .set({ createdAt: new Date("2026-08-01T00:00:00Z") })
      .where(eq(financeMaintenanceRuns.id, old.id));
    const started = await f.service.maintainFinances(
      { operation: "start", scope: { type: "all_outstanding" } },
      f.principal,
    );
    const first = await f.service.history(f.userId, { limit: 1 });
    expect(first.items[0]?.run?.id).toBe(required(started.data.run).id);
    const second = await f.service.history(f.userId, {
      limit: 1,
      cursor: required(first.nextCursor),
    });
    expect(second).toMatchObject({
      items: [
        {
          run: null,
          recovery: { legacyRunId: old.id, originalStage: "settled", state: "historical" },
        },
      ],
      nextCursor: null,
    });
    expect(await f.service.getRun(f.userId, old.id)).toMatchObject({
      run: null,
      recovery: { legacyRunId: old.id, state: "historical" },
    });
    await expect(other.service.history(other.userId, { limit: 1, cursor: old.id })).rejects.toThrow(
      "not found",
    );

    const sharedCreatedAt = new Date("2026-08-03T00:00:00Z");
    await database.db
      .update(workspaceMaintenanceRuns)
      .set({ createdAt: sharedCreatedAt })
      .where(eq(workspaceMaintenanceRuns.id, required(started.data.run).id));
    await database.db
      .update(financeMaintenanceRuns)
      .set({ createdAt: sharedCreatedAt })
      .where(eq(financeMaintenanceRuns.id, old.id));
    const tiedLegacyIds = [
      "00000000-0000-4000-8000-000000000000",
      "ffffffff-ffff-4fff-8fff-ffffffffffff",
    ];
    await database.db.insert(financeMaintenanceRuns).values(
      tiedLegacyIds.map((id) => ({
        createdAt: sharedCreatedAt,
        id,
        scope: { type: "all_outstanding" },
        stage: "settled" as const,
        userId: f.userId,
      })),
    );
    const tied = await f.service.history(f.userId, { limit: 10 });
    expect(tied.items.map((item) => required(item.run?.id ?? item.recovery?.legacyRunId))).toEqual(
      [required(started.data.run).id, old.id, ...tiedLegacyIds].sort((a, b) =>
        a < b ? 1 : a > b ? -1 : 0,
      ),
    );
  });
  it("does not attach a narrow canonical scope to full setup", async () => {
    const f = await fixture();
    const [session] = await database.db
      .insert(financeSetupSessions)
      .values({ userId: f.userId, status: "initial_maintenance" })
      .returning();
    await f.service.maintainFinances(
      { operation: "start", scope: { type: "window", start: "2026-09-01", end: "2026-09-15" } },
      f.principal,
    );
    expect(
      await database.db.query.financeSetupSessions.findFirst({
        where: eq(financeSetupSessions.id, required(session).id),
      }),
    ).toMatchObject({ canonicalMaintenanceRunId: null, status: "initial_maintenance" });
  });
  it("reattaches setup to a fresh full run after questions without changing an active linkage", async () => {
    const f = await fixture();
    const [session] = await database.db
      .insert(financeSetupSessions)
      .values({ userId: f.userId, status: "initial_maintenance" })
      .returning();
    const first = await f.service.maintainFinances(
      { operation: "start", scope: { type: "all_outstanding" } },
      f.principal,
    );
    await database.db
      .update(workspaceMaintenanceRuns)
      .set({ status: "completed_with_questions" })
      .where(eq(workspaceMaintenanceRuns.id, required(first.data.run).id));
    const second = await f.service.maintainFinances(
      { operation: "start", scope: { type: "all_outstanding" } },
      f.principal,
    );
    expect(second.data.run?.id).not.toBe(first.data.run?.id);
    expect(
      await database.db.query.financeSetupSessions.findFirst({
        where: eq(financeSetupSessions.id, required(session).id),
      }),
    ).toMatchObject({
      canonicalMaintenanceRunId: required(second.data.run).id,
      status: "initial_maintenance",
    });
    await f.service.maintainFinances(
      { operation: "resume", runId: required(first.data.run).id },
      f.principal,
    );
    expect(
      await database.db.query.financeSetupSessions.findFirst({
        where: eq(financeSetupSessions.id, required(session).id),
      }),
    ).toMatchObject({ canonicalMaintenanceRunId: required(second.data.run).id });
  });
  it("settles setup only after its exact full canonical run verifies and publishes a review", async () => {
    const f = await fixture();
    const [session] = await database.db
      .insert(financeSetupSessions)
      .values({ userId: f.userId, status: "initial_maintenance" })
      .returning();
    const started = await f.service.maintainFinances(
      { operation: "start", scope: { type: "all_outstanding" } },
      f.principal,
    );
    const runId = required(started.data.run).id;
    expect(
      await database.db.query.financeSetupSessions.findFirst({
        where: eq(financeSetupSessions.id, required(session).id),
      }),
    ).toMatchObject({ canonicalMaintenanceRunId: runId, status: "initial_maintenance" });
    await database.db
      .update(workspaceMaintenanceRuns)
      .set({ status: "completed_with_questions" })
      .where(eq(workspaceMaintenanceRuns.id, runId));
    await f.service.maintainFinances({ operation: "resume", runId }, f.principal);
    expect(
      await database.db.query.financeSetupSessions.findFirst({
        where: eq(financeSetupSessions.id, required(session).id),
      }),
    ).toMatchObject({ status: "initial_maintenance" });
    await database.db
      .update(workspaceMaintenanceRuns)
      .set({ status: "completed" })
      .where(eq(workspaceMaintenanceRuns.id, runId));
    await f.service.recoverAcceptedWork();
    expect(
      await database.db.query.financeSetupSessions.findFirst({
        where: eq(financeSetupSessions.id, required(session).id),
      }),
    ).toMatchObject({ status: "initial_maintenance" });
    const [review] = await database.db
      .insert(financePeriodReviews)
      .values({
        userId: f.userId,
        runId,
        periodStart: "2026-09-01",
        periodEnd: "2026-09-30",
        cutoff: now(),
        status: "completed",
        report: {},
        sourceIds: [],
      })
      .returning();
    await database.db.insert(workspaceMaintenanceSteps).values([
      {
        runId,
        stepName: "verify",
        attemptClaimId: randomUUID(),
        status: "completed" as const,
        idempotencyKey: "verify",
        safeResult: { state: "clean" },
      },
      {
        runId,
        stepName: "period_review",
        attemptClaimId: randomUUID(),
        status: "completed" as const,
        idempotencyKey: "review",
        safeResult: { id: required(review).id },
      },
    ]);
    await f.service.recoverAcceptedWork();
    const settled = await database.db.query.financeSetupSessions.findFirst({
      where: eq(financeSetupSessions.id, required(session).id),
    });
    expect(settled).toMatchObject({ canonicalMaintenanceRunId: runId, status: "settled" });
    await f.service.recoverAcceptedWork();
    expect(
      (
        await database.db.query.financeSetupSessions.findFirst({
          where: eq(financeSetupSessions.id, required(session).id),
        })
      )?.version,
    ).toBe(settled?.version);
  });
  it("reports completed and failed terminal runs with their exact remaining work", async () => {
    const completed = await fixture();
    const completedStart = await completed.service.maintainFinances(
      { operation: "start", scope: { type: "all_outstanding" } },
      completed.principal,
    );
    const completedRunId = required(completedStart.data.run).id;
    await database.db
      .update(workspaceMaintenanceRuns)
      .set({ status: "completed" })
      .where(eq(workspaceMaintenanceRuns.id, completedRunId));
    await expect(
      completed.service.maintainFinances(
        { operation: "resume", runId: completedRunId },
        completed.principal,
      ),
    ).resolves.toMatchObject({
      communication: {
        headline: "Finance maintenance completed with a verified period review.",
      },
      outcome: "completed",
      remainingWork: { categories: [], count: 0 },
    });

    const failed = await fixture();
    const failedStart = await failed.service.maintainFinances(
      { operation: "start", scope: { type: "all_outstanding" } },
      failed.principal,
    );
    const failedRunId = required(failedStart.data.run).id;
    await database.db
      .update(workspaceMaintenanceRuns)
      .set({
        settledResult: { code: "terminal_fixture", message: "Terminal fixture failure." },
        status: "failed_terminal",
      })
      .where(eq(workspaceMaintenanceRuns.id, failedRunId));
    await expect(
      failed.service.maintainFinances(
        { operation: "resume", runId: failedRunId },
        failed.principal,
      ),
    ).resolves.toMatchObject({
      data: { run: { id: failedRunId, status: "failed_terminal" } },
      outcome: "failed",
      remainingWork: { categories: ["finance_maintenance"], count: 1 },
    });
  });
  it("serializes active lease and retry evidence and filters history by canonical status", async () => {
    const running = await fixture();
    const runningStart = await running.service.maintainFinances(
      { operation: "start", scope: { type: "all_outstanding" } },
      running.principal,
    );
    const runningRunId = required(runningStart.data.run).id;
    const leaseExpiresAt = new Date("2026-09-15T12:05:00Z");
    await database.db
      .update(workspaceMaintenanceRuns)
      .set({
        leaseClaimId: randomUUID(),
        leaseExpiresAt,
        status: "running",
      })
      .where(eq(workspaceMaintenanceRuns.id, runningRunId));
    await expect(running.service.getRun(running.userId, runningRunId)).resolves.toMatchObject({
      run: { leaseExpiresAt: leaseExpiresAt.toISOString(), retryAt: null, status: "running" },
    });

    const retryAt = new Date("2026-09-15T12:10:00Z");
    await database.db
      .update(workspaceMaintenanceRuns)
      .set({
        leaseClaimId: null,
        leaseExpiresAt: null,
        retryAt,
        status: "failed_recoverable",
      })
      .where(eq(workspaceMaintenanceRuns.id, runningRunId));
    await expect(running.service.getRun(running.userId, runningRunId)).resolves.toMatchObject({
      run: { leaseExpiresAt: null, retryAt: retryAt.toISOString(), status: "failed_recoverable" },
    });
    await expect(
      running.service.history(running.userId, { limit: 10, status: "failed_recoverable" }),
    ).resolves.toMatchObject({
      items: [{ run: { id: runningRunId, status: "failed_recoverable" } }],
      nextCursor: null,
    });
    await legacy(running.userId, { type: "all_outstanding" }, "settled");
    await expect(
      running.service.history(running.userId, { limit: 10, status: "completed" }),
    ).resolves.toEqual({ items: [], nextCursor: null });
  });
  it("rejects missing legacy resumes and unavailable saved accounts without widening scope", async () => {
    const f = await fixture();
    await expect(
      f.service.maintainFinances({ operation: "resume", runId: randomUUID() }, f.principal),
    ).rejects.toMatchObject({ code: "not_found" });
    const unavailable = await legacy(f.userId, {
      accountIds: [randomUUID()],
      type: "accounts",
    });
    await expect(
      f.service.maintainFinances({ operation: "resume", runId: unavailable.id }, f.principal),
    ).rejects.toMatchObject({ code: "not_found" });

    const invalidSavedAccount = await legacy(f.userId, {
      accountIds: ["not-a-finance-account-id"],
      type: "accounts",
    });
    await expect(
      f.service.maintainFinances(
        { operation: "resume", runId: invalidSavedAccount.id },
        f.principal,
      ),
    ).resolves.toMatchObject({
      data: {
        recovery: {
          originalScope: invalidSavedAccount.scope,
          state: "blocked",
        },
        run: null,
      },
      outcome: "user_input_required",
    });

    const active = await f.service.maintainFinances(
      { operation: "start", scope: { type: "all_outstanding" } },
      f.principal,
    );
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Fixture",
        name: "Narrow account",
        provider: "manual",
        userId: f.userId,
      })
      .returning();
    const narrow = await legacy(f.userId, {
      accountIds: [required(account).id],
      type: "accounts",
    });
    await expect(
      f.service.maintainFinances({ operation: "resume", runId: narrow.id }, f.principal),
    ).resolves.toMatchObject({
      data: {
        recovery: { state: "blocked" },
        run: null,
      },
      outcome: "user_input_required",
    });
    const activeRunId = required(active.data.run).id;
    await expect(f.service.getRun(f.userId, activeRunId)).resolves.toMatchObject({
      run: { id: activeRunId, scope: { type: "all_outstanding" } },
    });
  });
  it("fails closed on a missing adopted lineage and blocks malformed saved account lists", async () => {
    const f = await fixture();
    // The saved lineage points at a run that is not a Finance run.
    const [foreignRun] = await database.db
      .insert(workspaceMaintenanceRuns)
      .values({
        userId: f.userId,
        domain: "mail",
        rulebookVersion: "test-v1",
        scope: { type: "all_outstanding" },
        status: "queued",
      })
      .returning();
    const orphanedId = randomUUID();
    const unadoptedId = randomUUID();
    const recovery = {
      legacyRunId: orphanedId,
      state: "adopted",
      originalScope: { type: "all" },
      originalStage: "agent_audit",
      throughDate: null,
      reason: null,
    };
    const [orphaned] = await database.db
      .insert(financeMaintenanceRuns)
      .values({
        id: orphanedId,
        userId: f.userId,
        scope: { type: "all" },
        stage: "superseded",
        canonicalRunId: required(foreignRun).id,
        recovery: recovery as never,
      })
      .returning();
    await expect(
      f.service.maintainFinances(
        { operation: "resume", runId: required(orphaned).id },
        f.principal,
      ),
    ).rejects.toMatchObject({
      code: "conflict",
      message: "The adopted Finance run is unavailable; inspect the saved lineage.",
    });
    const [unadopted] = await database.db
      .insert(financeMaintenanceRuns)
      .values({
        id: unadoptedId,
        userId: f.userId,
        scope: { type: "all" },
        stage: "superseded",
        recovery: { ...recovery, legacyRunId: unadoptedId, state: "blocked" } as never,
      })
      .returning();
    await expect(
      f.service.maintainFinances(
        { operation: "resume", runId: required(unadopted).id },
        f.principal,
      ),
    ).resolves.toMatchObject({ data: { run: null, recovery: { state: "blocked" } } });

    const malformed = await legacy(f.userId, { accountIds: "not-a-list", type: "accounts" });
    await expect(
      f.service.maintainFinances({ operation: "resume", runId: malformed.id }, f.principal),
    ).resolves.toMatchObject({
      data: { recovery: { originalScope: malformed.scope, state: "blocked" }, run: null },
      outcome: "user_input_required",
    });
    expect(f.dispatchRun).not.toHaveBeenCalled();
  });
  it("keeps setup unsettled when period-review step evidence is missing or stale", async () => {
    const f = await fixture();
    const [session] = await database.db
      .insert(financeSetupSessions)
      .values({ userId: f.userId, status: "initial_maintenance" })
      .returning();
    const started = await f.service.maintainFinances(
      { operation: "start", scope: { type: "all_outstanding" } },
      f.principal,
    );
    const runId = required(started.data.run).id;
    await database.db
      .update(workspaceMaintenanceRuns)
      .set({ status: "completed" })
      .where(eq(workspaceMaintenanceRuns.id, runId));
    await database.db.insert(workspaceMaintenanceSteps).values([
      {
        attemptClaimId: randomUUID(),
        idempotencyKey: `verify:${runId}`,
        runId,
        safeResult: { state: "clean" },
        status: "completed",
        stepName: "verify",
      },
      {
        attemptClaimId: randomUUID(),
        idempotencyKey: `review:${runId}`,
        runId,
        safeResult: {},
        status: "completed",
        stepName: "period_review",
      },
    ]);
    await f.service.maintainFinances({ operation: "resume", runId }, f.principal);
    await database.db
      .update(workspaceMaintenanceSteps)
      .set({ safeResult: { id: randomUUID() } })
      .where(eq(workspaceMaintenanceSteps.runId, runId));
    await f.service.maintainFinances({ operation: "resume", runId }, f.principal);
    await expect(
      database.db.query.financeSetupSessions.findFirst({
        where: eq(financeSetupSessions.id, required(session).id),
      }),
    ).resolves.toMatchObject({ status: "initial_maintenance" });
  });
  async function acceptedFixture(state: "prepared" | "resolved", updatedAt: string) {
    const f = await fixture();
    const started = await f.service.maintainFinances(
      { operation: "start", scope: { type: "all_outstanding" } },
      f.principal,
    );
    const runId = required(started.data.run).id;
    const revision = `sha256:${"a".repeat(64)}`;
    const [candidate] = await database.db
      .insert(financeMaintenanceCandidates)
      .values({
        userId: f.userId,
        runId,
        revision,
        state: state === "prepared" ? "ready_for_challenge" : "challenged",
      })
      .returning();
    const candidateId = required(candidate).id;
    const [challenge] = await database.db
      .insert(financeLedgerChallenges)
      .values({
        userId: f.userId,
        runId,
        candidateId,
        candidateRevision: revision,
        rubricVersion: "finance-ledger-challenge-v1",
        cutoff: now(),
        state,
        submittingAgentId: state === "resolved" ? "test-agent" : null,
      })
      .returning();
    await database.db
      .update(workspaceMaintenanceRuns)
      .set({
        status: "awaiting_agent_challenge",
        checkpoint: { phase: "challenge", candidateId, revision },
        updatedAt: sql`${updatedAt}::timestamptz`,
      })
      .where(eq(workspaceMaintenanceRuns.id, runId));
    if (state === "resolved")
      await database.db.insert(workspaceMaintenanceSteps).values({
        runId,
        stepName: "challenge_resolve",
        status: "completed",
        idempotencyKey: `resolve:${runId}`,
        attemptClaimId: randomUUID(),
        safeResult: { candidateId, candidateRevision: revision, questions: 0 },
      });
    f.recoverHandoff.mockClear();
    return { ...f, runId, candidateId, revision, challengeId: required(challenge).id };
  }
  it("returns only the prepared challenge for the current candidate and checkpoint", async () => {
    const f = await acceptedFixture("prepared", "2026-08-01T00:00:00.123456Z");
    expect(await f.service.getRun(f.userId, f.runId)).toMatchObject({
      challengeId: f.challengeId,
      nextAction: {
        tool: "get_finance_ledger_challenge",
        arguments: { challengeId: f.challengeId },
      },
    });
    await expect(
      f.service.maintainFinances({ operation: "resume", runId: f.runId }, f.principal),
    ).resolves.toMatchObject({
      communication: {
        headline: "The Finance candidate is ready for a complete evidence challenge.",
      },
      data: { challengeId: f.challengeId },
    });
    await database.db
      .update(financeMaintenanceCandidates)
      .set({ revision: "changed" })
      .where(eq(financeMaintenanceCandidates.id, f.candidateId));
    expect(await f.service.getRun(f.userId, f.runId)).toMatchObject({
      challengeId: null,
      nextAction: null,
    });
    await database.db
      .update(financeMaintenanceCandidates)
      .set({ revision: f.revision, state: "superseded" })
      .where(eq(financeMaintenanceCandidates.id, f.candidateId));
    expect(await f.service.getRun(f.userId, f.runId)).toMatchObject({ challengeId: null });
  });
  it("returns a resume action for an accepted resolved challenge handoff", async () => {
    const f = await acceptedFixture("resolved", "2026-08-01T00:00:00.123456Z");
    await expect(f.service.getRun(f.userId, f.runId)).resolves.toMatchObject({
      challengeId: f.challengeId,
      nextAction: {
        tool: "maintain_finances",
        arguments: { operation: "resume", runId: f.runId },
      },
    });
    await database.db
      .delete(workspaceMaintenanceSteps)
      .where(eq(workspaceMaintenanceSteps.runId, f.runId));
    await expect(f.service.getRun(f.userId, f.runId)).resolves.toMatchObject({
      challengeId: null,
      nextAction: null,
    });
    await database.db
      .update(workspaceMaintenanceRuns)
      .set({ status: "failed_terminal" })
      .where(eq(workspaceMaintenanceRuns.id, f.runId));
  });
  it("isolates and rotates failed accepted handoffs so later work is reached", async () => {
    const prepared = await acceptedFixture("prepared", "2026-07-01T00:00:00Z");
    const failed = await acceptedFixture("resolved", "2026-08-01T00:00:00.123456Z");
    const later = await acceptedFixture("resolved", "2026-08-01T00:00:00.123457Z");
    prepared.recoverHandoff.mockRejectedValueOnce(new Error("temporary failure"));
    expect(await prepared.service.recoverAcceptedWork(1)).toMatchObject({ failedRecoveries: 1 });
    expect(prepared.recoverHandoff).toHaveBeenNthCalledWith(1, failed.userId, failed.runId);
    expect(
      await database.db.query.workspaceMaintenanceRuns.findFirst({
        where: eq(workspaceMaintenanceRuns.id, failed.runId),
      }),
    ).toMatchObject({ lastSafeError: { code: "finance_handoff_recovery_failed" } });
    expect(await prepared.service.recoverAcceptedWork(1)).toMatchObject({ failedRecoveries: 0 });
    expect(prepared.recoverHandoff).toHaveBeenNthCalledWith(2, later.userId, later.runId);
  });
  describe("evidence checks no agent finished", () => {
    const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
    const expire = () => createFinanceChallengeExpiry({ db: database.db, now })(100);
    const runOf = async (id: string) =>
      required(
        await database.db.query.workspaceMaintenanceRuns.findFirst({
          where: eq(workspaceMaintenanceRuns.id, id),
        }),
      );

    it("closes an overdue run without applying or asking anything, and lets the next one start", async () => {
      // Production run 5a7bf44a waited 18 hours in this state and held back every later run.
      const f = await acceptedFixture("prepared", hoursAgo(7));
      await expire();
      expect(await runOf(f.runId)).toMatchObject({
        status: "completed_with_questions",
        settledResult: {
          code: "finance_challenge_expired",
          recovery: "restart_with_current_evidence",
          applied: { transfers: 0, categorizations: 0 },
          questions: { created: 0, total: 0 },
        },
      });
      const candidate = await database.db.query.financeMaintenanceCandidates.findFirst({
        where: eq(financeMaintenanceCandidates.id, f.candidateId),
      });
      expect(candidate?.state).toBe("superseded");
      const events = await database.db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.entityId, f.runId));
      expect(events.map((event) => event.action)).toContain(
        "finance.maintenance_challenge_expired",
      );
      expect(await f.service.getRun(f.userId, f.runId)).toMatchObject({
        challengeId: null,
        nextAction: {
          tool: "get_finance_status",
          reason: expect.stringContaining("start a new run"),
        },
      });
      const closed = await f.service.maintainFinances(
        { operation: "resume", runId: f.runId },
        f.principal,
      );
      expect(closed.communication.headline).toContain("It changed nothing");
      expect(closed.outcome).toBe("work_remaining");
      const next = await f.service.maintainFinances(
        { operation: "start", scope: { type: "all_outstanding" } },
        f.principal,
      );
      expect(required(next.data.run).id).not.toBe(f.runId);
    });

    it("never marks an answer as handled by a run that closed unchecked", async () => {
      const f = await acceptedFixture("prepared", hoursAgo(7));
      const [waiting] = await database.db
        .insert(financeAnswerContinuations)
        .values({
          userId: f.userId,
          operationId: randomUUID(),
          reviewCaseId: randomUUID(),
          transactionId: randomUUID(),
          resultingWorkRevision: 1n,
          state: "accepted",
          maintenanceRunId: f.runId,
        })
        .returning();
      await expire();
      await reconcileFinanceContinuations(database.db, now(), f.userId);
      expect(
        await database.db.query.financeAnswerContinuations.findFirst({
          where: eq(financeAnswerContinuations.id, required(waiting).id),
        }),
      ).toMatchObject({ state: "unavailable" });
    });

    it("gives the next run the chat messages this one never answered", async () => {
      const f = await acceptedFixture("prepared", hoursAgo(7));
      const [answered, received] = (
        await insertFinanceChatMessages(
          database.db,
          [1n, 2n].map((sequence) => ({
            userId: f.userId,
            sequence,
            authorKind: "user" as const,
            text: `Message ${sequence}`,
            idempotencyKey: `message-${sequence}`,
            createdAt: now(),
          })),
        )
      ).map((message) => message.id);
      await database.db
        .insert(financeConversations)
        .values({ userId: f.userId, nextSequence: 3n })
        .onConflictDoUpdate({ target: financeConversations.userId, set: { nextSequence: 3n } });
      const batch = (runId: string) => ({
        runId,
        automationScheduleId: null,
        authorizationConnectionId: null,
        cutoffSequence: "2",
        capturedAt: now().toISOString(),
      });
      const messagesOf = async (runId: string) =>
        (
          await database.db
            .select({ id: financeConversationBatchMessages.messageId })
            .from(financeConversationBatchMessages)
            .where(eq(financeConversationBatchMessages.runId, runId))
        ).map((row) => row.id);
      await database.db
        .delete(financeConversationBatches)
        .where(eq(financeConversationBatches.runId, f.runId));
      await database.db.transaction((tx) =>
        postgresConversationBatchStore.insertBatch(tx, f.userId, batch(f.runId)),
      );
      expect(await messagesOf(f.runId)).toHaveLength(2);
      await database.db
        .update(financeConversationBatchMessages)
        .set({ deliveredAt: now() })
        .where(eq(financeConversationBatchMessages.runId, f.runId));
      // One was acknowledged and never answered; the other was answered without an acknowledgement.
      await database.db
        .update(financeConversationBatchMessages)
        .set({ acknowledgedAt: now() })
        .where(eq(financeConversationBatchMessages.messageId, required(received)));
      await insertFinanceChatMessages(database.db, [
        {
          userId: f.userId,
          sequence: 3n,
          authorKind: "agent",
          text: "Here is your answer.",
          runId: f.runId,
          sourceMessageIds: [required(answered)],
          idempotencyKey: "reply",
          createdAt: now(),
        },
      ]);
      await expire();
      expect(await messagesOf(f.runId)).toEqual([answered]);
      const next = await f.service.maintainFinances(
        { operation: "start", scope: { type: "all_outstanding" } },
        f.principal,
      );
      const nextRunId = required(next.data.run).id;
      if ((await messagesOf(nextRunId)).length === 0)
        await database.db.transaction((tx) =>
          postgresConversationBatchStore.insertBatch(tx, f.userId, batch(nextRunId)),
        );
      expect(await messagesOf(nextRunId)).toEqual([received]);
    });

    it("explains the closed run and its next step", async () => {
      const f = await acceptedFixture("prepared", hoursAgo(7));
      await expire();
      const diagnostics = createFinanceDiagnosticsService({
        db: database.db,
        now,
        getFinanceStatus: async () =>
          ({
            details: { accounts: { items: [] } },
            freshness: { blockers: [] },
          }) as unknown as FinanceStatus,
      });
      const explained = await diagnostics.explainUpkeep(f.userId);
      // The run asked nothing, so nothing waits on the person.
      expect(explained.state).toBe("clear");
      expect(explained.summary).toContain("no agent finished checking its evidence");
      expect(explained.blockers).toContainEqual(
        expect.objectContaining({
          code: "finance_challenge_expired",
          nextStep: expect.objectContaining({ tool: "maintain_finances" }),
        }),
      );
    });

    it("leaves a recent check and an accepted one alone", async () => {
      const recent = await acceptedFixture("prepared", hoursAgo(5));
      const accepted = await acceptedFixture("resolved", hoursAgo(48));
      await expire();
      expect((await runOf(recent.runId)).status).toBe("awaiting_agent_challenge");
      expect((await runOf(accepted.runId)).status).toBe("awaiting_agent_challenge");
    });

    it("counts a run it could not close and still closes the rest", async () => {
      const first = await acceptedFixture("prepared", hoursAgo(9));
      const second = await acceptedFixture("prepared", hoursAgo(8));
      let calls = 0;
      const flaky = new Proxy(database.db, {
        get(target, key, receiver) {
          if (key === "transaction" && calls++ === 0)
            return async () => {
              throw new Error("temporary failure");
            };
          return Reflect.get(target, key, receiver);
        },
      });
      expect(await createFinanceChallengeExpiry({ db: flaky, now })(100)).toMatchObject({
        failed: 1,
      });
      const statuses = [await runOf(first.runId), await runOf(second.runId)].map(
        (run) => run.status,
      );
      expect(statuses).toEqual(["awaiting_agent_challenge", "completed_with_questions"]);
    });
  });
  async function scheduledFixture() {
    const f = await fixture();
    const connectionId = randomUUID();
    const [token] = await database.db
      .insert(accessTokens)
      .values({
        userId: f.userId,
        name: "Recovery routine",
        tokenHash: randomUUID(),
        authorizationConnectionId: connectionId,
        scopes: ["finances:maintain"],
      })
      .returning();
    const human: Principal = {
      userId: f.userId,
      actorId: f.userId,
      actorType: "user",
      scopes: new Set(["finances:read", "finances:write"]),
    };
    const hosts = createAutomationHostService({
      db: database.db,
      now,
      encryptionKey: Buffer.alloc(32, 7).toString("base64"),
    });
    const schedule = await hosts.create(human, {
      tenantAuthorizationConnectionId: connectionId,
      label: "Recovery routine",
      requestedScopes: ["finances:maintain"],
      hostSurface: "claude_code_routine",
      trigger: { type: "event", expectedMaximumLatencyMinutes: 15 },
    });
    await hosts.bind(human, schedule.schedule.id, {
      expectedVersion: 1,
      expectedState: "setup_pending",
      hostSurface: "claude_code_routine",
      hostAutomationId: "trig_01ABCDEFGHJKLMNOPQRSTUVW",
    });
    return {
      ...f,
      principal: {
        ...f.principal,
        actorId: required(token).id,
        authorizationConnectionId: connectionId,
      },
      scheduleId: schedule.schedule.id,
    };
  }
  async function preflightRun(userId: string) {
    const [run] = await database.db
      .insert(workspaceMaintenanceRuns)
      .values({
        userId,
        domain: "finances",
        scope: { type: "all_outstanding" },
        rulebookVersion: "legacy-v1",
        status: "blocked",
        checkpoint: { completedStep: "preflight" },
        settledResult: {
          verification: { state: "blocked", freshness: "partial" },
          questions: { total: 10, created: 0 },
        },
      })
      .returning();
    await database.db.insert(workspaceMaintenanceSteps).values({
      runId: required(run).id,
      stepName: "preflight",
      status: "completed",
      attemptClaimId: randomUUID(),
      idempotencyKey: "legacy:preflight",
      safeResult: { freshness: "partial" },
    });
    return required(run);
  }
  it("returns genuine blockers for routine start before recovering an unbound legacy preflight", async () => {
    const f = await scheduledFixture();
    const run = await preflightRun(f.userId);
    const [question] = await database.db
      .insert(financeAgentActionReviews)
      .values({
        userId: f.userId,
        actionKind: "question",
        requestingAgentId: "old-agent",
        fingerprint: randomUUID(),
        privatePayload: { question: { actionKind: "categorization", sourceRefs: [] } },
      })
      .returning();
    const blocked = {
      details: { rulebookVersion: "test-v1" },
      state: "blocked",
      freshness: {
        state: "partial",
        blockers: [
          { code: "plaid_authorization_failed" },
          { code: "legacy_maintenance_unverified" },
        ],
      },
    } as unknown as FinanceStatus;
    f.getFinanceStatus.mockResolvedValue(blocked);
    const input = {
      operation: "start" as const,
      automationScheduleId: f.scheduleId,
      scope: { type: "all_outstanding" as const },
    };
    const blockedResult = await f.service.maintainFinances(input, f.principal);
    expect(financeMaintenancePayloadSchema.parse(blockedResult.data).nextAction?.tool).toBe(
      "get_finance_status",
    );
    expect(blockedResult).toMatchObject({
      outcome: "user_input_required",
      data: {
        run: {
          id: run.id,
          status: "blocked",
          rulebookVersion: "test-v1",
        },
      },
      nextAction: { tool: "get_finance_status" },
    });
    expect(
      await database.db.query.workspaceMaintenanceRuns.findFirst({
        where: eq(workspaceMaintenanceRuns.id, run.id),
      }),
    ).toMatchObject({
      automationScheduleId: null,
      settledResult: run.settledResult,
    });
    expect(
      await database.db.select().from(auditEvents).where(eq(auditEvents.entityId, run.id)),
    ).toEqual([
      expect.objectContaining({ after: { rulebookVersion: "test-v1", status: "blocked" } }),
    ]);
    f.getFinanceStatus.mockResolvedValue({
      ...blocked,
      state: "needs_work",
      freshness: { observedAt: now().toISOString(), state: "current", blockers: [] },
    });
    const started = await f.service.maintainFinances(input, f.principal);
    expect(started).toMatchObject({
      data: { run: { id: run.id, status: "queued", rulebookVersion: "test-v1" } },
      nextAction: { tool: "maintain_finances", arguments: { operation: "resume", runId: run.id } },
    });
    expect(
      await database.db.query.workspaceMaintenanceRuns.findFirst({
        where: eq(workspaceMaintenanceRuns.id, run.id),
      }),
    ).toMatchObject({
      automationScheduleId: f.scheduleId,
      authorizationConnectionId: f.principal.authorizationConnectionId,
    });
    const next = required(started.nextAction);
    await f.service.maintainFinances(
      next.arguments as { operation: "resume"; runId: string },
      f.principal,
    );
    expect(
      await database.db
        .select()
        .from(financeAgentActionReviews)
        .where(eq(financeAgentActionReviews.id, required(question).id)),
    ).toEqual([question]);
    await expect(
      f.service.maintainFinances(
        { operation: "resume", runId: run.id },
        { ...f.principal, authorizationConnectionId: randomUUID() },
      ),
    ).rejects.toMatchObject({ code: "forbidden" });
  });
  async function waitingRun(
    userId: string,
    values: Partial<typeof workspaceMaintenanceRuns.$inferInsert> = {},
  ) {
    const [run] = await database.db
      .insert(workspaceMaintenanceRuns)
      .values({
        userId,
        domain: "finances",
        scope: { type: "all_outstanding" },
        rulebookVersion: "test-v1",
        status: "awaiting_agent_challenge",
        ...values,
      })
      .returning();
    return required(run);
  }
  const idleSince = () => new Date(Date.now() - 20 * 60_000);
  const hostOf = async (runId: string) =>
    database.db.query.workspaceMaintenanceRuns.findFirst({
      columns: { automationScheduleId: true, authorizationConnectionId: true },
      where: eq(workspaceMaintenanceRuns.id, runId),
    });
  it("lets a scheduled host take over a waiting run that nobody hosts", async () => {
    const f = await scheduledFixture();
    const run = await waitingRun(f.userId, { updatedAt: idleSince() });
    const started = await f.service.maintainFinances(
      {
        operation: "start",
        automationScheduleId: f.scheduleId,
        scope: { type: "all_outstanding" },
      },
      f.principal,
    );
    expect(started.data.run).toMatchObject({ id: run.id, status: "awaiting_agent_challenge" });
    expect(await hostOf(run.id)).toEqual({
      automationScheduleId: f.scheduleId,
      authorizationConnectionId: f.principal.authorizationConnectionId,
    });
    expect(
      await database.db.select().from(auditEvents).where(eq(auditEvents.entityId, run.id)),
    ).toEqual([expect.objectContaining({ action: "finance.maintenance_host_adopted" })]);
  });
  it.each(["submitted", "resolved"] as const)(
    "leaves an unhosted run alone once its check is %s",
    async (state) => {
      const f = await scheduledFixture();
      const run = await waitingRun(f.userId, { updatedAt: idleSince() });
      const [candidate] = await database.db
        .insert(financeMaintenanceCandidates)
        .values({ userId: f.userId, runId: run.id, revision: "candidate" })
        .returning();
      await database.db.insert(financeLedgerChallenges).values({
        userId: f.userId,
        runId: run.id,
        candidateId: required(candidate).id,
        candidateRevision: "candidate",
        rubricVersion: "v1",
        cutoff: now(),
        state,
      });
      await expect(
        f.service.maintainFinances(
          {
            operation: "start",
            automationScheduleId: f.scheduleId,
            scope: { type: "all_outstanding" },
          },
          f.principal,
        ),
      ).rejects.toMatchObject({ code: "conflict" });
      expect(await hostOf(run.id)).toEqual({
        automationScheduleId: null,
        authorizationConnectionId: null,
      });
    },
  );
  it("leaves an unhosted run with the agent that just started it", async () => {
    const f = await scheduledFixture();
    const run = await waitingRun(f.userId, { updatedAt: new Date() });
    await expect(
      f.service.maintainFinances(
        {
          operation: "start",
          automationScheduleId: f.scheduleId,
          scope: { type: "all_outstanding" },
        },
        f.principal,
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    expect(await hostOf(run.id)).toMatchObject({ automationScheduleId: null });
  });
  it("prepares every page of evidence in one call", async () => {
    const f = await fixture();
    const run = await waitingRun(f.userId, { status: "queued" });
    const page = (cursor: string) =>
      ({ ...run, status: "queued", checkpoint: { phase: "prepare", cursor } }) as never;
    f.dispatchRun
      .mockResolvedValueOnce(page("a"))
      .mockResolvedValueOnce(page("b"))
      .mockResolvedValueOnce({ ...run, status: "awaiting_agent_challenge" } as never);
    await f.service.maintainFinances({ operation: "resume", runId: run.id }, f.principal);
    expect(f.dispatchRun.mock.calls).toEqual([[run.id], [run.id], [run.id]]);
  });
  it("follows a run that starts over once, then returns it to the agent", async () => {
    const f = await fixture();
    const run = await waitingRun(f.userId, { status: "queued" });
    const queued = (checkpoint: Record<string, unknown>) =>
      ({ ...run, status: "queued", checkpoint: { phase: "prepare", ...checkpoint } }) as never;
    f.dispatchRun
      .mockResolvedValueOnce(queued({ reason: "candidate_drift" }))
      .mockResolvedValueOnce(queued({ cursor: "a" }))
      .mockResolvedValueOnce(queued({ reason: "candidate_drift" }));
    await f.service.maintainFinances({ operation: "resume", runId: run.id }, f.principal);
    expect(f.dispatchRun).toHaveBeenCalledTimes(3);
  });
  it("stops preparing when a page makes no progress or the call has run long enough", async () => {
    const f = await fixture();
    const run = await waitingRun(f.userId, { status: "queued" });
    const page = (cursor: string) =>
      ({ ...run, status: "queued", checkpoint: { phase: "prepare", cursor } }) as never;
    f.dispatchRun.mockResolvedValueOnce(page("a")).mockResolvedValueOnce(page("a"));
    await f.service.maintainFinances({ operation: "resume", runId: run.id }, f.principal);
    expect(f.dispatchRun).toHaveBeenCalledTimes(2);

    f.dispatchRun.mockClear();
    const started = Date.now();
    const clock = vi.spyOn(Date, "now");
    try {
      f.dispatchRun.mockImplementationOnce(async () => {
        clock.mockReturnValue(started + 60_000);
        return page("c");
      });
      await f.service.maintainFinances({ operation: "resume", runId: run.id }, f.principal);
    } finally {
      clock.mockRestore();
    }
    expect(f.dispatchRun).toHaveBeenCalledTimes(1);
  });
  it("carries the same host on to the run that replaces one whose rules changed", async () => {
    const f = await scheduledFixture();
    const host = {
      automationScheduleId: f.scheduleId,
      authorizationConnectionId: required(f.principal.authorizationConnectionId),
    };
    const run = await waitingRun(f.userId, { ...host, status: "queued" });
    let replacementId = "";
    f.dispatchRun.mockImplementationOnce(async () => {
      await database.db
        .update(workspaceMaintenanceRuns)
        .set({ status: "failed_terminal", settledResult: { code: "finance_rulebook_changed" } })
        .where(eq(workspaceMaintenanceRuns.id, run.id));
      replacementId = (await waitingRun(f.userId, { ...host, status: "queued" })).id;
      return null;
    });
    const resumed = await f.service.maintainFinances(
      { operation: "resume", runId: run.id },
      f.principal,
    );
    expect(f.dispatchRun.mock.calls).toEqual([[run.id], [replacementId]]);
    expect(resumed.nextAction).toMatchObject({
      tool: "maintain_finances",
      arguments: { operation: "resume", runId: replacementId },
    });
  });
  it("serializes concurrent starts and resumes and denies other owners and missing scope", async () => {
    const f = await fixture();
    const run = await preflightRun(f.userId);
    const other = await fixture();
    await expect(
      f.service.maintainFinances({ operation: "resume", runId: run.id }, other.principal),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      f.service.maintainFinances(
        { operation: "resume", runId: run.id },
        { ...f.principal, scopes: new Set() },
      ),
    ).rejects.toMatchObject({ code: "forbidden" });
    const results = await Promise.all([
      f.service.maintainFinances(
        { operation: "start", scope: { type: "all_outstanding" } },
        f.principal,
      ),
      f.service.maintainFinances({ operation: "resume", runId: run.id }, f.principal),
    ]);
    expect(results.map((r) => required(r.data.run).id)).toEqual([run.id, run.id]);
    expect(
      await database.db.select().from(auditEvents).where(eq(auditEvents.entityId, run.id)),
    ).toHaveLength(1);
  });
  it.each([
    "later_step",
    "relationship",
    "execution_binding",
    "candidate",
    "snapshot",
    "effect",
    "bound_host",
    "batch",
    "action",
  ])("does not reinterpret legacy %s evidence", async (kind) => {
    const scheduled = kind === "execution_binding" ? await scheduledFixture() : null;
    const f = scheduled ?? (await fixture());
    const run = await preflightRun(f.userId);
    if (kind === "relationship") {
      const [event] = await database.db
        .insert(financeEconomicEvents)
        .values({ userId: f.userId, kind: "transfer", stableKey: randomUUID() })
        .returning();
      await database.db.insert(financeTransactionRelationships).values({
        userId: f.userId,
        economicEventId: required(event).id,
        relationship: "transfer",
        transactionIds: [],
        rationale: "Historical relationship evidence",
        provenance: { maintenanceRunId: run.id },
      });
    }
    if (scheduled) {
      const [candidate] = await database.db
        .insert(financeMaintenanceCandidates)
        .values({ userId: f.userId, runId: run.id, revision: "legacy-candidate" })
        .returning();
      // A binding cannot exist without its exact candidate; do not weaken foreign keys to
      // manufacture an impossible binding-only state just to isolate the redundant guard.
      await database.db.insert(financeMaintenanceExecutionBindings).values({
        userId: f.userId,
        runId: run.id,
        candidateId: required(candidate).id,
        candidateRevision: "legacy-candidate",
        submittedFromRevision: "legacy-submission",
        submissionFingerprint: "legacy-fingerprint",
        originalActorId: scheduled.principal.actorId,
        currentActorId: scheduled.principal.actorId,
        authorizationConnectionId: scheduled.principal.authorizationConnectionId,
        automationScheduleId: scheduled.scheduleId,
        protocolVersion: "v1",
        createdAt: now(),
        updatedAt: now(),
      });
    }
    if (kind === "later_step")
      await database.db.insert(workspaceMaintenanceSteps).values({
        runId: run.id,
        stepName: "prepare",
        status: "completed",
        attemptClaimId: randomUUID(),
        idempotencyKey: "prepare",
        safeResult: {},
      });
    if (kind === "candidate")
      await database.db
        .insert(financeMaintenanceCandidates)
        .values({ userId: f.userId, runId: run.id, revision: "legacy-candidate" });
    if (kind === "batch")
      await database.db.insert(financeConversationBatches).values({
        userId: f.userId,
        runId: run.id,
        cursorKey: "test",
        cutoffSequence: 0n,
        capturedAt: now(),
      });
    if (kind === "action")
      await database.db.insert(financeAgentActionReviews).values({
        userId: f.userId,
        maintenanceRunId: run.id,
        actionKind: "categorization",
        requestingAgentId: "old-agent",
        fingerprint: randomUUID(),
        privatePayload: {},
      });
    if (kind === "snapshot")
      await database.db
        .update(workspaceMaintenanceRuns)
        .set({ sourceSnapshot: {} })
        .where(eq(workspaceMaintenanceRuns.id, run.id));
    if (kind === "bound_host")
      await database.db
        .update(workspaceMaintenanceRuns)
        .set({ authorizationConnectionId: randomUUID() })
        .where(eq(workspaceMaintenanceRuns.id, run.id));
    if (kind === "effect") {
      const [account] = await database.db
        .insert(financeAccounts)
        .values({ userId: f.userId, name: "Cash", institution: "Cash", provider: "manual" })
        .returning();
      const [transaction] = await database.db
        .insert(financeTransactions)
        .values({
          userId: f.userId,
          accountId: required(account).id,
          merchant: "Merchant",
          transactionDate: "2026-09-15",
          amount: 1200,
          direction: "expense",
        })
        .returning();
      await database.db.insert(financeTransactionRevisions).values({
        userId: f.userId,
        transactionId: required(transaction).id,
        version: 1,
        changes: {},
        provenance: { maintenanceRunId: run.id },
      });
    }
    const operation = f.service.maintainFinances(
      { operation: "resume", runId: run.id },
      f.principal,
    );
    if (kind === "bound_host") await expect(operation).rejects.toMatchObject({ code: "forbidden" });
    else
      expect(await operation).toMatchObject({
        data: { run: { status: "blocked", rulebookVersion: "legacy-v1" } },
      });
    expect(
      await database.db.select().from(auditEvents).where(eq(auditEvents.entityId, run.id)),
    ).toHaveLength(0);
  });

  it("recovers a preflight-only legacy run under the current rulebook without answering questions", async () => {
    const f = await fixture();
    const [run] = await database.db
      .insert(workspaceMaintenanceRuns)
      .values({
        userId: f.userId,
        domain: "finances",
        scope: { type: "all_outstanding" },
        rulebookVersion: "legacy-v1",
        status: "blocked",
        checkpoint: { completedStep: "preflight" },
        settledResult: {
          verification: { state: "blocked", freshness: "partial" },
          questions: { total: 10, created: 0 },
        },
      })
      .returning();
    const runId = required(run).id;
    await database.db.insert(workspaceMaintenanceSteps).values({
      runId,
      stepName: "preflight",
      status: "completed",
      attemptClaimId: randomUUID(),
      idempotencyKey: "legacy:preflight",
      safeResult: { freshness: "partial" },
    });
    const recovered = await f.service.maintainFinances({ operation: "resume", runId }, f.principal);
    expect(recovered).toMatchObject({
      outcome: "work_remaining",
      data: {
        run: {
          id: runId,
          status: "queued",
          rulebookVersion: "test-v1",
        },
      },
    });
    expect(
      await database.db
        .select()
        .from(workspaceMaintenanceSteps)
        .where(eq(workspaceMaintenanceSteps.runId, runId)),
    ).toHaveLength(1);
    expect(
      await database.db.select().from(auditEvents).where(eq(auditEvents.entityId, runId)),
    ).toEqual([
      expect.objectContaining({
        action: "finance.maintenance_preflight_recovered",
        userId: f.userId,
      }),
    ]);
    await f.service.maintainFinances({ operation: "resume", runId }, f.principal);
    expect(
      await database.db.select().from(auditEvents).where(eq(auditEvents.entityId, runId)),
    ).toHaveLength(1);
  });

  it("resumes a blocked canonical run only after its evidence blocker is repaired", async () => {
    const f = await fixture();
    const started = await f.service.maintainFinances(
      { operation: "start", scope: { type: "all_outstanding" } },
      f.principal,
    );
    const runId = required(started.data.run).id;
    await database.db
      .update(workspaceMaintenanceRuns)
      .set({ status: "blocked" })
      .where(eq(workspaceMaintenanceRuns.id, runId));
    f.getFinanceStatus.mockResolvedValueOnce({
      details: { rulebookVersion: "test-v1" },
      state: "blocked",
      freshness: { blockers: [{}] },
    } as unknown as FinanceStatus);
    expect(
      await f.service.maintainFinances({ operation: "resume", runId }, f.principal),
    ).toMatchObject({ data: { run: { id: runId, status: "blocked" } } });
    expect(
      await f.service.maintainFinances({ operation: "resume", runId }, f.principal),
    ).toMatchObject({ data: { run: { id: runId, status: "queued" } } });
  });

  describe("scheduled re-check of blocked runs", () => {
    const clearStatus = {
      details: { rulebookVersion: "test-v1" },
      state: "needs_work",
      freshness: { blockers: [] },
    } as unknown as FinanceStatus;
    const parkedAt = () => new Date(Date.now() - 60 * 60_000);
    async function parkedPreflightRun(userId: string, rulebookVersion: string) {
      // The shape of production run 476b94d7: blocked after preflight with questions recorded.
      const [run] = await database.db
        .insert(workspaceMaintenanceRuns)
        .values({
          userId,
          domain: "finances",
          scope: { type: "all_outstanding" },
          rulebookVersion,
          status: "blocked",
          checkpoint: { completedStep: "preflight" },
          settledResult: {
            applied: { transfers: 0, categorizations: 0 },
            questions: { total: 10, created: 0 },
            verification: { state: "blocked", freshness: "partial", duplicateActions: 0 },
          },
          updatedAt: parkedAt(),
        })
        .returning();
      const runId = required(run).id;
      await database.db.insert(workspaceMaintenanceSteps).values({
        runId,
        stepName: "preflight",
        status: "completed",
        attemptClaimId: randomUUID(),
        idempotencyKey: "finance:preflight",
        safeResult: { freshness: "partial" },
      });
      return runId;
    }
    async function sweepClock() {
      let at = new Date("2026-12-16T12:00:00Z");
      const f = await fixture({ now: () => at });
      return {
        ...f,
        advance: () => {
          at = new Date(at.getTime() + 6 * 60_000);
        },
      };
    }
    async function hostBinding(userId: string, state: "active" | "paused") {
      const authorizationConnectionId = randomUUID();
      const [token] = await database.db
        .insert(accessTokens)
        .values({
          userId,
          authorizationConnectionId,
          name: "Finance host",
          tokenHash: randomUUID(),
          scopes: ["finances:maintain"],
        })
        .returning();
      const [schedule] = await database.db
        .insert(automationHostSchedules)
        .values({
          userId,
          authorizationConnectionId,
          schedule: {
            state,
            effectiveScopes: ["finances:maintain"],
          } as unknown as typeof automationHostSchedules.$inferInsert.schedule,
        } as typeof automationHostSchedules.$inferInsert)
        .returning();
      return {
        authorizationConnectionId,
        automationScheduleId: required(schedule).id as string | null,
        tokenId: required(token).id,
      };
    }
    async function bindRun(
      runId: string,
      binding: { authorizationConnectionId: string; automationScheduleId: string | null },
    ) {
      await database.pool.query(
        `UPDATE workspace_maintenance_runs
         SET authorization_connection_id = $2, automation_schedule_id = $3,
             updated_at = NOW() - INTERVAL '1 hour'
         WHERE id = $1`,
        [runId, binding.authorizationConnectionId, binding.automationScheduleId],
      );
    }
    async function runRow(runId: string) {
      const [row] = await database.db
        .select()
        .from(workspaceMaintenanceRuns)
        .where(eq(workspaceMaintenanceRuns.id, runId));
      return required(row);
    }

    it("resumes a parked run in place once its blockers clear, with no manual data change", async () => {
      const f = await sweepClock();
      const runId = await parkedPreflightRun(f.userId, "test-v1");
      f.getFinanceStatus.mockResolvedValue({
        details: { rulebookVersion: "test-v1" },
        state: "blocked",
        freshness: { blockers: [{ code: "legacy_maintenance_unverified" }] },
      } as unknown as FinanceStatus);
      await expect(f.service.resumeClearedBlockedRuns(5)).resolves.toMatchObject({
        evaluated: 1,
        failed: 0,
        resumed: 0,
        superseded: 0,
      });
      expect((await runRow(runId)).status).toBe("blocked");

      // Recording the stated decisions clears the last blocker; the next sweep resumes the run.
      f.getFinanceStatus.mockResolvedValue(clearStatus);
      await expect(f.service.resumeClearedBlockedRuns(5)).resolves.toMatchObject({ evaluated: 0 });
      f.advance();
      await expect(f.service.resumeClearedBlockedRuns(5)).resolves.toEqual({
        evaluated: 1,
        failed: 0,
        resumed: 1,
        superseded: 0,
      });
      expect(await runRow(runId)).toMatchObject({
        status: "queued",
        rulebookVersion: "test-v1",
        checkpoint: { completedStep: "preflight" },
        settledResult: null,
      });
      expect(
        await database.db
          .select()
          .from(workspaceMaintenanceSteps)
          .where(eq(workspaceMaintenanceSteps.runId, runId)),
      ).toHaveLength(1);
      expect(
        await database.db.select().from(auditEvents).where(eq(auditEvents.entityId, runId)),
      ).toEqual([
        expect.objectContaining({
          action: "finance.maintenance_blockers_cleared",
          actorId: "finance-maintenance-scheduler",
          actorType: "system",
          before: { rulebookVersion: "test-v1", status: "blocked" },
          after: { rulebookVersion: "test-v1", status: "queued" },
          userId: f.userId,
        }),
      ]);
      const history = await f.service.getRun(f.userId, runId);
      expect(history.run).toMatchObject({ id: runId, status: "queued" });
    });

    it("rebases a preflight-only run whose rulebook moved on before resuming it", async () => {
      const f = await sweepClock();
      f.getFinanceStatus.mockResolvedValue(clearStatus);
      const runId = await parkedPreflightRun(f.userId, "legacy-v1");
      await expect(f.service.resumeClearedBlockedRuns(5)).resolves.toMatchObject({ resumed: 1 });
      expect(await runRow(runId)).toMatchObject({ status: "queued", rulebookVersion: "test-v1" });
      expect(
        (await database.db.select().from(auditEvents).where(eq(auditEvents.entityId, runId))).map(
          (event) => event.action,
        ),
      ).toEqual(
        expect.arrayContaining([
          "finance.maintenance_preflight_recovered",
          "finance.maintenance_blockers_cleared",
        ]),
      );
    });

    it("supersedes a run whose evidence no longer applies so a fresh canonical run can start", async () => {
      const f = await sweepClock();
      f.getFinanceStatus.mockResolvedValue(clearStatus);
      const [run] = await database.db
        .insert(workspaceMaintenanceRuns)
        .values({
          userId: f.userId,
          domain: "finances",
          scope: { type: "all_outstanding" },
          rulebookVersion: "legacy-v1",
          status: "blocked",
          sourceSnapshot: { captured: true },
          settledResult: { code: "historical_source_missing" },
          updatedAt: parkedAt(),
        })
        .returning();
      const runId = required(run).id;
      await expect(f.service.resumeClearedBlockedRuns(5)).resolves.toEqual({
        evaluated: 1,
        failed: 0,
        resumed: 0,
        superseded: 1,
      });
      expect(await runRow(runId)).toMatchObject({
        status: "failed_terminal",
        rulebookVersion: "legacy-v1",
        settledResult: {
          code: "historical_source_missing",
          recovery: "restart_under_current_rulebook",
        },
      });
      expect(
        await database.db.select().from(auditEvents).where(eq(auditEvents.entityId, runId)),
      ).toEqual([
        expect.objectContaining({
          action: "finance.maintenance_superseded",
          actorType: "system",
          before: { rulebookVersion: "legacy-v1", status: "blocked" },
          after: {
            reason: "rulebook_changed",
            recovery: "restart_under_current_rulebook",
            rulebookVersion: "test-v1",
            status: "failed_terminal",
          },
        }),
      ]);
      const fresh = await f.service.maintainFinances(
        { operation: "start", scope: { type: "all_outstanding" } },
        f.principal,
      );
      expect(fresh.data.run).toMatchObject({ status: "queued", rulebookVersion: "test-v1" });
      expect(fresh.data.run?.id).not.toBe(runId);
    });

    it("supersedes a run blocked on stale evidence instead of resuming it to re-block", async () => {
      const f = await sweepClock();
      f.getFinanceStatus.mockResolvedValue(clearStatus);
      const runId = await parkedPreflightRun(f.userId, "test-v1");
      await database.db
        .update(workspaceMaintenanceRuns)
        .set({ settledResult: { code: "finance_canonical_evidence_changed" } })
        .where(eq(workspaceMaintenanceRuns.id, runId));
      await database.pool.query(
        `UPDATE workspace_maintenance_runs SET updated_at = NOW() - INTERVAL '1 hour' WHERE id = $1`,
        [runId],
      );
      await expect(f.service.resumeClearedBlockedRuns(5)).resolves.toMatchObject({
        resumed: 0,
        superseded: 1,
      });
      expect(await runRow(runId)).toMatchObject({
        status: "failed_terminal",
        settledResult: {
          code: "finance_canonical_evidence_changed",
          recovery: "restart_with_current_evidence",
        },
      });
      expect(
        await database.db.select().from(auditEvents).where(eq(auditEvents.entityId, runId)),
      ).toEqual([
        expect.objectContaining({
          action: "finance.maintenance_superseded",
          after: expect.objectContaining({
            reason: "evidence_changed",
            recovery: "restart_with_current_evidence",
          }),
        }),
      ]);
    });

    it("names the missing owner-only facts when it closes a run parked only on them", async () => {
      const f = await sweepClock();
      f.getFinanceStatus.mockResolvedValue(clearStatus);
      const runId = await parkedPreflightRun(f.userId, "test-v1");
      const fact = (reasons: string[] = []) => ({
        quality: reasons.length ? "unavailable" : "verified",
        reasons,
      });
      const position = (cash: string[] = []) => ({
        revision: `sha256:${"e".repeat(64)}`,
        scope: { accountIds: [], from: "2026-12-01", through: "2026-12-31" },
        facts: {
          cash: fact(cash),
          postedSpend: fact(),
          pendingExposure: fact(),
          committed: fact(["missing_commitments"]),
          protected: fact(["missing_protection_policy"]),
          spendable: fact(["missing_commitments", "missing_protection_policy"]),
          debt: fact(),
          investments: fact(),
          netWorth: fact(),
        },
      });
      await database.db
        .update(workspaceMaintenanceRuns)
        .set({
          settledResult: { code: "finance_position_evidence_unavailable", position: position() },
        })
        .where(eq(workspaceMaintenanceRuns.id, runId));
      await database.pool.query(
        `UPDATE workspace_maintenance_runs SET updated_at = NOW() - INTERVAL '1 hour' WHERE id = $1`,
        [runId],
      );
      await expect(f.service.resumeClearedBlockedRuns(5)).resolves.toMatchObject({
        superseded: 1,
      });
      expect(await runRow(runId)).toMatchObject({
        status: "failed_terminal",
        settledResult: {
          recovery: "needs_person_facts",
          missingFacts: ["commitments", "protection_policy"],
        },
      });
      expect(
        await database.db.select().from(auditEvents).where(eq(auditEvents.entityId, runId)),
      ).toEqual([
        expect.objectContaining({
          after: expect.objectContaining({
            reason: "person_facts_missing",
            recovery: "needs_person_facts",
            missingFacts: ["commitments", "protection_policy"],
          }),
        }),
      ]);

      // Genuinely unavailable evidence is not relabelled as a question for the person.
      const g = await sweepClock();
      g.getFinanceStatus.mockResolvedValue(clearStatus);
      const broken = await parkedPreflightRun(g.userId, "test-v1");
      await database.db
        .update(workspaceMaintenanceRuns)
        .set({
          settledResult: {
            code: "finance_position_evidence_unavailable",
            position: position(["source_unavailable"]),
          },
        })
        .where(eq(workspaceMaintenanceRuns.id, broken));
      await database.pool.query(
        `UPDATE workspace_maintenance_runs SET updated_at = NOW() - INTERVAL '1 hour' WHERE id = $1`,
        [broken],
      );
      await expect(g.service.resumeClearedBlockedRuns(5)).resolves.toMatchObject({
        superseded: 1,
      });
      const brokenRow = await runRow(broken);
      // Restarting on the same evidence would fail again, so the recovery names what is missing.
      expect(brokenRow.settledResult).toMatchObject({
        recovery: "restore_missing_evidence",
        unavailableFacts: ["cash"],
      });
      expect(brokenRow.settledResult).not.toHaveProperty("missingFacts");
    });

    it.each([
      [
        "a parked run that only waits on a confirmation",
        "finance_position_evidence_unavailable",
        true,
        { recovery: "needs_confirmation", confirmations: ["balance_payments"] },
      ],
      [
        "a run with no saved position",
        "finance_position_evidence_unavailable",
        false,
        { recovery: "restore_missing_evidence" },
      ],
      [
        "a run whose budget evidence is missing",
        "finance_budget_evaluation_unavailable",
        false,
        { recovery: "restore_missing_evidence" },
      ],
    ])("closes %s with a next step that can work", async (_name, code, withPosition, expected) => {
      const f = await sweepClock();
      f.getFinanceStatus.mockResolvedValue(clearStatus);
      const runId = await parkedPreflightRun(f.userId, "test-v1");
      const known = { quality: "verified", reasons: [] };
      const inferred = { quality: "qualified", reasons: ["inferred_person_fact"] };
      const position = {
        revision: `sha256:${"e".repeat(64)}`,
        scope: { accountIds: [], from: "2026-12-01", through: "2026-12-31" },
        facts: {
          cash: known,
          postedSpend: known,
          pendingExposure: { quality: "qualified", reasons: ["pending_transactions"] },
          committed: inferred,
          protected: inferred,
          spendable: {
            quality: "unavailable",
            reasons: ["incomplete_evidence", "inferred_person_fact", "pending_transactions"],
          },
          debt: known,
          investments: known,
          netWorth: known,
        },
      };
      await database.db
        .update(workspaceMaintenanceRuns)
        .set({ settledResult: { code, ...(withPosition ? { position } : {}) } })
        .where(eq(workspaceMaintenanceRuns.id, runId));
      await database.pool.query(
        `UPDATE workspace_maintenance_runs SET updated_at = NOW() - INTERVAL '1 hour' WHERE id = $1`,
        [runId],
      );
      await expect(f.service.resumeClearedBlockedRuns(5)).resolves.toMatchObject({
        superseded: 1,
      });
      expect((await runRow(runId)).settledResult).toMatchObject({ code, ...expected });
    });

    it("sends the agent to the confirmation a finished run waits on", async () => {
      const f = await fixture({ now });
      const [run] = await database.db
        .insert(workspaceMaintenanceRuns)
        .values({
          userId: f.userId,
          domain: "finances",
          scope: { type: "all_outstanding" },
          rulebookVersion: "test-v1",
          status: "completed_with_questions",
          settledResult: {
            code: "needs_confirmation",
            confirmations: ["balance_payments"],
            recovery: "needs_confirmation",
          },
        })
        .returning();
      const result = await f.service.maintainFinances(
        { operation: "resume", runId: required(run).id },
        f.principal,
      );
      expect(result).toMatchObject({
        outcome: "user_input_required",
        nextAction: { tool: "explain_finance_upkeep_blocker", arguments: {} },
      });
      expect(result.communication.headline).toContain("left to spend");
    });

    it.each(["correction", "expiration"])(
      "tells the agent current missing facts and suppresses historical replay after %s",
      async (mode) => {
        let clock = now();
        const currentNow = () => clock;
        const f = await fixture({ now: currentNow });
        const owner: Principal = {
          actorType: "user",
          actorId: f.userId,
          userId: f.userId,
          scopes: new Set(["finances:read", "finances:write"]),
        };
        const questions = createFinancePersonFactQuestions({ db: database.db, now: currentNow });
        const facts = createFinancePersonFactsService({
          db: database.db,
          now: currentNow,
          questions,
        });
        await questions.raise(f.userId, ["commitments", "protection_policy"]);
        const [run] = await database.db
          .insert(workspaceMaintenanceRuns)
          .values({
            userId: f.userId,
            domain: "finances",
            scope: { type: "all_outstanding" },
            rulebookVersion: "test-v1",
            status: "completed_with_questions",
            settledResult: {
              code: "needs_person_facts",
              recovery: "needs_person_facts",
              missingFacts: ["commitments", "protection_policy"],
            },
          })
          .returning();
        const result = await f.service.maintainFinances(
          { operation: "resume", runId: required(run).id },
          f.principal,
        );
        expect(result).toMatchObject({
          outcome: "user_input_required",
          nextAction: { tool: "explain_finance_upkeep_blocker", arguments: {} },
        });
        expect(result.nextAction?.reason).toContain("commitments, protection_policy");
        expect(result.communication.headline).toContain("commitments, protection_policy");
        expect(result.nextAction?.reason).toContain("Read current facts and revisions first");
        expect(result.nextAction?.reason).toContain("get_finance_person_facts");
        expect(result.nextAction?.reason).toContain("basis and expectedRevision");
        expect(result.nextAction?.reason).toContain("Only authenticated owner confirmation");
        expect(result.nextAction?.reason).toContain("suppressed question");
        expect(result.nextAction?.reason).not.toContain("statedByPerson");
        expect(result.communication.headline).not.toContain("waiting on facts only the person");
        expect(result.communication.headline).not.toMatch(/period review/u);
        if (mode === "correction") {
          await facts.set(owner, {
            facts: [{ fact: "commitments", amountCents: 0, expectedRevision: null }],
          });
          const partial = await f.service.maintainFinances(
            { operation: "resume", runId: required(run).id },
            f.principal,
          );
          expect(partial.nextAction?.reason).toContain("(protection_policy)");
          await facts.set(owner, {
            facts: [{ fact: "protection_policy", amountCents: 0, expectedRevision: null }],
          });
        } else {
          clock = new Date(clock.getTime() + 14 * 86400000);
        }
        const replay = await f.service.maintainFinances(
          { operation: "resume", runId: required(run).id },
          f.principal,
        );
        expect(replay.outcome).not.toBe("user_input_required");
        expect(replay.nextAction).toBeUndefined();
        expect(replay.data.run?.settledResult).toMatchObject({ recovery: "needs_person_facts" });
      },
    );

    it("leaves an unsupported-scope block for its owner", async () => {
      const f = await sweepClock();
      f.getFinanceStatus.mockResolvedValue(clearStatus);
      const runId = await parkedPreflightRun(f.userId, "test-v1");
      await database.pool.query(
        `UPDATE workspace_maintenance_runs
         SET settled_result = '{"code":"finance_position_scope_unsupported"}'::jsonb,
             updated_at = NOW() - INTERVAL '1 hour'
         WHERE id = $1`,
        [runId],
      );
      await expect(f.service.resumeClearedBlockedRuns(5)).resolves.toMatchObject({
        evaluated: 1,
        resumed: 0,
        superseded: 0,
      });
      expect((await runRow(runId)).status).toBe("blocked");
    });

    it("resumes a host-bound run only while its host grant is live", async () => {
      const f = await sweepClock();
      f.getFinanceStatus.mockResolvedValue(clearStatus);
      const live = await hostBinding(f.userId, "active");
      const liveRunId = await parkedPreflightRun(f.userId, "test-v1");
      await bindRun(liveRunId, live);
      await expect(f.service.resumeClearedBlockedRuns(5)).resolves.toMatchObject({
        resumed: 1,
        superseded: 0,
      });
      expect((await runRow(liveRunId)).status).toBe("queued");

      for (const lapse of ["paused", "token_revoked", "half_bound"] as const) {
        const g = await sweepClock();
        g.getFinanceStatus.mockResolvedValue(clearStatus);
        const binding = await hostBinding(g.userId, lapse === "paused" ? "paused" : "active");
        if (lapse === "token_revoked")
          await database.db
            .update(accessTokens)
            .set({ revokedAt: new Date() })
            .where(eq(accessTokens.id, binding.tokenId));
        const runId = await parkedPreflightRun(g.userId, "test-v1");
        await bindRun(
          runId,
          lapse === "half_bound" ? { ...binding, automationScheduleId: null } : binding,
        );
        await expect(g.service.resumeClearedBlockedRuns(5)).resolves.toMatchObject({
          resumed: 0,
          superseded: 1,
        });
        expect(
          await database.db.select().from(auditEvents).where(eq(auditEvents.entityId, runId)),
        ).toEqual([
          expect.objectContaining({
            after: expect.objectContaining({ reason: "host_authority_lapsed" }),
          }),
        ]);
      }
    });

    it("leaves fresh, foreign-domain and unclear runs alone and isolates a failing re-check", async () => {
      const f = await sweepClock();
      const other = await fixture();
      const failingRunId = await parkedPreflightRun(other.userId, "test-v1");
      const [fresh] = await database.db
        .insert(workspaceMaintenanceRuns)
        .values({
          userId: f.userId,
          domain: "finances",
          scope: { type: "all_outstanding" },
          rulebookVersion: "test-v1",
          status: "blocked",
        })
        .returning();
      await database.db.insert(workspaceMaintenanceRuns).values({
        userId: f.userId,
        domain: "mail",
        scope: { type: "all_outstanding" },
        rulebookVersion: "mail-v1",
        status: "blocked",
        updatedAt: parkedAt(),
      });
      f.getFinanceStatus.mockRejectedValue(new Error("status unavailable"));
      // Older suites may leave parked runs behind; every one evaluated here fails its status read.
      const sweep = await f.service.resumeClearedBlockedRuns(100);
      expect(sweep).toMatchObject({ resumed: 0, superseded: 0 });
      expect(sweep.failed).toBe(sweep.evaluated);
      expect(sweep.evaluated).toBeGreaterThanOrEqual(1);
      expect((await runRow(failingRunId)).status).toBe("blocked");
      expect((await runRow(required(fresh).id)).status).toBe("blocked");
    });
  });
});
