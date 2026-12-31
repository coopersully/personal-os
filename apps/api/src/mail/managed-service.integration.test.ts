import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  calendarAccounts,
  createDatabaseClient,
  type DatabaseClient,
  mailboxes,
  mailDrafts,
  mailMessages,
  mailThreads,
  mailWorkspaceSettings,
  managedMailStatuses,
  migrateDatabase,
  nativePushEvents,
  reminders,
  tasksAgentItems,
  users,
} from "@personal-os/database";
import {
  createManagedMailListSchema,
  updateManagedMailProfileSchema,
  upsertManagedMailDecisionSchema,
} from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq, sql } from "drizzle-orm";
import type { ConnectedMailGateway } from "../connectors/service.js";
import type { Principal } from "../types.js";
import { recordMailDiscussion } from "./chat-context.js";
import { createMailService } from "./service.js";

function required<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("Expected the Mail fixture to exist.");
  return value;
}
describe.sequential("managed Mail", () => {
  let container: StartedPostgreSqlContainer,
    client: DatabaseClient,
    owner: Principal,
    other: Principal,
    accountId: string,
    service: ReturnType<typeof createMailService>;
  let current = new Date("2026-03-07T23:00:00Z");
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
    const people = await client.db
      .insert(users)
      .values(
        ["owner", "other"].map((name) => ({
          email: `${name}@example.com`,
          passwordHash: "fixture",
          displayName: name,
          planningTimezone: "America/New_York",
        })),
      )
      .returning();
    function principal(userId: string): Principal {
      return {
        userId,
        actorId: userId,
        actorType: "user",
        scopes: new Set(["mail:read", "mail:write"]),
      };
    }
    owner = principal(required(people[0]).id);
    other = principal(required(people[1]).id);
    [accountId] = (
      await client.db
        .insert(calendarAccounts)
        .values({
          userId: owner.userId,
          provider: "google",
          label: "Mail",
          email: "owner@example.com",
          mailEnabled: true,
        })
        .returning()
    ).map((r) => r.id) as [string];
    await client.db.insert(mailboxes).values({
      accountId,
      provider: "google",
      userId: owner.userId,
      name: "Inbox",
      role: "inbox",
      remoteMailboxId: "inbox",
    });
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
  async function fixture(sender = "fixture@example.com") {
    const from = { name: null, address: sender };
    const [thread] = await client.db
      .insert(mailThreads)
      .values({
        userId: owner.userId,
        accountId,
        provider: "google",
        remoteThreadId: randomUUID(),
        subject: "Review this",
        bodyText: "Message",
        from,
        snippet: "Message",
        receivedAt: current,
        remoteMailboxIds: ["inbox"],
      })
      .returning();
    const [msg] = await client.db
      .insert(mailMessages)
      .values({
        threadId: required(thread).id,
        remoteMessageId: randomUUID(),
        from,
        receivedAt: current,
        bodyText: "Message",
      })
      .returning();
    const input = upsertManagedMailDecisionSchema.parse({
      sourceMessageId: required(msg).id,
      sourceThreadRevision: required(thread).updatedAt.toISOString(),
      expectedVersion: 0,
      title: "Review",
      summary: "Reply requested",
      evidence: "Latest source asks for a reply",
      category: "reply",
      candidates: [
        {
          id: "yes",
          label: "Yes",
          segments: [
            { kind: "text", value: "Yes, " },
            { kind: "freeform", value: "" },
          ],
        },
      ],
    });
    return { thread: required(thread), msg: required(msg), input };
  }
  it("keeps a current decision actionable after reading its source without reviving a stale decision", async () => {
    const { thread, input } = await fixture();
    const original = await service.managed.upsert(owner, thread.id, input);
    const change = (patch: { unread: boolean } | { starred: boolean }, expectedUpdatedAt: string) =>
      service.updateThread(
        owner.userId,
        thread.id,
        { ...patch, expectedUpdatedAt },
        owner,
        randomUUID(),
      );
    const card = async () =>
      (await service.managed.state(owner.userId)).decisions.find(
        (decision) => decision.threadId === thread.id,
      );

    const read = await change({ unread: false }, thread.updatedAt.toISOString());
    expect(await card()).toEqual({ ...original, sourceThreadRevision: read.updatedAt });
    const starred = await change({ starred: true }, read.updatedAt);
    await change({ unread: true }, starred.updatedAt);
    expect((await card())?.sourceThreadRevision).toBe(read.updatedAt);
    await client.db.delete(mailThreads).where(eq(mailThreads.id, thread.id));
  });
  it("keeps saved Mail views private with upkeep off and fences corrections across devices", async () => {
    const managed = service.managed;
    const view = {
      id: randomUUID(),
      accountIds: [accountId],
      name: "Private invoices",
      query: "from:private@example.test intent:receipt",
    };
    const change = { expectedRevision: 0, view };
    expect(await managed.views(owner)).toEqual({ revision: 0, views: [] });
    await expect(
      managed.updateViews({ principal: other, requestId: randomUUID() }, change),
    ).rejects.toMatchObject({
      code: "invalid_request",
    });
    const saved = await managed.updateViews({ principal: owner, requestId: randomUUID() }, change);
    expect(saved).toEqual({ revision: 1, views: [view] });
    const profile = await managed.updateProfile(owner.userId, { interrupt: "daily" });
    expect(profile.setupComplete).toBe(false);
    expect(JSON.stringify(profile)).not.toContain("private@example.test");
    expect(JSON.stringify(await managed.state(owner.userId))).not.toContain("private@example.test");
    expect(await managed.views(owner)).toEqual(saved);
    expect(await managed.views(other)).toEqual({ revision: 0, views: [] });
    const concurrent = await Promise.allSettled(
      ["Invoices", "Bills"].map((name) =>
        managed.updateViews(
          { principal: owner, requestId: randomUUID() },
          { expectedRevision: 1, view: { ...view, name } },
        ),
      ),
    );
    expect(concurrent.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(concurrent).toContainEqual(
      expect.objectContaining({
        status: "rejected",
        reason: expect.objectContaining({ code: "conflict" }),
      }),
    );
    await expect(
      managed.updateViews(
        { principal: owner, requestId: randomUUID() },
        { expectedRevision: 2, removeId: view.id },
      ),
    ).resolves.toEqual({ revision: 3, views: [] });
    await managed.updateProfile(owner.userId, { interrupt: "when_it_cant_wait" });
  });

  it("matches saved Mail intent on the source message and reply state before paging", async () => {
    const { thread, input } = await fixture("billing@example.test");
    const sent = await fixture("owner@example.com");
    try {
      // Keep this search fixture out of the passive Receipts list used by the next test.
      await service.managed.upsert(owner, thread.id, {
        ...input,
        category: "receipt",
        consequential: true,
      });
      await client.db.insert(mailMessages).values({
        threadId: thread.id,
        remoteMessageId: randomUUID(),
        from: { name: null, address: "unrelated@example.test" },
        receivedAt: new Date(current.getTime() - 1000),
        bodyText: "Other",
      });
      const search = (query: string) =>
        service.listThreads(owner.userId, { accountIds: [accountId], query, limit: 1 });
      expect(await search("from:billing intent:receipt")).toMatchObject([{ id: thread.id }]);
      expect(await search("from:unrelated intent:receipt")).toEqual([]);
      expect(await search("intent:promotion")).toEqual([]);
      expect(await search("from:owner reply:waiting")).toMatchObject([{ id: sent.thread.id }]);
      expect(await search("from:owner reply:needed")).toEqual([]);
      expect(
        await service.listThreads(other.userId, { query: "intent:receipt", limit: 10 }),
      ).toEqual([]);
    } finally {
      for (const row of [thread, sent.thread])
        await client.db.delete(mailThreads).where(eq(mailThreads.id, row.id));
    }
  });

  it("snoozes for local calendar days across the spring clock change", async () => {
    const { thread, input } = await fixture();
    const card = await service.managed.upsert(owner, thread.id, input);
    const snoozed = await service.managed.change(owner.userId, thread.id, {
      action: "snooze",
      expectedVersion: card.version,
      days: 3,
    });
    expect(snoozed.snoozedUntil).toBe("2026-03-10T04:00:00.000Z");
    await client.db.delete(mailThreads).where(eq(mailThreads.id, thread.id));
  });
  it("keeps active local list membership and expiry independent of the provider inbox", async () => {
    const { thread, msg, input } = await fixture();
    const { lists } = await service.managed.state(owner.userId);
    expect(lists.map((l) => l.title).sort()).toEqual([
      "Needs action",
      "Unsubscribe from",
      "Waiting for follow-up",
    ]);
    const waiting = required(lists.find((l) => l.kind === "waiting"));
    const agent = { ...owner, actorType: "agent" as const };
    await service.managed.link(agent, waiting.id, msg.id);
    // All counts it still; Main leaves it to its list.
    expect((await service.navigationCounts(owner.userId)).all).toBe(1);
    expect(
      await service.listThreads(owner.userId, { mailboxRole: "inbox", limit: 10 }),
    ).toHaveLength(0);
    expect(
      await service.listThreads(owner.userId, { mailboxRole: "inbox", query: "Review", limit: 10 }),
    ).toHaveLength(1);
    const filter = { listId: waiting.id, mailboxRole: "inbox" as const, limit: 10 };
    expect((await service.listThreads(owner.userId, filter)).map((t) => t.id)).toEqual([thread.id]);
    expect(await service.listThreads(other.userId, filter)).toEqual([]);
    expect(
      await service.listThreads(owner.userId, { ...filter, accountIds: [randomUUID()] }),
    ).toEqual([]);
    await expect(service.managed.link(other, waiting.id, msg.id)).rejects.toMatchObject({
      code: "not_found",
    });
    await service.managed.updateList(owner, waiting.id, { enabled: false });
    expect(await service.listThreads(owner.userId, filter)).toEqual([]);
    expect((await service.navigationCounts(owner.userId)).all).toBe(1);
    const custom = await service.managed.createList(
      agent,
      createManagedMailListSchema.parse({ title: "Travel" }),
    );
    current = new Date(current.getTime() + 3600000);
    expect((await service.managed.link(agent, custom.id, msg.id)).expiresAt).toBe(custom.expiresAt);
    const missed = await service.managed.readList(owner.userId, custom.id, true, custom.updatedAt);
    expect(missed.read).toBe(false);
    const changed = await service.managed.readList(owner.userId, custom.id, true, missed.updatedAt);
    expect(changed.read).toBe(true);
    expect((await service.managed.link(agent, custom.id, msg.id)).read).toBe(true);
    const quiet = await service.managed.upsert(agent, thread.id, { ...input, category: "receipt" });
    expect((await service.managed.state(owner.userId)).decisions).not.toContainEqual(quiet);
    expect((await service.navigationCounts(owner.userId)).all).toBe(1);
    expect(
      await service.listThreads(owner.userId, { mailboxRole: "inbox", limit: 10 }),
    ).toHaveLength(0);
    await service.managed.upsert(agent, thread.id, {
      ...input,
      consequential: true,
      expectedVersion: quiet.version,
    });
    expect((await service.navigationCounts(owner.userId)).all).toBe(1);
  });
  it("reserves manual list membership and management settings for the owner", async () => {
    const { msg } = await fixture();
    const agent = { ...owner, actorType: "agent" as const };
    const list = await service.managed.createList(
      owner,
      createManagedMailListSchema.parse({ title: "Manual", agentManaged: false }),
    );
    await expect(service.managed.link(agent, list.id, msg.id)).rejects.toMatchObject({
      code: "forbidden",
    });
    await service.managed.link(owner, list.id, msg.id);
    await expect(service.managed.link(agent, list.id, msg.id, true)).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(
      service.managed.updateList(agent, list.id, { agentManaged: true }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      service.managed.updateList(agent, list.id, { title: "Replacement" }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await service.managed.updateList(owner, list.id, { agentManaged: true });
    expect((await service.managed.link(agent, list.id, msg.id, true)).messages).toHaveLength(0);
  });
  it("preserves owner edits, wakes for consequential evidence and sends a reviewed revision once", async () => {
    const { thread, input } = await fixture();
    const managed = service.managed;
    const first = await managed.upsert(owner, thread.id, input);
    await expect(
      managed.send(
        owner.userId,
        thread.id,
        { expectedVersion: first.version, candidateId: "yes", body: "Yes" },
        async () => {},
      ),
    ).rejects.toMatchObject({ code: "invalid_request" });
    const edits = [
      { id: "yes", label: "Yes", segments: [{ kind: "text" as const, value: "Yes, Friday." }] },
    ];
    const edited = await managed.change(owner.userId, thread.id, {
      action: "edit",
      expectedVersion: first.version,
      candidates: edits,
    });
    const asleep = await managed.change(owner.userId, thread.id, {
      action: "snooze",
      expectedVersion: edited.version,
    });
    expect(asleep.snoozedUntil).toBe("2026-03-08T05:00:00.000Z");
    current = new Date(current.getTime() + 1000);
    const [msg] = await client.db
      .insert(mailMessages)
      .values({
        threadId: thread.id,
        remoteMessageId: randomUUID(),
        from: thread.from,
        receivedAt: current,
        bodyText: "An important change",
      })
      .returning();
    const incidental = await managed.upsert(owner, thread.id, {
      ...input,
      sourceMessageId: required(msg).id,
      consequential: true,
      evidence: "A reply is requested.",
      expectedVersion: asleep.version,
    });
    expect(incidental.state).toBe("snoozed");
    const decision = await managed.upsert(owner, thread.id, {
      ...input,
      sourceMessageId: required(msg).id,
      consequential: true,
      evidence: incidental.evidence,
      deadlineAt: new Date(current.getTime() + 3600000).toISOString(),
      expectedVersion: incidental.version,
      expectedReplyAt: new Date(current.getTime() + 86400000).toISOString(),
    });
    expect(decision).toMatchObject({ state: "open", candidates: edits });
    const body = { expectedVersion: decision.version, candidateId: "yes", body: "Yes, Friday." };
    await client.db
      .insert(mailWorkspaceSettings)
      .values({ userId: owner.userId, notifyAgentReply: true })
      .onConflictDoNothing();
    const submit = (input: { draftId: string; confirmedUpdatedAt: string }) =>
      service.sendDraft(owner.userId, input, { principal: owner, requestId: "managed-send" });
    expect((await managed.send(owner.userId, thread.id, body, submit)).state).toBe("resolved");
    expect((await managed.send(owner.userId, thread.id, body, submit)).state).toBe("resolved");
    expect(send).toHaveBeenCalledTimes(1);
    expect(
      await client.db
        .select()
        .from(nativePushEvents)
        .where(eq(nativePushEvents.sourceId, thread.id)),
    ).toHaveLength(1);
    current = new Date(current.getTime() + 86400001);
    expect(
      (await managed.state(owner.userId)).decisions.find((c) => c.threadId === thread.id)?.category,
    ).toBe("follow_up");
    await managed.send(owner.userId, thread.id, body, submit);
    expect(send).toHaveBeenCalledTimes(1);
    expect(
      await client.db.select().from(mailDrafts).where(eq(mailDrafts.threadId, thread.id)),
    ).toHaveLength(1);
  });
  it("applies repeated-dismissal preferences only to the approved sender and category", async () => {
    for (let i = 0; i < 3; i++) {
      const { thread, input } = await fixture("a@example.com");
      const card = await service.managed.upsert(owner, thread.id, input);
      await service.managed.change(owner.userId, thread.id, {
        expectedVersion: card.version,
        action: "dismiss",
      });
      expect((await service.managed.upsert(owner, thread.id, input)).state).toBe("dismissed");
    }
    const state = await service.managed.state(owner.userId);
    const suggestion = required(state.suggestions[0]);
    expect(suggestion.summary).toContain("a@example.com");
    await expect(service.managed.adopt(other.userId, suggestion.id)).rejects.toMatchObject({
      code: "not_found",
    });
    await service.managed.adopt(owner.userId, suggestion.id);
    await service.managed.adopt(owner.userId, suggestion.id);
    for (const [sender, urgent, visible] of [
      ["a@example.com", false, false],
      ["a@example.com", true, true],
      ["b@example.com", false, true],
    ] as const) {
      const { thread, input } = await fixture(sender);
      await service.managed.upsert(owner, thread.id, {
        ...input,
        consequential: urgent,
        urgency: urgent ? "urgent" : "digest",
      });
      expect(
        (await service.managed.state(owner.userId)).decisions.some((c) => c.threadId === thread.id),
      ).toBe(visible);
    }
    const after = await service.managed.state(owner.userId);
    expect(after.appliedPreferences).toEqual([suggestion]);
    expect(after.decisions[0]?.urgency).toBe("urgent");
    await service.managed.removePreference(owner.userId, suggestion.id);
    const removed = await service.managed.state(owner.userId);
    expect(removed.appliedPreferences).toEqual([]);
    expect(removed.decisions.length).toBe(after.decisions.length + 1);
  });
  it("remembers “not this kind” from one answer until the owner removes it", async () => {
    const first = await fixture("c@example.com");
    const card = await service.managed.upsert(owner, first.thread.id, first.input);
    const answered = await service.managed.change(owner.userId, first.thread.id, {
      expectedVersion: card.version,
      action: "not_this_kind",
    });
    expect(answered.state).toBe("dismissed");
    const state = await service.managed.state(owner.userId);
    const preference = required(
      state.appliedPreferences?.find((p) => p.summary.includes("c@example.com")),
    );
    // The next decision of the same kind from the same sender stays out; the record is kept.
    const next = await fixture("c@example.com");
    await service.managed.upsert(owner, next.thread.id, next.input);
    expect(
      (await service.managed.state(owner.userId)).decisions.some(
        (c) => c.threadId === next.thread.id,
      ),
    ).toBe(false);
    await service.managed.removePreference(owner.userId, preference.id);
    expect(
      (await service.managed.state(owner.userId)).decisions.some(
        (c) => c.threadId === next.thread.id,
      ),
    ).toBe(true);
  });
  it("refuses “not this kind” for an important decision, changing nothing", async () => {
    const important = await fixture("important@example.com");
    const card = await service.managed.upsert(owner, important.thread.id, {
      ...important.input,
      consequential: true,
      urgency: "urgent",
    });
    await expect(
      service.managed.change(owner.userId, important.thread.id, {
        expectedVersion: card.version,
        action: "not_this_kind",
      }),
    ).rejects.toMatchObject({ code: "invalid_request" });
    const decisions = (await service.managed.state(owner.userId)).decisions;
    expect(decisions.find((c) => c.threadId === important.thread.id)?.state).toBe("open");
  });
  it("keeps ambiguous sends bound to one draft, and stops sending after newer source evidence", async () => {
    const { thread, input } = await fixture();
    const card = await service.managed.upsert(owner, thread.id, input);
    const sendReply = (body: string) =>
      service.managed.send(
        owner.userId,
        thread.id,
        { expectedVersion: card.version, body },
        (input) => service.sendDraft(owner.userId, input, { principal: owner, requestId: "retry" }),
      );
    send.mockRejectedValueOnce(new Error("lost response"));
    const calls = send.mock.calls.length;
    await expect(sendReply("My reply")).rejects.toMatchObject({ details: { partialEffect: true } });
    await expect(sendReply("My reply")).rejects.toMatchObject({ code: "conflict" });
    expect(send).toHaveBeenCalledTimes(calls + 1);
    const [draft] = await client.db
      .select()
      .from(mailDrafts)
      .where(eq(mailDrafts.threadId, thread.id));
    const bound = required(draft);
    const edit = {
      accountId,
      threadId: thread.id,
      subject: "Different",
      body: "Changed",
      to: bound.to,
      cc: [],
      expectedUpdatedAt: bound.updatedAt.toISOString(),
    };
    await expect(service.updateDraft(owner.userId, bound.id, edit)).rejects.toMatchObject({
      code: "conflict",
    });
    await expect(
      service.deleteDraft(owner.userId, bound.id, bound.updatedAt.toISOString()),
    ).rejects.toMatchObject({
      code: "conflict",
    });
    await expect(sendReply("Different reply")).rejects.toMatchObject({ code: "conflict" });
    await expect(
      service.managed.change(owner.userId, thread.id, {
        action: "dismiss",
        expectedVersion: card.version,
      }),
    ).rejects.toMatchObject({ code: "conflict" });
    await service.reconcileDraft(owner.userId, required(draft).id, "not_sent", {
      principal: owner,
      requestId: "review",
    });
    current = new Date(current.getTime() + 5000);
    await client.db.insert(mailMessages).values({
      threadId: thread.id,
      remoteMessageId: randomUUID(),
      from: thread.from,
      receivedAt: current,
      bodyText: "A correction",
    });
    await expect(sendReply("My reply")).rejects.toMatchObject({ code: "conflict" });
    expect(send).toHaveBeenCalledTimes(calls + 1);
  });
  it("keeps one unsubscribe entry per sender and asks about an unverified follow-up", async () => {
    const a = await fixture("newsletter@example.com");
    const unsubscribe = required(
      (await service.managed.state(owner.userId)).lists.find((l) => l.kind === "unsubscribe"),
    );
    await service.managed.link(owner, unsubscribe.id, a.msg.id);
    current = new Date(current.getTime() + 10000);
    const b = await fixture("newsletter@example.com");
    const list = await service.managed.link(owner, unsubscribe.id, b.msg.id);
    expect(list.messages.map((m) => m.messageId)).toEqual([b.msg.id]);
    const card = await service.managed.upsert(owner, b.thread.id, {
      ...b.input,
      category: "follow_up",
      expectedReplyAt: new Date(current.getTime() + 3600000).toISOString(),
    });
    current = new Date(current.getTime() + 7200000);
    await client.db.insert(mailMessages).values({
      threadId: b.thread.id,
      remoteMessageId: randomUUID(),
      from: b.thread.from,
      receivedAt: current,
      bodyText: "Here is the answer",
    });
    expect((await service.managed.state(owner.userId)).decisions).toContainEqual(
      expect.objectContaining({
        threadId: card.threadId,
        title: "Check the response",
        candidates: [],
      }),
    );
    expect((await service.managed.getDecision(owner.userId, b.thread.id))?.state).toBe("open");
  });
  it("saves setup atomically, preserves a permanent list and expires a temporary list despite new links", async () => {
    const initial = await service.managed.state(other.userId);
    const chosen = required(initial.lists.find((l) => l.kind === "needs_action"));
    await expect(
      service.managed.updateList(other, chosen.id, { retention: "30_days" }),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await expect(
      service.managed.updateProfile(other.userId, {
        setupComplete: true,
        enabledListIds: [randomUUID()],
      }),
    ).rejects.toMatchObject({ code: "invalid_request" });
    expect((await service.managed.state(other.userId)).profile.setupComplete).toBe(false);
    // Every starter list starts on; the owner switches them off one by one later.
    expect(initial.lists.filter((l) => l.kind !== "custom").every((l) => l.enabled)).toBe(true);
    await service.managed.updateProfile(other.userId, {
      setupComplete: true,
      interrupt: "daily",
      enabledListIds: [chosen.id],
    });
    const configured = await service.managed.state(other.userId);
    expect(configured.profile).toMatchObject({ interrupt: "daily", setupComplete: true });
    expect(configured.lists.filter((l) => l.enabled).map((l) => l.id)).toEqual([chosen.id]);
    const temporary = await service.managed.createList(
      owner,
      createManagedMailListSchema.parse({ title: "Files to review" }),
    );
    const permanent = await service.managed.createList(
      owner,
      createManagedMailListSchema.parse({ title: "Keep", retention: "permanent" }),
    );
    current = new Date(Date.parse(required(temporary.expiresAt ?? undefined)) - 1);
    const { msg } = await fixture();
    const touched = await service.managed.link(owner, temporary.id, msg.id);
    expect(touched.expiresAt).toBe(temporary.expiresAt);
    current = new Date(current.getTime() + 1);
    const kept = await service.managed.state(owner.userId);
    expect(kept.lists.some((l) => l.id === temporary.id)).toBe(false);
    expect(kept.lists.find((l) => l.id === permanent.id)?.expiresAt).toBe(null);
  });
  it("excludes message links, decisions and dismissal evidence when the owner disables the source", async () => {
    const { thread, input, msg } = await fixture();
    await service.managed.upsert(owner, thread.id, input);
    const list = await service.managed.createList(
      owner,
      createManagedMailListSchema.parse({ title: "Source filter" }),
    );
    await service.managed.link(owner, list.id, msg.id);
    await client.db
      .update(calendarAccounts)
      .set({ mailEnabled: false })
      .where(eq(calendarAccounts.id, accountId));
    try {
      const state = await service.managed.state(owner.userId);
      expect(state.decisions).toEqual([]);
      expect(state.lists.flatMap((l) => l.messages)).toEqual([]);
      expect(state.suggestions).toEqual([]);
      expect(await service.managed.getDecision(owner.userId, thread.id)).toBe(null);
      await expect(service.managed.link(owner, list.id, msg.id)).rejects.toMatchObject({
        code: "not_found",
      });
    } finally {
      await client.db
        .update(calendarAccounts)
        .set({ mailEnabled: true })
        .where(eq(calendarAccounts.id, accountId));
    }
  });
  it("records sharing and agent reads independently and only for the conversation owner", async () => {
    const { thread } = await fixture();
    const read = () =>
      client.db.query.mailThreads.findFirst({ where: eq(mailThreads.id, thread.id) });
    const share = (userId: string) =>
      client.db.transaction((tx) =>
        recordMailDiscussion(
          tx,
          userId,
          `Mail conversation: Review this [mail-thread:${thread.id}]`,
        ),
      );
    await service.listMessages(owner.userId, thread.id);
    await expect(share(other.userId)).rejects.toMatchObject({ code: "not_found" });
    await expect(read()).resolves.toMatchObject({ agentDiscussedAt: null, agentSeenAt: null });
    await share(owner.userId);
    await expect(service.getThread(owner.userId, thread.id)).resolves.toMatchObject({
      agentDiscussedAt: expect.any(String),
    });
    await expect(service.listMessages(other.userId, thread.id, false, true)).rejects.toMatchObject({
      code: "not_found",
    });
    expect((await read())?.agentSeenAt).toBeNull();
    await service.listMessages(owner.userId, thread.id, false, true);
    await expect(read()).resolves.toMatchObject({
      agentSeenAt: expect.any(Date),
      updatedAt: thread.updatedAt,
    });
  });
  it("publishes before setup is finished, but only pushes after it", async () => {
    // Its own person, so the history below stays as it was.
    const agent = { ...other, actorType: "agent" as const };
    const pushes = async () =>
      (
        await client.db
          .select()
          .from(nativePushEvents)
          .where(eq(nativePushEvents.userId, other.userId))
      ).filter(({ sourceType }) => sourceType === "mail_summary").length;
    const alerts = { userId: other.userId, notifySummary: true };
    await client.db
      .insert(mailWorkspaceSettings)
      .values(alerts)
      .onConflictDoUpdate({ target: mailWorkspaceSettings.userId, set: alerts });
    await service.managed.updateProfile(other.userId, { setupComplete: false });
    const first = await service.managed.publishStatus(agent, {
      message: "No replies due.",
      previousWrittenAt: null,
    });
    expect((await service.managed.statusHistory(other.userId)).statuses).toEqual([first]);
    expect(await pushes()).toBe(0);
    await service.managed.updateProfile(other.userId, { setupComplete: true });
    current = new Date(current.getTime() + 3600000);
    await service.managed.publishStatus(agent, {
      message: "One reply is due.",
      previousWrittenAt: first.writtenAt,
    });
    expect(await pushes()).toBe(1);
    await client.db.delete(managedMailStatuses).where(eq(managedMailStatuses.userId, other.userId));
  });
  it("serializes hourly publication, rejects stale writes and pages private history", async () => {
    const agent = { ...owner, actorType: "agent" as const };
    const write = (message: string, previousWrittenAt: string | null) =>
      service.managed.publishStatus(agent, { message, previousWrittenAt });
    await service.managed.updateProfile(owner.userId, { setupComplete: true });
    const attempts = await Promise.allSettled([
      write("One reply is due.", null),
      write("Two replies are due.", null),
    ]);
    expect(attempts.filter((a) => a.status === "fulfilled")).toHaveLength(1);
    const initial = (await service.managed.statusHistory(owner.userId)).statuses[0]!;
    await expect(write(initial.message, null)).resolves.toEqual(initial);
    await expect(write("Updated", initial.writtenAt)).rejects.toMatchObject({ code: "conflict" });
    let previous = initial;
    for (let i = 1; i <= 20; i++) {
      current = new Date(current.getTime() + 3600000);
      previous = await write("Update " + i, previous.writtenAt);
    }
    await expect(write("Late retry", initial.writtenAt)).rejects.toMatchObject({
      code: "conflict",
    });
    const newest = await service.managed.statusHistory(owner.userId);
    expect(newest.statuses).toHaveLength(20);
    expect(newest.statuses[0]).toEqual(previous);
    expect(await service.managed.statusHistory(owner.userId, newest.nextBefore!)).toEqual({
      statuses: [initial],
      nextBefore: null,
    });
    expect(await service.managed.statusHistory(other.userId)).toEqual({
      statuses: [],
      nextBefore: null,
    });
    await expect(
      service.managed.publishStatus(owner, { message: "Hello", previousWrittenAt: null }),
    ).rejects.toMatchObject({ code: "forbidden" });
  });
  it("deletes only custom lists, keeps their messages and lets the owner restore a paused starter list", async () => {
    const { msg, thread } = await fixture();
    const managed = service.managed;
    const builtIn = required(
      (await managed.state(owner.userId)).lists.find((list) => list.kind === "unsubscribe"),
    );
    await expect(
      managed.updateList(owner, builtIn.id, { retention: "30_days" }),
    ).rejects.toMatchObject({ code: "invalid_request" });
    const custom = await managed.createList(
      owner,
      createManagedMailListSchema.parse({ title: "Delete after review", retention: "permanent" }),
    );
    await managed.link(owner, custom.id, msg.id);
    await expect(managed.deleteList(other.userId, custom.id)).rejects.toMatchObject({
      code: "not_found",
    });
    await managed.deleteList(owner.userId, custom.id);
    await expect(managed.readList(owner.userId, custom.id)).rejects.toMatchObject({
      code: "not_found",
    });
    expect(
      (await managed.link(owner, builtIn.id, msg.id)).messages.map((m) => m.threadId),
    ).toContain(thread.id);
    await managed.deleteList(owner.userId, builtIn.id);
    await expect(managed.link(owner, builtIn.id, msg.id)).rejects.toMatchObject({
      code: "conflict",
    });
    const restored = await managed.updateList(owner, builtIn.id, { enabled: true });
    expect(restored.enabled).toBe(true);
    expect(restored.messages.map((m) => m.messageId)).toContain(msg.id);
  });
  it("resolves recipients from reply-to and excludes the owner's addresses from an outgoing conversation", async () => {
    for (const outgoing of [false, true]) {
      const { thread, msg, input } = await fixture(
        outgoing ? "owner@example.com" : "notify@example.com",
      );
      const address = { name: null, address: "person@example.com" };
      await client.db
        .update(mailMessages)
        .set({
          replyTo: outgoing ? [] : [address],
          to: outgoing
            ? [address, { name: null, address: "OWNER@example.com" }]
            : [{ name: null, address: "owner@example.com" }],
        })
        .where(eq(mailMessages.id, msg.id));
      const card = await service.managed.upsert(owner, thread.id, input);
      expect(card.recipients).toEqual([address.address]);
      await expect(
        service.managed.send(
          owner.userId,
          thread.id,
          { expectedVersion: card.version, candidateId: "absent", body: "hello" },
          send,
        ),
      ).rejects.toMatchObject({ code: "conflict" });
      const resolved = await service.managed.change(owner.userId, thread.id, {
        expectedVersion: card.version,
        action: "resolve",
      });
      expect(
        await service.managed.upsert(owner, thread.id, {
          ...input,
          expectedVersion: resolved.version,
        }),
      ).toEqual(resolved);
      await expect(
        service.managed.change(owner.userId, thread.id, {
          expectedVersion: resolved.version,
          action: "snooze",
        }),
      ).rejects.toMatchObject({ code: "conflict" });
    }
  });
  it("reopens a snoozed decision at its deadline and withholds an early follow-up", async () => {
    const savedNow = current;
    const first = await fixture();
    const next = await fixture();
    try {
      const card = await service.managed.upsert(owner, first.thread.id, first.input);
      const snoozed = await service.managed.change(owner.userId, first.thread.id, {
        action: "snooze",
        days: 1,
        expectedVersion: card.version,
      });
      const until = Date.parse(required(snoozed.snoozedUntil ?? undefined));
      await service.managed.upsert(owner, next.thread.id, {
        ...next.input,
        category: "follow_up",
        expectedReplyAt: new Date(until + 60000).toISOString(),
      });
      const visible = async () =>
        (await service.managed.state(owner.userId)).decisions.filter(
          (d) => d.threadId === first.thread.id || d.threadId === next.thread.id,
        );
      current = new Date(until - 1);
      expect(await visible()).toEqual([]);
      current = new Date(until);
      expect(await visible()).toEqual([
        expect.objectContaining({ threadId: first.thread.id, state: "open", snoozedUntil: null }),
      ]);
      current = new Date(until + 60000);
      expect((await visible()).map((d) => d.threadId).sort()).toEqual(
        [first.thread.id, next.thread.id].sort(),
      );
    } finally {
      current = savedNow;
      for (const id of [first.thread.id, next.thread.id])
        await client.db.delete(mailThreads).where(eq(mailThreads.id, id));
    }
  });
  it("requires both Mail grants and current source evidence before a decision can be acted on", async () => {
    const { thread, input } = await fixture();
    const { managed } = service;
    for (const scopes of [new Set(["mail:read"] as const), new Set(["mail:write"] as const)]) {
      await expect(
        managed.upsert({ ...owner, actorType: "agent", scopes }, thread.id, input),
      ).rejects.toMatchObject({ code: "forbidden" });
    }
    await expect(
      managed.upsert(owner, thread.id, { ...input, sourceMessageId: randomUUID() }),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      managed.change(other.userId, thread.id, { action: "resolve", expectedVersion: 1 }),
    ).rejects.toMatchObject({ code: "not_found" });
    const card = await managed.upsert(owner, thread.id, input);
    await expect(managed.upsert(owner, thread.id, input)).rejects.toMatchObject({
      code: "conflict",
    });
    await client.db
      .update(mailMessages)
      .set({ replyTo: [{ name: null, address: "new@example.com" }] })
      .where(eq(mailMessages.id, input.sourceMessageId));
    const submit = vi.fn();
    const reply = { expectedVersion: card.version, body: "Thanks" };
    await expect(managed.send(owner.userId, thread.id, reply, submit)).rejects.toMatchObject({
      code: "conflict",
    });
    await expect(managed.send(other.userId, thread.id, reply, submit)).rejects.toMatchObject({
      code: "not_found",
    });
    expect(submit).not.toHaveBeenCalled();
  });
  it("resets the expiry only when the owner changes retention and prevents adding to a paused list", async () => {
    const { msg } = await fixture();
    const agent = { ...owner, actorType: "agent" as const };
    const managed = service.managed;
    const creation = createManagedMailListSchema.parse({ title: "Orders" });
    await expect(async () =>
      managed.createList(agent, { ...creation, agentManaged: true }),
    ).rejects.toMatchObject({ code: "forbidden" });
    const list = await managed.createList(owner, creation);
    expect(
      (await managed.updateList(owner, list.id, { retention: "permanent" })).expiresAt,
    ).toBeNull();
    const temporary = await managed.updateList(owner, list.id, { retention: "30_days" });
    expect(temporary.expiresAt).toBe(new Date(current.getTime() + 30 * 86400000).toISOString());
    await managed.link(owner, list.id, msg.id);
    await managed.updateList(owner, list.id, { enabled: false });
    await expect(managed.link(owner, list.id, msg.id)).rejects.toMatchObject({ code: "conflict" });
    expect((await managed.link(owner, list.id, msg.id, true)).messages).toEqual([]);
  });
  it("preserves a personal draft when an agent revises its suggested replies", async () => {
    const { thread, input } = await fixture();
    const managed = service.managed;
    const card = await managed.upsert(owner, thread.id, input);
    const own = {
      id: "write_my_own",
      label: "My reply",
      segments: [{ kind: "freeform" as const, value: "I can call." }],
    };
    const edited = await managed.change(owner.userId, thread.id, {
      action: "edit",
      expectedVersion: card.version,
      candidates: [own, ...card.candidates],
    });
    const revision = {
      ...input,
      expectedVersion: edited.version,
      reviseCandidates: true,
      candidates: [
        {
          id: "call",
          label: "Call tomorrow",
          segments: [{ kind: "text" as const, value: "Tomorrow works." }],
        },
      ],
    };
    const saved = await managed.upsert(owner, thread.id, revision);
    expect(saved.candidates).toEqual([own, ...revision.candidates]);
    expect(
      await managed.upsert(owner, thread.id, { ...revision, expectedVersion: saved.version }),
    ).toEqual(saved);
  });
  it("recovers a confirmed draft after the caller loses the response without sending a second follow-up", async () => {
    const { thread, input } = await fixture();
    const managed = service.managed;
    const card = await managed.upsert(owner, thread.id, {
      ...input,
      category: "follow_up",
      expectedReplyAt: current.toISOString(),
    });
    const body = { expectedVersion: card.version, body: "Following up." };
    const submit = vi.fn(async (receipt: { draftId: string; confirmedUpdatedAt: string }) => {
      await service.sendDraft(owner.userId, receipt, { principal: owner, requestId: randomUUID() });
      throw new Error("Client disconnected after delivery");
    });
    await expect(managed.send(owner.userId, thread.id, body, submit)).rejects.toThrow(
      "Client disconnected",
    );
    expect(
      (await managed.state(owner.userId)).decisions.some((d) => d.threadId === thread.id),
    ).toBe(false);
    expect(await managed.send(owner.userId, thread.id, body, submit)).toMatchObject({
      state: "resolved",
      expectedReplyAt: null,
    });
    expect(submit).toHaveBeenCalledTimes(1);
  });
  it("offers recent inbox mail for the setup check, one card per sender, never the owner's own", async () => {
    const thread = (
      sender: string,
      daysAgo: number,
      extra: Partial<typeof mailThreads.$inferInsert> = {},
    ) => ({
      userId: owner.userId,
      accountId,
      provider: "google" as const,
      remoteThreadId: randomUUID(),
      subject: `From ${sender}`,
      bodyText: "Body",
      from: { name: null, address: sender },
      snippet: "Body",
      receivedAt: new Date(current.getTime() - daysAgo * 86_400_000),
      remoteMailboxIds: ["inbox"],
      ...extra,
    });
    // A second address the owner reads Mail at is theirs too, even on another account's thread.
    await client.db.insert(calendarAccounts).values({
      userId: owner.userId,
      provider: "google",
      label: "Work",
      email: "Owner.Work@example.com",
      mailEnabled: true,
    });
    await client.db
      .insert(mailThreads)
      .values([
        thread("owner.work@example.com", 1, { unread: true }),
        thread("person.one@example.test", 1, { unread: true }),
        thread("person.one@example.test", 2, { unread: true }),
        thread("noreply@shop.example.test", 1, { unread: true }),
        thread("owner@example.com", 1, { unread: true }),
        thread("old.friend@example.test", 20, { unread: true }),
        thread("archived@example.test", 1, { unread: true, remoteMailboxIds: ["archive"] }),
      ]);
    const candidates = await service.managed.calibration(owner.userId);
    const senders = candidates.map((c) => c.sender);
    expect(new Set(senders).size).toBe(senders.length);
    expect(senders).toEqual(
      expect.arrayContaining(["person.one@example.test", "noreply@shop.example.test"]),
    );
    expect(senders).not.toContain("owner@example.com");
    expect(senders).not.toContain("owner.work@example.com");
    expect(senders).not.toContain("old.friend@example.test");
    expect(senders).not.toContain("archived@example.test");
    expect(candidates.length).toBeLessThanOrEqual(10);
    expect(candidates.find((c) => c.sender === "person.one@example.test")?.wouldFlag).toBe(true);
    expect(candidates.find((c) => c.sender === "noreply@shop.example.test")?.wouldFlag).toBe(false);
    expect(await service.managed.calibration(other.userId)).toEqual([]);
  });
  it("keeps saved setup answers when a later save changes only another setting", async () => {
    // Parse exactly as the PATCH route does, so a schema default cannot slip in.
    const save = (body: unknown) =>
      service.managed.updateProfile(other.userId, updateManagedMailProfileSchema.parse(body));
    const answer = {
      threadId: randomUUID(),
      sender: "person@example.test",
      wouldFlag: true,
      agreed: false,
      answeredAt: current.toISOString(),
    };
    await save({ calibration: [answer] });
    expect((await save({ interrupt: "as_it_happens" })).calibration).toEqual([answer]);
    expect((await service.managed.state(other.userId)).profile).toMatchObject({
      interrupt: "as_it_happens",
      calibration: [answer],
    });
    expect((await save({ calibration: [] })).calibration).toEqual([]);
  });
  it("rewrites a profile saved before the interrupt setting with the migration", async () => {
    const [legacy] = await client.db
      .insert(users)
      .values({
        email: "legacy@example.com",
        passwordHash: "fixture",
        displayName: "legacy",
        planningTimezone: "UTC",
      })
      .returning();
    const userId = required(legacy).id;
    await client.db.execute(sql`insert into managed_mail_profiles (user_id, profile) values
      (${userId}, ${JSON.stringify({
        preset: "quiet",
        flag: "proactive",
        alerts: "proactive",
        followUp: "quiet",
        goal: "Inbox zero",
        instructions: "",
        setupComplete: true,
      })}::jsonb)`);
    const migration = await readFile(
      resolve("packages/database/migrations/0170_mail_interrupt_setting.sql"),
      "utf8",
    );
    await client.db.execute(sql.raw(migration));
    // Running it again leaves an already-converted profile alone.
    await client.db.execute(sql.raw(migration));
    const { rows } = await client.db.execute<{ profile: Record<string, unknown> }>(
      sql`select profile from managed_mail_profiles where user_id = ${userId}`,
    );
    expect(rows[0]?.profile).toEqual({
      interrupt: "as_it_happens",
      goal: "Inbox zero",
      instructions: "",
      setupComplete: true,
    });
    expect((await service.managed.state(userId)).profile.interrupt).toBe("as_it_happens");
  });

  describe("offers instead of a reply", () => {
    const by = () => ({ principal: owner, requestId: randomUUID() });
    const at = "2026-03-08T22:00:00.000Z";
    const reminder = { kind: "reminder" as const, title: "Fill out the form", at };
    const task = { kind: "task" as const, title: "Renew the passport", dueAt: null };
    let before: Date;
    beforeAll(() => {
      before = current;
      current = new Date("2026-03-07T23:00:00Z");
    });
    afterAll(() => {
      current = before;
    });
    async function plain(offer: typeof reminder | typeof task | null = null) {
      const { thread, msg, input } = await fixture();
      return {
        thread,
        msg,
        input: { ...input, category: "decision" as const, candidates: [], offer },
      };
    }
    const shown = async (threadId: string) =>
      (await service.managed.state(owner.userId)).decisions.find((d) => d.threadId === threadId);
    const suggested = (messageId: string, status: "pending" | "accepted" | "declined") =>
      client.db.insert(tasksAgentItems).values({
        userId: owner.userId,
        kind: "suggestion",
        status,
        mailMessageId: messageId,
        proposal: { title: "The same thing", dueAt: null, timezone: "UTC" },
        dedupeKey: `mail:${messageId}`,
        title: "The same thing",
        inputFingerprint: "a".repeat(64),
      });

    it("makes the reminder on a yes, once, and takes it back on Undo", async () => {
      const { thread, input } = await plain(reminder);
      const open = await service.managed.upsert(owner, thread.id, input);
      expect(open.offer).toEqual(reminder);
      const accept = { action: "accept" as const, expectedVersion: open.version };
      const done = await service.managed.change(owner.userId, thread.id, accept, by());
      expect(done).toMatchObject({ state: "resolved", accepted: { kind: "reminder" } });
      const saved = () =>
        client.db
          .select()
          .from(reminders)
          .where(eq(reminders.id, required(done.accepted).id));
      expect(required((await saved())[0])).toMatchObject({
        title: reminder.title,
        dueAt: new Date(at),
        deletedAt: null,
      });
      expect(required((await saved())[0]).notes).toContain("From Mail: fixture@example.com");
      // A second yes finds the decision settled and makes nothing more.
      await expect(
        service.managed.change(owner.userId, thread.id, accept, by()),
      ).rejects.toMatchObject({ code: "conflict" });

      const again = await service.managed.change(
        owner.userId,
        thread.id,
        { action: "reopen", expectedVersion: done.version },
        by(),
      );
      expect(again).toMatchObject({ state: "open", offer: reminder });
      expect(again.accepted).toBeUndefined();
      expect((await saved())[0]?.deletedAt).toBeInstanceOf(Date);
      expect(await shown(thread.id)).toBeDefined();
    });

    it("makes the task on a yes, and leaves it alone once the person changed it", async () => {
      const { thread, input } = await plain(task);
      const open = await service.managed.upsert(owner, thread.id, input);
      const done = await service.managed.change(
        owner.userId,
        thread.id,
        { action: "accept", expectedVersion: open.version },
        by(),
      );
      const mine = eq(reminders.id, required(done.accepted).id);
      expect(required((await client.db.select().from(reminders).where(mine))[0]).title).toBe(
        task.title,
      );
      await client.db
        .update(reminders)
        .set({ title: "My words", taskRevision: sql`${reminders.taskRevision} + 1` })
        .where(mine);
      await expect(
        service.managed.change(
          owner.userId,
          thread.id,
          { action: "reopen", expectedVersion: done.version },
          by(),
        ),
      ).rejects.toMatchObject({ code: "conflict" });
      expect((await client.db.select().from(reminders).where(mine))[0]?.deletedAt).toBeNull();
    });

    it("asks again after Undo of a no", async () => {
      const { thread, input } = await plain(task);
      const open = await service.managed.upsert(owner, thread.id, input);
      const no = await service.managed.change(
        owner.userId,
        thread.id,
        { action: "dismiss", expectedVersion: open.version },
        by(),
      );
      expect(await shown(thread.id)).toBeUndefined();
      await service.managed.change(
        owner.userId,
        thread.id,
        { action: "reopen", expectedVersion: no.version },
        by(),
      );
      expect(await shown(thread.id)).toMatchObject({ offer: task });
    });

    it("refuses an offer beside replies, in the past, or with nothing to make", async () => {
      const { thread, input } = await plain();
      const put = (change: object) =>
        service.managed.upsert(owner, thread.id, { ...input, ...change });
      const { input: reply } = await fixture();
      await expect(put({ offer: task, candidates: reply.candidates })).rejects.toMatchObject({
        code: "invalid_request",
      });
      await expect(
        put({ offer: { ...reminder, at: "2026-03-01T00:00:00.000Z" } }),
      ).rejects.toMatchObject({ code: "invalid_request" });
      const open = await put({});
      await expect(
        service.managed.change(
          owner.userId,
          thread.id,
          { action: "accept", expectedVersion: open.version },
          by(),
        ),
      ).rejects.toMatchObject({ code: "invalid_request" });
    });

    it("won’t set a reminder whose time passed while it waited", async () => {
      const { thread, input } = await plain(reminder);
      const open = await service.managed.upsert(owner, thread.id, input);
      current = new Date("2026-03-09T12:00:00Z");
      try {
        await expect(
          service.managed.change(
            owner.userId,
            thread.id,
            { action: "accept", expectedVersion: open.version },
            by(),
          ),
        ).rejects.toMatchObject({ code: "invalid_request" });
      } finally {
        current = new Date("2026-03-07T23:00:00Z");
      }
    });

    it("never asks twice about what Tasks asked from the same message", async () => {
      const waiting = await plain(task);
      await suggested(waiting.msg.id, "pending");
      await expect(
        service.managed.upsert(owner, waiting.thread.id, waiting.input),
      ).rejects.toMatchObject({ code: "conflict" });

      const taken = await plain();
      await suggested(taken.msg.id, "accepted");
      const open = await service.managed.upsert(owner, taken.thread.id, taken.input);
      expect(await shown(taken.thread.id)).toBeUndefined();
      // A reminder ahead of the deadline adds something to the task they already have.
      await service.managed.upsert(owner, taken.thread.id, {
        ...taken.input,
        expectedVersion: open.version,
        offer: reminder,
      });
      expect(await shown(taken.thread.id)).toMatchObject({ offer: reminder });
    });
  });
});
