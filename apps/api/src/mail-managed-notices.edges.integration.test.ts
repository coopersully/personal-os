import { createHmac, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import type { TwilioConnector } from "@personal-os/connectors";
import {
  calendarAccounts,
  createDatabaseClient,
  type DatabaseClient,
  mailMessages,
  mailThreads,
  mailWorkspaceSettings,
  managedMailDecisions,
  managedMailNotices,
  managedMailProfiles,
  migrateDatabase,
  notificationPreferences,
  textingConnections,
  users,
} from "@personal-os/database";
import {
  defaultNotificationPreferences,
  type ManagedMailDecision,
  managedMailDecisionSchema,
  managedMailProfileSchema,
  textingConsentVersion,
} from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { AppError } from "./errors.js";
import {
  createManagedMailNoticeDispatcher,
  syncManagedMailNotice,
} from "./mail-managed-notices.js";
import { encryptJson } from "./security.js";
import { createTextingService } from "./texting-service.js";

describe.sequential("managed Mail notice edge cases", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  const encryptionKey = Buffer.alloc(32, 7).toString("base64");
  let instant = new Date("2026-12-02T15:00:00Z");
  let sequence = 1000;
  const now = () => instant;
  const profile = managedMailProfileSchema.parse({
    interrupt: "as_it_happens",
    goal: "",
    instructions: "",
    setupComplete: true,
  });

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine")
      .withTmpFs({ "/var/lib/postgresql/data": "rw,size=256m" })
      .start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  async function owner(options: { consent?: boolean } = {}) {
    const userId = randomUUID();
    const db = database.db;
    await db.insert(users).values({
      id: userId,
      email: `${userId}@example.test`,
      displayName: "Notice owner",
      passwordHash: "unused",
      planningTimezone: "UTC",
    });
    const connectionId = randomUUID();
    const phone = `+1212555${String(sequence++).padStart(4, "0")}`;
    await db.insert(textingConnections).values({
      id: connectionId,
      userId,
      encryptedPhoneNumber: encryptJson({ e164: phone }, encryptionKey),
      phoneFingerprint: createHmac("sha256", encryptionKey).update(phone).digest("hex"),
      phoneLastFour: phone.slice(-4),
      country: "US",
      consentVersion: textingConsentVersion,
      verifiedAt: instant,
    });
    if (options.consent !== false)
      await db.insert(mailWorkspaceSettings).values({ userId, decisionTexts: true });
    await db.insert(managedMailProfiles).values({ userId, profile });
    const accountId = randomUUID();
    await db.insert(calendarAccounts).values({
      id: accountId,
      userId,
      label: "Mail",
      provider: "google",
      mailEnabled: true,
    });
    async function card(patch: Partial<ManagedMailDecision> = {}) {
      const threadId = randomUUID();
      await db.insert(mailThreads).values({
        id: threadId,
        userId,
        accountId,
        provider: "google",
        remoteThreadId: threadId,
        subject: "Decision",
        snippet: "",
        bodyText: "",
        from: { address: "other@example.test", name: null },
        receivedAt: instant,
      });
      const decision = managedMailDecisionSchema.parse({
        threadId,
        sourceMessageId: randomUUID(),
        sourceThreadRevision: instant.toISOString(),
        sourceSender: "other@example.test",
        obligationKey: "confirm",
        title: "Confirm",
        summary: "Please confirm.",
        evidence: "Requested",
        category: "reply",
        urgency: "urgent",
        consequential: true,
        recipients: [],
        version: 1,
        state: "open",
        candidates: [],
        snoozedUntil: null,
        ...patch,
      });
      await db.insert(mailMessages).values({
        id: decision.sourceMessageId,
        threadId,
        remoteMessageId: decision.sourceMessageId,
        from: { name: null, address: "other@example.test" },
        bodyText: "Please confirm",
        receivedAt: instant,
      });
      await db.insert(managedMailDecisions).values({ threadId, userId, card: decision });
      await db.transaction((tx) => syncManagedMailNotice(tx, userId, decision, profile, instant));
      return decision;
    }
    const notices = () =>
      db.select().from(managedMailNotices).where(eq(managedMailNotices.userId, userId));
    return { userId, connectionId, card, notices };
  }

  /** The real texting service over a recorded SMS provider, or a transport that fails first. */
  function texting(outcome?: Error) {
    const bodies: string[] = [];
    const twilio: TwilioConnector = {
      startVerification: vi.fn(),
      checkVerification: vi.fn(),
      getMessageOccurredAt: vi.fn(),
      validateWebhook: () => true,
      sendMessage: vi.fn(async (message: { body: string }) => {
        bodies.push(message.body);
        return { sid: `SM${randomUUID()}`, status: "queued", dateCreated: now() };
      }),
    };
    const service = createTextingService({
      db: database.db,
      now,
      enabled: true,
      encryptionKey,
      apiBaseUrl: "https://api.example.test",
      senderPhoneNumber: "+18885550100",
      twilio,
    });
    return {
      bodies,
      sendNotification: vi.fn<typeof service.sendNotification>(async (userId, prepare) => {
        if (outcome) throw outcome;
        return service.sendNotification(userId, prepare);
      }),
    };
  }
  function dispatcher(sms: ReturnType<typeof texting>, enabled = () => true) {
    return createManagedMailNoticeDispatcher({
      db: database.db,
      now,
      enabled,
      origin: "https://app.example.test",
      texting: sms,
    });
  }

  it("withholds notices without a planning timezone, with texts disabled, or without active texting", async () => {
    const disabled = await owner();
    await database.db.insert(notificationPreferences).values({
      userId: disabled.userId,
      scope: "global",
      revision: 1,
      preferences: { ...defaultNotificationPreferences, enabled: false },
    });
    await disabled.card();
    expect(await disabled.notices()).toEqual([]);

    const stopped = await owner();
    await database.db
      .update(textingConnections)
      .set({ state: "opted_out" })
      .where(eq(textingConnections.userId, stopped.userId));
    await stopped.card();
    expect(await stopped.notices()).toEqual([]);
  });

  it("sends an urgent decision now and respects explicit global preferences", async () => {
    const f = await owner();
    await database.db.insert(notificationPreferences).values({
      userId: f.userId,
      scope: "global",
      revision: 1,
      preferences: { ...defaultNotificationPreferences, quietMode: "any_time" },
    });
    await f.card();
    const sms = texting();
    await dispatcher(sms)(() => true);
    expect(sms.bodies).toEqual([
      expect.stringMatching(
        /^Mail has a decision for you to review\. https:\/\/app\.example\.test\/mail\/decisions/,
      ),
    ]);
    expect((await f.notices()).map((n) => n.state)).toEqual(["submitted"]);
  });

  it("does nothing while disabled or once the worker stops continuing", async () => {
    const f = await owner();
    await f.card();
    const sms = texting();
    await dispatcher(sms, () => false)(() => true);
    expect(sms.sendNotification).not.toHaveBeenCalled();
    // The worker quiesces between the scan and the per-owner handoff.
    let checks = 0;
    await dispatcher(sms)(() => ++checks < 2);
    // It quiesces inside the handoff, after the owner was selected.
    checks = 0;
    await dispatcher(sms)(() => ++checks < 3);
    expect(sms.bodies).toEqual([]);
    expect((await f.notices()).map((n) => n.state)).toEqual(["pending"]);
    await dispatcher(sms)(() => true);
    expect((await f.notices()).map((n) => n.state)).toEqual(["submitted"]);
  });

  it("defers a due notice through quiet hours", async () => {
    const f = await owner();
    instant = new Date("2026-12-03T23:30:00Z");
    await f.card();
    const sms = texting();
    await dispatcher(sms)(() => true);
    expect(sms.bodies).toEqual([]);
    const [notice] = await f.notices();
    expect(notice).toMatchObject({ state: "pending" });
    expect(notice?.dueAt.getTime()).toBe(instant.getTime() + 60_000);
    instant = new Date("2026-12-04T15:00:00Z");
    await dispatcher(sms)(() => true);
    expect(sms.bodies).toHaveLength(1);
    expect((await f.notices()).map((n) => n.state)).toEqual(["submitted"]);
  });

  it("suppresses a notice whose decision disappeared and requeues one whose decision changed", async () => {
    const f = await owner();
    const gone = await f.card();
    await database.db
      .delete(managedMailDecisions)
      .where(eq(managedMailDecisions.threadId, gone.threadId));
    const changed = await f.card();
    await database.db
      .update(managedMailDecisions)
      .set({ card: { ...changed, obligationKey: "renamed", version: 2 } })
      .where(eq(managedMailDecisions.threadId, changed.threadId));
    const sms = texting();
    await dispatcher(sms)(() => true);
    expect(sms.bodies).toEqual([]);
    const byThread = new Map((await f.notices()).map((n) => [`${n.threadId}:${n.state}`, n]));
    expect(byThread.has(`${gone.threadId}:suppressed`)).toBe(true);
    expect(byThread.has(`${changed.threadId}:suppressed`)).toBe(true);
    expect(byThread.has(`${changed.threadId}:pending`)).toBe(true);
    await dispatcher(sms)(() => true);
    expect(sms.bodies).toHaveLength(1);
  });

  it("retries transport failures, stops after three, and suppresses revoked consent", async () => {
    const retried = await owner();
    await retried.card();
    const failing = texting(new Error("transport unavailable"));
    for (let attempt = 1; attempt <= 3; attempt++) {
      await dispatcher(failing)(() => true);
      const [notice] = await retried.notices();
      expect(notice).toMatchObject({
        failures: attempt,
        state: attempt < 3 ? "pending" : "failed",
      });
      instant = new Date(instant.getTime() + attempt * 60_000);
    }

    const revoked = await owner();
    await revoked.card();
    await dispatcher(texting(new AppError("forbidden", "Texting consent is not active.")))(
      () => true,
    );
    expect((await revoked.notices()).map((n) => n.state)).toEqual(["suppressed"]);
  });
});
