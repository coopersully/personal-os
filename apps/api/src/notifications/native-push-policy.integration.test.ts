import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  calendarAccounts,
  createDatabaseClient,
  type DatabaseClient,
  desktopMailActivity,
  mailboxes,
  mailThreads,
  mailWorkspaceSettings,
  migrateDatabase,
  nativePushCharges,
  nativePushDeliveries,
  nativePushEvents,
  notificationPreferences,
  sessions,
  users,
  workspaceMaintenanceRuns,
} from "@personal-os/database";
import { defaultNotificationPreferences } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { createWorkspaceMaintenanceService } from "../agents/workspace-maintenance-service.js";
import type { Principal } from "../types.js";
import { createNativePushRuntime } from "./native-push-runtime.js";
import { createNativePushService, enqueueNativePushEvent } from "./native-push-service.js";
import type { NativePushProviderResult, NativePushTransport } from "./native-push-transport.js";

describe.sequential("native push alert policy", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  // An afternoon outside quiet hours and the morning briefing window for a UTC account.
  const baseline = new Date(new Date().setUTCHours(14, 0, 0, 0));
  let clock = baseline;
  const transport = vi.fn(
    async (_input: Parameters<NativePushTransport>[0]) => "accepted" as NativePushProviderResult,
  );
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
    clock = baseline;
  });

  async function owner() {
    const id = randomUUID();
    const sessionId = randomUUID();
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
    await service().register(principal, {
      installationId: randomUUID(),
      token: "ab".repeat(32),
      environment: "production",
      financeEnabled: true,
      mailEnabled: true,
    });
    return principal;
  }
  async function blockedRun(principal: Principal) {
    const [run] = await database.db
      .insert(workspaceMaintenanceRuns)
      .values({
        userId: principal.userId,
        domain: "finances",
        status: "blocked",
        scope: { type: "all_outstanding" },
        rulebookVersion: "1",
      })
      .returning();
    if (!run) throw new Error("missing run");
    return run;
  }
  const outcomes = async () =>
    (await database.db.select().from(nativePushDeliveries)).map((row) => row.outcomeCode);

  it("keeps Finance alerts off while notifications are off for the account", async () => {
    const principal = await owner();
    const preferences = { ...defaultNotificationPreferences };
    await database.db.insert(notificationPreferences).values([
      {
        userId: principal.userId,
        scope: "finances",
        revision: 1,
        preferences: { ...preferences, reminderDays: 3 },
      },
      {
        userId: principal.userId,
        scope: "global",
        revision: 1,
        preferences: { ...preferences, enabled: false },
      },
    ]);
    const run = await blockedRun(principal);
    await database.db.transaction((tx) =>
      enqueueNativePushEvent(tx, {
        userId: principal.userId,
        sourceId: run.id,
        sourceType: "maintenance_run",
        kind: "attention",
        sourceRevision: "blocked",
        createdAt: clock,
      }),
    );
    await service().dispatch();
    expect(transport).not.toHaveBeenCalled();
    expect(await outcomes()).toEqual(["preferences_disabled"]);
  });

  it("does not alert about a failed run that was replaced or dismissed", async () => {
    // Discovery compares the device with real run times, so it was registered a minute ago.
    clock = new Date(Date.now() - 60_000);
    const principal = await owner();
    const run = await blockedRun(principal);
    const maintenance = createWorkspaceMaintenanceService({
      db: database.db,
      now: () => new Date(),
    });
    const replacement = await maintenance.restartBlocked({
      expectedRulebookVersion: "1",
      runId: run.id,
    });
    const runtime = createNativePushRuntime({
      db: database.db,
      enabled: () => true,
      dispatch: async () => undefined,
      now: () => new Date("2026-12-07T20:00:00.000Z"),
    });
    const events = () =>
      database.db
        .select({
          sourceId: nativePushEvents.sourceId,
          sourceRevision: nativePushEvents.sourceRevision,
        })
        .from(nativePushEvents);
    await runtime.run();
    expect(await events()).toEqual([]);
    const settle = (lastSafeError: { code: string; message: string }) =>
      database.db
        .update(workspaceMaintenanceRuns)
        .set({ lastSafeError, status: "failed_terminal" })
        .where(eq(workspaceMaintenanceRuns.id, replacement.id));
    await settle({
      code: "finance_maintenance_review_dismissed",
      message: "The proposed Finance maintenance turn was dismissed.",
    });
    await runtime.run();
    expect(await events()).toEqual([]);
    // A run that failed on its own still alerts.
    await settle({ code: "not_found", message: "The account is gone." });
    await runtime.run();
    expect(await events()).toEqual([
      { sourceId: replacement.id, sourceRevision: "failed_terminal" },
    ]);
  });

  it("drops a held failure alert once a newer run took over", async () => {
    clock = new Date(new Date(baseline).setUTCHours(1, 0, 0, 0));
    const principal = await owner();
    const failed = await blockedRun(principal);
    await database.db
      .update(workspaceMaintenanceRuns)
      .set({ status: "failed_terminal" })
      .where(eq(workspaceMaintenanceRuns.id, failed.id));
    await database.db.transaction((tx) =>
      enqueueNativePushEvent(tx, {
        userId: principal.userId,
        sourceId: failed.id,
        sourceType: "maintenance_run",
        kind: "attention",
        sourceRevision: "failed_terminal",
        createdAt: clock,
      }),
    );
    await service().dispatch();
    expect(await outcomes()).toEqual(["quiet_hours"]);
    const newer = await blockedRun(principal);
    await database.db
      .update(workspaceMaintenanceRuns)
      .set({ status: "completed" })
      .where(eq(workspaceMaintenanceRuns.id, newer.id));
    clock = new Date(new Date(baseline).setUTCHours(8, 0, 0, 0));
    await service().dispatch();
    expect(transport).not.toHaveBeenCalled();
    expect(await outcomes()).toEqual(["already_handled"]);
  });

  async function inbox(principal: Principal) {
    const [account] = await database.db
      .insert(calendarAccounts)
      .values({
        label: "Mail",
        mailEnabled: true,
        provider: "google",
        providerAccountId: `mail-${principal.userId}`,
        userId: principal.userId,
      })
      .returning();
    if (!account) throw new Error("missing account");
    await database.db.insert(mailboxes).values({
      accountId: account.id,
      name: "Inbox",
      provider: "google",
      remoteMailboxId: "INBOX",
      role: "inbox",
      userId: principal.userId,
    });
    await database.db
      .insert(mailWorkspaceSettings)
      .values({ userId: principal.userId, notifyNewMail: true });
    let sequence = 0;
    return async (receivedAt: Date) => {
      sequence += 1;
      const [thread] = await database.db
        .insert(mailThreads)
        .values({
          accountId: account.id,
          bodyText: "Body",
          from: { address: "sender@example.com", name: "Sender" },
          provider: "google",
          receivedAt,
          remoteMailboxIds: ["INBOX"],
          remoteThreadId: `thread-${sequence}`,
          snippet: "Snippet",
          subject: "Subject",
          unread: true,
          userId: principal.userId,
        })
        .returning();
      if (!thread) throw new Error("missing thread");
      const [activity] = await database.db
        .insert(desktopMailActivity)
        .values({
          accountId: account.id,
          eligible: true,
          receivedAt,
          remoteMessageId: `message-${sequence}`,
          threadId: thread.id,
          userId: principal.userId,
        })
        .returning();
      if (!activity) throw new Error("missing activity");
      await database.db.transaction((tx) =>
        enqueueNativePushEvent(tx, {
          userId: principal.userId,
          sourceId: thread.id,
          sourceRevision: activity.sequence.toString(),
          sourceType: "mail_message",
          kind: "activity",
          createdAt: receivedAt,
        }),
      );
      return thread;
    };
  }

  it("does not alert about mail that was read or archived while the alert waited", async () => {
    const principal = await owner();
    const receive = await inbox(principal);
    const read = await receive(clock);
    const archived = await receive(clock);
    await database.db.update(mailThreads).set({ unread: false }).where(eq(mailThreads.id, read.id));
    await database.db
      .update(mailThreads)
      .set({ remoteMailboxIds: ["ARCHIVE"] })
      .where(eq(mailThreads.id, archived.id));
    await service().dispatch();
    expect(transport).not.toHaveBeenCalled();
    expect(await outcomes()).toEqual(["already_handled", "already_handled"]);
    await receive(clock);
    await service().dispatch();
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("sends one new-mail alert for everything that arrived overnight", async () => {
    clock = new Date(new Date(baseline).setUTCHours(1, 0, 0, 0));
    const principal = await owner();
    const receive = await inbox(principal);
    for (let index = 0; index < 6; index++) await receive(clock);
    await service().dispatch();
    expect(transport).not.toHaveBeenCalled();
    clock = new Date(new Date(baseline).setUTCHours(8, 0, 0, 0));
    await service().dispatch();
    expect(transport).toHaveBeenCalledTimes(1);
    expect(await database.db.select().from(nativePushCharges)).toHaveLength(1);
    expect((await outcomes()).filter((code) => code === "covered_by_earlier_alert")).toHaveLength(
      5,
    );
    // Mail that nohmi reads after that alert still gets its own, even if it was sent earlier.
    await receive(new Date(clock.getTime() - 5_000));
    clock = new Date(clock.getTime() + 60_000);
    await service().dispatch();
    expect(transport).toHaveBeenCalledTimes(2);
  });
});
