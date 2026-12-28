import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  nativePushCharges,
  nativePushDeliveries,
  nativePushEvents,
  notificationPreferences,
  reminders,
  sessions,
  taskLists,
  todayDashboardSettings,
  users,
  workspaceDecisionDeferrals,
  workspaceScheduleProposals,
} from "@personal-os/database";
import { defaultNotificationPreferences } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createNativePushRuntime } from "../notifications/native-push-runtime.js";
import {
  createNativePushService,
  enqueueNativePushEvent,
  NATIVE_PUSH_HOURLY_LIMIT,
} from "../notifications/native-push-service.js";
import type { NativePushTransport } from "../notifications/native-push-transport.js";
import { registerTodaySetup } from "../routes/today-setup.js";
import type { AppEnv, Principal, RequestLog } from "../types.js";
import { listClosingChoices } from "./choices.js";

const noon = new Date("2026-12-07T12:00:00Z");
const minutes = (count: number, from = noon) => new Date(from.getTime() + count * 60_000);

describe.sequential("the alert for a Today choice about to close", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let clock = noon;
  let connected = true;
  let readFails = false;
  const logs: RequestLog[] = [];
  const transport = vi.fn(
    async (_input: Parameters<NativePushTransport>[0]) => "accepted" as const,
  );
  const closingChoices = async (userId: string, zone: string) => {
    if (readFails) throw new Error("choices unavailable");
    return connected ? listClosingChoices(database.db, userId, clock, zone) : [];
  };
  const service = () =>
    createNativePushService({
      appBaseUrl: "https://app.example.com",
      db: database.db,
      encryptionKey: Buffer.alloc(32, 9).toString("base64"),
      config: {
        enabled: true,
        teamId: "TESTTEAM00",
        keyId: "TESTKEY000",
        privateKey: "unused",
        topic: "app.personal-os.mobile",
        environment: "production",
      },
      transport,
      now: () => clock,
      closingChoices,
      todayBriefingBody: async () => ({ status: "ready", body: "1 thing needs you" }),
    });
  async function tick() {
    const runtime = createNativePushRuntime({
      db: database.db,
      enabled: () => true,
      dispatch: service().dispatch,
      closingChoices,
      now: () => clock,
      log: (entry) => logs.push(entry),
    });
    await runtime.run();
    runtime.quiesce();
  }
  const bodies = () => transport.mock.calls.map(([call]) => call.payload.aps.alert.body);
  const outcomes = async () =>
    (await database.db.select().from(nativePushDeliveries)).map((row) => row.outcomeCode).sort();

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });
  beforeEach(async () => {
    await database.db.delete(users);
    transport.mockClear();
    clock = noon;
    connected = true;
    readFails = false;
    logs.length = 0;
  });

  async function owner(alerts: boolean | null = true): Promise<Principal> {
    const id = randomUUID();
    const sessionId = randomUUID();
    await database.db.insert(users).values({
      id,
      email: `${id}@example.com`,
      displayName: "Alerts",
      passwordHash: "unused",
      planningTimezone: "UTC",
    });
    await database.db.insert(sessions).values({
      id: sessionId,
      userId: id,
      tokenHash: randomUUID(),
      expiresAt: new Date("2028-01-01T00:00:00Z"),
    });
    if (alerts !== null)
      await database.db
        .insert(todayDashboardSettings)
        .values({ userId: id, decisionAlertsEnabled: alerts });
    const principal: Principal = {
      userId: id,
      actorId: id,
      actorType: "user",
      sessionId,
      scopes: new Set(["today:read"]),
    };
    const at = clock;
    clock = minutes(-24 * 60);
    await service().register(principal, {
      installationId: randomUUID(),
      token: randomUUID().replaceAll("-", "").repeat(2),
      environment: "production",
      financeEnabled: true,
    });
    clock = at;
    return principal;
  }
  async function choice(userId: string, scheduledAt: Date) {
    const id = randomUUID();
    const [list] = await database.db
      .insert(taskLists)
      .values({ userId, name: `List ${id}`, normalizedName: `list ${id}` })
      .returning();
    const [task] = await database.db
      .insert(reminders)
      .values({
        userId,
        title: "Draft talk",
        kind: "task",
        taskRevision: 1,
        taskLifecycle: "open",
        taskListId: list?.id,
      })
      .returning();
    if (!task) throw new Error("missing task");
    await database.db.insert(workspaceScheduleProposals).values({
      id,
      userId,
      sourceId: task.id,
      workspace: "tasks",
      proposal: {
        id,
        sourceId: task.id,
        workspace: "tasks",
        expectedSourceRevision: "1",
        scheduledAt: scheduledAt.toISOString(),
        previousAt: null,
        endsAt: null,
        timezone: "UTC",
        title: "Draft talk",
        reason: "Open slot",
        status: "pending",
      },
    });
    return id;
  }

  it("sends nothing unless the person switched it on, and only they can", async () => {
    const principal = await owner(null);
    await choice(principal.userId, minutes(60));
    await tick();
    expect(await database.db.select().from(nativePushEvents)).toEqual([]);

    const app = (actor: Principal) => {
      const hono = new Hono<AppEnv>();
      hono.use(async (c, next) => {
        c.set("principal", actor);
        c.set("requestId", "test");
        await next();
      });
      hono.onError((error, c) => c.text(error.message, 403));
      registerTodaySetup(
        hono,
        database.db,
        () => clock,
        async () => true,
      );
      return hono;
    };
    const change = (actor: Principal, body: unknown) =>
      app(actor).request("/v1/today/decision-alerts", {
        method: "PATCH",
        body: JSON.stringify(body),
        headers: { "content-type": "application/json" },
      });
    expect((await change({ ...principal, actorType: "agent" }, { enabled: true })).status).toBe(
      403,
    );
    const saved = await change(principal, { enabled: true });
    expect(await saved.json()).toMatchObject({
      decisionAlerts: { enabled: true },
      morningBriefing: { enabled: true, minute: 450 },
    });
    await tick();
    expect(bodies()).toEqual(["1 decision closes soon. Open Today to answer."]);
    expect(transport.mock.calls[0]?.[0].payload.kind).toBe("today");
  });

  it("covers every closing choice with one alert and never repeats it", async () => {
    const principal = await owner();
    await choice(principal.userId, minutes(60));
    const id = await choice(principal.userId, minutes(90));
    await choice(principal.userId, minutes(10 * 60));
    await tick();
    expect(bodies()).toEqual(["2 decisions close soon. Open Today to answer."]);
    expect(await outcomes()).toEqual(["accepted", "covered_by_earlier_alert"]);
    expect(await database.db.select().from(nativePushCharges)).toHaveLength(1);
    // A new revision of a choice that already alerted is not news.
    const [row] = await database.db
      .select()
      .from(workspaceScheduleProposals)
      .where(eq(workspaceScheduleProposals.id, id));
    await database.db
      .update(workspaceScheduleProposals)
      .set({ proposal: { ...row?.proposal, decisionRevision: "3" } as never })
      .where(eq(workspaceScheduleProposals.id, id));
    clock = minutes(45);
    await tick();
    expect(transport).toHaveBeenCalledTimes(1);
    // The later choice gets its own alert when its window opens.
    clock = minutes(9 * 60);
    await tick();
    expect(transport).toHaveBeenCalledTimes(2);
  });

  it("holds through quiet hours, then sends only what is still open", async () => {
    const principal = await owner();
    await database.db.insert(notificationPreferences).values({
      userId: principal.userId,
      scope: "global",
      revision: 1,
      preferences: {
        ...defaultNotificationPreferences,
        quietMode: "window",
        quietStartMinute: 11 * 60,
        quietEndMinute: 13 * 60,
      },
    });
    const gone = await choice(principal.userId, minutes(30));
    const open = await choice(principal.userId, minutes(110));
    const later = await choice(principal.userId, minutes(115));
    await tick();
    expect(transport).not.toHaveBeenCalled();
    await database.db.insert(workspaceDecisionDeferrals).values({
      userId: principal.userId,
      workspace: "tasks",
      id: later,
      revision: "1",
      planningDate: "2026-12-07",
    });
    clock = minutes(62);
    await tick();
    expect(bodies()).toEqual(["1 decision closes soon. Open Today to answer."]);
    const events = await database.db.select().from(nativePushEvents);
    const sent = transport.mock.calls[0]?.[0].payload.eventId;
    expect(events.find((event) => event.id === sent)?.sourceId).toBe(open);
    expect(events.map((event) => event.sourceId)).toContain(gone);
    expect((await outcomes()).filter((code) => code === "choice_not_closing")).toHaveLength(2);
  });

  it("keeps a choice that starts closing after an alert, and sends it once the gap passes", async () => {
    const principal = await owner();
    await choice(principal.userId, minutes(120));
    await choice(principal.userId, minutes(130));
    await tick();
    expect(transport).toHaveBeenCalledTimes(1);
    clock = minutes(10);
    await tick();
    expect(transport).toHaveBeenCalledTimes(1);
    expect(await outcomes()).toEqual(["accepted", "recent_alert"]);
    clock = minutes(16);
    await tick();
    expect(transport).toHaveBeenCalledTimes(2);
    expect(await outcomes()).toEqual(["accepted", "accepted"]);
  });

  it("waits a little after the morning briefing, which may not have named the choice", async () => {
    const principal = await owner();
    clock = new Date("2026-12-07T07:30:00Z");
    await choice(principal.userId, minutes(60, clock));
    await tick();
    clock = minutes(1, clock);
    await tick();
    expect(bodies()).toEqual(["1 thing needs you"]);
    // Default quiet hours end at eight.
    clock = new Date("2026-12-07T08:05:00Z");
    await tick();
    expect(bodies()).toEqual([
      "1 thing needs you",
      "1 decision closes soon. Open Today to answer.",
    ]);
  });

  it("counts against the hourly ceiling", async () => {
    const principal = await owner();
    await choice(principal.userId, minutes(60));
    await database.db.insert(nativePushCharges).values(
      Array.from({ length: NATIVE_PUSH_HOURLY_LIMIT }, () => ({
        eventId: randomUUID(),
        userId: principal.userId,
        chargedAt: clock,
      })),
    );
    await tick();
    expect(transport).not.toHaveBeenCalled();
    expect(await outcomes()).toEqual(["push_budget_exhausted"]);
  });

  it("suppresses a queued alert once it is switched off", async () => {
    const principal = await owner();
    const id = await choice(principal.userId, minutes(60));
    const event = {
      userId: principal.userId,
      sourceId: id,
      kind: "attention" as const,
      sourceType: "today_decision" as const,
      sourceRevision: "closing",
      createdAt: clock,
    };
    await enqueueNativePushEvent(database.db, event);
    await database.db.update(todayDashboardSettings).set({ decisionAlertsEnabled: false });
    await service().dispatch();
    expect(await outcomes()).toEqual(["authority_or_source_changed"]);
    await enqueueNativePushEvent(database.db, { ...event, sourceId: randomUUID() });
    expect(await database.db.select().from(nativePushEvents)).toHaveLength(1);
  });

  it("follows the connected agent, and gives up quietly when choices cannot be read", async () => {
    const principal = await owner();
    const id = await choice(principal.userId, minutes(60));
    connected = false;
    await tick();
    expect(await database.db.select().from(nativePushEvents)).toEqual([]);
    connected = true;
    readFails = true;
    await tick();
    expect(logs).toMatchObject([
      {
        event: "native_push_closing_discovery_failed",
        path: "/internal/native-push/today-decision/user",
      },
    ]);
    expect(JSON.stringify(logs)).not.toContain(principal.userId);
    await enqueueNativePushEvent(database.db, {
      userId: principal.userId,
      sourceId: id,
      kind: "attention",
      sourceType: "today_decision",
      sourceRevision: "closing",
      createdAt: clock,
    });
    for (const at of [0, 2, 4]) {
      clock = minutes(at);
      await service().dispatch();
    }
    expect(await outcomes()).toEqual(["closing_unknown"]);
    expect(transport).not.toHaveBeenCalled();
  });
});
