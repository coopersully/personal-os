import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  nativePushDeliveries,
  nativePushEvents,
  notificationPreferences,
  reminders,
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
import { errorResponse } from "../errors.js";
import { mailDigestTime } from "../mail/managed-notices.js";
import { createNativePushRuntime } from "../notifications/native-push-runtime.js";
import {
  createNativePushService,
  enqueueNativePushEvent,
} from "../notifications/native-push-service.js";
import type {
  NativePushProviderResult,
  NativePushTransport,
} from "../notifications/native-push-transport.js";
import { registerTodayDashboard } from "../routes/today-dashboard.js";
import { registerTodaySetup } from "../routes/today-setup.js";
import type { AppEnv, Principal, RequestLog } from "../types.js";
import { createTodayGlanceService } from "./glance-service.js";
import { briefingRead, createTodayBriefingBody, hasCommitmentRecords } from "./morning-briefing.js";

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
    glance({
      kind: "clear",
      count: 0,
      lastCheckedAt: morning.toISOString(),
      uncheckedWorkspace: null,
    });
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
  /** When set, the set-up check's Tasks/Reminders read fails. */
  let setupFails = false;
  /** Overrides the Today read timeout. */
  let readTimeoutMs: number | undefined;
  /**
   * The real Today glance and setup signal over the database: Tasks/Reminders are read from the
   * reminders table; Mail, Calendar (only the nohmi calendar) and Finances are unconnected.
   */
  const realGlance = () =>
    createTodayGlanceService({
      agentConnected: async () => false,
      hasCommitmentRecords: async (userId) => {
        if (setupFails) throw new Error("reminders unreadable");
        return hasCommitmentRecords(database.db, userId);
      },
      // Finances and Mail are unconnected, so the glance never asks them for their own glance.
      financeGlance: async () => {
        throw new Error("Finances is not connected");
      },
      listCalendars: async () => [
        {
          accountId: randomUUID(),
          color: null,
          id: randomUUID(),
          isPrimary: true,
          isSelected: true,
          isWritable: true,
          lastSyncedAt: null,
          name: "nohmi",
          provider: "local",
          timezone: zone,
        },
      ],
      listEvents: async () => [],
      listFinanceAccounts: async () => [],
      listMailAccounts: async () => [],
      listReminders: async () => [],
      listScheduleDecisions: async () => [],
      listTasks: async () => [],
      mailGlance: async () => {
        throw new Error("Mail is not connected");
      },
      now: () => clock,
    });
  let realPath = false;
  let glanceService: ReturnType<typeof realGlance> | null = null;
  const service = () =>
    createNativePushService({
      morningBriefingQuietHours: quietRule,
      ...(readTimeoutMs === undefined ? {} : { todayBriefingReadTimeoutMs: readTimeoutMs }),
      appBaseUrl: "https://app.example.com",
      db: database.db,
      encryptionKey,
      config,
      transport,
      now: () => clock,
      log: (entry) => logs.push(entry),
      todayBriefingBody: realPath
        ? createTodayBriefingBody(glanceService ?? realGlance())
        : async () => briefingRead(morningBriefingBody(await briefing())),
    });
  const logs: RequestLog[] = [];
  let dispatch: ((continuing: () => boolean) => Promise<void>) | null = null;
  const runtime = () =>
    createNativePushRuntime({
      db: database.db,
      enabled: () => true,
      dispatch: dispatch ?? service().dispatch,
      now: () => clock,
      log: (entry) => logs.push(entry),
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
    realPath = false;
    glanceService = null;
    setupFails = false;
    readTimeoutMs = undefined;
    dispatch = null;
    logs.length = 0;
    briefing = async () =>
      glance({
        kind: "clear",
        count: 0,
        lastCheckedAt: morning.toISOString(),
        uncheckedWorkspace: null,
      });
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
      c.set("requestId", "morning-briefing");
      await next();
    });
    app.onError(errorResponse);
    registerTodaySetup(
      app,
      database.db,
      () => clock,
      (userId) => realGlance().workspaceSetUp(userId),
    );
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
    expect(payload?.aps.alert).toEqual({ title: "Today", body: "You're clear" });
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
      glance({
        kind: "stale",
        count: 0,
        lastCheckedAt: "2026-12-07T11:10:00.000Z",
        uncheckedWorkspace: null,
      });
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

  it("sends nothing when switched off or without a registered device", async () => {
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
  });

  it("waits for any workspace to be set up, through the real glance and setup signal", async () => {
    realPath = true;
    const principal = await owner();
    const read = async () =>
      (await (await routes(principal).request("/v1/today/setup")).json()) as TodaySetup;
    // A new account: Tasks is readable and the nohmi calendar exists, but nothing is set up.
    expect((await read()).workspaceSetUp).toBe(false);
    await tick();
    expect(transport).not.toHaveBeenCalled();
    expect(await deliveries()).toEqual([{ state: "suppressed", outcome: "not_set_up" }]);

    // One reminder is enough: setup is offered and the next morning's briefing goes out.
    await database.db.insert(reminders).values({ userId: principal.userId, title: "Call Sam" });
    expect((await read()).workspaceSetUp).toBe(true);
    clock = new Date(morning.getTime() + 86_400_000);
    await tick();
    expect(transport).toHaveBeenCalledTimes(1);
    expect(transport.mock.calls[0]?.[0].payload.aps.alert.body).toBe("You're clear");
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

  it("stores setup progress once per account and never touches the dashboard hour", async () => {
    const principal = await owner({ device: "none" });
    const app = routes(principal);
    const read = async () => (await (await app.request("/v1/today/setup")).json()) as TodaySetup;
    expect(await read()).toEqual({
      morningBriefing: { enabled: true, minute: 450 },
      decisionAlerts: { enabled: false },
      status: "not_started",
      agentOrderAskedAt: null,
      agents: {
        finances: false,
        mail: false,
        tasks: false,
        calendar: false,
        notes: false,
        coordinator: false,
      },
      workspaceSetUp: false,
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
    for (const step of ["seen", "completed", "agent_order_asked"]) {
      const refused = await app.request("/v1/today/setup", {
        method: "POST",
        body: JSON.stringify({ step }),
        headers: { "content-type": "application/json" },
      });
      expect(refused.status).toBe(403);
    }
    expect(
      await database.db
        .select()
        .from(todayDashboardSettings)
        .where(eq(todayDashboardSettings.userId, principal.userId)),
    ).toEqual([]);
  });

  it("never sends a held briefing more than three hours after its morning time", async () => {
    quietRule = "wait";
    // 7:30 New York time falls in the default 22:00-8:00 quiet window; a long window holds it.
    const principal = await owner();
    await database.db.insert(notificationPreferences).values({
      userId: principal.userId,
      scope: "global",
      revision: 1,
      preferences: {
        ...defaultNotificationPreferences,
        quietStartMinute: 22 * 60,
        quietEndMinute: 11 * 60,
      },
    });
    await tick();
    expect(await deliveries()).toEqual([{ state: "pending", outcome: "quiet_hours" }]);
    // 10:29 is the last minute of the window and still quiet; it stays held.
    clock = new Date(morning.getTime() + (3 * 60 - 1) * 60_000);
    await tick();
    expect(await deliveries()).toEqual([{ state: "pending", outcome: "quiet_hours" }]);
    // Quiet hours end at 11:00, but the morning is over: it is dropped, never sent late.
    clock = new Date(morning.getTime() + (3 * 60 + 30) * 60_000);
    await tick();
    expect(transport).not.toHaveBeenCalled();
    expect(await deliveries()).toEqual([
      { state: "suppressed", outcome: "authority_or_source_changed" },
    ]);
  });

  it("sends a time skipped by spring forward at the first minute after it", async () => {
    const principal = await owner();
    await routes(principal).request("/v1/today/morning-briefing", {
      method: "PATCH",
      body: JSON.stringify({ minute: 2 * 60 + 30 }),
      headers: { "content-type": "application/json" },
    });
    // March 14, 2027: 1:59 EST is 06:59Z, and the next minute is 3:00 EDT (07:00Z).
    clock = new Date("2027-03-14T06:59:00Z");
    await tick();
    expect(transport).not.toHaveBeenCalled();
    clock = new Date("2027-03-14T07:00:00Z");
    await tick();
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["2027-11-07T07:30:00Z", 0, 0],
    ["2027-11-07T06:10:00Z", 90, 1],
    ["2027-03-14T09:59:00Z", 150, 1],
  ] as const)("discovers by elapsed time after a restart at %s", async (at, minute, count) => {
    const principal = await owner();
    await routes(principal).request("/v1/today/morning-briefing", {
      method: "PATCH",
      body: JSON.stringify({ minute }),
      headers: { "content-type": "application/json" },
    });
    clock = new Date(at);
    await tick();
    await tick();
    expect(transport).toHaveBeenCalledTimes(count);
    expect(await database.db.select().from(nativePushEvents)).toHaveLength(count);
  });

  it("sends once when fall back repeats the morning time", async () => {
    const principal = await owner();
    await routes(principal).request("/v1/today/morning-briefing", {
      method: "PATCH",
      body: JSON.stringify({ minute: 60 + 30 }),
      headers: { "content-type": "application/json" },
    });
    // November 7, 2027: 1:30 EDT is 05:30Z and 1:30 EST is 06:30Z.
    clock = new Date("2027-11-07T05:30:00Z");
    await tick();
    clock = new Date("2027-11-07T06:30:00Z");
    await tick();
    expect(transport).toHaveBeenCalledTimes(1);
    expect(await database.db.select().from(nativePushEvents)).toHaveLength(1);
  });

  it("suppresses a retry moved into a missing final hour without stranding its claim", async () => {
    const principal = await owner();
    await database.db
      .update(users)
      .set({ planningTimezone: "America/Nuuk" })
      .where(eq(users.id, principal.userId));
    const changeTime = async (minute: number) => {
      const response = await routes(principal).request("/v1/today/morning-briefing", {
        method: "PATCH",
        body: JSON.stringify({ minute }),
        headers: { "content-type": "application/json" },
      });
      expect(response.status).toBe(200);
    };
    // 22:58 local. A retry is due one minute before the jump from 22:59 to midnight.
    clock = new Date("2027-03-28T00:58:00Z");
    await changeTime(22 * 60 + 58);
    providerResult = "retryable";
    await tick();
    expect(await deliveries()).toEqual([{ state: "pending", outcome: "retryable" }]);

    await changeTime(23 * 60 + 30);
    providerResult = "accepted";
    clock = new Date("2027-03-28T00:59:00Z");
    await tick();
    expect(await deliveries()).toEqual([
      { state: "suppressed", outcome: "authority_or_source_changed" },
    ]);
    clock = new Date("2027-03-28T01:00:00Z");
    await tick();
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("keeps one delivery when independent workers race through both occurrences of 01:30", async () => {
    const principal = await owner();
    await database.db
      .insert(todayDashboardSettings)
      .values({ userId: principal.userId, morningMinute: 90 });
    // Each tick constructs a distinct runtime, so singleflight cannot mask a duplicate.
    clock = new Date("2027-11-07T05:30:00Z");
    providerResult = "retryable";
    await Promise.all([tick(), tick()]);
    expect(transport).toHaveBeenCalledTimes(1);
    expect(await deliveries()).toEqual([{ state: "pending", outcome: "retryable" }]);

    // A restart during the repeated hour may retry the same delivery, never enqueue another.
    clock = new Date("2027-11-07T06:30:00Z");
    providerResult = "accepted";
    await Promise.all([tick(), tick()]);
    clock = new Date("2027-11-07T06:32:00Z");
    await tick();
    expect(transport).toHaveBeenCalledTimes(2);
    expect(transport.mock.calls[1]?.[0].id).toBe(transport.mock.calls[0]?.[0].id);
    expect(await deliveries()).toEqual([{ state: "accepted", outcome: "accepted" }]);
    expect(await database.db.select().from(nativePushEvents)).toMatchObject([
      { sourceRevision: "2027-11-07" },
    ]);
  });

  it("sends nothing when the set-up check fails, even to a new account, and retries", async () => {
    realPath = true;
    setupFails = true;
    await owner();
    await tick();
    // Unknown is "not yet", never "set up": no "couldn't check" briefing goes out.
    expect(transport).not.toHaveBeenCalled();
    expect(await deliveries()).toEqual([{ state: "pending", outcome: "setup_unknown" }]);
    // A later pass within the morning's window that can check sends nothing to an account with
    // no workspace set up.
    setupFails = false;
    clock = new Date(morning.getTime() + 2 * 60_000);
    await tick();
    expect(transport).not.toHaveBeenCalled();
    expect(await deliveries()).toEqual([{ state: "suppressed", outcome: "not_set_up" }]);
  });

  it("stops retrying a set-up check that keeps failing after three attempts", async () => {
    realPath = true;
    setupFails = true;
    await owner();
    for (const minutes of [0, 2, 4]) {
      clock = new Date(morning.getTime() + minutes * 60_000);
      await tick();
    }
    expect(transport).not.toHaveBeenCalled();
    expect(await deliveries()).toEqual([{ state: "suppressed", outcome: "setup_unknown" }]);
  });

  it("keeps couldn't check for a set-up account whose glance cannot be read", async () => {
    realPath = true;
    const principal = await owner();
    await database.db.insert(reminders).values({ userId: principal.userId, title: "Call Sam" });
    const real = realGlance();
    glanceService = {
      ...real,
      glance: async () => {
        throw new Error("glance down");
      },
    };
    await tick();
    expect(transport.mock.calls[0]?.[0].payload.aps.alert.body).toContain("couldn't check");
  });

  it("bounds a slow Today read and says it couldn't check, inside the claim", async () => {
    realPath = true;
    readTimeoutMs = 20;
    const principal = await owner();
    await database.db.insert(reminders).values({ userId: principal.userId, title: "Call Sam" });
    const real = realGlance();
    glanceService = { ...real, glance: () => new Promise<never>(() => {}) };
    await tick();
    expect(transport).toHaveBeenCalledTimes(1);
    expect(transport.mock.calls[0]?.[0].payload.aps.alert.body).toContain("couldn't check");
    expect(await deliveries()).toEqual([{ state: "accepted", outcome: "accepted" }]);
    const timedOut = logs.filter((entry) => entry.event === "today_briefing_read_timed_out");
    expect(timedOut).toEqual([
      expect.objectContaining({
        durationMs: expect.any(Number),
        path: "/internal/native-push/today-briefing",
        requestId: expect.stringMatching(/^morning-briefing-[0-9a-f-]{36}$/),
        status: 504,
      }),
    ]);
    expect(timedOut[0]?.requestId).not.toContain(principal.userId);
  });

  it("logs a set-up check that timed out and sends nothing", async () => {
    realPath = true;
    readTimeoutMs = 20;
    await owner();
    const real = realGlance();
    glanceService = { ...real, workspaceSetUp: () => new Promise<never>(() => {}) };
    await tick();
    expect(transport).not.toHaveBeenCalled();
    expect(await deliveries()).toEqual([{ state: "pending", outcome: "setup_unknown" }]);
    expect(logs.filter((entry) => entry.event === "today_briefing_read_timed_out")).toHaveLength(1);
  });

  it("fails after three lease expiries and treats a missing lease as expired", async () => {
    await owner();
    // Every read outlives the 60-second submission lease.
    briefing = async () => {
      clock = new Date(clock.getTime() + 61_000);
      return glance({
        kind: "clear",
        count: 0,
        lastCheckedAt: morning.toISOString(),
        uncheckedWorkspace: null,
      });
    };
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      await tick();
      expect(await deliveries()).toEqual([
        { state: attempt < 3 ? "pending" : "failed", outcome: "lease_expired" },
      ]);
      clock = new Date(clock.getTime() + 60_000);
    }
    expect(transport).not.toHaveBeenCalled();

    // A claim whose lease is missing is never treated as live.
    await database.db.delete(users);
    clock = morning;
    await owner();
    briefing = async () => {
      await database.db.update(nativePushDeliveries).set({ leaseUntil: null });
      return glance({
        kind: "clear",
        count: 0,
        lastCheckedAt: morning.toISOString(),
        uncheckedWorkspace: null,
      });
    };
    await tick();
    expect(transport).not.toHaveBeenCalled();
    expect(await deliveries()).toEqual([{ state: "pending", outcome: "lease_expired" }]);
  });

  it("never sends once its claim was called uncertain while Today was being read", async () => {
    await owner();
    briefing = async () => {
      // A later pass found this lease stale and recorded it as uncertain.
      await database.db
        .update(nativePushDeliveries)
        .set({ state: "uncertain", outcomeCode: "submission_interrupted" });
      return glance({
        kind: "clear",
        count: 0,
        lastCheckedAt: morning.toISOString(),
        uncheckedWorkspace: null,
      });
    };
    await tick();
    expect(transport).not.toHaveBeenCalled();
    expect(await deliveries()).toEqual([{ state: "uncertain", outcome: "submission_interrupted" }]);
  });

  it("never sends under a lease that ran out while Today was being read, and retries", async () => {
    await owner();
    let slow = true;
    briefing = async () => {
      // The read outlives the 60-second submission lease.
      if (slow) clock = new Date(clock.getTime() + 61_000);
      slow = false;
      return glance({
        kind: "clear",
        count: 0,
        lastCheckedAt: morning.toISOString(),
        uncheckedWorkspace: null,
      });
    };
    await tick();
    expect(transport).not.toHaveBeenCalled();
    expect(await deliveries()).toEqual([{ state: "pending", outcome: "lease_expired" }]);
    clock = new Date(clock.getTime() + 60_000);
    await tick();
    expect(transport).toHaveBeenCalledTimes(1);
    expect(await deliveries()).toEqual([{ state: "accepted", outcome: "accepted" }]);
  });

  it("processes Finance before slow briefings and leaves the next account for recovery", async () => {
    const principal = await owner();
    await owner();
    dispatch = async () => {};
    await tick();
    clock = new Date(clock.getTime() + 1000);
    // A Finance reply whose source has gone away must be suppressed, even behind the backlog.
    await database.db.transaction((tx) =>
      enqueueNativePushEvent(tx, {
        userId: principal.userId,
        sourceId: randomUUID(),
        kind: "reply",
        sourceRevision: "1",
        createdAt: clock,
      }),
    );
    const normal = briefing;
    let atFirstRead: Awaited<ReturnType<typeof deliveries>> | undefined;
    briefing = async () => {
      atFirstRead ??= await deliveries();
      clock = new Date(clock.getTime() + 20000);
      return normal();
    };
    dispatch = null;
    await tick();
    expect(atFirstRead).toContainEqual({
      state: "suppressed",
      outcome: "authority_or_source_changed",
    });
    expect(transport).toHaveBeenCalledTimes(1);
    await tick();
    expect(transport).toHaveBeenCalledTimes(2);
  });

  it("reads Today once per briefing for every device in a pass", async () => {
    const principal = await owner();
    clock = new Date(morning.getTime() - 3_600_000);
    await service().register(principal, {
      installationId: randomUUID(),
      token: randomUUID().replaceAll("-", "").repeat(2),
      environment: "production",
      financeEnabled: false,
      mailEnabled: true,
    });
    clock = morning;
    const reads = vi.fn(async () =>
      glance({
        kind: "clear",
        count: 0,
        lastCheckedAt: morning.toISOString(),
        uncheckedWorkspace: null,
      }),
    );
    briefing = reads;
    await tick();
    expect(transport).toHaveBeenCalledTimes(2);
    expect(reads).toHaveBeenCalledTimes(1);
  });

  /** The test database with one method replaced; everything else passes through. */
  function databaseWith(name: "execute" | "transaction", replacement: unknown) {
    return new Proxy(database.db, {
      get(target, property, receiver) {
        if (property === name) return replacement;
        const value = Reflect.get(target, property, receiver);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  }

  it("isolates a failed morning discovery: Finance discovery and dispatch still run", async () => {
    await owner();
    const ran = vi.fn(async () => {});
    let calls = 0;
    const execute = (query: Parameters<typeof database.db.execute>[0]) => {
      calls += 1;
      // The morning query runs first in a pass.
      if (calls === 1) return Promise.reject(new Error("discovery down"));
      return database.db.execute(query);
    };
    const failing = createNativePushRuntime({
      db: databaseWith("execute", execute),
      enabled: () => true,
      dispatch: ran,
      now: () => clock,
      log: (entry) => logs.push(entry),
    });
    await failing.run();
    // The Finance query ran after it, then dispatch.
    expect(calls).toBe(2);
    expect(ran).toHaveBeenCalledTimes(1);
    expect(logs).toEqual([
      expect.objectContaining({
        event: "native_push_morning_discovery_failed",
        errorName: "Error",
        path: "/internal/native-push/today-briefing/pass",
        status: 503,
      }),
    ]);
    // The next pass discovers the briefing normally.
    await tick();
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("passes over one account's failure and an unknown time zone without stalling the rest", async () => {
    const accounts = [await owner(), await owner(), await owner()].sort((left, right) =>
      left.userId.localeCompare(right.userId),
    );
    const [first, second, third] = accounts as [Principal, Principal, Principal];
    // PostgreSQL does not know this zone: the account is skipped in SQL, not failing the query.
    await database.db
      .update(users)
      .set({ planningTimezone: "Not/AZone" })
      .where(eq(users.id, third.userId));
    let transactions = 0;
    const transaction = (work: Parameters<typeof database.db.transaction>[0]) => {
      transactions += 1;
      // The first account's enqueue fails once.
      if (transactions === 1) return Promise.reject(new Error("enqueue failed"));
      return database.db.transaction(work);
    };
    const flaky = createNativePushRuntime({
      db: databaseWith("transaction", transaction),
      enabled: () => true,
      dispatch: async () => {},
      now: () => clock,
      log: (entry) => logs.push(entry),
    });
    await flaky.run();
    const owners = async () =>
      (await database.db.select().from(nativePushEvents)).map((event) => event.userId).sort();
    expect(await owners()).toEqual([second.userId]);
    expect(logs).toEqual([
      expect.objectContaining({
        event: "native_push_morning_discovery_failed",
        path: "/internal/native-push/today-briefing/user",
      }),
    ]);
    // A later pass retries it.
    await flaky.run();
    expect(await owners()).toEqual([first.userId, second.userId].sort());
    expect(logs).toHaveLength(1);
  });
});
