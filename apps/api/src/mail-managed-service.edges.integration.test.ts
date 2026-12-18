import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  calendarAccounts,
  createDatabaseClient,
  type DatabaseClient,
  mailboxes,
  mailDrafts,
  mailMessages,
  mailThreads,
  managedMailDecisions,
  managedMailStatuses,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { createManagedMailListSchema, upsertManagedMailDecisionSchema } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import type { ConnectedMailGateway } from "./connector-service.js";
import { verifyManagedMailSend } from "./mail-managed-service.js";
import { createMailService } from "./mail-service.js";
import type { Principal } from "./types.js";

function required<T>(value: T | undefined | null): T {
  if (value === undefined || value === null) throw new Error("Expected the Mail fixture to exist.");
  return value;
}

describe.sequential("managed Mail edge cases", () => {
  let container: StartedPostgreSqlContainer;
  let client: DatabaseClient;
  let service: ReturnType<typeof createMailService>;
  let current = new Date("2026-05-04T15:00:00Z");
  const send = vi.fn(async () => {});
  const gateway: ConnectedMailGateway = { send, update: vi.fn() };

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

  function principalFor(userId: string, actorType: Principal["actorType"] = "user"): Principal {
    return {
      userId,
      actorId: actorType === "user" ? userId : randomUUID(),
      actorType,
      scopes: new Set(["mail:read", "mail:write"]),
    };
  }
  async function person(email: string | null = "owner@example.com") {
    const [user] = await client.db
      .insert(users)
      .values({
        email: `${randomUUID()}@example.com`,
        passwordHash: "fixture",
        displayName: "Owner",
        planningTimezone: "America/New_York",
      })
      .returning();
    const userId = required(user).id;
    const [account] = await client.db
      .insert(calendarAccounts)
      .values({ userId, provider: "google", label: "Mail", email, mailEnabled: true })
      .returning();
    const accountId = required(account).id;
    await client.db.insert(mailboxes).values({
      accountId,
      provider: "google",
      userId,
      name: "Inbox",
      role: "inbox",
      remoteMailboxId: "inbox",
    });
    return { userId, accountId, principal: principalFor(userId) };
  }
  type Person = Awaited<ReturnType<typeof person>>;
  async function conversation(
    who: Person,
    options: { sender?: string; subject?: string; withMessage?: boolean } = {},
  ) {
    const from = { name: null, address: options.sender ?? "sender@example.com" };
    const [thread] = await client.db
      .insert(mailThreads)
      .values({
        userId: who.userId,
        accountId: who.accountId,
        provider: "google",
        remoteThreadId: randomUUID(),
        subject: options.subject ?? "Plans",
        bodyText: "Message",
        from,
        snippet: "Message",
        receivedAt: current,
        remoteMailboxIds: ["inbox"],
      })
      .returning();
    const stored = required(thread);
    if (options.withMessage === false) return { thread: stored, msg: null, input: null };
    const [msg] = await client.db
      .insert(mailMessages)
      .values({
        threadId: stored.id,
        remoteMessageId: randomUUID(),
        from,
        receivedAt: current,
        bodyText: "Message",
      })
      .returning();
    const input = upsertManagedMailDecisionSchema.parse({
      sourceMessageId: required(msg).id,
      sourceThreadRevision: stored.updatedAt.toISOString(),
      expectedVersion: 0,
      title: "Review",
      summary: "Reply requested",
      evidence: "Latest source asks for a reply",
      category: "reply",
      urgency: "digest",
      candidates: [
        { id: "yes", label: "Yes", segments: [{ kind: "text", value: "Yes, that works." }] },
      ],
    });
    return { thread: stored, msg: required(msg), input };
  }
  async function laterMessage(threadId: string, sender = "sender@example.com") {
    current = new Date(current.getTime() + 60_000);
    const [msg] = await client.db
      .insert(mailMessages)
      .values({
        threadId,
        remoteMessageId: randomUUID(),
        from: { name: null, address: sender },
        receivedAt: current,
        bodyText: "Another note",
      })
      .returning();
    return required(msg);
  }
  const advance = (ms = 1000) => {
    current = new Date(current.getTime() + ms);
  };

  it("reports a decision on a conversation without messages as missing", async () => {
    const who = await person();
    const { thread } = await conversation(who, { withMessage: false });
    const input = upsertManagedMailDecisionSchema.parse({
      sourceMessageId: randomUUID(),
      sourceThreadRevision: thread.updatedAt.toISOString(),
      expectedVersion: 0,
      title: "Review",
      summary: "Reply requested",
      evidence: "Evidence",
      category: "reply",
      candidates: [],
    });
    await expect(service.managed.upsert(who.principal, thread.id, input)).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("keeps a reply subject that already starts with Re: and files a follow-up as waiting", async () => {
    const who = await person();
    const { thread, msg, input } = await conversation(who, { subject: "RE: Lunch" });
    const card = await service.managed.upsert(who.principal, thread.id, {
      ...required(input),
      category: "follow_up",
      expectedReplyAt: new Date(current.getTime() + 86_400_000).toISOString(),
    });
    const resolved = await service.managed.send(
      who.userId,
      thread.id,
      { expectedVersion: card.version, body: "Yes, that works." },
      (draft) => service.sendDraft(who.userId, draft, { principal: who.principal, requestId: "s" }),
    );
    expect(resolved.state).toBe("resolved");
    const [draft] = await client.db
      .select()
      .from(mailDrafts)
      .where(eq(mailDrafts.threadId, thread.id));
    expect(required(draft).subject).toBe("RE: Lunch");
    const waiting = required(
      (await service.managed.state(who.userId)).lists.find((l) => l.kind === "waiting"),
    );
    expect(waiting.messages.map((m) => m.messageId)).toContain(msg?.id);
    expect(waiting.read).toBe(false);

    // A newer incoming message ends the wait before any host reassesses it.
    await laterMessage(thread.id);
    const after = required(
      (await service.managed.state(who.userId)).lists.find((l) => l.kind === "waiting"),
    );
    expect(after.messages.map((m) => m.messageId)).not.toContain(msg?.id);
  });

  it("replays a confirmed send by body and refuses a different body for the same version", async () => {
    const who = await person();
    const { thread, input } = await conversation(who);
    const card = await service.managed.upsert(who.principal, thread.id, required(input));
    await expect(
      service.managed.send(
        who.userId,
        thread.id,
        { expectedVersion: card.version + 1, body: "Yes, that works." },
        async () => {},
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    await service.managed.send(
      who.userId,
      thread.id,
      { expectedVersion: card.version, body: "Yes, that works." },
      (draft) => service.sendDraft(who.userId, draft, { principal: who.principal, requestId: "s" }),
    );
    const sends = send.mock.calls.length;
    // New evidence reopens the conversation and clears the send binding.
    const msg = await laterMessage(thread.id);
    const [fresh] = await client.db.select().from(mailThreads).where(eq(mailThreads.id, thread.id));
    const reopened = await service.managed.upsert(who.principal, thread.id, {
      ...required(input),
      expectedVersion: (await service.managed.getDecision(who.userId, thread.id))?.version ?? 0,
      sourceMessageId: msg.id,
      sourceThreadRevision: required(fresh).updatedAt.toISOString(),
      evidence: "A new question arrived",
    });
    expect(reopened.state).toBe("open");
    const replay = await service.managed.send(
      who.userId,
      thread.id,
      { expectedVersion: card.version, body: "Yes, that works." },
      async () => {
        throw new Error("must not send again");
      },
    );
    expect(replay.version).toBe(reopened.version);
    await expect(
      service.managed.send(
        who.userId,
        thread.id,
        { expectedVersion: card.version, body: "Something else" },
        async () => {},
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    expect(send.mock.calls.length).toBe(sends);
  });

  it("rebinds an unsent reply draft whose revision moved and refuses one that gained recipients", async () => {
    const who = await person();
    const { thread, input } = await conversation(who);
    const card = await service.managed.upsert(who.principal, thread.id, required(input));
    const body = "Yes, that works.";
    await expect(
      service.managed.send(
        who.userId,
        thread.id,
        { expectedVersion: card.version, body },
        async () => {
          throw new Error("transport offline");
        },
      ),
    ).rejects.toThrow("transport offline");
    const [draft] = await client.db
      .select()
      .from(mailDrafts)
      .where(eq(mailDrafts.threadId, thread.id));
    const bound = required(draft);
    await expect(
      service.managed.send(
        who.userId,
        thread.id,
        { expectedVersion: card.version, body: "A different body" },
        async () => {},
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    const moved = new Date(bound.updatedAt.getTime() + 5000);
    await client.db
      .update(mailDrafts)
      .set({ cc: [{ name: null, address: "extra@example.com" }], updatedAt: moved })
      .where(eq(mailDrafts.id, bound.id));
    await expect(
      service.managed.send(
        who.userId,
        thread.id,
        { expectedVersion: card.version, body },
        async () => {},
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    await client.db.update(mailDrafts).set({ cc: [] }).where(eq(mailDrafts.id, bound.id));
    const confirmations: string[] = [];
    await service.managed.send(
      who.userId,
      thread.id,
      { expectedVersion: card.version, body },
      async (claim) => {
        confirmations.push(claim.confirmedUpdatedAt);
        await service.sendDraft(who.userId, claim, { principal: who.principal, requestId: "r" });
      },
    );
    expect(confirmations).toEqual([moved.toISOString()]);
    expect((await service.managed.getDecision(who.userId, thread.id))?.state).toBe("resolved");
  });

  it("drops an unsent draft when the decision is dismissed while its send is pending", async () => {
    const who = await person();
    const { thread, input } = await conversation(who);
    const card = await service.managed.upsert(who.principal, thread.id, required(input));
    await expect(
      service.managed.send(
        who.userId,
        thread.id,
        { expectedVersion: card.version, body: "Yes, that works." },
        () =>
          service.managed
            .change(who.userId, thread.id, { action: "dismiss", expectedVersion: card.version })
            .then(() => undefined),
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    const drafts = await client.db
      .select()
      .from(mailDrafts)
      .where(eq(mailDrafts.threadId, thread.id));
    expect(drafts).toEqual([]);
    expect((await service.managed.getDecision(who.userId, thread.id))?.state).toBe("dismissed");
  });

  it("releases an unsent draft when an agent revises the decision", async () => {
    const who = await person();
    const { thread, input } = await conversation(who);
    const card = await service.managed.upsert(who.principal, thread.id, required(input));
    await expect(
      service.managed.send(
        who.userId,
        thread.id,
        { expectedVersion: card.version, body: "Yes, that works." },
        async () => {
          throw new Error("offline");
        },
      ),
    ).rejects.toThrow("offline");
    const revised = await service.managed.upsert(principalFor(who.userId, "agent"), thread.id, {
      ...required(input),
      expectedVersion: card.version,
      title: "Review again",
    });
    expect(revised).toMatchObject({ title: "Review again", version: card.version + 1 });
    expect(
      await client.db.select().from(mailDrafts).where(eq(mailDrafts.threadId, thread.id)),
    ).toEqual([]);
  });

  it("only treats a changed revision as new evidence when the evidence or deadline changes", async () => {
    const who = await person();
    const { thread, input } = await conversation(who);
    const card = await service.managed.upsert(who.principal, thread.id, {
      ...required(input),
      obligationKey: "first",
      urgency: "digest",
      consequential: true,
    });
    await service.managed.change(who.userId, thread.id, {
      action: "snooze",
      days: 2,
      expectedVersion: card.version,
    });
    advance();
    const starred = await service.updateThread(
      who.userId,
      thread.id,
      { starred: true, expectedUpdatedAt: thread.updatedAt.toISOString() },
      who.principal,
      "star",
    );
    const snoozed = required(await service.managed.getDecision(who.userId, thread.id));
    // Same evidence on a newer revision: only the urgency change wakes the snoozed decision.
    const woken = await service.managed.upsert(who.principal, thread.id, {
      ...required(input),
      obligationKey: "first",
      expectedVersion: snoozed.version,
      sourceThreadRevision: starred.updatedAt,
      urgency: "urgent",
      consequential: true,
    });
    expect(woken).toMatchObject({ state: "open", snoozedUntil: null, urgency: "urgent" });

    await service.managed.change(who.userId, thread.id, {
      action: "dismiss",
      expectedVersion: woken.version,
    });
    const dismissed = required(await service.managed.getDecision(who.userId, thread.id));
    // A different obligation on the same unchanged evidence keeps the dismissal.
    const kept = await service.managed.upsert(who.principal, thread.id, {
      ...required(input),
      obligationKey: "second",
      expectedVersion: dismissed.version,
      sourceThreadRevision: starred.updatedAt,
      urgency: "urgent",
      consequential: true,
    });
    expect(kept).toEqual(dismissed);
    advance();
    const unstarred = await service.updateThread(
      who.userId,
      thread.id,
      { starred: false, expectedUpdatedAt: starred.updatedAt },
      who.principal,
      "unstar",
    );
    // Changed evidence on a newer revision reopens it.
    const reopened = await service.managed.upsert(who.principal, thread.id, {
      ...required(input),
      obligationKey: "second",
      expectedVersion: dismissed.version,
      sourceThreadRevision: unstarred.updatedAt,
      evidence: "The sender added a deadline",
    });
    expect(reopened.state).toBe("open");
  });

  it("keeps a list the owner manages by hand out of automatic filing", async () => {
    const who = await person();
    const needs = required(
      (await service.managed.state(who.userId)).lists.find((l) => l.kind === "needs_action"),
    );
    const manual = await service.managed.updateList(who.principal, needs.id, {
      agentManaged: false,
    });
    expect(manual.agentManaged).toBe(false);
    // Saving the same settings again changes nothing.
    const same = await service.managed.updateList(who.principal, needs.id, {
      agentManaged: false,
    });
    expect(same.updatedAt).toBe(manual.updatedAt);
    const { thread, input } = await conversation(who);
    await service.managed.upsert(who.principal, thread.id, required(input));
    const after = required(
      (await service.managed.state(who.userId)).lists.find((l) => l.id === needs.id),
    );
    expect(after.messages).toEqual([]);
  });

  it("ignores an older message from a sender already queued to unsubscribe", async () => {
    const who = await person();
    const older = await conversation(who, { sender: "news@example.com" });
    advance(10_000);
    const newer = await conversation(who, { sender: "news@example.com" });
    const unsubscribe = required(
      (await service.managed.state(who.userId)).lists.find((l) => l.kind === "unsubscribe"),
    );
    await service.managed.link(who.principal, unsubscribe.id, required(newer.msg).id);
    const list = await service.managed.link(who.principal, unsubscribe.id, required(older.msg).id);
    expect(list.messages.map((m) => m.messageId)).toEqual([newer.msg?.id]);
  });

  it("keeps a preference learned once and ignores removing an unknown preference", async () => {
    const who = await person();
    const first = await conversation(who, { sender: "updates@example.com" });
    const second = await conversation(who, { sender: "updates@example.com" });
    const a = await service.managed.upsert(who.principal, first.thread.id, required(first.input));
    const b = await service.managed.upsert(who.principal, second.thread.id, required(second.input));
    await service.managed.change(who.userId, first.thread.id, {
      action: "not_this_kind",
      expectedVersion: a.version,
    });
    await service.managed.change(who.userId, second.thread.id, {
      action: "not_this_kind",
      expectedVersion: b.version,
    });
    const state = await service.managed.state(who.userId);
    expect(state.appliedPreferences).toHaveLength(1);
    await service.managed.removePreference(who.userId, "unknown");
    expect((await service.managed.state(who.userId)).appliedPreferences).toHaveLength(1);
  });

  it("orders equally urgent decisions by their nearest deadline", async () => {
    const who = await person();
    const later = await conversation(who, { sender: "later@example.com" });
    const sooner = await conversation(who, { sender: "sooner@example.com" });
    const open = await conversation(who, { sender: "open@example.com" });
    const deadline = (hours: number) =>
      new Date(current.getTime() + hours * 3_600_000).toISOString();
    await service.managed.upsert(who.principal, later.thread.id, {
      ...required(later.input),
      deadlineAt: deadline(48),
    });
    await service.managed.upsert(who.principal, open.thread.id, required(open.input));
    await service.managed.upsert(who.principal, sooner.thread.id, {
      ...required(sooner.input),
      deadlineAt: deadline(24),
    });
    const { decisions } = await service.managed.state(who.userId);
    expect(decisions.map((decision) => decision.threadId)).toEqual([
      sooner.thread.id,
      later.thread.id,
      open.thread.id,
    ]);
  });

  it("pages inbox status history past twenty entries", async () => {
    const who = await person();
    await client.db.insert(managedMailStatuses).values(
      Array.from({ length: 21 }, (_, index) => ({
        userId: who.userId,
        writtenAt: new Date(Date.UTC(2026, 3, 1, index)),
        message: `Status ${index}`,
      })),
    );
    const page = await service.managed.statusHistory(who.userId);
    expect(page.statuses).toHaveLength(20);
    expect(page.statuses[0]?.message).toBe("Status 20");
    expect(page.nextBefore).toBe(page.statuses.at(-1)?.writtenAt);
    const rest = await service.managed.statusHistory(who.userId, required(page.nextBefore));
    expect(rest).toEqual({
      statuses: [{ message: "Status 0", writtenAt: new Date(Date.UTC(2026, 3, 1)).toISOString() }],
      nextBefore: null,
    });
  });

  it("offers setup mail when an account has no address on file", async () => {
    const who = await person(null);
    await conversation(who, { sender: "friend@example.com" });
    const candidates = await service.managed.calibration(who.userId);
    expect(candidates.map((c) => c.sender)).toEqual(["friend@example.com"]);
  });

  it("refuses an agent bound send and a stale owner send confirmation", async () => {
    const who = await person();
    const { thread, input } = await conversation(who);
    const card = await service.managed.upsert(who.principal, thread.id, required(input));
    await expect(
      service.managed.send(
        who.userId,
        thread.id,
        { expectedVersion: card.version, body: "Yes, that works." },
        async () => {
          throw new Error("offline");
        },
      ),
    ).rejects.toThrow("offline");
    const [row] = await client.db
      .select()
      .from(managedMailDecisions)
      .where(eq(managedMailDecisions.threadId, thread.id));
    const draftId = required(required(row).draftId);
    await expect(
      client.db.transaction((tx) =>
        verifyManagedMailSend(tx, principalFor(who.userId, "agent"), draftId, ""),
      ),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      client.db.transaction((tx) =>
        verifyManagedMailSend(tx, who.principal, draftId, "2020-01-01T00:00:00.000Z"),
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      client.db.transaction((tx) =>
        verifyManagedMailSend(tx, who.principal, randomUUID(), "2020-01-01T00:00:00.000Z"),
      ),
    ).resolves.toBeUndefined();
  });

  it("lets the owner create a list but not an agent claiming management", async () => {
    const who = await person();
    expect(() =>
      service.managed.createList(
        principalFor(who.userId, "agent"),
        createManagedMailListSchema.parse({ title: "Agent", agentManaged: true }),
      ),
    ).toThrow("Only the owner can set agent management.");
    const list = await service.managed.createList(
      who.principal,
      createManagedMailListSchema.parse({ title: "Mine", agentManaged: false }),
    );
    expect(list).toMatchObject({ title: "Mine", agentManaged: false, kind: "custom" });
  });
});
