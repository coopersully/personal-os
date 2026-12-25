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
  desktopMailActivity,
  domainProfiles,
  mailMessages,
  mailRules,
  mailRuleWorkItems,
  mailSenderScreens,
  mailThreads,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { type MailRuleAction, mailListQuerySchema } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { createConnectorService } from "./connector-service.js";
import { createMailService } from "./mail-service.js";
import { createMailStewardshipService } from "./mail-stewardship-service.js";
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
  const icloudUpdateMailThread = vi.fn(async () => undefined);
  let service: ReturnType<typeof createConnectorService>;
  let mail: ReturnType<typeof createMailService>;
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
      icloud: {
        syncMail: icloudSyncMail,
        updateMailThread: icloudUpdateMailThread,
      } as unknown as ICloudConnector,
      now: () => clock,
    });
    mail = createMailService({
      db: database.db,
      gateway: service.mailGateway,
      now: () => clock,
      reviewSigningKey: "mail-sync-test",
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

  it("does not hold maintenance open for work scheduled on a later day", async () => {
    const owned = await fixture();
    await approvedRule(owned, { afterDays: 7, mailboxId: null, type: "trash" });
    await sync(owned, [remoteThread("digest", start)]);
    const stewardship = createMailStewardshipService({ db: database.db, now: () => clock });
    const pending = async () =>
      (await stewardship.snapshot(owned.user.id, { type: "all_outstanding" })).effectCounts.pending;
    expect(await pending()).toBe(0);
    clock = new Date(start.getTime() + 7 * DAY + 60_000);
    expect(await pending()).toBe(1);
  });

  describe("while a sync is reading the provider", () => {
    const person = (userId: string) => ({ actorId: userId, actorType: "user" as const });

    /** Runs `change` after the provider copy was taken and before it is saved. */
    async function syncDuring(
      { account, user }: Awaited<ReturnType<typeof fixture>>,
      thread: NormalizedRemoteMailThread,
      change: () => Promise<unknown>,
    ) {
      clock = new Date(clock.getTime() + 10 * 60_000);
      syncMail.mockImplementationOnce(async () => {
        clock = new Date(clock.getTime() + 1_000);
        await change();
        clock = new Date(clock.getTime() + 1_000);
        return { credentials, value: value({ threads: [thread] }) };
      });
      await service.syncAccount(user.id, account.id);
    }

    it("keeps an archive, a star and a read the person made meanwhile", async () => {
      const owned = await fixture();
      const stale = remoteThread("busy", start, { arrivals: [] });
      await sync(owned, [stale]);
      const before = await storedThread(owned.account.id);
      await syncDuring(owned, stale, () =>
        mail.updateThread(
          owned.user.id,
          before.id,
          { mailboxIds: [], starred: true, unread: false },
          person(owned.user.id),
          "archive-during-sync",
        ),
      );
      expect(await storedThread(owned.account.id)).toMatchObject({
        remoteMailboxIds: expect.not.arrayContaining(["INBOX"]),
        starred: true,
        unread: false,
      });

      // The next pass reads the provider after the change, so its state counts again.
      await sync(owned, [
        remoteThread("busy", start, { arrivals: [], mailboxIds: ["INBOX"], unread: false }),
      ]);
      expect(await storedThread(owned.account.id)).toMatchObject({
        remoteMailboxIds: ["INBOX"],
        starred: false,
        unread: false,
      });
    });

    it("takes an archive made in Gmail when the person only opened the message", async () => {
      const owned = await fixture();
      await sync(owned, [remoteThread("handled", start, { arrivals: [] })]);
      const before = await storedThread(owned.account.id);
      // Gmail already has it read and archived, so marking it read there reports nothing later.
      const handled = remoteThread("handled", start, {
        arrivals: [],
        mailboxIds: ["Label_1"],
        starred: true,
        unread: false,
      });
      await syncDuring(owned, handled, () =>
        mail.updateThread(
          owned.user.id,
          before.id,
          { unread: false },
          person(owned.user.id),
          "open-during-sync",
        ),
      );
      expect(await storedThread(owned.account.id)).toMatchObject({
        remoteMailboxIds: ["Label_1"],
        starred: true,
        unread: false,
      });
    });

    it("still shows a new message in a conversation archived meanwhile", async () => {
      const owned = await fixture();
      await sync(owned, [remoteThread("busy", start)]);
      const before = await storedThread(owned.account.id);
      const newer = remoteThread("busy", new Date(clock.getTime() + 60_000));
      await syncDuring(owned, newer, () =>
        mail.updateThread(
          owned.user.id,
          before.id,
          { mailboxIds: [], unread: false },
          person(owned.user.id),
          "archive-before-arrival",
        ),
      );
      expect(await storedThread(owned.account.id)).toMatchObject({
        remoteMailboxIds: ["INBOX", "UNREAD"],
        unread: true,
      });
    });
  });

  it("waits on nobody for a message that was never sent", async () => {
    const owned = await fixture();
    const unsent = (id: string, mailboxId: string) => {
      const thread = remoteThread(id, start, { arrivals: [], mailboxIds: [mailboxId] });
      const from = { address: owned.account.email ?? "", name: null };
      return {
        ...thread,
        from,
        messages: (thread.messages ?? []).map((item) => ({
          ...item,
          from,
          mailboxIds: [mailboxId],
        })),
      };
    };
    clock = new Date(start.getTime() + 10 * 60_000);
    syncMail.mockResolvedValueOnce({
      credentials,
      value: value({
        mailboxes: [
          { id: "Entwürfe", name: "Entwürfe", role: "drafts", totalCount: 1, unreadCount: 0 },
          { id: "SENT", name: "Sent", role: "sent", totalCount: 1, unreadCount: 0 },
        ],
        threads: [unsent("draft", "DRAFT"), unsent("folder", "Entwürfe"), unsent("sent", "SENT")],
      }),
    });
    await service.syncAccount(owned.user.id, owned.account.id);
    const waiting = await mail.listThreads(
      owned.user.id,
      mailListQuerySchema.parse({ mailboxRole: "inbox", query: "reply:waiting", rules: "sorted" }),
    );
    expect(waiting.map((thread) => thread.remoteThreadId)).toEqual(["sent"]);
  });

  it("leaves Spam and Trash out of Unread, Starred and Snoozed", async () => {
    const owned = await fixture();
    const at = (id: string, mailboxIds: string[]) =>
      remoteThread(id, start, { arrivals: [], mailboxIds, starred: true });
    await sync(owned, [
      at("inbox", ["INBOX"]),
      at("archived", []),
      at("spam", ["SPAM"]),
      at("trash", ["TRASH"]),
      // One message of an inbox conversation was trashed.
      at("partly-trashed", ["INBOX", "TRASH"]),
    ]);
    const live = ["archived", "inbox", "partly-trashed"];
    const listed = async (scope: Record<string, string>) =>
      (await mail.listThreads(owned.user.id, mailListQuerySchema.parse(scope)))
        .map((thread) => thread.remoteThreadId)
        .sort();
    expect(await listed({ unread: "true" })).toEqual(live);
    expect(await listed({ starred: "true" })).toEqual(live);
    expect(await mail.navigationCounts(owned.user.id)).toMatchObject({ starred: 3, unread: 3 });
    // Both folders still list their own Mail.
    expect(await listed({ mailboxRole: "trash", unread: "true" })).toEqual([
      "partly-trashed",
      "trash",
    ]);

    for (const { id } of await mail.listThreads(owned.user.id, mailListQuerySchema.parse({})))
      await mail.snoozeThread(owned.user.id, id, new Date(clock.getTime() + DAY));
    expect(await listed({ snoozed: "true" })).toEqual(live);
    expect(await mail.navigationCounts(owned.user.id)).toMatchObject({ snoozed: 3, unread: 0 });
  });

  it("counts a Gmail mailbox, whose label list carries no counts", async () => {
    const owned = await fixture();
    clock = new Date(clock.getTime() + 10 * 60_000);
    syncMail.mockResolvedValueOnce({
      credentials,
      value: value({
        mailboxes: [
          { id: "INBOX", name: "Inbox", role: "inbox", totalCount: 0, unreadCount: 0 },
          { id: "SENT", name: "Sent", role: "sent", totalCount: 0, unreadCount: 0 },
        ],
        threads: [
          remoteThread("one", start, { arrivals: [] }),
          remoteThread("two", start, { arrivals: [] }),
          remoteThread("read", start, { arrivals: [], mailboxIds: ["INBOX"], unread: false }),
        ],
      }),
    });
    await service.syncAccount(owned.user.id, owned.account.id);
    const inbox = expect.objectContaining({ role: "inbox", totalCount: 3, unreadCount: 2 });
    const sent = expect.objectContaining({ role: "sent", totalCount: 0, unreadCount: 0 });
    expect(await mail.listMailboxes(owned.user.id)).toEqual([inbox, sent]);
    const setup = await mail.listSetupContext(owned.user.id);
    expect(setup.accounts[0]?.mailboxes).toEqual([inbox, sent]);

    const [unread] = await mail.listThreads(
      owned.user.id,
      mailListQuerySchema.parse({ unread: "true" }),
    );
    if (!unread) throw new Error("No unread conversation was listed.");
    await mail.updateThread(
      owned.user.id,
      unread.id,
      { unread: false },
      { actorId: owned.user.id, actorType: "user" },
      "read-one",
    );
    expect(await mail.listMailboxes(owned.user.id)).toEqual([
      expect.objectContaining({ role: "inbox", totalCount: 3, unreadCount: 1 }),
      sent,
    ]);
  });

  describe("on an IMAP account", () => {
    const person = (userId: string) => ({ actorId: userId, actorType: "user" as const });

    /** One stored message at a folder and UID, as the IMAP connector reports it. */
    function imapThread(folder: string, uid: number, messageId: string) {
      const thread = remoteThread(`${folder}:1:${uid}`, start, {
        arrivals: [],
        mailboxIds: [folder],
      });
      return {
        ...thread,
        messages: (thread.messages ?? []).map((item) => ({
          ...item,
          mailboxIds: [folder],
          messageId,
          remoteMessageId: thread.remoteThreadId,
        })),
      };
    }

    async function imapSync(
      { account, user }: Awaited<ReturnType<typeof fixture>>,
      threads: NormalizedRemoteMailThread[],
      overrides: Partial<MailSyncResult["value"]> = {},
    ) {
      clock = new Date(clock.getTime() + 10 * 60_000);
      icloudSyncMail.mockResolvedValueOnce(
        value({
          mailboxes: (["inbox", "archive", "trash"] as const).map((role) => ({
            id: role === "inbox" ? "INBOX" : role,
            name: role,
            providerRevision: "1",
            role,
            totalCount: 0,
            unreadCount: 0,
          })),
          threads,
          ...overrides,
        }),
      );
      await service.syncAccount(user.id, account.id);
    }

    it("tells the provider which message to put back when an archive is undone", async () => {
      const owned = await fixture("icloud");
      await imapSync(owned, [imapThread("INBOX", 42, "<hello@example.com>")]);
      const { id } = await storedThread(owned.account.id);
      const inbox = (await mail.listMailboxes(owned.user.id)).find((box) => box.role === "inbox");
      if (!inbox) throw new Error("The inbox was not stored.");
      const move = (mailboxIds: string[], request: string) =>
        mail.updateThread(owned.user.id, id, { mailboxIds }, person(owned.user.id), request);
      await move([], "archive-imap");
      await move([inbox.id], "undo-archive-imap");
      expect(icloudUpdateMailThread).toHaveBeenLastCalledWith(expect.anything(), "INBOX:1:42", {
        addMailboxIds: ["INBOX"],
        messageId: "<hello@example.com>",
        removeMailboxIds: [],
      });
    });

    it("does not announce a message again after its archive is undone", async () => {
      const owned = await fixture("icloud");
      const announced = async () =>
        (
          await database.db
            .select({ id: desktopMailActivity.remoteMessageId })
            .from(desktopMailActivity)
            .where(eq(desktopMailActivity.accountId, owned.account.id))
            .orderBy(desktopMailActivity.sequence)
        ).map(({ id }) => id);
      const inboxHolds = (uids: number[]) => ({
        remainingMessages: [{ mailboxId: "INBOX", providerRevision: "1", uids }],
      });
      await imapSync(owned, [imapThread("INBOX", 42, "<hello@example.com>")]);
      expect(await announced()).toEqual(["INBOX:1:42"]);

      // Archive and Undo gave the message a new UID. It is the same message, not new mail.
      await imapSync(owned, [imapThread("INBOX", 43, "<hello@example.com>")], inboxHolds([43]));
      expect(await announced()).toEqual(["INBOX:1:42"]);
      const listed = await mail.listThreads(
        owned.user.id,
        mailListQuerySchema.parse({ mailboxRole: "inbox" }),
      );
      expect(listed.map((thread) => thread.remoteThreadId)).toEqual(["INBOX:1:43"]);

      await imapSync(owned, [imapThread("INBOX", 44, "<next@example.com>")], inboxHolds([43, 44]));
      expect(await announced()).toEqual(["INBOX:1:42", "INBOX:1:44"]);
    });

    it("drops mail that was moved or deleted in another app from its folder", async () => {
      const owned = await fixture("icloud");
      await imapSync(owned, [
        imapThread("INBOX", 1, "<archived@example.com>"),
        imapThread("INBOX", 2, "<kept@example.com>"),
        imapThread("trash", 1, "<purged@example.com>"),
      ]);
      const listed = async (scope: Record<string, string>) =>
        (await mail.listThreads(owned.user.id, mailListQuerySchema.parse(scope)))
          .map((thread) => thread.remoteThreadId)
          .sort();
      expect(await listed({ mailboxRole: "inbox" })).toEqual(["INBOX:1:1", "INBOX:1:2"]);
      const [archived] = await database.db
        .select({ id: mailThreads.id })
        .from(mailThreads)
        .where(eq(mailThreads.remoteThreadId, "INBOX:1:1"));
      if (!archived) throw new Error("The archived conversation was not stored.");

      await imapSync(owned, [imapThread("archive", 7, "<archived@example.com>")], {
        remainingMessages: [
          { mailboxId: "INBOX", providerRevision: "1", uids: [2] },
          { mailboxId: "trash", providerRevision: "1", uids: [] },
        ],
      });
      expect(await listed({ mailboxRole: "inbox" })).toEqual(["INBOX:1:2"]);
      expect(await listed({ mailboxRole: "archive" })).toEqual(["archive:1:7"]);
      expect(await listed({ mailboxRole: "trash" })).toEqual([]);
      expect(await listed({ unread: "true" })).toEqual(["INBOX:1:2", "archive:1:7"]);
      // A task that points at the archived message still opens it.
      await expect(mail.getThread(owned.user.id, archived.id)).resolves.toMatchObject({
        mailboxIds: [],
        subject: "Routine digest",
        unread: false,
      });
    });
  });

  it("leaves a blocked sender's filed mail out of the recap, as the counts do", async () => {
    const owned = await fixture();
    const receipt = (id: string, address: string) =>
      remoteThread(id, start, {
        arrivals: [],
        from: { address, name: null },
        subject: "Your receipt",
      });
    await sync(owned, [
      receipt("wanted", "noreply@shop.example"),
      receipt("blocked", "noreply@blocked.example"),
    ]);
    await database.db.insert(mailSenderScreens).values({
      address: "noreply@blocked.example",
      decidedAt: clock,
      decision: "blocked",
      userId: owned.user.id,
    });
    const recap = await mail.recap(owned.user.id);
    expect(recap.items.map((item) => item.from?.address)).toEqual(["noreply@shop.example"]);
    expect(recap.counts.filed).toBe(1);
    expect((await mail.glance(owned.user.id)).counts.handledToday).toBe(1);
  });

  it("keeps a message's revision when a sync changes nothing in it", async () => {
    const owned = await fixture();
    const same = remoteThread("quiet", start, { arrivals: [] });
    await sync(owned, [same]);
    const revision = async () => {
      const [message] = await database.db
        .select({ updatedAt: mailMessages.updatedAt })
        .from(mailMessages)
        .innerJoin(mailThreads, eq(mailThreads.id, mailMessages.threadId))
        .where(eq(mailThreads.accountId, owned.account.id));
      return message?.updatedAt;
    };
    const first = await revision();
    // A card that asks to check a response carries this revision, and answering it must still work.
    await sync(owned, [same]);
    expect(await revision()).toEqual(first);
    await sync(owned, [
      {
        ...same,
        messages: (same.messages ?? []).map((message) => ({
          ...message,
          bodyText: "Corrected digest",
        })),
      },
    ]);
    expect(await revision()).toEqual(clock);
  });

  it("keeps a conversation's revision when a sync changes nothing", async () => {
    const owned = await fixture();
    const same = remoteThread("quiet", start, { arrivals: [] });
    await sync(owned, [same]);
    const listed = await storedThread(owned.account.id);
    await sync(owned, [same]);
    expect((await storedThread(owned.account.id)).updatedAt).toEqual(listed.updatedAt);
    // An inbox loaded before that sync can still act on the conversation.
    await expect(
      mail.updateThread(
        owned.user.id,
        listed.id,
        { expectedUpdatedAt: listed.updatedAt.toISOString(), unread: false },
        { actorId: owned.user.id, actorType: "user" },
        "read-after-quiet-sync",
      ),
    ).resolves.toMatchObject({ unread: false });

    await sync(owned, [remoteThread("quiet", start, { arrivals: [], starred: true })]);
    expect((await storedThread(owned.account.id)).updatedAt).toEqual(clock);
  });
});
