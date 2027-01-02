import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  nativePushCharges,
  nativePushDevices,
  nativePushEvents,
  sessions,
  users,
  workspaceDecisionCounts,
  workspaceMaintenanceRuns,
} from "@personal-os/database";
import type { OpenDecisions, WorkspaceAppId } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, eq } from "drizzle-orm";
import type { Principal } from "../types.js";
import { createNativePushRuntime } from "./native-push-runtime.js";
import { createNativePushService, enqueueNativePushEvent } from "./native-push-service.js";
import type { NativePushBadgeTransport, NativePushTransport } from "./native-push-transport.js";
import { createWorkspaceAlerts } from "./workspace-alerts.js";

const minute = 60_000;
const hour = 60 * minute;

describe.sequential("waiting decisions on icons and in alerts", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  const afternoon = new Date(new Date().setUTCHours(14, 0, 0, 0));
  const evening = new Date(new Date().setUTCHours(22, 30, 0, 0));
  let clock = afternoon;
  let waiting: Partial<Record<WorkspaceAppId, number>> = {};
  let broken: WorkspaceAppId[] = [];
  let events: { id: string; startsAt: string }[] = [];
  const transport = vi.fn<NativePushTransport>(async () => "accepted");
  const badgeTransport = vi.fn<NativePushBadgeTransport>(async () => "accepted");
  const starting = async (_userId: string, after: Date, until: Date) =>
    events.filter(
      ({ startsAt }) => Date.parse(startsAt) > +after && Date.parse(startsAt) <= +until,
    );
  const push = () =>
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
      badgeTransport,
      eventStarts: async (userId, id, startsAt) => {
        const at = new Date(startsAt);
        return (await starting(userId, new Date(+at - 1), at)).some((event) => event.id === id);
      },
      now: () => clock,
    });
  const alerts = () =>
    createWorkspaceAlerts({
      db: database.db,
      openDecisions: async () =>
        ({
          version: 1,
          generatedAt: clock.toISOString(),
          workspaces: (["mail", "finances", "calendar", "tasks"] as const).map((workspace) => ({
            workspace,
            coverage: broken.includes(workspace) ? "failed" : "covered",
            count: waiting[workspace] ?? 0,
            front: null,
          })),
        }) satisfies OpenDecisions,
      noteQuestions: async () => {
        if (broken.includes("notes")) throw new Error("unavailable");
        return waiting.notes ?? 0;
      },
      now: () => clock,
    });
  /** One pass as the server runs it. Counting starts over, as after a restart. */
  const pass = () =>
    createNativePushRuntime({
      db: database.db,
      enabled: () => true,
      dispatch: push().dispatch,
      startingEvents: starting,
      decisions: { check: alerts().check, badges: push().badges },
      now: () => clock,
    });
  /** Counts, then sends what the count found. */
  const count = async () => {
    await pass().run();
    await push().dispatch();
  };
  const later = (ms: number) => {
    clock = new Date(clock.getTime() + ms);
  };
  const sent = () =>
    transport.mock.calls.map(([{ topic, payload }]) => ({
      topic,
      title: payload.aps.alert.title,
      body: payload.aps.alert.body,
      badge: payload.aps.badge,
    }));
  const icons = () =>
    badgeTransport.mock.calls.map(([{ topic, payload }]) => [topic, payload.aps.badge]);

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
    vi.clearAllMocks();
    clock = afternoon;
    waiting = {};
    broken = [];
    events = [];
  });

  async function owner() {
    const userId = randomUUID();
    const sessionId = randomUUID();
    await database.db.insert(users).values({
      id: userId,
      email: `${userId}@example.com`,
      displayName: "Alerts",
      passwordHash: "unused",
      planningTimezone: "UTC",
    });
    await database.db.insert(sessions).values({
      id: sessionId,
      userId,
      tokenHash: randomUUID(),
      expiresAt: new Date(+afternoon + 7 * 24 * hour),
    });
    return {
      userId,
      actorId: userId,
      actorType: "user",
      sessionId,
      scopes: new Set(),
    } satisfies Principal as Principal;
  }
  async function install(principal: Principal, app?: WorkspaceAppId, phoneId?: string) {
    const installationId = randomUUID();
    await push().register(principal, {
      installationId,
      token: randomUUID().replaceAll("-", "").repeat(2),
      environment: "production",
      financeEnabled: !app || app === "finances",
      mailEnabled: !app || app === "mail",
      ...(app && phoneId ? { app, phoneId } : {}),
    });
    return installationId;
  }

  it("keeps calm defaults until the person chooses, one choice at a time", async () => {
    const principal = await owner();
    const { workspaces } = await alerts().list(principal);
    expect(workspaces.mail).toMatchObject({ badge: true, decisions: "daily", eventMinutes: 10 });
    expect(workspaces.finances.decisions).toBe("soon");
    await Promise.all([
      alerts().update(principal, "mail", { badge: false }),
      alerts().update(principal, "mail", { decisions: "off" }),
    ]);
    expect((await alerts().list(principal)).workspaces.mail).toMatchObject({
      badge: false,
      decisions: "off",
      sound: true,
    });
    await expect(
      alerts().list({ ...principal, actorType: "agent" } as Principal),
    ).rejects.toMatchObject({ code: "forbidden" });
  });

  it("puts every workspace on nohmi's icon and its own on each app's", async () => {
    const principal = await owner();
    const phone = await install(principal);
    await install(principal, "mail", phone);
    await install(principal, "notes", phone);
    waiting = { mail: 2, tasks: 1, notes: 3 };
    await count();
    expect(icons().sort()).toEqual([
      ["app.personal-os.mail", 2],
      ["app.personal-os.mobile", 6],
      ["app.personal-os.notes", 3],
    ]);
    // What already waited when counting began is on the icon, and no alert.
    expect(sent()).toEqual([]);

    // The same numbers are not sent twice, and a workspace that can't be read keeps its own.
    badgeTransport.mockClear();
    broken = ["mail", "notes"];
    waiting = { mail: 0, tasks: 1, notes: 0 };
    await count();
    expect(icons()).toEqual([]);

    broken = [];
    await alerts().update(principal, "tasks", { badge: false });
    await count();
    expect(icons().sort()).toEqual([
      ["app.personal-os.mail", 0],
      ["app.personal-os.mobile", 0],
      ["app.personal-os.notes", 0],
    ]);
    expect(await database.db.select().from(nativePushCharges)).toEqual([]);
  });

  it("asks Apple again only after an unknown answer, and never for a device that is off", async () => {
    const principal = await owner();
    const phone = await install(principal);
    waiting = { tasks: 1 };
    badgeTransport.mockResolvedValueOnce("uncertain").mockResolvedValueOnce("failed");
    await count();
    await count();
    await count();
    expect(icons()).toHaveLength(2);
    await push().disable(principal, phone);
    waiting = { tasks: 2 };
    await count();
    expect(icons()).toHaveLength(2);
  });

  it("tells of new decisions once a day, in the workspace's app, with the number", async () => {
    const principal = await owner();
    const phone = await install(principal);
    const tasks = await install(principal, "tasks", phone);
    // The Tasks app is switched off as a whole.
    waiting = { tasks: 1 };
    await count();
    waiting = { tasks: 2 };
    await count();
    expect(sent()).toEqual([]);

    later(21 * hour);
    await database.db
      .update(nativePushDevices)
      .set({ tasksEnabled: true })
      .where(eq(nativePushDevices.installationId, tasks));
    waiting = { tasks: 3 };
    await count();
    expect(sent()).toEqual([
      {
        topic: "app.personal-os.tasks",
        title: "noTasks",
        body: "3 decisions are waiting.",
        badge: 3,
      },
    ]);
    const { eventId } = transport.mock.calls[0]![0].payload;
    expect(await push().resolve(principal, eventId, tasks)).toMatchObject({
      destination: "today",
      decisions: "tasks",
    });

    // More the same day waits; one answered and one new is still news the next day.
    later(2 * hour);
    waiting = { tasks: 4 };
    await count();
    waiting = { tasks: 1 };
    await count();
    waiting = { tasks: 2 };
    later(19 * hour);
    await count();
    expect(sent().map(({ body }) => body)).toEqual([
      "3 decisions are waiting.",
      "2 decisions are waiting.",
    ]);
  });

  it("lets nohmi say what Apple refused to show in the workspace's app", async () => {
    const principal = await owner();
    const phone = await install(principal);
    await install(principal, "mail", phone);
    await count();
    transport.mockResolvedValueOnce("failed");
    waiting = { mail: 2 };
    await count();
    await push().dispatch();
    expect(sent()).toEqual([
      {
        topic: "app.personal-os.mail",
        title: "noMail",
        body: "2 decisions are waiting.",
        badge: 2,
      },
      {
        topic: "app.personal-os.mobile",
        title: "Mail",
        body: "2 decisions are waiting.",
        badge: 2,
      },
    ]);
    const { eventId } = transport.mock.calls[1]![0].payload;
    expect(await push().resolve(principal, eventId, phone)).toMatchObject({ decisions: "mail" });
  });

  it("gathers the workspaces without an app into one alert from nohmi", async () => {
    const principal = await owner();
    const phone = await install(principal);
    await count();
    waiting = { mail: 1, calendar: 1, notes: 1 };
    await alerts().update(principal, "calendar", { decisions: "off" });
    await count();
    expect(sent()).toEqual([
      {
        topic: "app.personal-os.mobile",
        title: "Today",
        body: "2 decisions are waiting.",
        badge: 3,
      },
    ]);
    const { eventId } = transport.mock.calls[0]![0].payload;
    const target = await push().resolve(principal, eventId, phone);
    expect(target.destination).toBe("today");
    expect(target.decisions).toBeUndefined();
  });

  it("says nothing about decisions that were seen or answered, or during quiet hours", async () => {
    const principal = await owner();
    const phone = await install(principal);
    await count();
    await alerts().update(principal, "mail", { decisions: "soon", sound: false });
    waiting = { mail: 2 };
    // nohmi is open, so its person sees them there.
    expect(await alerts().badge(principal, { installationId: phone }, "r")).toEqual({ badge: 2 });
    await count();
    expect(sent()).toEqual([]);
    // The app set its icon itself, so the server need not.
    expect(icons()).toEqual([["app.personal-os.mobile", 0]]);

    clock = evening;
    waiting = { mail: 3 };
    await count();
    expect(sent()).toEqual([]);
    clock = new Date(+evening + 10 * hour);
    await push().dispatch();
    expect(sent()).toEqual([expect.objectContaining({ title: "Mail", badge: 3 })]);
    expect(transport.mock.calls[0]![0].payload.aps.sound).toBeUndefined();

    later(2 * hour);
    waiting = { mail: 4 };
    await pass().run();
    await database.db.update(workspaceDecisionCounts).set({ count: 0, known: 0 });
    await push().dispatch();
    expect(sent()).toHaveLength(1);
  });

  it("follows the choices for Finances, also for an alert that already waits", async () => {
    const principal = await owner();
    await install(principal);
    const run = async (status: "blocked" | "completed") => {
      const id = randomUUID();
      // An account has one open run at a time, and the last one is over by now.
      await database.db.delete(workspaceMaintenanceRuns);
      await database.db.insert(workspaceMaintenanceRuns).values({
        id,
        userId: principal.userId,
        domain: "finances",
        status,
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
          kind: status === "blocked" ? "attention" : "activity",
          sourceRevision: status,
          createdAt: clock,
        }),
      );
    };
    await alerts().update(principal, "finances", { updates: false });
    await run("completed");
    expect(await database.db.select().from(nativePushEvents)).toEqual([]);
    await run("blocked");
    await alerts().update(principal, "finances", { decisions: "off" });
    await push().dispatch();
    expect(sent()).toEqual([]);

    await alerts().update(principal, "finances", { decisions: "daily" });
    await run("blocked");
    await push().dispatch();
    expect(sent()).toHaveLength(1);
    later(3 * hour);
    await run("blocked");
    await push().dispatch();
    expect(sent()).toHaveLength(1);
    later(18 * hour);
    await push().dispatch();
    expect(sent()).toHaveLength(2);
  });

  it("alerts before an event in noCalendar only, as long ahead as chosen", async () => {
    const principal = await owner();
    const phone = await install(principal);
    const startsAt = new Date(+clock + 30 * minute).toISOString();
    events = [{ id: randomUUID(), startsAt }];
    later(21 * minute);
    await pass().run();
    expect(sent()).toEqual([]);

    clock = afternoon;
    const calendar = await install(principal, "calendar", phone);
    later(15 * minute);
    await pass().run();
    expect(sent()).toEqual([]);
    later(5 * minute);
    await pass().run();
    await pass().run();
    expect(sent()).toEqual([
      expect.objectContaining({
        topic: "app.personal-os.calendar",
        title: "noCalendar",
        body: "An event starts in 10 minutes.",
      }),
    ]);
    const { eventId } = transport.mock.calls[0]![0].payload;
    expect(await push().resolve(principal, eventId, calendar)).toMatchObject({
      destination: "event",
      event: { id: events[0]!.id, startsAt },
    });
  });

  it("speaks once for events that start together, and not for one that moved", async () => {
    const principal = await owner();
    await install(principal, "calendar", randomUUID());
    await alerts().update(principal, "calendar", { eventMinutes: 0 });
    const startsAt = new Date(+clock + hour).toISOString();
    events = [
      { id: randomUUID(), startsAt },
      { id: randomUUID(), startsAt },
    ];
    clock = new Date(startsAt);
    await pass().run();
    expect(sent().map(({ body }) => body)).toEqual(["2 events are starting."]);

    const moved = { id: randomUUID(), startsAt: new Date(+clock + hour).toISOString() };
    events = [];
    later(hour);
    await database.db.transaction((tx) =>
      enqueueNativePushEvent(tx, {
        userId: principal.userId,
        sourceId: moved.id,
        sourceType: "event_soon",
        kind: "attention",
        sourceRevision: moved.startsAt,
        createdAt: clock,
      }),
    );
    await push().dispatch();
    await alerts().update(principal, "calendar", { eventMinutes: null });
    events = [{ id: randomUUID(), startsAt: new Date(+clock).toISOString() }];
    await pass().run();
    expect(sent()).toHaveLength(1);
    const [left] = await database.db
      .select()
      .from(nativePushEvents)
      .where(
        and(
          eq(nativePushEvents.userId, principal.userId),
          eq(nativePushEvents.sourceId, events[0]!.id),
        ),
      );
    expect(left).toBeUndefined();
  });
});
