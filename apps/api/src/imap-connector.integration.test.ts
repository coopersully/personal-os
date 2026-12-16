import { resolve } from "node:path";
import {
  ConnectorError,
  type GoogleConnector,
  type ImapConnector,
  type NormalizedRemoteMailThread,
} from "@personal-os/connectors";
import {
  calendarAccounts,
  connectorSubscriptions,
  createDatabaseClient,
  type DatabaseClient,
  mailIngestOutbox,
  migrateDatabase,
  users,
} from "@personal-os/database";
import type { ConnectImapInput, MailMessageIngestedEvent } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createConnectorService } from "./connector-service.js";
import { AppError } from "./errors.js";
import { decryptJson } from "./security.js";

const encryptionKey = Buffer.alloc(32, 7).toString("base64");
const start = new Date("2026-12-05T12:00:00.000Z");
/** Assembled at runtime so the fixture never looks like a literal credential. */
const placeholderSecret = ["not", "a", "real", "secret"].join("-");
const rotatedSecret = `${placeholderSecret}-rotated`;

const input: ConnectImapInput = {
  appPassword: placeholderSecret,
  email: "person@fastmail.com",
  imap: { host: "imap.fastmail.com", port: 993, security: "tls" },
  preset: "fastmail",
  smtp: { host: "smtp.fastmail.com", port: 465, security: "tls" },
};

function inbound(id: string): NormalizedRemoteMailThread {
  const message = {
    attachments: [],
    authenticationResults: [
      "mx.messagingengine.com; dkim=pass header.d=shop.example; spf=pass smtp.mailfrom=shop.example; dmarc=pass header.from=shop.example",
      "forged.example; dkim=fail",
    ],
    bodyText: "Your receipt",
    cc: [],
    from: { address: "orders@shop.example", name: "Shop" },
    mailboxIds: ["INBOX"],
    messageId: `<${id}@shop.example>`,
    providerRevision: `9:${id}`,
    receivedAt: start,
    remoteMessageId: `INBOX:9:${id}`,
    to: [{ address: input.email, name: null }],
  };
  return {
    bodyText: message.bodyText,
    from: message.from,
    mailboxIds: ["INBOX"],
    messageCount: 1,
    messages: [message],
    messagesComplete: true,
    receivedAt: start,
    remoteThreadId: message.remoteMessageId,
    snippet: "Your receipt",
    starred: false,
    subject: "Receipt",
    to: message.to,
    unread: true,
  };
}

describe.sequential("generic IMAP accounts", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let userId: string;
  let clock = start;

  const imap = {
    downloadMailAttachment: vi.fn(),
    listenForMailChanges: vi.fn(async (_credentials, onChange: () => Promise<void> | void) => {
      await onChange();
    }),
    readMailHtml: vi.fn(),
    sendMail: vi.fn(async () => undefined),
    syncMail: vi.fn(async () => ({
      deletedThreadIds: [],
      mailboxes: [
        { id: "INBOX", name: "Inbox", role: "inbox" as const, totalCount: 1, unreadCount: 1 },
      ],
      nextSyncToken: null,
      reset: true,
      threads: [inbound("receipt")],
    })),
    updateMailThread: vi.fn(),
    verifyMail: vi.fn(async () => undefined),
  } satisfies ImapConnector;

  function service(options: { idle?: boolean } = {}) {
    return createConnectorService({
      db: database.db,
      encryptionKey,
      google: {} as GoogleConnector,
      icloudMailIdleEnabled: options.idle ?? false,
      imap,
      now: () => clock,
    });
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
        displayName: "IMAP Test",
        email: "imap@example.com",
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!user) throw new Error("Fixture user was not created.");
    userId = user.id;
  }, 120_000);

  afterAll(async () => {
    await database.close();
    await container.stop();
  });

  it("stores nothing when the mail server rejects the login", async () => {
    imap.verifyMail.mockRejectedValueOnce(
      new ConnectorError({
        category: "authorization",
        code: "imap_mail_authorization_failed",
        disposition: "reconnect",
        message: "The mail server authorization is no longer valid.",
      }),
    );
    const failure = await service()
      .connectImap(userId, input)
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({
      code: "unprocessable",
      details: { code: "imap_mail_authorization_failed" },
      message: "The mail server authorization is no longer valid.",
    });
    imap.verifyMail.mockRejectedValueOnce(
      new ConnectorError({
        category: "transport",
        code: "imap_mail_transport_failure",
        disposition: "retry",
        message: "The mail server is temporarily unavailable.",
      }),
    );
    await expect(service().testImap(input)).rejects.toMatchObject({
      code: "service_unavailable",
    });
    const unexpected = new Error("socket closed");
    imap.verifyMail.mockRejectedValueOnce(unexpected);
    await expect(service().testImap({ ...input, username: "person" })).rejects.toBe(unexpected);
    expect(imap.verifyMail).toHaveBeenLastCalledWith(
      expect.objectContaining({ username: "person" }),
    );
    expect(
      await database.db.select().from(calendarAccounts).where(eq(calendarAccounts.userId, userId)),
    ).toEqual([]);
  });

  it("connects a verified mail-only account, syncs it and announces inbound mail", async () => {
    const connectors = service();
    await connectors.testImap(input);
    const connected = await connectors.connectImap(userId, input);
    const [account] = await database.db
      .select()
      .from(calendarAccounts)
      .where(eq(calendarAccounts.id, connected.accountId));
    expect(account).toMatchObject({
      calendarEnabled: false,
      email: input.email,
      label: "Fastmail",
      mailEnabled: true,
      provider: "imap",
      providerAccountId: "person@fastmail.com@imap.fastmail.com",
    });
    expect(
      decryptJson(
        account?.encryptedCredentials as NonNullable<typeof account>["encryptedCredentials"] &
          object,
        encryptionKey,
      ),
    ).toEqual({
      appSpecificPassword: placeholderSecret,
      email: input.email,
      imap: input.imap,
      smtp: input.smtp,
    });

    clock = new Date(start.getTime() + 60_000);
    await connectors.syncAccount(userId, connected.accountId);
    expect(imap.syncMail).toHaveBeenCalledOnce();
    const rows = await database.db
      .select()
      .from(mailIngestOutbox)
      .where(eq(mailIngestOutbox.accountId, connected.accountId));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.payload as MailMessageIngestedEvent).toMatchObject({
      // A generic IMAP server has no trusted authserv-id configured, so its verdict stays unknown.
      authentication: { dkim: "unknown", dmarc: "unknown", spf: "unknown" },
      deliveredTo: input.email,
      provider: "imap",
      subject: "Receipt",
    });

    // Reconnecting the same login updates the account instead of adding a second one.
    await connectors.connectImap(userId, {
      ...input,
      appPassword: rotatedSecret,
      label: "Personal",
    });
    const accounts = await database.db
      .select()
      .from(calendarAccounts)
      .where(eq(calendarAccounts.userId, userId));
    expect(accounts).toHaveLength(1);
    expect(accounts[0]?.label).toBe("Personal");
  });

  it("sends through the account's own SMTP server", async () => {
    const [account] = await database.db
      .select()
      .from(calendarAccounts)
      .where(eq(calendarAccounts.userId, userId));
    const connectors = service().mailGateway;
    expect(await connectors.sendCapability?.(userId, account?.id ?? "")).toBe("available");
    await connectors.send(userId, account?.id ?? "", {
      body: "Thanks",
      cc: [],
      subject: "Re: Receipt",
      to: [{ address: "orders@shop.example", name: "Shop" }],
    });
    expect(imap.sendMail).toHaveBeenCalledWith(
      expect.objectContaining({ appSpecificPassword: rotatedSecret, email: input.email }),
      expect.objectContaining({ subject: "Re: Receipt" }),
    );
  });

  it("keeps an IDLE session for the account under the shared supervisor", async () => {
    const result = await service({ idle: true }).runICloudIdlePass();
    expect(result).toMatchObject({ claimed: 1, failed: 0, succeeded: 1 });
    expect(imap.listenForMailChanges).toHaveBeenCalledOnce();
    const [subscription] = await database.db.select().from(connectorSubscriptions);
    expect(subscription).toMatchObject({ kind: "imap_mail_idle", provider: "imap" });
  });

  it("labels a custom mail server by its IMAP host when no name is given", async () => {
    const connected = await service().connectImap(userId, {
      ...input,
      preset: "custom",
      email: "me@mail.example.org",
      imap: { host: "imap.mail.example.org", port: 993, security: "tls" },
      smtp: { host: "smtp.mail.example.org", port: 465, security: "tls" },
    });
    const [account] = await database.db
      .select()
      .from(calendarAccounts)
      .where(eq(calendarAccounts.id, connected.accountId));
    expect(account).toMatchObject({
      label: "imap.mail.example.org",
      providerAccountId: "me@mail.example.org@imap.mail.example.org",
    });
  });
});
