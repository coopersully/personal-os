import { createDecipheriv, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  calendarAccounts,
  createDatabaseClient,
  type DatabaseClient,
  desktopMailActivity,
  mailboxes,
  mailDrafts,
  mailMessages,
  mailThreads,
  mailWorkspaceSettings,
  migrateDatabase,
  nativePushEvents,
  sessions,
  todayDashboardSettings,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq, sql } from "drizzle-orm";
import type { Principal } from "../types.js";
import { createNativePushService, enqueueNativePushEvent } from "./native-push-service.js";
import type { NativePushProviderResult } from "./native-push-transport.js";

describe.sequential("native Mail message and reply pushes", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  const clock = new Date("2026-12-07T20:00:00.000Z");
  const config = {
    enabled: true,
    teamId: "TESTTEAM00",
    keyId: "TESTKEY000",
    privateKey: "unused",
    topic: "app.personal-os.mobile",
    environment: "production" as const,
  };
  const encryptionKey = Buffer.alloc(32, 9).toString("base64");
  const transport = vi.fn(
    async (_input: Parameters<import("./native-push-transport.js").NativePushTransport>[0]) =>
      "accepted" as NativePushProviderResult,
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
      expiresAt: new Date(clock.getTime() + 7 * 86_400_000),
    });
    return {
      userId: id,
      actorId: id,
      actorType: "user",
      sessionId,
      scopes: new Set(),
    } satisfies Principal;
  }

  async function mailFixture(userId: string) {
    const [account] = await database.db
      .insert(calendarAccounts)
      .values({
        label: "Mail",
        mailEnabled: true,
        provider: "google",
        providerAccountId: `mail-${userId}`,
        userId,
      })
      .returning();
    if (!account) throw new Error("missing account");
    await database.db.insert(mailboxes).values({
      accountId: account.id,
      name: "Inbox",
      provider: "google",
      remoteMailboxId: "INBOX",
      role: "inbox",
      userId,
    });
    const [thread] = await database.db
      .insert(mailThreads)
      .values({
        accountId: account.id,
        bodyText: "Private body",
        from: { address: "sender@example.com", name: "Sender" },
        provider: "google",
        receivedAt: clock,
        remoteMailboxIds: ["INBOX"],
        remoteThreadId: "thread-1",
        snippet: "Private snippet",
        subject: "Private subject",
        unread: true,
        userId,
      })
      .returning();
    if (!thread) throw new Error("missing thread");
    return { account, thread };
  }

  async function registerMailDevice(principal: Principal) {
    const input = {
      installationId: randomUUID(),
      token: "ab".repeat(32),
      environment: "production" as const,
      financeEnabled: false,
      mailEnabled: true,
    };
    await service().register(principal, input);
    await database.db
      .insert(mailWorkspaceSettings)
      .values({ userId: principal.userId, notifyAgentReply: true, notifyNewMail: true });
    return input;
  }

  async function dispatchedEventId() {
    await service().dispatch();
    const payload = transport.mock.calls.at(-1)?.[0].payload;
    if (!payload) throw new Error("Expected a Mail notification");
    return payload;
  }

  it("opens a new-mail push on its thread and drops it once the thread is gone", async () => {
    const principal = await owner();
    const input = await registerMailDevice(principal);
    const { account, thread } = await mailFixture(principal.userId);
    const [activity] = await database.db
      .insert(desktopMailActivity)
      .values({
        accountId: account.id,
        eligible: true,
        receivedAt: clock,
        remoteMessageId: "message-1",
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
        createdAt: clock,
      }),
    );
    const payload = await dispatchedEventId();
    expect(payload.aps).toMatchObject({
      alert: { body: "You have new mail." },
      "filter-criteria": "mail.new",
    });
    expect(JSON.stringify(payload)).not.toContain("Private");
    await expect(
      service().resolve(principal, payload.eventId, input.installationId),
    ).resolves.toMatchObject({ destination: "mail_inbox", threadId: thread.id });

    await database.db
      .update(mailThreads)
      .set({ deletedAt: clock })
      .where(eq(mailThreads.id, thread.id));
    await expect(
      service().resolve(principal, payload.eventId, input.installationId),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("names who wrote to the iPhone that asked, but not when the alert speaks for more mail", async () => {
    const principal = await owner();
    const input = await registerMailDevice(principal);
    const alertKey = "cd".repeat(32);
    await service().register(principal, { ...input, alertKey });
    const { account, thread } = await mailFixture(principal.userId);
    const arrive = async (id: string) => {
      await database.db.insert(mailMessages).values({
        bodyText: "Private body",
        from: { address: "dana@example.com", name: "Private Dana" },
        receivedAt: clock,
        remoteMessageId: id,
        threadId: thread.id,
      });
      const [activity] = await database.db
        .insert(desktopMailActivity)
        .values({
          accountId: account.id,
          eligible: true,
          receivedAt: clock,
          remoteMessageId: id,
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
          createdAt: clock,
        }),
      );
    };
    await arrive("message-1");
    const named = await dispatchedEventId();
    expect(named).toMatchObject({
      aps: { alert: { title: "Mail", body: "You have new mail." }, "mutable-content": 1 },
      workspace: "mail",
      body: { version: 1, kind: "mail", eventId: named.eventId, audience: named.audience },
    });
    expect(JSON.stringify(named)).not.toContain("Private");
    const box = Buffer.from(named.sender ?? "", "base64");
    const decipher = createDecipheriv(
      "aes-256-gcm",
      Buffer.from(alertKey, "hex"),
      box.subarray(0, 12),
    );
    decipher.setAAD(Buffer.from(named.eventId));
    decipher.setAuthTag(box.subarray(-16));
    const text = Buffer.concat([decipher.update(box.subarray(12, -16)), decipher.final()]);
    expect(JSON.parse(text.toString())).toMatchObject({ name: "Private Dana" });

    transport.mockClear();
    await arrive("message-2");
    await arrive("message-3");
    expect((await dispatchedEventId()).sender).toBeUndefined();

    // Failing to learn who wrote must not cost the person the alert itself.
    transport.mockClear();
    await arrive("message-4");
    await database.db.execute(
      sql`ALTER TABLE mail_messages RENAME COLUMN from_address TO from_gone`,
    );
    try {
      const plain = await dispatchedEventId();
      expect(plain.workspace).toBe("mail");
      expect(plain.sender).toBeUndefined();
    } finally {
      await database.db.execute(
        sql`ALTER TABLE mail_messages RENAME COLUMN from_gone TO from_address`,
      );
    }
  });

  it("opens a sent-reply push on its thread only while the sent draft exists", async () => {
    const principal = await owner();
    const input = await registerMailDevice(principal);
    const { account, thread } = await mailFixture(principal.userId);
    const [draft] = await database.db
      .insert(mailDrafts)
      .values({
        accountId: account.id,
        body: "Private reply",
        sendStatus: "sent",
        sentAt: clock,
        threadId: thread.id,
        userId: principal.userId,
      })
      .returning();
    if (!draft) throw new Error("missing draft");
    await database.db.transaction((tx) =>
      enqueueNativePushEvent(tx, {
        userId: principal.userId,
        sourceId: thread.id,
        sourceRevision: draft.id,
        sourceType: "mail_reply",
        kind: "activity",
        createdAt: clock,
      }),
    );
    const payload = await dispatchedEventId();
    expect(payload.aps).toMatchObject({ alert: { body: "Your Mail reply was sent." } });
    await expect(
      service().resolve(principal, payload.eventId, input.installationId),
    ).resolves.toMatchObject({ destination: "mail_inbox", threadId: thread.id });

    await database.db.delete(mailDrafts).where(eq(mailDrafts.id, draft.id));
    await expect(
      service().resolve(principal, payload.eventId, input.installationId),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("records no morning briefing for a person who switched it off", async () => {
    const principal = await owner();
    await database.db
      .insert(todayDashboardSettings)
      .values({ userId: principal.userId, morningBriefingEnabled: false });
    await database.db.transaction((tx) =>
      enqueueNativePushEvent(tx, {
        userId: principal.userId,
        sourceId: principal.userId,
        sourceRevision: "2026-12-07",
        sourceType: "today_briefing",
        kind: "activity",
        createdAt: clock,
      }),
    );
    await expect(database.db.select().from(nativePushEvents)).resolves.toEqual([]);
  });
});
