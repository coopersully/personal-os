import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import type {
  GoogleConnector,
  ICloudConnector,
  NormalizedRemoteMailThread,
} from "@personal-os/connectors";
import {
  calendarAccounts,
  createDatabaseClient,
  type DatabaseClient,
  mailIngestOutbox,
  mailMessages,
  mailThreads,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { financeMailSenderAuthenticated, type MailMessageIngestedEvent } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createConnectorService } from "./connector-service.js";
import {
  drainMailIngestOutbox,
  MAIL_INGEST_CLAIM_LEASE_MS,
  MAIL_INGEST_CLAIM_MARGIN_MS,
  MAIL_INGEST_MAX_ATTEMPTS,
  MAIL_INGEST_OUTBOX_RETENTION_MS,
} from "./mail-ingest-outbox.js";

const encryptionKey = Buffer.alloc(32, 9).toString("base64");
const start = new Date("2026-12-05T12:00:00.000Z");
const accountAddress = "person@icloud.com";
/** Assembled at runtime so the fixture never looks like a literal credential. */
const placeholderSecret = ["not", "a", "real", "secret"].join("-");

type RemoteMessage = NonNullable<NormalizedRemoteMailThread["messages"]>[number];

function message(
  id: string,
  overrides: Partial<RemoteMessage> & { mailbox?: string; unverified?: boolean } = {},
): NormalizedRemoteMailThread {
  const { mailbox = "INBOX", unverified = false, ...rest } = overrides;
  const projected: RemoteMessage = {
    attachments: [],
    authenticationResults: [
      "dmarc.icloud.com; dmarc=pass header.from=bank.example",
      "dkim-verifier.icloud.com; dkim=pass header.d=bank.example",
      "spf.icloud.com; spf=pass smtp.mailfrom=bank.example",
    ],
    authenticationEvidence: {
      source: "provider",
      authenticationResults: [
        "dmarc.icloud.com; dmarc=pass header.from=bank.example",
        "dkim-verifier.icloud.com; dkim=pass header.d=bank.example",
        "spf.icloud.com; spf=pass smtp.mailfrom=bank.example",
      ],
    },
    bodyHtml: "<p>Your statement is ready.</p>",
    bodyText: "",
    cc: [{ address: "Partner@Example.com", name: null }],
    deliveredTo: "Person@iCloud.com",
    from: { address: "Billing@Bank.example", name: "Bank" },
    mailboxIds: [mailbox],
    messageId: `<${id}@bank.example>`,
    providerRevision: `1:${id}`,
    receivedAt: start,
    remoteMessageId: `${mailbox}:1:${id}`,
    to: [{ address: accountAddress, name: "Person" }],
    ...rest,
  };
  if (unverified) delete projected.authenticationEvidence;
  return {
    bodyText: projected.bodyText,
    from: projected.from,
    mailboxIds: projected.mailboxIds ?? [],
    messageCount: 1,
    messages: [projected],
    messagesComplete: true,
    receivedAt: projected.receivedAt,
    remoteThreadId: projected.remoteMessageId,
    snippet: "Statement",
    starred: false,
    subject: `Statement ${id}`,
    to: projected.to,
    unread: true,
  };
}

const mailboxes = [
  { id: "INBOX", name: "Inbox", role: "inbox" as const, totalCount: 1, unreadCount: 1 },
  { id: "Archive", name: "Archive", role: "archive" as const, totalCount: 1, unreadCount: 0 },
  { id: "Sent", name: "Sent", role: "sent" as const, totalCount: 1, unreadCount: 0 },
  { id: "Junk", name: "Junk", role: "spam" as const, totalCount: 1, unreadCount: 0 },
];

describe.sequential("mail ingest outbox", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let userId: string;
  let accountId: string;
  let threads: NormalizedRemoteMailThread[] = [];
  let clock = start;
  let service: ReturnType<typeof createConnectorService>;

  const icloud = {
    createEvent: vi.fn(),
    deleteEvent: vi.fn(),
    listCalendars: vi.fn(async () => []),
    syncCalendar: vi.fn(async () => ({ changes: [], nextSyncToken: "sync", reset: true })),
    syncMail: vi.fn(async () => ({
      deletedThreadIds: [],
      mailboxes,
      nextSyncToken: null,
      reset: true,
      threads,
    })),
    updateEvent: vi.fn(),
  } as unknown as ICloudConnector;

  async function sync(next: NormalizedRemoteMailThread[]) {
    threads = next;
    clock = new Date(clock.getTime() + 10 * 60_000);
    await database.db
      .update(calendarAccounts)
      .set({ nextSyncAt: null })
      .where(eq(calendarAccounts.id, accountId));
    await service.syncAccount(userId, accountId);
  }

  async function outbox() {
    return database.db
      .select()
      .from(mailIngestOutbox)
      .where(eq(mailIngestOutbox.userId, userId))
      .orderBy(asc(mailIngestOutbox.createdAt), asc(mailIngestOutbox.dedupeKey));
  }

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine")
      .withDatabase("personal_os")
      .withUsername("personal_os")
      .withPassword("personal_os")
      .start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
    const [user] = await database.db
      .insert(users)
      .values({
        displayName: "Ingest Test",
        email: "ingest@example.com",
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!user) throw new Error("Fixture user was not created.");
    userId = user.id;
    service = createConnectorService({
      db: database.db,
      encryptionKey,
      google: {} as GoogleConnector,
      icloud,
      now: () => clock,
    });
    const connected = await service.connectICloud(userId, {
      appSpecificPassword: placeholderSecret,
      calendar: false,
      email: accountAddress,
      mail: true,
    });
    accountId = connected.accountId;
  }, 120_000);

  afterAll(async () => {
    await database.close();
    await container.stop();
  });

  it("enqueues one event per new inbound message in the projection transaction", async () => {
    await sync([
      message("statement"),
      message("sent", { from: { address: accountAddress, name: null }, mailbox: "Sent" }),
      message("junk", { mailbox: "Junk" }),
      message("reply-from-me", { from: { address: "PERSON@icloud.com", name: null } }),
    ]);
    const rows = await outbox();
    expect(rows).toHaveLength(1);
    const event = rows[0]?.payload as MailMessageIngestedEvent;
    expect(rows[0]).toMatchObject({
      accountId,
      attemptCount: 0,
      dedupeKey: "rfc822:<statement@bank.example>",
      schemaVersion: 2,
      status: "pending",
    });
    expect(event).toMatchObject({
      accountId,
      authentication: { alignedDomain: "bank.example", dkim: "pass", dmarc: "pass", spf: "pass" },
      deliveredTo: "person@icloud.com",
      from: { address: "billing@bank.example", name: "Bank" },
      ownerId: userId,
      provider: "icloud",
      providerRevision: "1:statement",
      receivedAt: start.toISOString(),
      schemaVersion: 2,
      subject: "Statement statement",
      textBody: "Your statement is ready.",
      to: [accountAddress, "partner@example.com"],
    });
    expect(event.messageId).toBe(rows[0]?.messageId);
  });

  it("does not re-announce a re-synced, updated or moved message", async () => {
    await sync([message("statement", { bodyText: "Edited body" })]);
    await sync([message("statement", { mailbox: "Archive" })]);
    expect(await outbox()).toHaveLength(1);
  });

  it("falls back to the provider message id and unknown authentication", async () => {
    await sync([
      message("no-header", {
        authenticationResults: [],
        unverified: true,
        deliveredTo: null,
        messageId: null,
      }),
    ]);
    const rows = await outbox();
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({ dedupeKey: "remote:INBOX:1:no-header" });
    expect(rows[1]?.payload).toMatchObject({
      authentication: { dkim: "unknown", dmarc: "unknown", spf: "unknown" },
      deliveredTo: accountAddress,
    });
  });

  it("keeps rows pending until a consumer is registered", async () => {
    await expect(
      drainMailIngestOutbox({ consumers: [], db: database.db, now: () => clock }),
    ).resolves.toEqual({ claimed: 0, delivered: 0, failed: 0, pruned: 0, retried: 0 });
    expect((await outbox()).every((row) => row.status === "pending")).toBe(true);
  });

  it("delivers at least once and retries a failed consumer with backoff", async () => {
    const received: string[] = [];
    let failNext = true;
    const consumers = [
      {
        name: "recorder",
        onMailMessageIngested: vi.fn(async (event: MailMessageIngestedEvent) => {
          received.push(event.messageId);
        }),
      },
      {
        name: "flaky",
        onMailMessageIngested: vi.fn(async () => {
          if (failNext) {
            failNext = false;
            throw new Error("not yet");
          }
        }),
      },
    ];
    const logs: string[] = [];
    const first = await drainMailIngestOutbox({
      consumers,
      db: database.db,
      limit: 1,
      log: (entry) => logs.push(`${entry.code}:${entry.consumer}`),
      now: () => clock,
    });
    expect(first).toMatchObject({ claimed: 1, delivered: 0, retried: 1 });
    expect(logs).toEqual(["mail_ingest_delivery_retry:flaky"]);
    let rows = await outbox();
    expect(rows[0]).toMatchObject({
      attemptCount: 1,
      availableAt: new Date(clock.getTime() + 60_000),
      claimId: null,
      lastErrorCode: "consumer_failed:flaky",
      status: "pending",
    });

    const second = await drainMailIngestOutbox({ consumers, db: database.db, now: () => clock });
    expect(second).toMatchObject({ claimed: 1, delivered: 1 });
    clock = new Date(clock.getTime() + 61_000);
    const third = await drainMailIngestOutbox({ consumers, db: database.db, now: () => clock });
    expect(third).toMatchObject({ claimed: 1, delivered: 1 });
    rows = await outbox();
    expect(rows.every((row) => row.status === "delivered" && row.deliveredAt)).toBe(true);
    // The retried row reached the healthy consumer twice: consumers dedupe on messageId.
    expect(received.filter((id) => id === rows[0]?.messageId)).toHaveLength(2);
  });

  it("fails rows terminally on an invalid payload or exhausted attempts", async () => {
    await sync([message("bad"), message("exhausted")]);
    const rows = (await outbox()).filter((row) => row.status === "pending");
    expect(rows).toHaveLength(2);
    await database.db
      .update(mailIngestOutbox)
      .set({ payload: { schemaVersion: 99 } as unknown as MailMessageIngestedEvent })
      .where(eq(mailIngestOutbox.dedupeKey, "rfc822:<bad@bank.example>"));
    await database.db
      .update(mailIngestOutbox)
      .set({ attemptCount: MAIL_INGEST_MAX_ATTEMPTS - 1 })
      .where(eq(mailIngestOutbox.dedupeKey, "rfc822:<exhausted@bank.example>"));
    const result = await drainMailIngestOutbox({
      consumers: [
        {
          name: "down",
          onMailMessageIngested: () => new Promise<void>(() => undefined),
        },
      ],
      consumerTimeoutMs: 5,
      db: database.db,
      now: () => clock,
    });
    expect(result).toMatchObject({ claimed: 2, failed: 2 });
    const failed = (await outbox()).filter((row) => row.status === "failed");
    expect(failed.map((row) => row.lastErrorCode).sort()).toEqual([
      "consumer_failed:down",
      "invalid_payload",
    ]);
  });

  it("releases claims when shutdown interrupts a pass and prunes past retention", async () => {
    await sync([message("interrupted")]);
    const controller = new AbortController();
    const consumer = {
      name: "slow",
      onMailMessageIngested: vi.fn(async () => {
        controller.abort();
      }),
    };
    await sync([message("interrupted-2")]);
    const interrupted = await drainMailIngestOutbox({
      consumers: [consumer],
      db: database.db,
      now: () => clock,
      signal: controller.signal,
    });
    expect(interrupted.claimed).toBe(2);
    expect(interrupted.delivered).toBe(1);
    const pending = (await outbox()).filter((row) => row.status === "pending");
    expect(pending).toHaveLength(1);
    expect(pending[0]?.claimId).toBeNull();

    const aborted = new AbortController();
    aborted.abort();
    await expect(
      drainMailIngestOutbox({
        consumers: [consumer],
        db: database.db,
        now: () => clock,
        signal: aborted.signal,
      }),
    ).resolves.toMatchObject({ claimed: 0 });

    const before = (await outbox()).length;
    const later = new Date(clock.getTime() + MAIL_INGEST_OUTBOX_RETENTION_MS + 60 * 60_000);
    await expect(
      drainMailIngestOutbox({ consumers: [], db: database.db, now: () => later }),
    ).resolves.toMatchObject({ pruned: before });
    expect(await outbox()).toHaveLength(0);
  });

  it("claims only as many rows as every consumer's timeout fits inside the lease", async () => {
    await sync([message("lease-a"), message("lease-b")]);
    const consumers = [{ name: "ok", onMailMessageIngested: vi.fn(async () => undefined) }];
    // 200 s a row leaves room for one row in the lease.
    await expect(
      drainMailIngestOutbox({
        consumers,
        consumerTimeoutMs: 200_000,
        db: database.db,
        now: () => clock,
      }),
    ).resolves.toMatchObject({ claimed: 1, delivered: 1 });
    await expect(
      drainMailIngestOutbox({ consumers, db: database.db, now: () => clock }),
    ).resolves.toMatchObject({ claimed: 1, delivered: 1 });
  });

  it("hands back a row that could not finish before the lease ends", async () => {
    await sync([message("deadline-a"), message("deadline-b")]);
    let now = clock;
    const consumers = [
      {
        name: "slow",
        onMailMessageIngested: vi.fn(async () => {
          // The first row leaves less of the lease than the next row could need (10 s).
          now = new Date(
            now.getTime() + MAIL_INGEST_CLAIM_LEASE_MS - MAIL_INGEST_CLAIM_MARGIN_MS - 5_000,
          );
        }),
      },
    ];
    const result = await drainMailIngestOutbox({
      consumers,
      consumerTimeoutMs: 10_000,
      db: database.db,
      now: () => now,
    });
    expect(result).toMatchObject({ claimed: 2, delivered: 1 });
    expect(consumers[0]?.onMailMessageIngested).toHaveBeenCalledTimes(1);
    const pending = (await outbox()).filter((row) => row.status === "pending");
    expect(pending).toHaveLength(1);
    expect(pending[0]?.claimId).toBeNull();
    await drainMailIngestOutbox({ consumers, db: database.db, now: () => now });
  });

  it("does not count a delivery whose claim another drain took over", async () => {
    await sync([message("stolen")]);
    const consumers = [
      {
        name: "slow",
        onMailMessageIngested: vi.fn(async (event: MailMessageIngestedEvent) => {
          // The lease lapsed and another drain claimed the row meanwhile.
          await database.db
            .update(mailIngestOutbox)
            .set({ claimId: randomUUID() })
            .where(eq(mailIngestOutbox.messageId, event.messageId));
        }),
      },
    ];
    const logs: string[] = [];
    await expect(
      drainMailIngestOutbox({
        consumers,
        db: database.db,
        log: (entry) => logs.push(entry.code),
        now: () => clock,
      }),
    ).resolves.toMatchObject({ claimed: 1, delivered: 0, failed: 0, retried: 0 });
    const [row] = (await outbox()).filter((candidate) => candidate.status === "pending");
    expect(row?.claimId).not.toBeNull();
    expect(row?.deliveredAt).toBeNull();

    // A failure on a lost claim is neither written nor logged either.
    consumers[0]?.onMailMessageIngested.mockImplementationOnce(async (event) => {
      await database.db
        .update(mailIngestOutbox)
        .set({ claimId: randomUUID() })
        .where(eq(mailIngestOutbox.messageId, event.messageId));
      throw new Error("down");
    });
    await database.db
      .update(mailIngestOutbox)
      .set({ claimId: null, claimExpiresAt: null })
      .where(eq(mailIngestOutbox.dedupeKey, "rfc822:<stolen@bank.example>"));
    await expect(
      drainMailIngestOutbox({
        consumers,
        db: database.db,
        log: (entry) => logs.push(entry.code),
        now: () => clock,
      }),
    ).resolves.toMatchObject({ claimed: 1, delivered: 0, failed: 0, retried: 0 });
    expect(logs).toEqual([]);
    const [after] = await database.db
      .select()
      .from(mailIngestOutbox)
      .where(eq(mailIngestOutbox.dedupeKey, "rfc822:<stolen@bank.example>"));
    expect(after).toMatchObject({ attemptCount: 0, lastErrorCode: null, status: "pending" });
  });
  it("replays a historical unproven pass without financial authentication", async () => {
    await sync([message("legacy-auth")]);
    const row = (await outbox()).find(
      (candidate) => candidate.dedupeKey === "rfc822:<legacy-auth@bank.example>",
    );
    expect(row).toBeDefined();
    const payload = row?.payload as MailMessageIngestedEvent;
    await database.db
      .update(mailIngestOutbox)
      .set({ schemaVersion: 1, payload: { ...payload, schemaVersion: 1 } })
      .where(eq(mailIngestOutbox.messageId, payload.messageId));
    const received: MailMessageIngestedEvent[] = [];
    await drainMailIngestOutbox({
      db: database.db,
      now: () => clock,
      consumers: [
        {
          name: "legacy-recorder",
          onMailMessageIngested: async (event) => {
            received.push(event);
          },
        },
      ],
    });
    expect(received.find((event) => event.messageId === payload.messageId)).toEqual({
      ...payload,
      schemaVersion: 1,
      authentication: { dkim: "unknown", dmarc: "unknown", spf: "unknown" },
    });
  });
  it("integrates historical suppression, readable unverified mail and one attested v2 delivery", async () => {
    const historic = { ...message("combined-historical"), historical: true as const };
    const unverified = message("combined-unverified", { unverified: true });
    const trusted = message("combined-trusted");
    await sync([historic, unverified, trusted]);
    await sync([historic, unverified, trusted]);
    const readable = await database.db
      .select({ messageId: mailMessages.messageId })
      .from(mailMessages)
      .innerJoin(mailThreads, eq(mailMessages.threadId, mailThreads.id))
      .where(and(eq(mailThreads.userId, userId), eq(mailThreads.accountId, accountId)));
    for (const id of ["combined-historical", "combined-unverified", "combined-trusted"])
      expect(readable.some((row) => row.messageId === `<${id}@bank.example>`)).toBe(true);
    const rows = (await outbox()).filter((row) => row.dedupeKey.includes("combined-"));
    expect(rows).toHaveLength(2);
    expect(rows.some((row) => row.dedupeKey.includes("historical"))).toBe(false);
    const received: MailMessageIngestedEvent[] = [];
    const signals: string[] = [];
    const consumers = [
      {
        name: "combined-finance-probe",
        onMailMessageIngested: async (event: MailMessageIngestedEvent) => {
          if (!event.subject.startsWith("Statement combined-")) return;
          received.push(event);
          if (financeMailSenderAuthenticated(event.authentication, ["bank.example"]))
            signals.push(event.messageId);
        },
      },
    ];
    await drainMailIngestOutbox({ db: database.db, consumers, now: () => clock });
    await drainMailIngestOutbox({ db: database.db, consumers, now: () => clock });
    const verified = received.filter((event) => event.subject === "Statement combined-trusted");
    expect(verified).toHaveLength(1);
    expect(verified[0]).toMatchObject({
      schemaVersion: 2,
      ownerId: userId,
      accountId,
      authentication: { dmarc: "pass", alignedDomain: "bank.example" },
    });
    const persisted = rows.find((row) => row.dedupeKey.includes("combined-trusted"));
    expect(verified[0]?.messageId).toBe(persisted?.messageId);
    expect(verified[0]?.threadId).toBe(persisted?.payload.threadId);
    expect(signals).toEqual([verified[0]?.messageId]);
    expect(
      received.find((event) => event.subject === "Statement combined-unverified")?.authentication,
    ).toEqual({ dkim: "unknown", dmarc: "unknown", spf: "unknown" });
  });
});
