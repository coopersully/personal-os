import { resolve } from "node:path";
import type {
  GoogleConnector,
  GoogleCredentials,
  ICloudConnector,
  MailSyncResult,
  NormalizedRemoteMailThread,
} from "@personal-os/connectors";
import {
  calendarAccounts,
  createDatabaseClient,
  type DatabaseClient,
  domainProfiles,
  mailRules,
  mailRuleWorkItems,
  mailThreads,
  migrateDatabase,
  users,
} from "@personal-os/database";
import type { MailRuleAction } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { createConnectorService } from "./connector-service.js";
import { encryptJson } from "./security.js";

const start = new Date("2026-07-13T12:00:00.000Z");
const DAY = 86_400_000;
const encryptionKey = Buffer.alloc(32, 7).toString("base64");
const credentials: GoogleCredentials = {
  accessToken: "access-1",
  expiresAt: "2027-07-13T13:00:00.000Z",
  refreshToken: "refresh-1",
  scope: "https://www.googleapis.com/auth/gmail.modify",
  tokenType: "Bearer",
};

function remoteThread(
  remoteThreadId: string,
  receivedAt: Date,
  overrides: Partial<NormalizedRemoteMailThread> = {},
): NormalizedRemoteMailThread {
  const from = { address: "digest@example.com", name: "Digest" };
  const remoteMessageId = `${remoteThreadId}-${receivedAt.getTime()}`;
  return {
    arrivals: [remoteMessageId],
    bodyText: "Routine digest",
    from,
    mailboxIds: ["INBOX", "UNREAD"],
    messageCount: 1,
    messages: [
      {
        attachments: [],
        bodyText: "Routine digest",
        cc: [],
        from,
        mailboxIds: ["INBOX", "UNREAD"],
        receivedAt,
        remoteMessageId,
        to: [],
      },
    ],
    messagesComplete: true,
    receivedAt,
    remoteThreadId,
    snippet: "Routine digest",
    starred: false,
    subject: "Routine digest",
    to: [],
    unread: true,
    ...overrides,
  };
}

describe.sequential("connector service Mail synchronization", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let clock = start;
  const syncMail = vi.fn();
  const updateMailThread = vi.fn(async () => credentials);
  const trashMailThread = vi.fn(async () => credentials);
  const icloudSyncMail = vi.fn();
  let service: ReturnType<typeof createConnectorService>;
  let serial = 0;

  const value = (overrides: Partial<MailSyncResult["value"]>): MailSyncResult["value"] => ({
    deletedThreadIds: [],
    mailboxes: [
      { id: "INBOX", name: "Inbox", role: "inbox", totalCount: 1, unreadCount: 1 },
      { id: "TRASH", name: "Trash", role: "trash", totalCount: 0, unreadCount: 0 },
    ],
    nextSyncToken: `history-${++serial}`,
    reset: false,
    threads: [],
    ...overrides,
  });

  async function fixture(provider: "google" | "icloud" = "google") {
    const slug = `mail-sync-${++serial}`;
    const [user] = await database.db
      .insert(users)
      .values({
        displayName: slug,
        email: `${slug}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!user) throw new Error("The user fixture was not created.");
    const [account] = await database.db
      .insert(calendarAccounts)
      .values({
        calendarEnabled: false,
        email: `${slug}@example.com`,
        encryptedCredentials: encryptJson(credentials, encryptionKey),
        label: slug,
        mailEnabled: true,
        provider,
        providerAccountId: slug,
        userId: user.id,
      })
      .returning();
    if (!account) throw new Error("The account fixture was not created.");
    return { account, user };
  }

  /** One provider pass, far enough after the last that Gmail's quota cooldown has ended. */
  async function sync(
    { account, user }: Awaited<ReturnType<typeof fixture>>,
    threads: NormalizedRemoteMailThread[],
  ) {
    clock = new Date(clock.getTime() + 10 * 60_000);
    syncMail.mockResolvedValueOnce({ credentials, value: value({ threads }) });
    await service.syncAccount(user.id, account.id);
  }

  async function storedThread(accountId: string) {
    const [thread] = await database.db
      .select()
      .from(mailThreads)
      .where(eq(mailThreads.accountId, accountId));
    if (!thread) throw new Error("The conversation was not stored.");
    return thread;
  }

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
    service = createConnectorService({
      db: database.db,
      encryptionKey,
      google: { syncMail, trashMailThread, updateMailThread } as unknown as GoogleConnector,
      icloud: { syncMail: icloudSyncMail } as unknown as ICloudConnector,
      now: () => clock,
    });
  }, 120_000);

  beforeEach(() => {
    clock = start;
    vi.clearAllMocks();
  });

  afterAll(async () => {
    await database.close();
    await container.stop();
  });

  async function approvedRule(
    { account, user }: Awaited<ReturnType<typeof fixture>>,
    action: MailRuleAction,
  ) {
    const [profile] = await database.db
      .insert(domainProfiles)
      .values({
        categories: [],
        domain: "mail",
        instructions: [],
        objective: "Keep routine Mail out of the inbox.",
        preferences: {
          importantEmailHandling: "inbox_only",
          inboxStyle: "signal_only",
          noiseDisposition: action.afterDays ? "trash_after_days" : "review_only",
          noiseRetentionDays: action.afterDays || null,
        },
        sourceContexts: [
          { notes: null, purpose: "Inbox", sourceId: account.id, sourceLabel: account.label },
        ],
        status: "active",
        summary: "Routine cleanup is approved.",
        userId: user.id,
      })
      .returning();
    if (!profile) throw new Error("The profile fixture was not created.");
    await database.db.insert(mailRules).values({
      actions: [action],
      condition: { field: "subject", operator: "contains", value: "routine" },
      enabled: true,
      name: "Routine",
      policy: "approved_rule",
      profileId: profile.id,
      sourceAccountIds: [account.id],
      userId: user.id,
    });
  }

  it("counts a rule's delay from the newest message in the conversation", async () => {
    const owned = await fixture();
    await approvedRule(owned, { afterDays: 7, mailboxId: null, type: "trash" });
    const first = start;
    const second = new Date(start.getTime() + 6 * DAY);
    await sync(owned, [remoteThread("digest", first)]);
    clock = second;
    await sync(owned, [remoteThread("digest", second)]);

    // Seven days after the first digest, yesterday's digest is still inside the accepted delay.
    clock = new Date(first.getTime() + 7 * DAY + 60_000);
    await service.dispatchDueMailRuleWork();
    expect(trashMailThread).not.toHaveBeenCalled();

    clock = new Date(second.getTime() + 7 * DAY + 60_000);
    await service.dispatchDueMailRuleWork();
    expect(trashMailThread).toHaveBeenCalledOnce();
  });

  it("holds a delayed rule while a message it did not queue is still new", async () => {
    const owned = await fixture();
    await approvedRule(owned, { afterDays: 7, mailboxId: null, type: "trash" });
    await sync(owned, [remoteThread("digest", start)]);
    // The person answered the digest on day six. That is not an arrival, so nothing is queued.
    const reply = new Date(start.getTime() + 6 * DAY);
    clock = reply;
    await sync(owned, [{ ...remoteThread("digest", reply), arrivals: [] }]);

    clock = new Date(start.getTime() + 7 * DAY + 60_000);
    await service.dispatchDueMailRuleWork();
    expect(trashMailThread).not.toHaveBeenCalled();
    await expect(
      database.db
        .select({ status: mailRuleWorkItems.status })
        .from(mailRuleWorkItems)
        .where(eq(mailRuleWorkItems.accountId, owned.account.id)),
    ).resolves.toEqual([{ status: "pending" }]);
  });

  it("applies a rule again when a later message brings the conversation back", async () => {
    const owned = await fixture();
    await approvedRule(owned, { afterDays: 0, mailboxId: null, type: "archive" });
    await sync(owned, [remoteThread("digest", start)]);
    await service.dispatchDueMailRuleWork();
    expect(updateMailThread).toHaveBeenCalledOnce();
    expect((await storedThread(owned.account.id)).remoteMailboxIds).not.toContain("INBOX");

    // Reading the same message again queues nothing.
    await sync(owned, [remoteThread("digest", start, { mailboxIds: ["UNREAD"] })]);
    await service.dispatchDueMailRuleWork();
    expect(updateMailThread).toHaveBeenCalledOnce();

    await sync(owned, [remoteThread("digest", new Date(clock.getTime() + 5 * 60_000))]);
    await service.dispatchDueMailRuleWork();
    expect(updateMailThread).toHaveBeenCalledTimes(2);
    expect((await storedThread(owned.account.id)).remoteMailboxIds).not.toContain("INBOX");
  });
});
