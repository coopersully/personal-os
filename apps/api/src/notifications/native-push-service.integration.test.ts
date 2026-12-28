import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  attentionItems,
  createDatabaseClient,
  type DatabaseClient,
  financeAccounts,
  financeAgentActionReviews,
  financeConversations,
  financeMaintenanceCandidates,
  financeReviewCases,
  financeTransactions,
  mailWorkspaceSettings,
  managedMailStatuses,
  migrateDatabase,
  nativePushCharges,
  nativePushDeliveries,
  nativePushDevices,
  nativePushEvents,
  notificationPreferences,
  sessions,
  users,
  workspaceChatMessages,
  workspaceMaintenanceRuns,
} from "@personal-os/database";
import { defaultNotificationPreferences } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq, sql } from "drizzle-orm";
import { insertFinanceChatMessages } from "../finance/chat-messages.js";
import { createFinanceContextualQuestionService } from "../finance/contextual-question-service.js";
import { issueMaintenanceReviewQuestion } from "../finance/review-action-service.js";
import type { Principal } from "../types.js";
import { createNativePushRuntime } from "./native-push-runtime.js";
import {
  createNativePushService,
  enqueueNativePushEvent,
  NATIVE_PUSH_DAILY_LIMIT,
  NATIVE_PUSH_HOURLY_LIMIT,
} from "./native-push-service.js";
import type { NativePushProviderResult } from "./native-push-transport.js";

// The runtime also discovers the daily morning briefing for any account whose local morning has
// arrived. These Finance and Mail cases pin its clock to a UTC evening so a run between 07:30 and
// 10:30 UTC does not add a briefing event; the morning briefing has its own integration suite.
const outsideMorning = () => new Date("2026-12-07T20:00:00.000Z");

describe.sequential("private native Finance delivery", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  const baseline = new Date(new Date().setUTCHours(14, 0, 0, 0));
  let clock = baseline;
  const config = {
    enabled: true,
    teamId: "TESTTEAM00",
    keyId: "TESTKEY000",
    privateKey: "unused",
    topic: "app.personal-os.mobile",
    environment: "production" as const,
  };
  const encryptionKey = Buffer.alloc(32, 9).toString("base64");
  let providerResult: NativePushProviderResult = "accepted";
  const transport = vi.fn(
    async (_input: Parameters<import("./native-push-transport.js").NativePushTransport>[0]) =>
      providerResult,
  );
  const service = () =>
    createNativePushService({
      appBaseUrl: "https://app.example.com",
      db: database.db,
      encryptionKey,
      config,
      transport,
      now: () => clock,
    });
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
  }, 60_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });
  beforeEach(async () => {
    await database.db.delete(users);
    transport.mockClear();
    providerResult = "accepted";
    clock = baseline;
  });
  async function owner() {
    const id = randomUUID(),
      sessionId = randomUUID();
    await database.db.insert(users).values({
      id,
      email: `${id}@example.com`,
      displayName: "Push",
      passwordHash: "unused",
      planningTimezone: "UTC",
    });
    await database.db.insert(sessions).values({
      id: sessionId,
      userId: id,
      tokenHash: randomUUID(),
      expiresAt: new Date(baseline.getTime() + 7 * 86_400_000),
    });
    const principal: Principal = {
      userId: id,
      actorId: id,
      actorType: "user",
      sessionId,
      scopes: new Set(),
    };
    return principal;
  }
  function deviceInput(installationId = randomUUID(), token = "ab".repeat(32)) {
    return { installationId, token, environment: "production" as const, financeEnabled: true };
  }
  async function event(principal: Principal, createdAt = clock) {
    const id = randomUUID();
    await database.db.insert(workspaceMaintenanceRuns).values({
      id,
      userId: principal.userId,
      domain: "finances",
      status: "blocked",
      scope: { type: "all_outstanding" },
      rulebookVersion: "1",
      createdAt,
      updatedAt: createdAt,
    });
    await database.db.transaction((tx) =>
      enqueueNativePushEvent(tx, {
        userId: principal.userId,
        sourceId: id,
        sourceType: "maintenance_run",
        kind: "attention",
        sourceRevision: "blocked",
        createdAt,
      }),
    );
    const row = (await database.db.select().from(nativePushEvents))[0];
    if (!row) throw new Error("missing event");
    return row;
  }
  it("opens agent replies in the dedicated Mail chat and suppresses replies whose source disappears", async () => {
    const principal = await owner();
    const input = { ...deviceInput(), mailEnabled: true, financeEnabled: false };
    await service().register(principal, input);
    await database.db
      .insert(mailWorkspaceSettings)
      .values({ userId: principal.userId, notifyAgentReply: true });
    const questionId = randomUUID();
    const replyId = randomUUID();
    const channel = { userId: principal.userId, workspace: "mail" as const };
    await database.db
      .insert(workspaceChatMessages)
      .values({ ...channel, id: questionId, body: "Review this." });
    await database.db.insert(workspaceChatMessages).values({
      ...channel,
      id: replyId,
      replyTo: questionId,
      body: "Private reply",
      authorKind: "agent",
    });
    await database.db.transaction((tx) =>
      enqueueNativePushEvent(tx, {
        userId: principal.userId,
        sourceId: replyId,
        sourceRevision: replyId,
        sourceType: "mail_chat",
        kind: "reply",
        createdAt: clock,
      }),
    );
    await service().dispatch();
    const payload = transport.mock.calls[0]?.[0].payload;
    if (!payload) throw new Error("Expected a Mail reply notification");
    expect(payload.aps["filter-criteria"]).toBe("mail.agent");
    expect(JSON.stringify(payload)).not.toContain("Private reply");
    expect(await service().resolve(principal, payload.eventId, input.installationId)).toMatchObject(
      { destination: "mail_chat" },
    );
    await database.db.delete(workspaceChatMessages).where(eq(workspaceChatMessages.id, replyId));
    await expect(
      service().resolve(principal, payload.eventId, input.installationId),
    ).rejects.toMatchObject({ code: "not_found" });
  });
  it("sends Mail summaries with Finance off and checks Mail opt-out again at tap time", async () => {
    const principal = await owner();
    const input = { ...deviceInput(), financeEnabled: false, mailEnabled: true };
    const registered = await service().register(principal, input);
    await database.db
      .insert(mailWorkspaceSettings)
      .values({ userId: principal.userId, notifySummary: true });
    await database.db
      .insert(managedMailStatuses)
      .values({ userId: principal.userId, writtenAt: clock, message: "private summary" });
    const source = {
      sourceId: principal.userId,
      userId: principal.userId,
      sourceType: "mail_summary" as const,
      kind: "activity" as const,
      sourceRevision: clock.toISOString(),
      createdAt: clock,
    };
    await database.db.transaction((tx) => enqueueNativePushEvent(tx, source));
    await database.db.transaction((tx) => enqueueNativePushEvent(tx, source));
    await service().dispatch();
    expect(transport).toHaveBeenCalledTimes(1);
    const payload = transport.mock.calls[0]?.[0].payload;
    expect(payload).toMatchObject({
      kind: "mail",
      audience: registered.audience,
      aps: { alert: { body: "Your inbox summary is ready." }, "filter-criteria": "mail.summary" },
    });
    expect(JSON.stringify(payload)).not.toContain("private summary");
    if (!payload) throw new Error("Expected a Mail notification");
    const eventId = payload.eventId;
    expect(await service().resolve(principal, eventId, input.installationId)).toMatchObject({
      destination: "mail_summary",
    });
    await database.db
      .update(mailWorkspaceSettings)
      .set({ notifySummary: false })
      .where(eq(mailWorkspaceSettings.userId, principal.userId));
    await expect(service().resolve(principal, eventId, input.installationId)).rejects.toMatchObject(
      { code: "not_found" },
    );
  });
  it("alerts a Finances-only account about Finances alone, and stops when that is taken away", async () => {
    const principal = await owner();
    const grant = (workspaceGrants: ("finances" | "tasks")[]) =>
      database.db.update(users).set({ workspaceGrants }).where(eq(users.id, principal.userId));
    await grant(["finances"]);
    await service().register(principal, { ...deviceInput(), mailEnabled: true });
    await database.db
      .insert(mailWorkspaceSettings)
      .values({ userId: principal.userId, notifySummary: true });
    for (const sourceType of ["mail_summary", "today_briefing"] as const)
      await database.db.transaction((tx) =>
        enqueueNativePushEvent(tx, {
          userId: principal.userId,
          sourceId: principal.userId,
          sourceType,
          kind: "activity",
          sourceRevision: clock.toISOString(),
          createdAt: clock,
        }),
      );
    expect(await database.db.select().from(nativePushEvents)).toEqual([]);
    await event(principal);
    await grant(["tasks"]);
    await service().dispatch();
    expect(transport).not.toHaveBeenCalled();
    expect((await database.db.select().from(nativePushDeliveries))[0]?.state).toBe("suppressed");
  });
  it("encrypts tokens, preserves enrollment identity on replay, dedupes and sends only private IDs", async () => {
    const principal = await owner(),
      input = deviceInput();
    const first = await service().register(principal, input);
    expect(await service().register(principal, input)).toEqual(first);
    const source = await event(principal);
    await database.db.transaction((tx) =>
      enqueueNativePushEvent(tx, {
        userId: principal.userId,
        sourceId: source.sourceId,
        sourceType: "maintenance_run",
        kind: "attention",
        sourceRevision: "blocked",
        createdAt: clock,
      }),
    );
    expect(await database.db.select().from(nativePushDeliveries)).toHaveLength(1);
    const stored = (await database.db.select().from(nativePushDevices))[0];
    expect(JSON.stringify(stored)).not.toContain(input.token);
    await service().dispatch();
    expect(transport).toHaveBeenCalledTimes(1);
    expect(transport.mock.calls[0]?.[0].payload.aps["filter-criteria"]).toBe("finance");
    expect(await service().resolve(principal, source.id, input.installationId)).toMatchObject({
      audience: first.audience,
      destination: "finance_attention",
    });
    expect((await database.db.select().from(nativePushDeliveries))[0]?.state).toBe("accepted");
  });
  it("isolates owners, agents, revoked sessions and stale owner-switch audiences", async () => {
    const a = await owner(),
      b = await owner(),
      input = deviceInput();
    await service().register(a, input);
    const source = await event(a);
    await expect(service().register({ ...a, actorType: "agent" }, input)).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(service().resolve(b, source.id, input.installationId)).rejects.toMatchObject({
      code: "not_found",
    });
    await service().register(b, input);
    await service().dispatch();
    expect(transport).not.toHaveBeenCalled();
    await database.db.delete(sessions).where(eq(sessions.id, String(b.sessionId)));
    await expect(service().register(b, input)).rejects.toMatchObject({ code: "unauthorized" });
    expect(await database.db.select().from(nativePushDevices)).toHaveLength(0);
  });
  it("rolls back publication and does not enroll devices into historical events", async () => {
    const principal = await owner();
    await event(principal);
    await service().register(principal, deviceInput());
    expect(await database.db.select().from(nativePushDeliveries)).toHaveLength(0);
    await expect(
      database.db.transaction(async (tx) => {
        await enqueueNativePushEvent(tx, {
          userId: principal.userId,
          sourceId: randomUUID(),
          kind: "reply",
          sourceRevision: "1",
          createdAt: clock,
        });
        throw new Error("rollback");
      }),
    ).rejects.toThrow("rollback");
    expect(await database.db.select().from(nativePushEvents)).toHaveLength(1);
  });
  it("fences unknown outcomes, bounds explicit rejection retries and invalidates tokens", async () => {
    const principal = await owner();
    await service().register(principal, deviceInput());
    await event(principal);
    providerResult = "uncertain";
    await service().dispatch();
    clock = new Date(clock.getTime() + 120000);
    await service().dispatch();
    expect(transport).toHaveBeenCalledTimes(1);
    await database.db.delete(nativePushEvents);
    await database.db.delete(workspaceMaintenanceRuns);
    await event(principal);
    providerResult = "retryable";
    for (let i = 0; i < 4; i++) {
      await service().dispatch();
      clock = new Date(clock.getTime() + 120000);
    }
    expect((await database.db.select().from(nativePushDeliveries))[0]).toMatchObject({
      state: "failed",
      attempts: 3,
    });
    await database.db.delete(nativePushEvents);
    await database.db.delete(workspaceMaintenanceRuns);
    await event(principal);
    providerResult = "invalid_token";
    await service().dispatch();
    expect((await database.db.select().from(nativePushDevices))[0]?.financeEnabled).toBe(false);
  });
  it("recovers process loss without replay and suppresses expired or resolved sources", async () => {
    const principal = await owner();
    await service().register(principal, deviceInput());
    await event(principal);
    await database.db
      .update(nativePushDeliveries)
      .set({ state: "submitting", leaseUntil: new Date(clock.getTime() - 1) });
    await service().dispatch();
    expect((await database.db.select().from(nativePushDeliveries))[0]?.state).toBe("uncertain");
    expect(transport).not.toHaveBeenCalled();
    await database.db.delete(nativePushEvents);
    await database.db.delete(workspaceMaintenanceRuns);
    const source = await event(principal);
    clock = new Date(clock.getTime() + 86_400_001);
    await service().dispatch();
    expect(transport).not.toHaveBeenCalled();
    clock = baseline;
    await database.db.delete(nativePushEvents);
    await database.db.delete(workspaceMaintenanceRuns);
    await event(principal);
    await database.db.update(workspaceMaintenanceRuns).set({ status: "completed" });
    await service().dispatch();
    expect(transport).not.toHaveBeenCalled();
    await expect(
      service().resolve(principal, source.id, deviceInput().installationId),
    ).rejects.toMatchObject({ code: "not_found" });
  });
  it("discovers canonical current work without repeated unchanged-blocker pushes", async () => {
    const principal = await owner();
    await service().register(principal, deviceInput());
    await event(principal);
    await database.db.delete(nativePushEvents);
    const runtime = createNativePushRuntime({
      db: database.db,
      enabled: () => true,
      dispatch: service().dispatch,
      now: outsideMorning,
    });
    await runtime.run();
    await runtime.run();
    expect(transport).toHaveBeenCalledTimes(1);
    runtime.quiesce();
    expect(runtime.run()).toBeNull();
    await runtime.waitForIdle();
  });
  it("honors opt-out and quiet hours without exhausting provider attempts", async () => {
    const principal = await owner(),
      input = deviceInput();
    await service().register(principal, input);
    await event(principal);
    await database.db.insert(notificationPreferences).values({
      userId: principal.userId,
      scope: "finances",
      revision: 1,
      preferences: {
        ...defaultNotificationPreferences,
        quietMode: "window",
        quietStartMinute: 0,
        quietEndMinute: 1439,
      },
    });
    for (let i = 0; i < 5; i++) {
      await service().dispatch();
      clock = new Date(clock.getTime() + 120000);
    }
    expect(transport).not.toHaveBeenCalled();
    expect((await database.db.select().from(nativePushDeliveries))[0]).toMatchObject({
      state: "pending",
      attempts: 0,
      outcomeCode: "quiet_hours",
    });
    await service().disable(principal, input.installationId);
    await service().dispatch();
    expect(transport).not.toHaveBeenCalled();
    expect((await database.db.select().from(nativePushDeliveries))[0]?.state).toBe("suppressed");
  });
  it("rejects unavailable delivery and wrong environments and serializes concurrent enrollment", async () => {
    const principal = await owner(),
      input = deviceInput();
    const disabled = createNativePushService({
      appBaseUrl: "https://app.example.com",
      db: database.db,
      encryptionKey,
      config: { ...config, enabled: false },
      transport,
      now: () => clock,
    });
    await expect(disabled.register(principal, input)).rejects.toMatchObject({
      code: "service_unavailable",
    });
    await expect(
      service().register(principal, { ...input, environment: "sandbox" }),
    ).rejects.toMatchObject({ code: "invalid_request" });
    const [a, b] = await Promise.all([
      service().register(principal, input),
      service().register(principal, input),
    ]);
    expect(a).toEqual(b);
    expect(await database.db.select().from(nativePushDevices)).toHaveLength(1);
    await service().register(principal, deviceInput(randomUUID(), input.token));
    expect(await database.db.select().from(nativePushDevices)).toHaveLength(1);
  });
  it("locks session revocation and device rebinding while provider submission is in flight", async () => {
    const principal = await owner(),
      input = deviceInput();
    await service().register(principal, input);
    await event(principal);
    let release: (result: NativePushProviderResult) => void = () => {};
    let started: () => void = () => {};
    const begun = new Promise<void>((resolve) => {
      started = resolve;
    });
    const result = new Promise<NativePushProviderResult>((resolve) => {
      release = resolve;
    });
    const active = createNativePushService({
      appBaseUrl: "https://app.example.com",
      db: database.db,
      encryptionKey,
      config,
      now: () => clock,
      transport: async () => {
        started();
        return result;
      },
    });
    const dispatch = active.dispatch();
    await begun;
    try {
      await expect(
        database.db.transaction((tx) =>
          tx.execute(
            sql`SELECT id FROM sessions WHERE id=${String(principal.sessionId)}::uuid FOR UPDATE NOWAIT`,
          ),
        ),
      ).rejects.toThrow();
      await expect(
        database.db.transaction((tx) =>
          tx.execute(
            sql`SELECT id FROM native_push_devices WHERE installation_id=${input.installationId}::uuid FOR UPDATE NOWAIT`,
          ),
        ),
      ).rejects.toThrow();
    } finally {
      release("accepted");
    }
    await dispatch;
    await database.db.delete(sessions).where(eq(sessions.id, String(principal.sessionId)));
    await expect(active.register(principal, input)).rejects.toMatchObject({ code: "unauthorized" });
  });
  it.each(["question", "categorize_transaction"])(
    "resolves pending %s to the typed actionable source without exposing private payloads",
    async (actionKind) => {
      const key = actionKind === "question" ? "question" : "approval";
      const principal = await owner(),
        input = deviceInput(),
        sourceId = randomUUID();
      await service().register(principal, input);
      await database.db.insert(financeAgentActionReviews).values({
        id: sourceId,
        userId: principal.userId,
        requestingAgentId: randomUUID(),
        actionKind,
        privatePayload: { secret: "must-not-leak" },
        fingerprint: randomUUID(),
        createdAt: clock,
        updatedAt: clock,
      });
      await database.db.transaction((tx) =>
        enqueueNativePushEvent(tx, {
          userId: principal.userId,
          sourceId,
          sourceType: "action_review",
          kind: "attention",
          sourceRevision: "pending",
          createdAt: clock,
        }),
      );
      const [push] = await database.db.select().from(nativePushEvents);
      if (!push) throw new Error("missing event");
      await service().dispatch();
      const resolved = await service().resolve(principal, push.id, input.installationId);
      expect(resolved).toMatchObject({
        destination: "finance_attention",
        detail: {
          title:
            actionKind === "question"
              ? "A Finance question needs your answer"
              : "An agent action needs your approval",
          status: "pending",
          webPath: `/finances/review?${key}=${sourceId}`,
          webUrl: `https://app.example.com/finances/review?${key}=${sourceId}`,
        },
      });
      expect(resolved.detail?.summary).toContain(
        actionKind === "question" ? "Answer this question" : "categorize transaction",
      );
      expect(JSON.stringify(resolved)).not.toContain("must-not-leak");
      const other = await owner();
      await expect(service().resolve(other, push.id, input.installationId)).rejects.toMatchObject({
        code: "not_found",
      });
      await database.db
        .update(financeAgentActionReviews)
        .set({ status: "dismissed" })
        .where(eq(financeAgentActionReviews.id, sourceId));
      await expect(
        service().resolve(principal, push.id, input.installationId),
      ).rejects.toMatchObject({ code: "not_found" });
    },
  );
  it("bounds discovery to 25, resumes the cursor and honors disabled delivery", async () => {
    const principal = await owner(),
      input = deviceInput();
    await service().register(principal, input);
    const ids = Array.from({ length: 26 }, () => randomUUID()).sort();
    await database.db.insert(workspaceMaintenanceRuns).values(
      ids.map((id) => ({
        id,
        userId: principal.userId,
        domain: "finances" as const,
        status: "completed" as const,
        scope: { type: "all_outstanding" as const },
        rulebookVersion: "1",
        createdAt: clock,
        updatedAt: clock,
      })),
    );
    let enabled = false;
    const runtime = createNativePushRuntime({
      db: database.db,
      enabled: () => enabled,
      dispatch: service().dispatch,
      now: outsideMorning,
    });
    await runtime.run();
    expect(transport).not.toHaveBeenCalled();
    enabled = true;
    await runtime.run();
    expect(await database.db.select().from(nativePushEvents)).toHaveLength(25);
    await runtime.run();
    expect(await database.db.select().from(nativePushEvents)).toHaveLength(26);
    // Discovery still records all 26, but the person's ceiling lets only the first few through.
    expect(transport).toHaveBeenCalledTimes(NATIVE_PUSH_HOURLY_LIMIT);
    expect(
      (await database.db.select().from(nativePushDeliveries)).filter(
        (delivery) => delivery.outcomeCode === "push_budget_exhausted",
      ),
    ).toHaveLength(26 - NATIVE_PUSH_HOURLY_LIMIT);
    // Only a delivered push opens its source; a suppressed one is never shown to the person.
    const [delivered] = (await database.db.select().from(nativePushDeliveries)).filter(
      (delivery) => delivery.state === "accepted",
    );
    if (!delivered) throw new Error("missing delivered completion");
    expect(
      await service().resolve(principal, delivered.eventId, input.installationId),
    ).toMatchObject({
      destination: "finance_activity",
    });
  });

  it("caps pushes per person per hour and per day and never sends the overflow later", async () => {
    const principal = await owner();
    await service().register(principal, deviceInput());
    async function burst(count: number) {
      for (let index = 0; index < count; index++) {
        const id = randomUUID();
        await database.db.insert(workspaceMaintenanceRuns).values({
          id,
          userId: principal.userId,
          domain: "finances",
          // A terminal status: only one open run per person and domain may exist at a time.
          status: "completed",
          scope: { type: "all_outstanding" },
          rulebookVersion: "1",
          createdAt: clock,
          updatedAt: clock,
        });
        await database.db.transaction((tx) =>
          enqueueNativePushEvent(tx, {
            userId: principal.userId,
            sourceId: id,
            sourceType: "maintenance_run",
            kind: "activity",
            sourceRevision: "completed",
            createdAt: clock,
          }),
        );
      }
      await service().dispatch();
    }
    await burst(NATIVE_PUSH_HOURLY_LIMIT + 3);
    expect(transport).toHaveBeenCalledTimes(NATIVE_PUSH_HOURLY_LIMIT);
    const suppressed = (await database.db.select().from(nativePushDeliveries)).filter(
      (delivery) => delivery.state === "suppressed",
    );
    expect(suppressed).toHaveLength(3);
    expect(suppressed.every((delivery) => delivery.outcomeCode === "push_budget_exhausted")).toBe(
      true,
    );
    // Suppressed is final: later passes do not deliver the overflow.
    clock = new Date(clock.getTime() + 2 * 3_600_000);
    await service().dispatch();
    expect(transport).toHaveBeenCalledTimes(NATIVE_PUSH_HOURLY_LIMIT);
    // A new hour reopens the hourly window until the daily ceiling is reached.
    while (transport.mock.calls.length < NATIVE_PUSH_DAILY_LIMIT) {
      clock = new Date(clock.getTime() + 3_600_000);
      await burst(NATIVE_PUSH_HOURLY_LIMIT);
    }
    clock = new Date(clock.getTime() + 3_600_000);
    await burst(1);
    expect(transport).toHaveBeenCalledTimes(NATIVE_PUSH_DAILY_LIMIT);
  });

  it("shares the last hourly push across overlapping workers on different sessions", async () => {
    const principal = await owner();
    const { userId } = principal;
    await service().register(principal, deviceInput());
    const sessionId = randomUUID();
    await database.db.insert(sessions).values({
      id: sessionId,
      userId,
      tokenHash: randomUUID(),
      expiresAt: new Date(clock.getTime() + 86_400_000),
    });
    await service().register(
      { ...principal, sessionId },
      {
        ...deviceInput(randomUUID(), "cd".repeat(32)),
        financeEnabled: false,
        mailEnabled: true,
      },
    );
    await database.db.insert(nativePushCharges).values(
      Array.from({ length: NATIVE_PUSH_HOURLY_LIMIT - 1 }, () => ({
        eventId: randomUUID(),
        userId,
        chargedAt: clock,
      })),
    );
    await event(principal);
    clock = new Date(clock.getTime() + 1_000);
    await database.db.insert(mailWorkspaceSettings).values({ userId, notifySummary: true });
    await database.db
      .insert(managedMailStatuses)
      .values({ userId, writtenAt: clock, message: "summary" });
    await database.db.transaction((tx) =>
      enqueueNativePushEvent(tx, {
        userId,
        sourceId: userId,
        sourceType: "mail_summary",
        kind: "activity",
        sourceRevision: clock.toISOString(),
        createdAt: clock,
      }),
    );

    const other = await owner();
    await service().register(other, deviceInput(randomUUID(), "ef".repeat(32)));
    await event(other);
    // The first charge is still uncommitted when another worker claims the other device.
    let concurrentCalls = 0;
    transport.mockImplementationOnce(async () => {
      await service().dispatch();
      concurrentCalls = transport.mock.calls.length;
      return "accepted" as const;
    });
    await service().dispatch();
    expect(concurrentCalls).toBe(2);
    expect(transport.mock.calls.map(([call]) => call.payload.kind)).toEqual(["finance", "finance"]);
    expect(await database.db.select().from(nativePushDeliveries)).toContainEqual(
      expect.objectContaining({ state: "pending", attempts: 0, outcomeCode: "push_budget_busy" }),
    );
    clock = new Date(clock.getTime() + 60_000);
    await service().dispatch();
    const charges = await database.db.select().from(nativePushCharges);
    expect(charges.filter((row) => row.userId === userId)).toHaveLength(NATIVE_PUSH_HOURLY_LIMIT);
    expect(charges.filter((row) => row.userId === other.userId)).toHaveLength(1);
    expect(await database.db.select().from(nativePushDeliveries)).toContainEqual(
      expect.objectContaining({ state: "suppressed", outcomeCode: "push_budget_exhausted" }),
    );
    clock = new Date(clock.getTime() + 3_600_000);
    await service().dispatch();
    expect(transport).toHaveBeenCalledTimes(2);
  });

  it("charges one push once when the same event reaches two devices", async () => {
    const principal = await owner();
    await service().register(principal, deviceInput());
    await service().register(principal, deviceInput(randomUUID(), "cd".repeat(32)));
    const source = await event(principal);
    await service().dispatch();
    expect(transport.mock.calls.map(([call]) => call.payload.eventId)).toEqual([
      source.id,
      source.id,
    ]);
    expect(await database.db.select().from(nativePushCharges)).toMatchObject([
      { eventId: source.id },
    ]);
  });

  it("sends one alert for a burst of Finance questions, then another for later news", async () => {
    const principal = await owner();
    await service().register(principal, deviceInput());
    async function questions(count: number) {
      for (let index = 0; index < count; index++) {
        const id = randomUUID();
        await database.db.insert(workspaceMaintenanceRuns).values({
          id,
          userId: principal.userId,
          domain: "finances",
          status: "failed_terminal",
          scope: { type: "all_outstanding" },
          rulebookVersion: "1",
          createdAt: clock,
          updatedAt: clock,
        });
        await database.db.transaction((tx) =>
          enqueueNativePushEvent(tx, {
            userId: principal.userId,
            sourceId: id,
            sourceType: "maintenance_run",
            kind: "attention",
            sourceRevision: "failed_terminal",
            createdAt: clock,
          }),
        );
      }
      await service().dispatch();
    }
    await questions(3);
    expect(transport).toHaveBeenCalledTimes(1);
    expect(await database.db.select().from(nativePushCharges)).toHaveLength(1);
    const outcome = async (code: string) =>
      (await database.db.select().from(nativePushDeliveries)).filter(
        (row) => row.outcomeCode === code,
      );
    expect(await outcome("covered_by_earlier_alert")).toHaveLength(2);
    // News that arrives after the alert waits for the gap instead of being dropped.
    clock = new Date(clock.getTime() + 10 * 60_000);
    await questions(2);
    expect(transport).toHaveBeenCalledTimes(1);
    expect(await outcome("recent_alert")).toMatchObject([
      { attempts: 0, state: "pending" },
      { attempts: 0, state: "pending" },
    ]);
    clock = new Date(clock.getTime() + 60 * 60_000);
    await service().dispatch();
    expect(await outcome("covered_by_earlier_alert")).toHaveLength(3);
    expect(transport).toHaveBeenCalledTimes(2);
    // A send the provider refused stands for nothing.
    clock = new Date(clock.getTime() + 60 * 60_000);
    providerResult = "failed";
    await questions(1);
    providerResult = "accepted";
    await questions(1);
    expect(transport).toHaveBeenCalledTimes(4);
  });

  it("keeps the push ceiling across logout and re-enrollment", async () => {
    const principal = await owner();
    await service().register(principal, deviceInput());
    async function burst(count: number) {
      for (let index = 0; index < count; index++) {
        const id = randomUUID();
        await database.db.insert(workspaceMaintenanceRuns).values({
          id,
          userId: principal.userId,
          domain: "finances",
          status: "completed",
          scope: { type: "all_outstanding" },
          rulebookVersion: "1",
          createdAt: clock,
          updatedAt: clock,
        });
        await database.db.transaction((tx) =>
          enqueueNativePushEvent(tx, {
            userId: principal.userId,
            sourceId: id,
            sourceType: "maintenance_run",
            kind: "activity",
            sourceRevision: "completed",
            createdAt: clock,
          }),
        );
      }
      await service().dispatch();
    }
    await burst(NATIVE_PUSH_HOURLY_LIMIT);
    expect(transport).toHaveBeenCalledTimes(NATIVE_PUSH_HOURLY_LIMIT);
    // Logging out removes the device and, with it, every delivery row.
    await database.db.delete(nativePushDevices);
    expect(await database.db.select().from(nativePushDeliveries)).toHaveLength(0);
    clock = new Date(clock.getTime() + 60_000);
    await service().register(principal, deviceInput());
    await burst(2);
    expect(transport).toHaveBeenCalledTimes(NATIVE_PUSH_HOURLY_LIMIT);
  });

  it("does not re-notify a review notified under its old timestamp revision, which still opens", async () => {
    const principal = await owner(),
      input = deviceInput(),
      sourceId = randomUUID();
    await service().register(principal, input);
    await database.db.insert(financeAgentActionReviews).values({
      id: sourceId,
      userId: principal.userId,
      requestingAgentId: randomUUID(),
      actionKind: "question",
      privatePayload: {},
      fingerprint: randomUUID(),
      createdAt: clock,
      updatedAt: clock,
    });
    await database.db.transaction((tx) =>
      enqueueNativePushEvent(tx, {
        userId: principal.userId,
        sourceId,
        sourceType: "action_review",
        kind: "attention",
        sourceRevision: String(clock.getTime()),
        createdAt: clock,
      }),
    );
    await service().dispatch();
    expect(transport).toHaveBeenCalledTimes(1);
    const runtime = createNativePushRuntime({
      db: database.db,
      enabled: () => true,
      dispatch: service().dispatch,
      now: outsideMorning,
    });
    await runtime.run();
    expect(transport).toHaveBeenCalledTimes(1);
    const events = await database.db.select().from(nativePushEvents);
    expect(events).toHaveLength(1);
    const [legacy] = events;
    if (!legacy) throw new Error("missing event");
    expect(await service().resolve(principal, legacy.id, input.installationId)).toMatchObject({
      destination: "finance_attention",
    });
  });

  it("discovers fresh work without filling the batch with expired post-enrollment work", async () => {
    const principal = await owner();
    const currentTime = new Date();
    const expiredTime = new Date(currentTime.getTime() - 25 * 60 * 60 * 1000);
    clock = new Date(currentTime.getTime() - 26 * 60 * 60 * 1000);
    await service().register(principal, deviceInput());
    clock = baseline;

    const ids = Array.from({ length: 26 }, () => randomUUID()).sort();
    const freshId = ids.at(-1);
    await database.db.insert(workspaceMaintenanceRuns).values(
      ids.map((id) => ({
        id,
        userId: principal.userId,
        domain: "finances" as const,
        status: "completed" as const,
        scope: { type: "all_outstanding" as const },
        rulebookVersion: "1",
        createdAt: id === freshId ? baseline : expiredTime,
        updatedAt: id === freshId ? baseline : expiredTime,
      })),
    );
    const runtime = createNativePushRuntime({
      db: database.db,
      enabled: () => true,
      dispatch: service().dispatch,
      now: outsideMorning,
    });

    await runtime.run();

    const events = await database.db.select().from(nativePushEvents);
    expect(events.map((event) => event.sourceId)).toEqual([freshId]);
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("routes a committed agent reply to chat and denies a principal without a session", async () => {
    const principal = await owner(),
      input = deviceInput();
    const { sessionId: _sessionId, ...noSession } = principal;
    await expect(service().register(noSession, input)).rejects.toMatchObject({ code: "forbidden" });
    expect(await service().register(principal, { ...input, financeEnabled: false })).toMatchObject({
      status: "disabled",
    });
    await service().register(principal, input);
    await database.db
      .insert(financeConversations)
      .values({ userId: principal.userId, nextSequence: 2n });
    const sourceId = randomUUID();
    await insertFinanceChatMessages(database.db, [
      {
        id: sourceId,
        userId: principal.userId,
        authorKind: "agent",
        text: "Private reply",
        sequence: 1n,
        idempotencyKey: randomUUID(),
        createdAt: clock,
      },
    ]);
    await database.db.transaction((tx) =>
      enqueueNativePushEvent(tx, {
        userId: principal.userId,
        sourceId,
        kind: "reply",
        sourceRevision: "1",
        createdAt: clock,
      }),
    );
    await service().dispatch();
    const [reply] = await database.db.select().from(nativePushEvents);
    if (!reply) throw new Error("missing reply event");
    expect(await service().resolve(principal, reply.id, input.installationId)).toMatchObject({
      destination: "finance_chat",
    });
  });

  it("defers an unavailable timezone and fences a thrown transport outcome", async () => {
    const principal = await owner();
    await service().register(principal, deviceInput());
    await event(principal);
    await database.db
      .update(users)
      .set({ planningTimezone: "Invalid/Timezone" })
      .where(eq(users.id, principal.userId));
    await service().dispatch();
    expect(transport).not.toHaveBeenCalled();
    expect((await database.db.select().from(nativePushDeliveries))[0]).toMatchObject({
      state: "pending",
      attempts: 0,
      outcomeCode: "timezone_unavailable",
    });
    await database.db
      .update(users)
      .set({ planningTimezone: "UTC" })
      .where(eq(users.id, principal.userId));
    clock = new Date(clock.getTime() + 120_000);
    transport.mockRejectedValueOnce(new Error("provider connection lost"));
    await service().dispatch();
    clock = new Date(clock.getTime() + 120_000);
    await service().dispatch();
    expect(transport).toHaveBeenCalledTimes(1);
    expect((await database.db.select().from(nativePushDeliveries))[0]).toMatchObject({
      state: "uncertain",
      outcomeCode: "uncertain",
    });
  });

  it("inherits global notification opt-out and stops a claim when quiescing", async () => {
    const principal = await owner();
    await service().register(principal, deviceInput());
    await event(principal);
    await database.db.insert(notificationPreferences).values({
      userId: principal.userId,
      scope: "global",
      revision: 1,
      preferences: { ...defaultNotificationPreferences, enabled: false },
    });
    await service().dispatch(() => false);
    expect((await database.db.select().from(nativePushDeliveries))[0]?.state).toBe("pending");
    let checks = 0;
    await service().dispatch(() => ++checks < 2);
    expect((await database.db.select().from(nativePushDeliveries))[0]?.state).toBe("pending");
    await service().dispatch();
    expect((await database.db.select().from(nativePushDeliveries))[0]).toMatchObject({
      state: "suppressed",
      outcomeCode: "preferences_disabled",
    });
    expect(transport).not.toHaveBeenCalled();
  });
  it("distinguishes bookkeeping approval from failure and links to the supported surface", async () => {
    const principal = await owner(),
      input = deviceInput();
    await service().register(principal, input);
    const runtime = createNativePushRuntime({
      db: database.db,
      enabled: () => true,
      dispatch: service().dispatch,
      now: outsideMorning,
    });
    async function publish(
      status: "awaiting_approval" | "completed_with_questions" | "failed_terminal",
      settledResult: Record<string, unknown> | null = null,
    ) {
      const [run] = await database.db
        .insert(workspaceMaintenanceRuns)
        .values({
          userId: principal.userId,
          domain: "finances",
          status,
          settledResult,
          scope: { type: "all_outstanding" },
          rulebookVersion: "1",
          createdAt: clock,
          updatedAt: clock,
        })
        .returning();
      await runtime.run();
      return run;
    }
    const approval = await publish("awaiting_approval");
    // Later news, outside the first alert's burst.
    clock = new Date(clock.getTime() + 60 * 60_000);
    const failure = await publish("failed_terminal");
    clock = new Date(clock.getTime() + 60 * 60_000);
    const asked = await publish("completed_with_questions");
    // A run an earlier release announced as activity is not announced again as attention.
    const sent = transport.mock.calls.length;
    await database.db
      .update(nativePushEvents)
      .set({ kind: "activity" })
      .where(eq(nativePushEvents.sourceId, asked?.id ?? ""));
    clock = new Date(clock.getTime() + 60 * 60_000);
    await runtime.run();
    expect(transport).toHaveBeenCalledTimes(sent);
    await database.db
      .update(nativePushEvents)
      .set({ kind: "attention" })
      .where(eq(nativePushEvents.sourceId, asked?.id ?? ""));
    // Closing an unchecked run asked nothing, so it stays silent.
    clock = new Date(clock.getTime() + 60 * 60_000);
    const expired = await publish("completed_with_questions", {
      code: "finance_challenge_expired",
    });
    // A run that started over under a newly approved budget needs nothing from the person.
    clock = new Date(clock.getTime() + 60 * 60_000);
    const restarted = await publish("failed_terminal", { code: "finance_rulebook_changed" });
    // Neither does a run that only kept questions the person already has.
    clock = new Date(clock.getTime() + 60 * 60_000);
    const kept = await publish("completed_with_questions", {
      questions: { created: 0, reused: 25, total: 25 },
    });
    clock = new Date(clock.getTime() + 60 * 60_000);
    const fresh = await publish("completed_with_questions", {
      questions: { created: 1, reused: 24, total: 25 },
    });
    // Asking for a fact only the person knows is news, even with no new transaction question.
    clock = new Date(clock.getTime() + 60 * 60_000);
    await database.db.insert(attentionItems).values({
      createdAt: clock,
      domain: "finances",
      importance: "normal",
      kind: "follow_up",
      relatedEntityType: "finance_person_fact",
      status: "open",
      summary: "A fact only the person knows.",
      title: "Tell nohmi one fact",
      userId: principal.userId,
    });
    const fact = await publish("completed_with_questions", {
      questions: { created: 0, reused: 25, total: 25 },
    });
    const events = await database.db.select().from(nativePushEvents);
    expect(events.filter((row) => row.sourceId === fact?.id)).toHaveLength(1);
    expect(events.filter((row) => row.sourceId === expired?.id)).toHaveLength(0);
    expect(events.filter((row) => row.sourceId === restarted?.id)).toHaveLength(0);
    expect(events.filter((row) => row.sourceId === kept?.id)).toHaveLength(0);
    expect(events.filter((row) => row.sourceId === fresh?.id)).toHaveLength(1);
    expect(events.filter((row) => row.sourceId === asked?.id)).toHaveLength(1);
    const askedEvent = events.find((row) => row.sourceId === asked?.id);
    if (!askedEvent) throw new Error("missing question notification");
    expect(await service().resolve(principal, askedEvent.id, input.installationId)).toMatchObject({
      destination: "finance_attention",
      detail: {
        status: "completed_with_questions",
        title: "Finance has questions for you",
        webPath: "/finances/review",
      },
    });
    const approvalEvent = events.find((row) => row.sourceId === approval?.id);
    const failureEvent = events.find((row) => row.sourceId === failure?.id);
    if (!approvalEvent || !failureEvent) throw new Error("missing maintenance notifications");
    expect(
      await service().resolve(principal, approvalEvent.id, input.installationId),
    ).toMatchObject({
      detail: {
        status: "awaiting_approval",
        summary: expect.stringContaining("waiting for approval"),
        webPath: "/finances/review",
      },
    });
    expect(await service().resolve(principal, failureEvent.id, input.installationId)).toMatchObject(
      {
        detail: {
          status: "failed_terminal",
          summary: expect.stringContaining("encountered a problem"),
          webPath: "/finances/activity",
        },
      },
    );
  });
  it("routes contextual questions and maintenance review cases to their own answer forms", async () => {
    const principal = await owner(),
      input = deviceInput();
    await service().register(principal, input);
    const [account] = await database.db
      .insert(financeAccounts)
      .values({ userId: principal.userId, provider: "manual", institution: "Manual", name: "Cash" })
      .returning();
    if (!account) throw new Error("missing account");
    const [transaction] = await database.db
      .insert(financeTransactions)
      .values({
        userId: principal.userId,
        accountId: account.id,
        amount: 1200,
        merchant: "Lunch",
        direction: "expense",
        transactionDate: "2026-09-21",
      })
      .returning();
    if (!transaction) throw new Error("missing transaction");
    const questions = createFinanceContextualQuestionService({ db: database.db, now: () => clock });
    const context = {
      principal: { ...principal, scopes: new Set(["finances:read", "finances:write"] as const) },
      requestId: randomUUID(),
    };
    const created = await questions.createQuestion(
      transaction.id,
      { operationId: randomUUID() },
      context,
    );
    if (created.state !== "available") throw new Error("missing question");
    const runtime = createNativePushRuntime({
      db: database.db,
      enabled: () => true,
      dispatch: service().dispatch,
      now: outsideMorning,
    });
    await runtime.run();
    const [push] = await database.db.select().from(nativePushEvents);
    if (!push) throw new Error("missing question notification");
    expect(await service().resolve(principal, push.id, input.installationId)).toMatchObject({
      detail: {
        status: "open",
        summary: created.question.prompt,
        webPath: `/finances/review?contextualQuestion=${created.question.id}`,
      },
    });
    expect(JSON.stringify(transport.mock.calls[0]?.[0].payload)).not.toContain(
      created.question.prompt,
    );
    clock = new Date(clock.getTime() + 60 * 60_000);
    const [run] = await database.db
      .insert(workspaceMaintenanceRuns)
      .values({
        userId: principal.userId,
        domain: "finances",
        scope: { type: "all_outstanding" },
        rulebookVersion: "1",
        status: "completed_with_questions",
        createdAt: clock,
        updatedAt: clock,
      })
      .returning();
    if (!run) throw new Error("missing run");
    const [candidate] = await database.db
      .insert(financeMaintenanceCandidates)
      .values({
        userId: principal.userId,
        runId: run.id,
        revision: "native-push-review",
        state: "challenged",
      })
      .returning();
    if (!candidate) throw new Error("missing candidate");
    await database.db
      .update(financeReviewCases)
      .set({
        rationale: null,
        updatedAt: clock,
        evidence: {
          prompt: "What did this transaction represent?",
          maintenanceRunId: run.id,
          candidateId: candidate.id,
          candidateRevision: candidate.revision,
        },
      })
      .where(eq(financeReviewCases.id, created.question.reviewCaseId));
    await database.db.transaction((tx) =>
      issueMaintenanceReviewQuestion(tx, principal.userId, created.question.reviewCaseId),
    );
    await runtime.run();
    // The run that asked is announced once; its questions never push one by one.
    const announced = await database.db.select().from(nativePushEvents);
    expect(announced.map((row) => row.sourceId).sort()).toEqual(
      [created.question.id, run.id].sort(),
    );
    // One pushed before this rule still opens its own answer form.
    const [asked] = await database.db
      .select()
      .from(financeReviewCases)
      .where(eq(financeReviewCases.id, created.question.reviewCaseId));
    if (asked?.humanAction.state !== "open") throw new Error("missing open review question");
    const { actionRevision } = asked.humanAction.request.work;
    await database.db.transaction((tx) =>
      enqueueNativePushEvent(tx, {
        userId: principal.userId,
        sourceId: created.question.reviewCaseId,
        sourceType: "review_case",
        kind: "attention",
        sourceRevision: actionRevision,
        createdAt: clock,
      }),
    );
    // Outside the earlier alert's hour, or that alert would cover it.
    clock = new Date(clock.getTime() + 60 * 60_000);
    await database.db
      .update(nativePushEvents)
      .set({ createdAt: clock })
      .where(eq(nativePushEvents.sourceId, created.question.reviewCaseId));
    await service().dispatch();
    const reviewEvent = (await database.db.select().from(nativePushEvents)).find(
      (row) => row.sourceId === created.question.reviewCaseId,
    );
    if (!reviewEvent) throw new Error("missing maintenance case notification");
    expect(await service().resolve(principal, reviewEvent.id, input.installationId)).toMatchObject({
      detail: {
        status: "open",
        summary: expect.stringContaining("Review this transaction"),
        webPath: `/finances/review?case=${created.question.reviewCaseId}`,
      },
    });
  });
  it("sends one push for a batch of Finance questions", async () => {
    const principal = await owner();
    await service().register(principal, deviceInput());
    const [account] = await database.db
      .insert(financeAccounts)
      .values({ userId: principal.userId, provider: "manual", institution: "Manual", name: "Cash" })
      .returning();
    if (!account) throw new Error("missing account");
    const transactions = await database.db
      .insert(financeTransactions)
      .values(
        Array.from({ length: 5 }, (_, index) => ({
          userId: principal.userId,
          accountId: account.id,
          amount: 1200,
          merchant: `Lunch ${index}`,
          direction: "expense" as const,
          transactionDate: "2026-09-21",
        })),
      )
      .returning();
    const questions = createFinanceContextualQuestionService({ db: database.db, now: () => clock });
    for (const transaction of transactions)
      await questions.createQuestion(
        transaction.id,
        { operationId: randomUUID() },
        {
          principal: {
            ...principal,
            scopes: new Set(["finances:read", "finances:write"] as const),
          },
          requestId: randomUUID(),
        },
      );
    const runtime = createNativePushRuntime({
      db: database.db,
      enabled: () => true,
      dispatch: service().dispatch,
      now: outsideMorning,
    });
    await runtime.run();
    await runtime.run();
    // Each ask is on record, but one alert covers everything already waiting.
    expect(await database.db.select().from(nativePushEvents)).toHaveLength(5);
    expect(transport).toHaveBeenCalledTimes(1);
  });
  it("quiesces while reading discovery and leaves work for the next runtime", async () => {
    const principal = await owner();
    await service().register(principal, deviceInput());
    await event(principal);
    await database.db.delete(nativePushEvents);
    const options = {
      db: database.db,
      enabled: () => true,
      dispatch: service().dispatch,
      now: outsideMorning,
    };
    const runtime = createNativePushRuntime(options);
    const execute = database.db.execute.bind(database.db);
    const spy = vi.spyOn(database.db, "execute").mockImplementationOnce((query) => {
      runtime.quiesce();
      return execute(query);
    });
    try {
      await runtime.run();
      expect(await database.db.select().from(nativePushEvents)).toHaveLength(0);
      expect(transport).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
    await createNativePushRuntime(options).run();
    expect(transport).toHaveBeenCalledTimes(1);
  });
});
