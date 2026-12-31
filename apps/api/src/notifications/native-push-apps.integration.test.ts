import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  calendarAccounts,
  createDatabaseClient,
  type DatabaseClient,
  mailWorkspaceSettings,
  managedMailStatuses,
  migrateDatabase,
  nativePushCharges,
  nativePushDeliveries,
  nativePushDevices,
  nativePushEvents,
  reminders,
  sessions,
  users,
  workspaceMaintenanceRuns,
} from "@personal-os/database";
import type { WorkspaceAppId } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq, inArray } from "drizzle-orm";
import { createDueTasks } from "../tasks/due-tasks.js";
import { createTaskWorkspaceService } from "../tasks/workspace-service.js";
import type { Principal } from "../types.js";
import { createNativePushRuntime } from "./native-push-runtime.js";
import {
  createNativePushService,
  enqueueNativePushEvent,
  TASK_ALERT_DAILY_LIMIT,
} from "./native-push-service.js";
import type { NativePushProviderResult, NativePushTransport } from "./native-push-transport.js";

describe.sequential("alerts in a workspace's own app", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  // Quiet hours for a UTC account, and past its morning briefing.
  const evening = new Date(new Date().setUTCHours(22, 30, 0, 0));
  const afternoon = new Date(new Date().setUTCHours(14, 0, 0, 0));
  let clock = afternoon;
  let answer: (topic: string | undefined) => NativePushProviderResult = () => "accepted";
  const transport = vi.fn(async (input: Parameters<NativePushTransport>[0]) => answer(input.topic));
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
    });
  const pass = () =>
    createNativePushRuntime({
      db: database.db,
      enabled: () => true,
      dispatch: service().dispatch,
      dueTasks: createDueTasks(
        createTaskWorkspaceService({ db: database.db, now: () => clock, cursorSecret: "cursor" }),
      ),
      now: () => clock,
    }).run();
  const later = (ms: number) => {
    clock = new Date(clock.getTime() + ms);
  };
  const sent = () =>
    transport.mock.calls.map(([{ topic, payload }]) => ({
      topic,
      title: payload.aps.alert.title,
      body: payload.aps.alert.body,
      kind: payload.kind,
    }));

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
    answer = () => "accepted";
    clock = afternoon;
  });

  async function owner() {
    const userId = randomUUID();
    const sessionId = randomUUID();
    await database.db.insert(users).values({
      id: userId,
      email: `${userId}@example.com`,
      displayName: "Apps",
      passwordHash: "unused",
      planningTimezone: "UTC",
    });
    await database.db.insert(sessions).values({
      id: sessionId,
      userId,
      tokenHash: randomUUID(),
      expiresAt: new Date(afternoon.getTime() + 7 * 86_400_000),
    });
    await database.db
      .insert(mailWorkspaceSettings)
      .values({ userId, notifySummary: true, notifyAgentReply: true, notifyNewMail: true });
    const principal: Principal = {
      userId,
      actorId: userId,
      actorType: "user",
      sessionId,
      scopes: new Set(),
    };
    return principal;
  }
  const token = () => randomUUID().replaceAll("-", "").repeat(2);
  const nohmi = async (principal: Principal) => {
    const installationId = randomUUID();
    await service().register(principal, {
      installationId,
      token: token(),
      environment: "production",
      financeEnabled: true,
      mailEnabled: true,
    });
    return installationId;
  };
  const ownApp = async (principal: Principal, phoneId: string, app: WorkspaceAppId, on = true) => {
    const installationId = randomUUID();
    const registration = await service().register(principal, {
      installationId,
      phoneId,
      app,
      token: token(),
      environment: "production",
      financeEnabled: on && app === "finances",
      mailEnabled: on && app === "mail",
      tasksEnabled: on && app === "tasks",
    });
    return { installationId, registration };
  };
  const summary = async ({ userId }: Principal) => {
    await database.db
      .insert(managedMailStatuses)
      .values({ userId, writtenAt: clock, message: "private" });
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
  };
  const blockedRun = async ({ userId }: Principal) => {
    const id = randomUUID();
    await database.db.insert(workspaceMaintenanceRuns).values({
      id,
      userId,
      domain: "finances",
      status: "blocked",
      scope: { type: "all_outstanding" },
      rulebookVersion: "1",
      createdAt: clock,
      updatedAt: clock,
    });
    await database.db.transaction((tx) =>
      enqueueNativePushEvent(tx, {
        userId,
        sourceId: id,
        sourceType: "maintenance_run",
        kind: "attention",
        sourceRevision: "blocked",
        createdAt: clock,
      }),
    );
  };
  const task = async (
    { userId }: Principal,
    dueAt: Date,
    kind: "task" | "reminder" = "reminder",
  ) => {
    const id = randomUUID();
    await database.db.insert(reminders).values({ id, userId, title: "Private title", dueAt, kind });
    return id;
  };

  it("sends Mail's alert to noMail and leaves the rest to nohmi", async () => {
    const principal = await owner();
    const phone = await nohmi(principal);
    const mail = await ownApp(principal, phone, "mail");
    expect(mail.registration.status).toBe("registered");
    await summary(principal);
    await blockedRun(principal);
    await service().dispatch();
    expect(sent()).toHaveLength(2);
    expect(sent()).toEqual(
      expect.arrayContaining([
        {
          topic: "app.personal-os.mail",
          title: "noMail",
          body: "Your inbox summary is ready.",
          kind: "mail",
        },
        expect.objectContaining({ topic: "app.personal-os.mobile", title: "Finances" }),
      ]),
    );
    const { eventId, audience } = transport.mock.calls.find(
      ([{ topic }]) => topic === "app.personal-os.mail",
    )![0].payload;
    expect(audience).toBe(mail.registration.audience);
    expect(await service().resolve(principal, eventId, mail.installationId)).toMatchObject({
      destination: "mail_summary",
    });
    await expect(service().resolve(principal, eventId, phone)).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("keeps an alert turned off in its own app off, and a second iPhone on nohmi", async () => {
    const principal = await owner();
    const phone = await nohmi(principal);
    expect((await ownApp(principal, phone, "mail", false)).registration.status).toBe("disabled");
    await summary(principal);
    await service().dispatch();
    expect(sent()).toEqual([]);
    await nohmi(principal);
    later(60_000);
    await summary(principal);
    await service().dispatch();
    expect(sent()).toEqual([
      expect.objectContaining({ topic: "app.personal-os.mobile", title: "Mail" }),
    ]);
  });

  it("gives alerts back to nohmi when iOS keeps the app quiet, or it was deleted", async () => {
    const principal = await owner();
    const phone = await nohmi(principal);
    const mail = await ownApp(principal, phone, "mail");
    await summary(principal);
    expect(await service().phone(principal, phone, { installed: ["mail", "notes"] })).toEqual({
      apps: ["mail"],
    });
    // Waiting for noMail when the person switches it off in iOS Settings.
    await service().disable(principal, mail.installationId);
    await service().dispatch();
    expect(sent()).toEqual([expect.objectContaining({ topic: "app.personal-os.mobile" })]);

    transport.mockClear();
    await ownApp(principal, phone, "mail");
    expect(await service().phone(principal, phone, { installed: [] })).toEqual({ apps: [] });
    expect(await database.db.select().from(nativePushDevices)).toHaveLength(1);
    later(60_000);
    await summary(principal);
    await service().dispatch();
    expect(sent()).toEqual([expect.objectContaining({ topic: "app.personal-os.mobile" })]);
  });

  it.each(["invalid_token", "failed", "retryable"] as const)(
    "sends through nohmi when Apple answers %s for the app",
    async (refusal) => {
      const principal = await owner();
      const phone = await nohmi(principal);
      await ownApp(principal, phone, "mail");
      answer = (topic) => (topic === "app.personal-os.mail" ? refusal : "accepted");
      await summary(principal);
      for (let turn = 0; turn < 5; turn++) {
        await service().dispatch();
        later(10 * 60_000);
      }
      expect(sent().map(({ topic }) => topic)).toEqual([
        // A busy Apple is asked three times first.
        ...Array(refusal === "retryable" ? 3 : 1).fill("app.personal-os.mail"),
        "app.personal-os.mobile",
      ]);
      // A wrong address is forgotten; any other refusal may pass.
      expect(await database.db.select().from(nativePushDevices)).toHaveLength(
        refusal === "invalid_token" ? 1 : 2,
      );
      expect(await database.db.select().from(nativePushCharges)).toHaveLength(1);
    },
  );

  it("tells of a broken connection in the one app that misses something", async () => {
    const principal = await owner();
    const phone = await nohmi(principal);
    const calendar = await ownApp(principal, phone, "calendar");
    expect(calendar.registration.status).toBe("registered");
    const account = {
      userId: principal.userId,
      provider: "google" as const,
      email: "me@example.com",
      label: "Google",
      syncStatus: "error" as const,
      syncError: "It failed.",
      syncErrorCode: "connector_failed",
      syncErrorCategory: "authorization" as const,
      syncRecovery: "reconnect" as const,
      syncFailureCount: 5,
      lastSyncedAt: new Date(clock.getTime() - 3_600_000),
    };
    await database.db
      .insert(calendarAccounts)
      .values({ ...account, mailEnabled: false, calendarEnabled: true });
    await pass();
    expect(sent()).toEqual([
      expect.objectContaining({ topic: "app.personal-os.calendar", title: "noCalendar" }),
    ]);
    const { eventId } = transport.mock.calls[0]![0].payload;
    expect(await service().resolve(principal, eventId, calendar.installationId)).toMatchObject({
      destination: "today",
      connection: { provider: "google", reconnect: true },
    });

    transport.mockClear();
    later(60_000);
    // This one stops Mail and Calendar together, so nohmi says it once.
    await database.db.insert(calendarAccounts).values({
      ...account,
      email: "both@example.com",
      mailEnabled: true,
      calendarEnabled: true,
    });
    await pass();
    expect(sent()).toEqual([expect.objectContaining({ topic: "app.personal-os.mobile" })]);
    expect(sent()[0]?.body).toContain("Tap to reconnect");
  });

  it("tells noTasks when something is due, once, through quiet hours, and opens it", async () => {
    const principal = await owner();
    const phone = await nohmi(principal);
    clock = evening;
    const tasks = await ownApp(principal, phone, "tasks");
    await task(principal, new Date(clock.getTime() - 60_000));
    const id = await task(principal, new Date(clock.getTime() + 60_000));
    await pass();
    // What was due before the app could tell was nohmi's to say.
    expect(sent()).toEqual([]);
    later(90_000);
    await pass();
    await pass();
    expect(sent()).toEqual([
      {
        topic: "app.personal-os.tasks",
        title: "noTasks",
        body: "A reminder is due.",
        kind: "task",
      },
    ]);
    expect(JSON.stringify(transport.mock.calls[0]?.[0].payload)).not.toContain("Private title");
    const { eventId } = transport.mock.calls[0]![0].payload;
    const open = () => service().resolve(principal, eventId, tasks.installationId);
    expect(await open()).toMatchObject({ destination: "task", task: { id, kind: "reminder" } });
    await database.db.update(reminders).set({ completedAt: clock }).where(eq(reminders.id, id));
    expect(await open()).toMatchObject({ destination: "tasks" });
  });

  it("says how many are due at once, and nothing about what is done or moved", async () => {
    const principal = await owner();
    const tasks = await ownApp(principal, await nohmi(principal), "tasks");
    const due = new Date(clock.getTime() + 60_000);
    await task(principal, due);
    await task(principal, due);
    const done = await task(principal, due);
    await database.db.update(reminders).set({ completedAt: clock }).where(eq(reminders.id, done));
    later(90_000);
    await pass();
    expect(sent().map(({ body }) => body)).toEqual(["2 tasks and reminders are due."]);
    const { eventId } = transport.mock.calls[0]![0].payload;
    expect(await service().resolve(principal, eventId, tasks.installationId)).toMatchObject({
      destination: "tasks",
    });
    transport.mockClear();
    const moved = await task(principal, new Date(clock.getTime() - 1000));
    await database.db.transaction((tx) =>
      enqueueNativePushEvent(tx, {
        userId: principal.userId,
        sourceId: moved,
        sourceType: "task_due",
        kind: "attention",
        sourceRevision: due.toISOString(),
        createdAt: clock,
      }),
    );
    await service().dispatch();
    expect(sent()).toEqual([]);
  });

  it("leaves due tasks to nohmi's own schedule without noTasks", async () => {
    const principal = await owner();
    await nohmi(principal);
    await task(principal, new Date(clock.getTime() + 60_000));
    later(90_000);
    await pass();
    expect(await database.db.select().from(nativePushEvents)).toEqual([]);
  });

  it("stops due alerts at a ceiling of their own that Mail does not share", async () => {
    const principal = await owner();
    const phone = await nohmi(principal);
    await ownApp(principal, phone, "tasks");
    for (let count = 0; count < TASK_ALERT_DAILY_LIMIT; count++) {
      const [event] = await database.db
        .insert(nativePushEvents)
        .values({
          userId: principal.userId,
          sourceId: randomUUID(),
          sourceType: "task_due",
          kind: "attention",
          sourceRevision: clock.toISOString(),
        })
        .returning();
      await database.db
        .insert(nativePushCharges)
        .values({ eventId: event!.id, userId: principal.userId, chargedAt: clock });
    }
    await task(principal, new Date(clock.getTime() + 30_000));
    later(60_000);
    await pass();
    expect(sent()).toEqual([]);
    expect((await database.db.select().from(nativePushDeliveries))[0]?.outcomeCode).toBe(
      "push_budget_exhausted",
    );
    await summary(principal);
    await service().dispatch();
    expect(sent()).toEqual([expect.objectContaining({ title: "Mail" })]);
  });

  it("gives nohmi the one due alert Apple refused, and leaves it the rest", async () => {
    const principal = await owner();
    const phone = await nohmi(principal);
    await ownApp(principal, phone, "tasks");
    const id = await task(principal, new Date(clock.getTime() + 60_000));
    later(90_000);
    answer = (topic) => (topic === "app.personal-os.tasks" ? "failed" : "accepted");
    await pass();
    await pass();
    expect(sent()).toEqual([
      expect.objectContaining({ topic: "app.personal-os.tasks" }),
      {
        topic: "app.personal-os.mobile",
        title: "Tasks",
        body: "A reminder is due.",
        kind: "task",
      },
    ]);
    const { eventId } = transport.mock.calls[1]![0].payload;
    expect(await service().resolve(principal, eventId, phone)).toMatchObject({ task: { id } });
  });

  it("has nohmi schedule due alerts itself while Apple refuses noTasks and nohmi takes none", async () => {
    const principal = await owner();
    const phone = randomUUID();
    await ownApp(principal, phone, "tasks");
    const apps = () => service().phone(principal, phone, { installed: ["tasks"] });
    expect(await apps()).toEqual({ apps: ["tasks"] });
    await task(principal, new Date(clock.getTime() + 60_000));
    later(90_000);
    answer = () => "failed";
    await pass();
    expect(await apps()).toEqual({ apps: [] });
    // One that gets through makes them noTasks' again.
    await task(principal, new Date(clock.getTime() + 60_000));
    later(90_000);
    answer = () => "accepted";
    await pass();
    expect(await apps()).toEqual({ apps: ["tasks"] });
  });

  it("sends each waiting alert once when Apple refuses only the first", async () => {
    const principal = await owner();
    const phone = await nohmi(principal);
    await ownApp(principal, phone, "tasks");
    const due = new Date(clock.getTime() + 60_000);
    await task(principal, due);
    await task(principal, due);
    later(90_000);
    transport.mockImplementationOnce(async () => "failed");
    await pass();
    await pass();
    expect(sent().map(({ topic }) => topic)).toEqual([
      "app.personal-os.tasks",
      "app.personal-os.tasks",
      "app.personal-os.mobile",
    ]);
  });

  it("tells of a broken connection from nohmi when Apple refuses its app", async () => {
    const principal = await owner();
    const phone = await nohmi(principal);
    await ownApp(principal, phone, "calendar");
    await database.db.insert(calendarAccounts).values({
      userId: principal.userId,
      provider: "google",
      email: "me@example.com",
      label: "Google",
      syncStatus: "error",
      syncError: "It failed.",
      syncErrorCode: "connector_failed",
      syncErrorCategory: "authorization",
      syncRecovery: "reconnect",
      syncFailureCount: 5,
      lastSyncedAt: new Date(clock.getTime() - 3_600_000),
      mailEnabled: false,
      calendarEnabled: true,
    });
    answer = (topic) => (topic === "app.personal-os.calendar" ? "failed" : "accepted");
    await pass();
    await pass();
    expect(sent().map(({ topic }) => topic)).toEqual([
      "app.personal-os.calendar",
      "app.personal-os.mobile",
    ]);
  });

  it("counts only what is still due, and finds more than a page of it", async () => {
    const principal = await owner();
    await ownApp(principal, await nohmi(principal), "tasks");
    const due = new Date(clock.getTime() + 60_000);
    const all: string[] = [];
    for (let index = 0; index < 102; index++) all.push(await task(principal, due));
    later(90_000);
    transport.mockImplementation(async () => "retryable");
    await pass();
    expect(sent()[0]?.body).toBe("102 tasks and reminders are due.");
    transport.mockReset();
    transport.mockImplementation(async (input) => answer(input.topic));
    await database.db
      .update(reminders)
      .set({ completedAt: clock })
      .where(inArray(reminders.id, all.slice(0, 100)));
    // What was done meanwhile drops out as its turn comes.
    for (let turn = 0; turn < 6; turn++) {
      later(5 * 60_000);
      await pass();
    }
    expect(sent().map(({ body }) => body)).toEqual(["2 tasks and reminders are due."]);
  }, 30_000);

  it("keeps an alert off when the app it was switched off in goes away", async () => {
    const principal = await owner();
    const phone = await nohmi(principal);
    const mail = await ownApp(principal, phone, "mail", false);
    await service().disable(principal, mail.installationId);
    await summary(principal);
    await service().dispatch();
    expect(sent()).toEqual([]);
  });

  it("still tells what fell due just before Apple gave noTasks a new address", async () => {
    const principal = await owner();
    const phone = await nohmi(principal);
    const { installationId } = await ownApp(principal, phone, "tasks");
    await task(principal, new Date(clock.getTime() + 30_000));
    later(60_000);
    await service().register(principal, {
      installationId,
      phoneId: phone,
      app: "tasks",
      token: token(),
      environment: "production",
      financeEnabled: false,
      mailEnabled: false,
      tasksEnabled: true,
    });
    await pass();
    expect(sent()).toEqual([expect.objectContaining({ topic: "app.personal-os.tasks" })]);
  });
});
