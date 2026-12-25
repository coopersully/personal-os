import { createHmac } from "node:crypto";
import { resolve } from "node:path";
import type { TwilioConnector } from "@personal-os/connectors";
import {
  accessTokens,
  automationHostSchedules,
  calendarAccounts,
  createDatabaseClient,
  type DatabaseClient,
  executionPolicySettings,
  mailMessages,
  mailThreads,
  mailWorkspaceSettings,
  managedMailDecisions,
  managedMailNotices,
  managedMailProfiles,
  migrateDatabase,
  notificationPreferences,
  textingAgentRuns,
  textingAgentSettings,
  textingConnections,
  textMessages,
  todayDashboardNotices,
  users,
} from "@personal-os/database";
import {
  defaultNotificationPreferences,
  managedMailDecisionSchema,
  managedMailProfileSchema,
  textingConsentVersion,
} from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { AppError, errorResponse } from "./errors.js";
import {
  createManagedMailNoticeDispatcher,
  syncManagedMailNotice,
} from "./mail-managed-notices.js";
import { registerTodayDashboard } from "./routes/today-dashboard.js";
import { encryptJson } from "./security.js";
import { textingHostBindingFingerprint } from "./texting-agent-authority.js";
import { createTextingAgentNotices } from "./texting-agent-notices.js";
import { createTextingService } from "./texting-service.js";
import { createDashboardNotices } from "./today-dashboard-notices.js";
import type { AppEnv } from "./types.js";

describe.sequential("durable SMS handoff notices", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  const encryptionKey = Buffer.alloc(32, 9).toString("base64");
  let sequence = 700;
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  async function fixture() {
    let current = new Date();
    const now = () => current;
    const userId = crypto.randomUUID(),
      connectionId = crypto.randomUUID(),
      scheduleId = crypto.randomUUID(),
      authorizationConnectionId = crypto.randomUUID();
    const phone = `+12125550${sequence++}`;
    await database.db.insert(users).values({
      id: userId,
      email: `${userId}@example.test`,
      displayName: "Notice fixture",
      passwordHash: "unused",
    });
    await database.db.insert(textingConnections).values({
      id: connectionId,
      userId,
      encryptedPhoneNumber: encryptJson({ e164: phone }, encryptionKey),
      phoneFingerprint: createHmac("sha256", encryptionKey).update(phone).digest("hex"),
      phoneLastFour: phone.slice(-4),
      country: "US",
      consentVersion: textingConsentVersion,
      verifiedAt: now(),
    });
    await database.db.insert(automationHostSchedules).values({
      id: scheduleId,
      userId,
      authorizationConnectionId,
      encryptedFireCredentials: encryptJson({ token: "notice-fixture-token" }, encryptionKey),
      schedule: {
        id: scheduleId,
        tenantAuthorizationConnectionId: authorizationConnectionId,
        label: "Notice fixture",
        effectiveScopes: ["finances:maintain"],
        version: 1,
        createdAt: now().toISOString(),
        updatedAt: now().toISOString(),
        lastObservedAt: null,
        hostSurface: "claude_code_routine",
        hostAutomationId: "trig_12345678901",
        trigger: { type: "event", expectedMaximumLatencyMinutes: 5 },
        state: "active",
        nextExpectedAt: null,
      },
    });
    await database.db
      .insert(textingAgentSettings)
      .values({ userId, scheduleId, createdAt: now(), updatedAt: now() });
    const twilio: TwilioConnector = {
      startVerification: vi.fn(),
      checkVerification: vi.fn(),
      getMessageOccurredAt: vi.fn(),
      validateWebhook: () => true,
      sendMessage: vi.fn(async () => ({
        sid: `SM${crypto.randomUUID()}`,
        status: "queued",
        dateCreated: now(),
      })),
    };
    const texting = createTextingService({
      db: database.db,
      now,
      enabled: true,
      encryptionKey,
      apiBaseUrl: "https://api.example.test",
      senderPhoneNumber: "+18885550100",
      twilio,
    });
    const notices = createTextingAgentNotices({
      db: database.db,
      now,
      enabled: () => true,
      texting,
    });
    const addRun = async (
      state: "blocked" | "uncertain" | "running" | "completed" = "blocked",
      reason: string | null = "host_rejected",
      inputMessageIds: string[] = [],
    ) => {
      const schedule = await database.db.query.automationHostSchedules.findFirst({
        where: eq(automationHostSchedules.id, scheduleId),
      });
      const [run] = await database.db
        .insert(textingAgentRuns)
        .values({
          userId,
          connectionId,
          consentEpoch: 1,
          scheduleId,
          authorizationConnectionId,
          hostBindingFingerprint: textingHostBindingFingerprint(schedule),
          inputMessageIds,
          state,
          reason,
          createdAt: now(),
          updatedAt: now(),
        })
        .returning();
      if (!run) throw new Error("Missing run");
      return run;
    };
    const messages = () =>
      database.db.select().from(textMessages).where(eq(textMessages.userId, userId));
    return {
      userId,
      connectionId,
      scheduleId,
      authorizationConnectionId,
      twilio,
      texting,
      notices,
      addRun,
      messages,
      advance: (ms: number) => {
        current = new Date(current.getTime() + ms);
      },
    };
  }

  it("consolidates managed mail at the local digest hour and submits a changed urgent decision only once", async () => {
    const f = await fixture();
    let instant = new Date("2026-12-02T07:00:00Z");
    const now = () => instant;
    const db = database.db;
    await db.update(users).set({ planningTimezone: "UTC" }).where(eq(users.id, f.userId));
    const accountId = crypto.randomUUID();
    await db.insert(calendarAccounts).values({
      id: accountId,
      userId: f.userId,
      label: "Mail",
      provider: "google",
      mailEnabled: true,
    });
    const profile = managedMailProfileSchema.parse({
      interrupt: "when_it_cant_wait",
      goal: "",
      instructions: "",
      setupComplete: true,
    });
    await db.insert(managedMailProfiles).values({ userId: f.userId, profile });
    async function createCard() {
      const id = crypto.randomUUID();
      await db.insert(mailThreads).values({
        id,
        userId: f.userId,
        accountId,
        provider: "google",
        remoteThreadId: id,
        subject: "Private source",
        snippet: "",
        bodyText: "",
        from: { address: "other@example.test", name: null },
        receivedAt: instant,
      });
      const card = managedMailDecisionSchema.parse({
        threadId: id,
        sourceMessageId: crypto.randomUUID(),
        sourceThreadRevision: instant.toISOString(),
        sourceSender: "other@example.test",
        obligationKey: "reschedule",
        title: "Confirm date",
        summary: "Please confirm.",
        evidence: "Thread requested confirmation",
        category: "reply",
        urgency: "digest",
        consequential: false,
        recipients: [],
        version: 1,
        state: "open",
        candidates: [],
        snoozedUntil: null,
      });
      await db.insert(mailMessages).values({
        id: card.sourceMessageId,
        threadId: id,
        remoteMessageId: card.sourceMessageId,
        from: { name: null, address: "other@example.test" },
        bodyText: "Please confirm",
        receivedAt: instant,
      });
      await db.insert(managedMailDecisions).values({ threadId: id, userId: f.userId, card });
      await db.transaction((tx) => syncManagedMailNotice(tx, f.userId, card, profile, instant));
      return card;
    }
    const unconsented = await createCard();
    expect(
      await db
        .select()
        .from(managedMailNotices)
        .where(eq(managedMailNotices.threadId, unconsented.threadId)),
    ).toHaveLength(0);
    await db.insert(mailWorkspaceSettings).values({ userId: f.userId, decisionTexts: true });
    const first = await createCard();
    await createCard();
    const dispatch = createManagedMailNoticeDispatcher({
      db,
      now,
      enabled: () => true,
      origin: "https://app.example.test",
      texting: f.texting,
    });
    await dispatch(() => true);
    expect(await f.messages()).toHaveLength(0);
    instant = new Date("2026-12-02T08:01:00Z");
    await Promise.all([dispatch(() => true), dispatch(() => true)]);
    expect(await f.messages()).toHaveLength(1);
    const notices = await db
      .select()
      .from(managedMailNotices)
      .where(eq(managedMailNotices.userId, f.userId));
    expect(notices.map((n) => n.state)).toEqual(["submitted", "submitted"]);
    expect(notices[0]?.messageId).toBe(notices[1]?.messageId);
    const urgent = {
      ...first,
      version: 2,
      urgency: "urgent" as const,
      consequential: true,
      deadlineAt: "2026-12-02T12:00:00Z",
      sourceMessageId: crypto.randomUUID(),
    };
    await db.insert(mailMessages).values({
      id: urgent.sourceMessageId,
      threadId: first.threadId,
      remoteMessageId: urgent.sourceMessageId,
      from: { name: null, address: "other@example.test" },
      bodyText: "Deadline",
      receivedAt: instant,
    });
    await db
      .update(managedMailDecisions)
      .set({ card: urgent })
      .where(eq(managedMailDecisions.threadId, first.threadId));
    for (let i = 0; i < 2; i++)
      await db.transaction((tx) => syncManagedMailNotice(tx, f.userId, urgent, profile, instant));
    await dispatch(() => true);
    await dispatch(() => true);
    expect(await f.messages()).toHaveLength(2);
    const stale = await createCard();
    await db.insert(mailMessages).values({
      threadId: stale.threadId,
      remoteMessageId: crypto.randomUUID(),
      from: { name: null, address: "other@example.test" },
      bodyText: "Resolved",
      receivedAt: new Date(instant.getTime() + 100),
    });
    instant = new Date("2026-12-03T08:01:00Z");
    await dispatch(() => true);
    expect(await f.messages()).toHaveLength(2);
  });

  it("commits publication and notice together, defers quiet hours and claims one SMS across workers and retries", async () => {
    const f = await fixture();
    await database.db.insert(accessTokens).values({
      userId: f.userId,
      authorizationConnectionId: f.authorizationConnectionId,
      name: "Manager",
      tokenHash: crypto.randomUUID(),
      scopes: ["texting:read", "texting:write", "texting:execute"],
    });
    await database.db
      .insert(executionPolicySettings)
      .values({ userId: f.userId, reviewBypassEnabled: true });
    let instant = new Date("2026-11-02T07:59:00Z");
    const now = () => instant;
    const service = createDashboardNotices({
      db: database.db,
      now,
      enabled: () => true,
      texting: f.texting,
    });
    const app = new Hono<AppEnv>();
    app.use("*", async (context, next) => {
      context.set("principal", {
        userId: f.userId,
        actorId: f.userId,
        actorType: "agent",
        scopes: new Set(["today:read", "today:publish"]),
      });
      await next();
    });
    app.onError(errorResponse);
    registerTodayDashboard(app, database.db, now, service.enqueue);
    const publish = (revision: number, reason: string, note: string) =>
      app.request("/v1/today/dashboard", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date: "2026-11-02",
          revision,
          reason,
          cards: ["money"],
          summaries: { note },
        }),
      });
    const notices = () =>
      database.db
        .select()
        .from(todayDashboardNotices)
        .where(eq(todayDashboardNotices.userId, f.userId));
    expect((await publish(0, "morning", "Private details")).status).toBe(200);
    expect((await publish(0, "morning", "Private details")).status).toBe(409);
    expect((await publish(1, "content_update", "New balance")).status).toBe(200);
    expect((await publish(2, "plans_changed", "New balance")).status).toBe(200);
    expect(await notices()).toHaveLength(1);
    const run = () => service.dispatch(() => true);
    await run();
    expect(f.twilio.sendMessage).not.toHaveBeenCalled();
    instant = new Date("2026-11-02T08:01:00Z");
    vi.spyOn(f.texting, "sendNotification").mockRejectedValueOnce(
      new Error("Database unavailable before submission"),
    );
    await run();
    expect(await notices()).toMatchObject([{ state: "pending", failures: 1 }]);
    await run();
    expect(f.twilio.sendMessage).not.toHaveBeenCalled();
    instant = new Date("2026-11-02T08:03:00Z");
    await Promise.all([run(), run()]);
    await run();
    expect(f.twilio.sendMessage).toHaveBeenCalledTimes(1);
    expect(await f.messages()).toMatchObject([
      { body: expect.stringContaining("Your dashboard is ready.") },
    ]);
    expect((await f.messages())[0]?.body).not.toContain("Private");
    expect(await notices()).toMatchObject([
      { state: "submitted", messageId: (await f.messages())[0]?.id },
    ]);
    expect((await publish(3, "plans_changed", "Updated plans")).status).toBe(200);
    vi.mocked(f.twilio.sendMessage).mockRejectedValueOnce(new Error("Uncertain response"));
    await run();
    await run();
    expect(f.twilio.sendMessage).toHaveBeenCalledTimes(2);
    expect(await f.messages()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          status: "unknown",
          body: "Your plans changed. Open Today to review the update.",
        }),
      ]),
    );
    expect((await publish(4, "plans_changed", "After change")).status).toBe(200);
    await database.db
      .update(textingConnections)
      .set({ consentEpoch: 2 })
      .where(eq(textingConnections.id, f.connectionId));
    await run();
    expect(f.twilio.sendMessage).toHaveBeenCalledTimes(2);
    expect(await notices()).toEqual(
      expect.arrayContaining([expect.objectContaining({ state: "suppressed" })]),
    );
    await database.db.insert(notificationPreferences).values({
      userId: f.userId,
      scope: "global",
      revision: 1,
      preferences: { ...defaultNotificationPreferences, enabled: false },
    });
    expect((await publish(5, "plans_changed", "Disabled notifications")).status).toBe(200);
    expect(await notices()).toHaveLength(3);
    await expect(
      database.db.transaction(async (tx) => {
        // A legacy preference may predate the current SQL constraint. Its publication must
        // succeed without authorizing an outbound message or falling back to default consent.
        await tx.execute(
          sql`ALTER TABLE notification_preferences DROP CONSTRAINT notification_preferences_value_check`,
        );
        await tx.execute(
          sql`UPDATE notification_preferences SET preferences='{"enabled":true}'::jsonb WHERE user_id=${f.userId}::uuid`,
        );
        await service.enqueue(tx, f.userId, "morning", "2026-11-02", 99);
        const rows = await tx
          .select()
          .from(todayDashboardNotices)
          .where(eq(todayDashboardNotices.userId, f.userId));
        expect(rows).toHaveLength(3);
        throw new Error("roll back malformed fixture");
      }),
    ).rejects.toThrow("roll back malformed fixture");
  });
  it("fences dashboard notices at startup, between scan and claim, and during handoff when the worker quiesces", async () => {
    const f = await fixture();
    const now = () => new Date("2026-11-02T12:00:00Z");
    let enabled = false;
    const service = createDashboardNotices({
      db: database.db,
      now,
      enabled: () => enabled,
      texting: f.texting,
    });
    const notice = {
      userId: f.userId,
      connectionId: f.connectionId,
      consentEpoch: 1,
      date: "2026-11-02",
      revision: 1,
      kind: "morning" as const,
      nextAttemptAt: now(),
    };
    await database.db.transaction((tx) =>
      service.enqueue(tx, f.userId, notice.kind, notice.date, notice.revision),
    );
    const rows = () =>
      database.db
        .select()
        .from(todayDashboardNotices)
        .where(eq(todayDashboardNotices.userId, f.userId));
    expect(await rows()).toHaveLength(0);
    await database.db.insert(todayDashboardNotices).values(notice);
    const send = vi.spyOn(f.texting, "sendNotification");
    await service.dispatch(() => true);
    enabled = true;
    await service.dispatch(() => false);
    await service.dispatch(vi.fn().mockReturnValueOnce(true).mockReturnValue(false));
    expect(send).not.toHaveBeenCalled();
    await service.dispatch(
      vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(true).mockReturnValue(false),
    );
    expect(send).toHaveBeenCalledOnce();
    expect(f.twilio.sendMessage).not.toHaveBeenCalled();
    expect(await rows()).toMatchObject([{ state: "pending", failures: 0, messageId: null }]);
    // A subsequent run honors the opt-out even though the notice was previously due.
    await database.db
      .update(textingConnections)
      .set({ state: "opted_out" })
      .where(eq(textingConnections.id, f.connectionId));
    await service.dispatch(() => true);
    expect(await rows()).toMatchObject([
      { state: "suppressed", messageId: null, nextAttemptAt: null },
    ]);
    expect(f.twilio.sendMessage).not.toHaveBeenCalled();
  });

  it("exhausts known pre-submission failures and stops rescheduling the notice", async () => {
    const f = await fixture();
    let instant = new Date("2026-11-02T12:00:00Z");
    await database.db.insert(todayDashboardNotices).values({
      userId: f.userId,
      connectionId: f.connectionId,
      consentEpoch: 1,
      date: "2026-11-02",
      revision: 1,
      kind: "weekly",
      nextAttemptAt: instant,
    });
    const sendNotification = vi
      .fn()
      .mockRejectedValue(new AppError("service_unavailable", "Provider configuration unavailable"));
    const service = createDashboardNotices({
      db: database.db,
      now: () => instant,
      enabled: () => true,
      texting: { sendNotification },
    });
    const run = () => service.dispatch(() => true);
    for (const delay of [60_000, 120_000]) {
      await run();
      const next = new Date(instant.getTime() + delay);
      expect(
        await database.db.query.todayDashboardNotices.findFirst({
          where: eq(todayDashboardNotices.userId, f.userId),
        }),
      ).toMatchObject({ state: "pending", nextAttemptAt: next, messageId: null });
      instant = next;
    }
    await run();
    await run();
    expect(sendNotification).toHaveBeenCalledTimes(3);
    expect(
      await database.db.query.todayDashboardNotices.findFirst({
        where: eq(todayDashboardNotices.userId, f.userId),
      }),
    ).toMatchObject({ state: "failed", failures: 3, nextAttemptAt: null, messageId: null });
    expect(await f.messages()).toHaveLength(0);
  });

  it("commits one distinct system notice under concurrent scans and preserves run failure", async () => {
    const f = await fixture();
    const run = await f.addRun();
    await Promise.all([f.notices(), f.notices()]);
    await f.notices();
    expect(f.twilio.sendMessage).toHaveBeenCalledTimes(1);
    const messages = await f.messages();
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ senderKind: "system", agentRunId: null, workspaces: [] });
    const [stored] = await database.db
      .select()
      .from(textingAgentRuns)
      .where(eq(textingAgentRuns.id, run.id));
    expect(stored).toMatchObject({
      state: "blocked",
      failureNoticeMessageId: messages[0]?.id,
      replyMessageId: null,
    });
  });
  it("retains uncertain transport without resending", async () => {
    const f = await fixture();
    await f.addRun("uncertain", "host_uncertain");
    vi.mocked(f.twilio.sendMessage).mockRejectedValueOnce(new Error("timeout"));
    await f.notices().catch(() => undefined);
    await f.notices();
    expect(f.twilio.sendMessage).toHaveBeenCalledTimes(1);
    expect((await f.messages())[0]?.body).toContain("couldn't confirm");
  });
  it("suppresses notice floods across runs for fifteen minutes", async () => {
    const f = await fixture();
    await f.addRun();
    await f.notices();
    await f.addRun();
    await f.notices();
    expect(f.twilio.sendMessage).toHaveBeenCalledTimes(1);
    f.advance(16 * 60_000);
    await f.notices();
    expect(f.twilio.sendMessage).toHaveBeenCalledTimes(2);
  });
  it("does not send to revoked consent or a changed routine", async () => {
    const f = await fixture();
    await f.addRun();
    await database.db
      .update(textingConnections)
      .set({ state: "opted_out" })
      .where(eq(textingConnections.id, f.connectionId));
    await f.notices();
    expect(f.twilio.sendMessage).not.toHaveBeenCalled();
    await database.db
      .update(textingConnections)
      .set({ state: "active", consentEpoch: 2 })
      .where(eq(textingConnections.id, f.connectionId));
    await f.notices();
    expect(f.twilio.sendMessage).not.toHaveBeenCalled();
    await database.db
      .update(textingConnections)
      .set({ consentEpoch: 1 })
      .where(eq(textingConnections.id, f.connectionId));
    await database.db.delete(textingAgentSettings).where(eq(textingAgentSettings.userId, f.userId));
    await f.notices();
    expect(f.twilio.sendMessage).not.toHaveBeenCalled();
  });
  it("notifies a stalled session after five minutes, but never a completed run", async () => {
    const f = await fixture();
    const run = await f.addRun("running", null);
    await f.notices();
    expect(f.twilio.sendMessage).not.toHaveBeenCalled();
    f.advance(300_000);
    await f.notices();
    expect(f.twilio.sendMessage).toHaveBeenCalledTimes(1);
    expect((await f.messages())[0]?.body).toContain("hasn't finished");
    await database.db
      .update(textingAgentRuns)
      .set({ state: "completed", failureNoticeMessageId: null })
      .where(and(eq(textingAgentRuns.id, run.id), eq(textingAgentRuns.userId, f.userId)));
    f.advance(16 * 60_000);
    await f.notices();
    expect(f.twilio.sendMessage).toHaveBeenCalledTimes(1);
  });
  it("keeps failed app requests off SMS even with active consent", async () => {
    const f = await fixture();
    const id = crypto.randomUUID();
    await database.db.insert(textMessages).values({
      id,
      userId: f.userId,
      connectionId: f.connectionId,
      direction: "inbound",
      status: "delivered",
      body: "In-app question",
      occurredAt: new Date(),
      occurredAtSource: "nohmi",
    });
    await f.addRun("blocked", "host_rejected", [id]);
    const send = vi.spyOn(f.texting, "sendNotification");
    await f.notices();
    expect(send).not.toHaveBeenCalledWith(f.userId, expect.any(Function));
    expect(await f.messages()).toHaveLength(1);
  });
  it("retains rate-limited request linkage after queue membership is released", async () => {
    const f = await fixture();
    const [input] = await database.db
      .insert(textMessages)
      .values({
        userId: f.userId,
        connectionId: f.connectionId,
        direction: "inbound",
        status: "accepted",
        body: "Review tasks",
        occurredAt: new Date(),
        occurredAtSource: "provider",
        workspaces: ["tasks"],
        senderKind: "human",
      })
      .returning();
    if (!input) throw new Error("Missing input");
    await f.addRun("blocked", "rate_limited", [input.id]);
    await f.notices();
    const notice = (await f.messages()).find((message) => message.direction === "outbound");
    expect(notice).toMatchObject({
      workspaces: ["tasks"],
      replyToMessageIds: [input.id],
      senderKind: "system",
    });
  });
  it("reports a usage limit once while the same text is retried every hour", async () => {
    const f = await fixture();
    const receive = async (body: string) => {
      const [input] = await database.db
        .insert(textMessages)
        .values({
          userId: f.userId,
          connectionId: f.connectionId,
          direction: "inbound",
          status: "accepted",
          body,
          occurredAt: new Date(),
          occurredAtSource: "provider",
          senderKind: "human",
        })
        .returning();
      if (!input) throw new Error("Missing input");
      return input.id;
    };
    // Each pass resumes after the last run it looked at, so a second pass covers every run.
    const passes = async () => {
      await f.notices();
      await f.notices();
    };
    const sent = async () =>
      (await f.messages()).filter((message) => message.direction === "outbound").length;
    const first = await receive("Review tasks");
    for (let hour = 0; hour < 4; hour++) {
      await f.addRun("blocked", "rate_limited", [first]);
      await passes();
      f.advance(3_600_000);
    }
    expect(await sent()).toBe(1);
    // A new text has not been reported yet, so it still gets its own notice.
    const second = await receive("Also check Friday");
    await f.addRun("blocked", "rate_limited", [first, second]);
    await passes();
    expect(await sent()).toBe(2);
    // Two texts told about separately add nothing when their retries fall together.
    f.advance(3_600_000);
    const third = await receive("And the dentist");
    await f.addRun("blocked", "rate_limited", [third]);
    await passes();
    expect(await sent()).toBe(3);
    f.advance(3_600_000);
    await f.addRun("blocked", "rate_limited", [first, second, third]);
    await passes();
    expect(await sent()).toBe(3);
  });
});
