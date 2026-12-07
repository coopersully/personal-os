import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  nativePushDeliveries,
  nativePushEvents,
  notificationPreferences,
  sessions,
  todayDashboardSettings,
  users,
} from "@personal-os/database";
import {
  defaultNotificationPreferences,
  morningBriefingBody,
  TODAY_GLANCE_VERSION,
  type TodayGlance,
  type TodaySetup,
} from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { errorResponse } from "./errors.js";
import { mailDigestTime } from "./mail-managed-notices.js";
import { createNativePushRuntime } from "./native-push-runtime.js";
import { createNativePushService } from "./native-push-service.js";
import type { NativePushProviderResult, NativePushTransport } from "./native-push-transport.js";
import { registerTodayDashboard } from "./routes/today-dashboard.js";
import { registerTodaySetup } from "./routes/today-setup.js";
import type { AppEnv, Principal } from "./types.js";

const zone = "America/New_York";
// 7:30 New York time on December 7, 2026 (EST, UTC-5).
const morning = new Date("2026-12-07T12:30:00Z");

function glance(verdict: TodayGlance["verdict"]): TodayGlance {
  return {
    agentConnected: false,
    checklist: [],
    generatedAt: morning.toISOString(),
    handledCount: 0,
    money: null,
    needsYou: [],
    nextEvent: null,
    sources: [{ workspace: "tasks", coverage: "covered", checkedAt: morning.toISOString() }],
    timeZone: zone,
    verdict,
    version: TODAY_GLANCE_VERSION,
  };
}

describe.sequential("daily morning briefing notification", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let clock = morning;
  let providerResult: NativePushProviderResult = "accepted";
  let briefing: () => Promise<TodayGlance> = async () =>
    glance({ kind: "clear", count: 0, lastCheckedAt: morning.toISOString() });
  const transport = vi.fn<NativePushTransport>(async () => providerResult);
  const encryptionKey = Buffer.alloc(32, 7).toString("base64");
  const config = {
    enabled: true,
    teamId: "TESTTEAM00",
    keyId: "TESTKEY000",
    privateKey: "unused",
    topic: "app.personal-os.mobile",
    environment: "production" as const,
  };
  let quietRule: "exempt" | "wait" = "exempt";
  const service = () =>
    createNativePushService({
      morningBriefingQuietHours: quietRule,
      appBaseUrl: "https://app.example.com",
      db: database.db,
      encryptionKey,
      config,
      transport,
      now: () => clock,
      todayBriefingBody: async () => morningBriefingBody(await briefing()),
    });
  const runtime = () =>
    createNativePushRuntime({
      db: database.db,
      enabled: () => true,
      dispatch: service().dispatch,
      now: () => clock,
    });
  async function tick() {
    const instance = runtime();
    await instance.run();
    instance.quiesce();
  }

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
    providerResult = "accepted";
    clock = morning;
    quietRule = "exempt";
    briefing = async () =>
      glance({ kind: "clear", count: 0, lastCheckedAt: morning.toISOString() });
  });

  async function owner(options: { device?: "finance" | "mail" | "none" } = {}) {
    const id = randomUUID();
    const sessionId = randomUUID();
    await database.db.insert(users).values({
      id,
      email: `${id}@example.com`,
      displayName: "Morning",
      passwordHash: "unused",
      planningTimezone: zone,
    });
    await database.db.insert(sessions).values({
      id: sessionId,
      userId: id,
      tokenHash: randomUUID(),
      expiresAt: new Date("2028-01-01T00:00:00Z"),
    });
    const principal: Principal = {
      userId: id,
      actorId: id,
      actorType: "user",
      sessionId,
      scopes: new Set(["today:read"]),
    };
    const device = options.device ?? "finance";
    if (device !== "none") {
      // Enroll before the morning so the device is eligible for that day's event.
      const enrolledClock = clock;
      clock = new Date(morning.getTime() - 3_600_000);
      await service().register(principal, {
        installationId: randomUUID(),
        token: randomUUID().replaceAll("-", "").repeat(2),
        environment: "production",
        financeEnabled: device === "finance",
        mailEnabled: device === "mail",
      });
      clock = enrolledClock;
    }
    return principal;
  }

  function routes(principal: Principal) {
    const app = new Hono<AppEnv>();
    app.use("*", async (c, next) => {
      c.set("principal", principal);
      await next();
    });
    app.onError(errorResponse);
    registerTodaySetup(app, database.db, () => clock);
    registerTodayDashboard(app, database.db, () => clock);
    return app;
  }

  async function deliveries() {
    return database.db
      .select({ state: nativePushDeliveries.state, outcome: nativePushDeliveries.outcomeCode })
      .from(nativePushDeliveries);
  }

  it("sends nothing before the morning time and once at it, with You're clear on a quiet day", async () => {
    await owner();
    clock = new Date(morning.getTime() - 60_000);
    await tick();
    expect(transport).not.toHaveBeenCalled();
    clock = morning;
    await tick();
    expect(transport).toHaveBeenCalledTimes(1);
    const payload = transport.mock.calls[0]?.[0].payload;
    expect(payload?.aps.alert).toEqual({ title: "nohmi", body: "You're clear" });
    expect(payload?.kind).toBe("today");
    const [event] = await database.db.select().from(nativePushEvents);
    expect(event).toMatchObject({ sourceType: "today_briefing", sourceRevision: "2026-12-07" });
    expect(await deliveries()).toEqual([{ state: "accepted", outcome: "accepted" }]);
  });

  it("is idempotent per user per local date across later passes", async () => {
    await owner();
    await tick();
    clock = new Date(morning.getTime() + 30 * 60_000);
    await tick();
    clock = new Date(morning.getTime() + 2 * 60 * 60_000);
    await tick();
    expect(transport).toHaveBeenCalledTimes(1);
    expect(await database.db.select().from(nativePushEvents)).toHaveLength(1);
    // The next local morning is a new date and a new notification.
    clock = new Date(morning.getTime() + 86_400_000);
    await tick();
    expect(transport).toHaveBeenCalledTimes(2);
  });

  it("says when it last checked when the glance is stale, never You're clear", async () => {
    await owner({ device: "mail" });
    briefing = async () =>
      glance({ kind: "stale", count: 0, lastCheckedAt: "2026-12-07T11:10:00.000Z" });
    await tick();
    expect(transport.mock.calls[0]?.[0].payload.aps.alert.body).toBe("Last checked 6:10");
  });

  it("never claims clear when the glance cannot be read", async () => {
    await owner();
    briefing = async () => {
      throw new Error("glance down");
    };
    await tick();
    const body = transport.mock.calls[0]?.[0].payload.aps.alert.body;
    expect(body).toContain("couldn't check");
    expect(body).not.toContain("clear");
  });

  it("sends nothing when switched off, before setup, or without a registered device", async () => {
    const off = await owner();
    await routes(off).request("/v1/today/morning-briefing", {
      method: "PATCH",
      body: JSON.stringify({ enabled: false }),
      headers: { "content-type": "application/json" },
    });
    await owner({ device: "none" });
    await tick();
    expect(transport).not.toHaveBeenCalled();
    expect(await database.db.select().from(nativePushEvents)).toHaveLength(0);

    await owner();
    briefing = async () => glance({ kind: "not_set_up", count: 0, lastCheckedAt: null });
    await tick();
    expect(transport).not.toHaveBeenCalled();
    expect(await deliveries()).toEqual([{ state: "suppressed", outcome: "not_set_up" }]);
  });

  it("suppresses a queued briefing switched off before it goes out", async () => {
    const principal = await owner();
    providerResult = "retryable";
    await tick();
    expect(await deliveries()).toEqual([{ state: "pending", outcome: "retryable" }]);
    await routes(principal).request("/v1/today/morning-briefing", {
      method: "PATCH",
      body: JSON.stringify({ enabled: false }),
      headers: { "content-type": "application/json" },
    });
    clock = new Date(morning.getTime() + 2 * 60_000);
    await tick();
    expect(await deliveries()).toEqual([
      { state: "suppressed", outcome: "authority_or_source_changed" },
    ]);
  });

  it("records provider failure and uncertainty honestly without replaying", async () => {
    await owner();
    providerResult = "failed";
    await tick();
    expect(await deliveries()).toEqual([{ state: "failed", outcome: "failed" }]);
    await database.db.delete(users);
    transport.mockClear();
    await owner();
    providerResult = "uncertain";
    await tick();
    clock = new Date(morning.getTime() + 5 * 60_000);
    await tick();
    expect(transport).toHaveBeenCalledTimes(1);
    expect(await deliveries()).toEqual([{ state: "uncertain", outcome: "uncertain" }]);
  });

  it("respects notifications switched off for the account", async () => {
    const principal = await owner();
    await database.db.insert(notificationPreferences).values({
      userId: principal.userId,
      scope: "global",
      revision: 1,
      preferences: { ...defaultNotificationPreferences, enabled: false },
    });
    await tick();
    expect(transport).not.toHaveBeenCalled();
    expect(await deliveries()).toEqual([{ state: "suppressed", outcome: "preferences_disabled" }]);
  });

  // 6:45 falls inside the default 22:00-8:00 quiet window: the chosen morning time still sends.
  it("follows the person's chosen minute across a daylight saving change", async () => {
    const principal = await owner();
    const response = await routes(principal).request("/v1/today/morning-briefing", {
      method: "PATCH",
      body: JSON.stringify({ minute: 6 * 60 + 45 }),
      headers: { "content-type": "application/json" },
    });
    expect(((await response.json()) as TodaySetup).morningBriefing).toEqual({
      enabled: true,
      minute: 405,
    });
    // 6:45 EDT on March 14, 2027 (after spring forward) is 10:45Z.
    clock = new Date("2027-03-14T10:44:00Z");
    await tick();
    expect(transport).not.toHaveBeenCalled();
    clock = new Date("2027-03-14T10:45:00Z");
    await tick();
    expect(transport).toHaveBeenCalledTimes(1);
    const [event] = await database.db.select().from(nativePushEvents);
    expect(event?.sourceRevision).toBe("2027-03-14");
  });

  it("opens Today when the person taps the briefing", async () => {
    const principal = await owner();
    await tick();
    const [event] = await database.db.select().from(nativePushEvents);
    const installation = transport.mock.calls[0]?.[0].payload;
    expect(event && installation).toBeTruthy();
    const [device] = await database.db.query.nativePushDevices.findMany();
    const destination = await service().resolve(
      principal,
      event?.id as string,
      device?.installationId as string,
    );
    expect(destination).toEqual({ audience: device?.audience, destination: "today" });
  });

  it("stores setup progress once per account and keeps the hour column in step", async () => {
    const principal = await owner({ device: "none" });
    const app = routes(principal);
    const read = async () => (await (await app.request("/v1/today/setup")).json()) as TodaySetup;
    expect(await read()).toEqual({
      morningBriefing: { enabled: true, minute: 450 },
      status: "not_started",
      agentOrderAskedAt: null,
    });
    const post = (step: string) =>
      app.request("/v1/today/setup", {
        method: "POST",
        body: JSON.stringify({ step }),
        headers: { "content-type": "application/json" },
      });
    await post("seen");
    expect((await read()).status).toBe("seen");
    const firstSeen = clock;
    clock = new Date(morning.getTime() + 60_000);
    await post("completed");
    await post("agent_order_asked");
    const [row] = await database.db
      .select()
      .from(todayDashboardSettings)
      .where(eq(todayDashboardSettings.userId, principal.userId));
    expect(row?.setupSeenAt).toEqual(firstSeen);
    // Setup never touches the dashboard and Mail digest hour.
    expect(row?.morningHour).toBe(8);
    expect((await read()).status).toBe("completed");
    expect((await read()).agentOrderAskedAt).toBe(clock.toISOString());
    expect((await post("unknown")).status).toBe(400);

    // The legacy hour route changes only the dashboard hour, never the briefing time.
    const board = await (await app.request("/v1/today/dashboard")).json();
    await app.request("/v1/today/morning-time", {
      method: "PATCH",
      body: JSON.stringify({ date: board.date, revision: board.revision, morningHour: 9 }),
      headers: { "content-type": "application/json" },
    });
    expect((await read()).morningBriefing.minute).toBe(450);
    expect((await (await app.request("/v1/today/dashboard")).json()).morningHour).toBe(9);
  });

  it("saving the briefing at 7:30 leaves the dashboard and Mail digest hour unchanged", async () => {
    const principal = await owner({ device: "none" });
    await database.db.insert(todayDashboardSettings).values({
      userId: principal.userId,
      morningHour: 9,
      morningMinute: 540,
    });
    const app = routes(principal);
    const before = mailDigestTime(morning, zone, 9);
    await app.request("/v1/today/morning-briefing", {
      method: "PATCH",
      body: JSON.stringify({ enabled: true, minute: 450 }),
      headers: { "content-type": "application/json" },
    });
    for (const step of ["seen", "completed", "agent_order_asked"])
      await app.request("/v1/today/setup", {
        method: "POST",
        body: JSON.stringify({ step }),
        headers: { "content-type": "application/json" },
      });
    const [row] = await database.db
      .select()
      .from(todayDashboardSettings)
      .where(eq(todayDashboardSettings.userId, principal.userId));
    expect(row).toMatchObject({ morningHour: 9, morningMinute: 450 });
    // The Mail digest reads only morning_hour, so its time is the same as before.
    expect(mailDigestTime(morning, zone, row?.morningHour ?? 8)).toEqual(before);
    expect((await (await app.request("/v1/today/dashboard")).json()).morningHour).toBe(9);
  });

  it("holds the briefing until quiet hours end when the rule is wait", async () => {
    quietRule = "wait";
    await owner();
    await tick();
    expect(transport).not.toHaveBeenCalled();
    expect(await deliveries()).toEqual([{ state: "pending", outcome: "quiet_hours" }]);
    // 8:00 New York time, when the default quiet window ends.
    clock = new Date("2026-12-07T13:00:00Z");
    await tick();
    expect(transport).toHaveBeenCalledTimes(1);
    expect(await deliveries()).toEqual([{ state: "accepted", outcome: "accepted" }]);
  });

  it("refuses setup writes from an agent", async () => {
    const principal = await owner({ device: "none" });
    const app = routes({ ...principal, actorType: "agent" });
    const response = await app.request("/v1/today/morning-briefing", {
      method: "PATCH",
      body: JSON.stringify({ enabled: false }),
      headers: { "content-type": "application/json" },
    });
    expect(response.status).toBe(403);
  });
});
