import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  calendarAccounts,
  createDatabaseClient,
  type DatabaseClient,
  mailboxes,
  mailDrafts,
  mailHandledActions,
  mailMessages,
  mailRules,
  mailThreads,
  migrateDatabase,
  users,
} from "@personal-os/database";
import type { MailAttachment } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import type { ConnectedMailGateway } from "../connectors/service.js";
import type { Principal } from "../types.js";
import { createMailService } from "./service.js";

function required<T>(value: T | undefined | null): T {
  if (value === undefined || value === null) throw new Error("Expected the Mail fixture to exist.");
  return value;
}

describe.sequential("mail service edge cases", () => {
  let container: StartedPostgreSqlContainer;
  let client: DatabaseClient;
  let service: ReturnType<typeof createMailService>;
  const current = new Date("2026-06-10T15:00:00Z");
  const downloadAttachment = vi.fn<NonNullable<ConnectedMailGateway["downloadAttachment"]>>(
    async () => Buffer.from("file"),
  );
  const readOriginalBodies = vi.fn<NonNullable<ConnectedMailGateway["readOriginalBodies"]>>(
    async () => new Map(),
  );
  const gateway: ConnectedMailGateway = {
    downloadAttachment,
    readOriginalBodies,
    send: vi.fn(async () => {}),
    update: vi.fn(async () => undefined),
  };

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine")
      .withTmpFs({ "/var/lib/postgresql/data": "rw,size=256m" })
      .withDatabase("personal_os")
      .withUsername("personal_os")
      .withPassword("personal_os")
      .start();
    client = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(client.db, resolve("packages/database/migrations"));
    service = createMailService({
      db: client.db,
      gateway,
      now: () => current,
      reviewSigningKey: "test",
    });
  }, 60_000);
  afterAll(async () => {
    await client?.close();
    await container?.stop();
  });

  async function person() {
    const [user] = await client.db
      .insert(users)
      .values({
        email: `${randomUUID()}@example.com`,
        passwordHash: "fixture",
        displayName: "Owner",
        planningTimezone: "UTC",
      })
      .returning();
    const userId = required(user).id;
    const account = async (mailEnabled = true) => {
      const [row] = await client.db
        .insert(calendarAccounts)
        .values({ userId, provider: "google", label: "Mail", email: "me@example.com", mailEnabled })
        .returning();
      return required(row).id;
    };
    const accountId = await account();
    const [inbox] = await client.db
      .insert(mailboxes)
      .values({
        accountId,
        provider: "google",
        userId,
        name: "Inbox",
        role: "inbox",
        remoteMailboxId: "INBOX",
      })
      .returning();
    const principal: Principal = {
      userId,
      actorId: userId,
      actorType: "user",
      scopes: new Set(["mail:read", "mail:write"]),
    };
    return {
      userId,
      accountId,
      account,
      inboxId: required(inbox).id,
      principal,
      context: (requestId: string) => ({ principal, requestId }),
    };
  }
  type Person = Awaited<ReturnType<typeof person>>;
  async function conversation(
    who: Person,
    options: {
      accountId?: string;
      attachments?: MailAttachment[];
      mailboxIds?: string[];
      messages?: number;
    } = {},
  ) {
    const from = { name: null, address: "sender@example.com" };
    const [thread] = await client.db
      .insert(mailThreads)
      .values({
        userId: who.userId,
        accountId: options.accountId ?? who.accountId,
        provider: "google",
        remoteThreadId: randomUUID(),
        subject: "Plans",
        bodyText: "Message",
        from,
        snippet: "Message",
        receivedAt: current,
        remoteMailboxIds: options.mailboxIds ?? [],
      })
      .returning();
    const stored = required(thread);
    const messages = [];
    for (let index = 0; index < (options.messages ?? 1); index++) {
      const [msg] = await client.db
        .insert(mailMessages)
        .values({
          threadId: stored.id,
          remoteMessageId: `remote-${randomUUID()}`,
          from,
          receivedAt: new Date(current.getTime() + index),
          bodyText: `Message ${index}`,
          attachments: options.attachments ?? [],
        })
        .returning();
      messages.push(required(msg));
    }
    return { thread: stored, messages };
  }
  function attachment(patch: Partial<MailAttachment> = {}): MailAttachment {
    return {
      id: randomUUID(),
      contentType: "text/plain",
      filename: "notes.txt",
      size: 4,
      ...patch,
    };
  }

  it("refuses oversized attachments and names an unnamed file", async () => {
    const who = await person();
    const declaredLarge = attachment({ size: 11 * 1024 * 1024 });
    const unnamed = attachment({ filename: "" });
    const actuallyLarge = attachment();
    const { messages } = await conversation(who, {
      attachments: [declaredLarge, unnamed, actuallyLarge],
    });
    const messageId = required(messages[0]).id;
    await expect(
      service.downloadAttachment(who.userId, messageId, declaredLarge.id),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await expect(
      service.downloadAttachment(who.userId, messageId, unnamed.id),
    ).resolves.toMatchObject({
      filename: "attachment",
      data: Buffer.from("file").toString("base64"),
      size: 4,
    });
    downloadAttachment.mockResolvedValueOnce(Buffer.alloc(10 * 1024 * 1024 + 1));
    await expect(
      service.downloadAttachment(who.userId, messageId, actuallyLarge.id),
    ).rejects.toThrow("This attachment exceeds the 10 MB download limit.");

    const withoutDownloads = createMailService({
      db: client.db,
      gateway: { send: vi.fn(), update: vi.fn() },
      now: () => current,
      reviewSigningKey: "test",
    });
    await expect(
      withoutDownloads.downloadAttachment(who.userId, messageId, unnamed.id),
    ).rejects.toMatchObject({ code: "service_unavailable" });
  });

  it("keeps stored text for messages the provider no longer returns originals for", async () => {
    const who = await person();
    const { thread, messages } = await conversation(who, { messages: 2 });
    const [first, second] = messages.map((message) => required(message));
    readOriginalBodies.mockResolvedValueOnce(
      new Map([[required(first).remoteMessageId, "<p>Original</p>"]]),
    );
    const listed = await service.listMessages(who.userId, thread.id, true);
    expect(listed.map((message) => message.bodyHtml ?? null)).toEqual(["<p>Original</p>", null]);
    const [stored] = await client.db
      .select()
      .from(mailMessages)
      .where(eq(mailMessages.id, required(second).id));
    expect(stored?.bodyHtml).toBeNull();
  });

  it("validates draft accounts and conversations and reports a missing draft", async () => {
    const who = await person();
    const disabled = await who.account(false);
    const draft = {
      accountId: disabled,
      subject: "Hello",
      body: "Hi",
      to: [{ name: null, address: "friend@example.com" }],
      cc: [],
    };
    await expect(service.createDraft(who.userId, draft)).rejects.toMatchObject({
      code: "invalid_request",
      message: "Select one of your connected Mail accounts.",
    });
    const second = await who.account();
    const { thread } = await conversation(who, { accountId: second });
    await expect(
      service.createDraft(who.userId, { ...draft, accountId: who.accountId, threadId: thread.id }),
    ).rejects.toMatchObject({
      code: "invalid_request",
      message: "The draft conversation must belong to the selected Mail account.",
    });
    await expect(
      service.deleteDraft(who.userId, randomUUID(), current.toISOString()),
    ).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("guards stale discards and agent Undo with the original saved revision", async () => {
    const who = await person();
    const input = {
      accountId: who.accountId,
      body: "Original",
      subject: "Travel",
      cc: [],
      to: [],
      clientRequestId: randomUUID(),
    };
    const actor = { actorId: randomUUID(), actorType: "agent" as const };
    const first = await service.createDraft(who.userId, input, actor);
    const [action] = await client.db
      .select()
      .from(mailHandledActions)
      .where(eq(mailHandledActions.draftId, first.id));
    const undo = () =>
      service.undoRecapItem(
        who.userId,
        { kind: "drafted", id: required(action).id },
        who.context("undo"),
      );
    const fresh = await service.updateDraft(who.userId, first.id, {
      ...input,
      body: "Reserved by phone",
      expectedUpdatedAt: first.updatedAt,
    });
    await service.createDraft(who.userId, input, actor);
    await expect(service.deleteDraft(who.userId, first.id, first.updatedAt)).rejects.toMatchObject({
      code: "conflict",
    });
    await expect(undo()).rejects.toMatchObject({ code: "conflict" });
    await expect(
      service.deleteDraft((await person()).userId, first.id, fresh.updatedAt),
    ).rejects.toMatchObject({ code: "not_found" });
    expect(await service.listDrafts(who.userId)).toEqual([fresh]);
    await service.deleteDraft(who.userId, first.id, fresh.updatedAt);
    await expect(undo()).resolves.toMatchObject({ undone: true });
    const second = await service.createDraft(
      who.userId,
      { ...input, clientRequestId: randomUUID() },
      actor,
    );
    const [created] = await client.db
      .select()
      .from(mailHandledActions)
      .where(eq(mailHandledActions.draftId, second.id));
    await service.undoRecapItem(
      who.userId,
      { kind: "drafted", id: required(created).id },
      who.context("undo-original"),
    );
    expect(await service.listDrafts(who.userId)).toEqual([]);
  });

  it.each(["discard", "undo"])("only one of a simultaneous edit and %s can win", async (action) => {
    const who = await person();
    const input = { accountId: who.accountId, body: "Original", subject: "Update", cc: [], to: [] };
    const draft = await service.createDraft(who.userId, input, {
      actorId: randomUUID(),
      actorType: "agent",
    });
    const [recap] = await client.db
      .select()
      .from(mailHandledActions)
      .where(eq(mailHandledActions.draftId, draft.id));
    const [edited, removed] = await Promise.allSettled([
      service.updateDraft(who.userId, draft.id, {
        ...input,
        body: "New text",
        expectedUpdatedAt: draft.updatedAt,
      }),
      action === "discard"
        ? service.deleteDraft(who.userId, draft.id, draft.updatedAt)
        : service.undoRecapItem(
            who.userId,
            { kind: "drafted", id: required(recap).id },
            who.context("undo-race"),
          ),
    ]);
    if (edited.status === "fulfilled") {
      expect(removed).toMatchObject({ status: "rejected", reason: { code: "conflict" } });
      expect(await service.listDrafts(who.userId)).toEqual([edited.value]);
    } else {
      expect(removed.status).toBe("fulfilled");
      expect(edited.reason.code).toMatch(/^(conflict|not_found)$/);
      expect(await service.listDrafts(who.userId)).toEqual([]);
    }
  });

  it("does not infer permission to delete a legacy recap draft without its original version", async () => {
    const who = await person();
    const draft = await service.createDraft(who.userId, {
      accountId: who.accountId,
      body: "Has no recorded revision",
      subject: "Legacy",
      cc: [],
      to: [],
    });
    const [action] = await client.db
      .insert(mailHandledActions)
      .values({
        userId: who.userId,
        draftId: draft.id,
        kind: "drafted",
        handledAt: current,
      })
      .returning();
    await expect(
      service.undoRecapItem(
        who.userId,
        { kind: "drafted", id: required(action).id },
        who.context("undo-legacy"),
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    expect(await service.listDrafts(who.userId)).toEqual([draft]);
  });

  it("refuses to send a reply whose conversation was deleted", async () => {
    const who = await person();
    const { thread } = await conversation(who);
    const draft = await service.createDraft(who.userId, {
      accountId: who.accountId,
      threadId: thread.id,
      subject: "Re: Plans",
      body: "Sounds good",
      to: [{ name: null, address: "sender@example.com" }],
      cc: [],
    });
    await client.db
      .update(mailThreads)
      .set({ deletedAt: current })
      .where(eq(mailThreads.id, thread.id));
    const sends = vi.mocked(gateway.send).mock.calls.length;
    await expect(
      service.sendDraft(
        who.userId,
        { draftId: draft.id, confirmedUpdatedAt: draft.updatedAt },
        who.context("send-deleted"),
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    expect(vi.mocked(gateway.send).mock.calls.length).toBe(sends);
    const [stored] = await client.db.select().from(mailDrafts).where(eq(mailDrafts.id, draft.id));
    expect(stored?.sendStatus).toBe("draft");
  });

  it("declines a rule proposal once and refuses a stale or missing proposal", async () => {
    const who = await person();
    await expect(
      service.declineRule(randomUUID(), 1, who.context("decline-missing")),
    ).rejects.toMatchObject({ code: "not_found" });
    const [proposal] = await client.db
      .insert(mailRules)
      .values({ name: "Archive receipts", userId: who.userId })
      .returning();
    const id = required(proposal).id;
    await expect(service.declineRule(id, 7, who.context("decline-stale"))).rejects.toMatchObject({
      code: "conflict",
    });
    const declined = await service.declineRule(id, 1, who.context("decline"));
    expect(declined).toMatchObject({ id, version: 2 });
    await expect(service.declineRule(id, 1, who.context("decline-retry"))).resolves.toEqual(
      declined,
    );
    await expect(service.declineRule(id, 2, who.context("decline-again"))).rejects.toMatchObject({
      code: "conflict",
    });
  });

  it("undoes handled items only where an undo still applies", async () => {
    const who = await person();
    await expect(
      service.undoRecapItem(
        who.userId,
        { id: randomUUID(), kind: "archived" },
        who.context("missing"),
      ),
    ).rejects.toMatchObject({ code: "not_found" });

    // A snooze that already ended, and a draft that was already removed, leave nothing to undo.
    const snoozed = await conversation(who);
    const [snoozeAction] = await client.db
      .insert(mailHandledActions)
      .values({
        userId: who.userId,
        threadId: snoozed.thread.id,
        kind: "snoozed",
        before: { snoozedUntil: new Date(current.getTime() + 3_600_000).toISOString() },
        handledAt: current,
      })
      .returning();
    const [draft] = await client.db
      .insert(mailDrafts)
      .values({
        userId: who.userId,
        accountId: who.accountId,
        subject: "Draft",
        body: "Draft",
        to: [{ name: null, address: "friend@example.com" }],
        updatedAt: current,
      })
      .returning();
    const [draftAction] = await client.db
      .insert(mailHandledActions)
      .values({
        userId: who.userId,
        draftId: required(draft).id,
        kind: "drafted",
        handledAt: current,
      })
      .returning();
    await client.db.delete(mailDrafts).where(eq(mailDrafts.id, required(draft).id));
    // An archive recorded without its earlier mailboxes restores nothing.
    const archived = await conversation(who);
    const [archiveAction] = await client.db
      .insert(mailHandledActions)
      .values({
        userId: who.userId,
        threadId: archived.thread.id,
        kind: "archived",
        handledAt: current,
      })
      .returning();
    for (const action of [snoozeAction, draftAction, archiveAction].map(required)) {
      await expect(
        service.undoRecapItem(
          who.userId,
          { id: action.id, kind: action.kind },
          who.context(`undo-${action.kind}`),
        ),
      ).resolves.toMatchObject({ id: action.id, kind: action.kind, undone: true });
      const [stored] = await client.db
        .select()
        .from(mailHandledActions)
        .where(eq(mailHandledActions.id, action.id));
      expect(stored?.undoneAt).toEqual(current);
    }
    const [unchanged] = await client.db
      .select()
      .from(mailThreads)
      .where(eq(mailThreads.id, archived.thread.id));
    expect(unchanged?.remoteMailboxIds).toEqual([]);

    // Undoing an archive of a conversation that has since been deleted reports it missing.
    const deleted = await conversation(who);
    const [deletedAction] = await client.db
      .insert(mailHandledActions)
      .values({
        userId: who.userId,
        threadId: deleted.thread.id,
        kind: "archived",
        before: { mailboxIds: [who.inboxId] },
        handledAt: current,
      })
      .returning();
    await client.db
      .update(mailThreads)
      .set({ deletedAt: current })
      .where(eq(mailThreads.id, deleted.thread.id));
    await expect(
      service.undoRecapItem(
        who.userId,
        { id: required(deletedAction).id, kind: "archived" },
        who.context("undo-deleted"),
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});
