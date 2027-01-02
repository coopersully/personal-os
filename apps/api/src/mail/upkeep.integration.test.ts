import { randomUUID } from "node:crypto";

import { resolve } from "node:path";
import { createApiClient } from "@personal-os/api-client";
import {
  attentionItems,
  calendarAccounts,
  createDatabaseClient,
  type DatabaseClient,
  mailboxes,
  mailDrafts,
  mailHandledActions,
  mailMessages,
  mailObligations,
  mailSnoozes,
  mailThreads,
  managedMailDecisions,
  managedMailLinks,
  managedMailLists,
  managedMailProfiles,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { upsertManagedMailDecisionSchema } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import type { ConnectedMailGateway } from "../connectors/service.js";
import { errorResponse } from "../errors.js";
import { registerMailRoutes } from "../routes/mail.js";
import type { AppEnv, Principal } from "../types.js";
import { assessMail } from "./assessment.js";
import { createManagedMailService } from "./managed-service.js";
import { MAIL_PLAYBOOK } from "./playbook.js";
import { createMailService } from "./service.js";
import { createMailStewardshipService } from "./stewardship-service.js";

function required<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("Expected the Mail fixture to exist.");
  return value;
}
describe.sequential("Mail follow-up and correction", () => {
  let container: StartedPostgreSqlContainer,
    client: DatabaseClient,
    owner: Principal,
    other: Principal,
    accountId: string,
    secondId: string,
    service: ReturnType<typeof createMailService>;
  const start = new Date("2026-03-07T23:00:00Z");
  let current = start;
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
    const [second] = await client.db
      .insert(calendarAccounts)
      .values({
        userId: owner.userId,
        provider: "google",
        label: "Other",
        email: "alias@example.com",
        mailEnabled: true,
      })
      .returning();
    secondId = required(second).id;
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
  async function fixture(sender = "fixture@example.com", account = accountId) {
    const from = { name: null, address: sender };
    const [thread] = await client.db
      .insert(mailThreads)
      .values({
        userId: owner.userId,
        accountId: account,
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
        messageId: "source@example.com",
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
  const context = () => ({ principal: owner, requestId: randomUUID() });
  const at = (minutes: number) => new Date(start.getTime() + minutes * 60_000);
  const addr = (address: string) => ({ address, name: null });
  async function receive(
    threadId: string,
    address: string,
    minute: number,
    bodyText = "Here is my update",
    messageId: string = randomUUID(),
    providerMailboxIds: string[] = [],
  ) {
    const [message] = await client.db
      .insert(mailMessages)
      .values({
        providerRevision: "fresh",
        threadId,
        remoteMessageId: randomUUID(),
        from: addr(address),
        receivedAt: at(minute),
        bodyText,
        messageId,
        providerMailboxIds,
      })
      .returning();
    return required(message);
  }
  async function waiting(threadId: string) {
    const state = await service.managed.state(owner.userId);
    return state.lists
      .find((list) => list.kind === "waiting")
      ?.messages.some((item) => item.threadId === threadId);
  }
  async function inbox(threadId: string) {
    return (
      await service.listThreads(owner.userId, { mailboxRole: "inbox", limit: 100, rules: "sorted" })
    ).some((item) => item.id === threadId);
  }
  // Exercise the same private, body-free search request as Expo's sorted unified Inbox.
  async function visibleWait(threadId: string, accountIds = [accountId, secondId]) {
    const app = new Hono<AppEnv>();
    app.use("*", async (c, next) => {
      c.set("principal", owner);
      await next();
    });
    registerMailRoutes({ app, mail: service, mutationContext: context });
    const api = createApiClient({
      baseUrl: "https://example.test",
      fetch: async (input, init) => {
        const request = new Request(input, init);
        expect(request.method).toBe("POST");
        expect(request.url).toBe("https://example.test/v1/mail/thread-summaries");
        return app.request(request);
      },
    });
    const page = await api.listMailThreadSummaries({
      accountIds,
      query: "reply:waiting",
      mailboxRole: "inbox",
      rules: "sorted",
      limit: 50,
    });
    const found = page.some((row) => row.id === threadId);
    if (found) {
      // Whatever waits on someone is in All too, wherever the conversation itself is kept.
      const all = await service.listThreads(owner.userId, {
        accountIds,
        mailboxRole: "inbox",
        limit: 200,
        rules: "all",
      });
      expect(all.map((row) => row.id)).toContain(threadId);
    }
    return found;
  }
  afterEach(() => {
    current = start;
    expect(gateway.send).not.toHaveBeenCalled();
    expect(gateway.update).not.toHaveBeenCalled();
  });
  function managedRoute(principal: Principal) {
    const app = new Hono<AppEnv>();
    app.onError(errorResponse);
    app.use("*", async (c, next) => {
      c.set("principal", principal);
      await next();
    });
    registerMailRoutes({
      app,
      mail: service,
      mutationContext: () => ({ principal, requestId: randomUUID() }),
    });
    return app;
  }
  const reader = (person: Principal): Principal => ({
    ...person,
    actorType: "agent",
    scopes: new Set(["mail:read"]),
  });
  async function stored() {
    return {
      profiles: await client.db
        .select()
        .from(managedMailProfiles)
        .orderBy(managedMailProfiles.userId),
      lists: await client.db.select().from(managedMailLists).orderBy(managedMailLists.id),
      links: await client.db
        .select()
        .from(managedMailLinks)
        .orderBy(managedMailLinks.listId, managedMailLinks.messageId),
      decisions: await client.db
        .select()
        .from(managedMailDecisions)
        .orderBy(managedMailDecisions.threadId),
    };
  }
  it("serves starter lists to a mail:read agent without initializing storage", async () => {
    const app = managedRoute(reader(other));
    const before = await stored();
    const response = await app.request("/v1/mail/managed/state");
    expect(response.status).toBe(200);
    const { lists } = await response.json();
    expect(lists).toHaveLength(3);
    expect((await (await app.request("/v1/mail/managed/state")).json()).lists).toEqual(lists);
    expect(await stored()).toEqual(before);
    await service.managed.updateProfile(other.userId, { enabledListIds: [lists[0].id] });
    expect(
      (await service.managed.state(other.userId)).lists
        .filter((row) => row.enabled)
        .map((row) => row.id),
    ).toEqual([lists[0].id]);
  });
  it("holds an unmarked automatic response for review without a GET write and accepts only explicit owner correction", async () => {
    const { thread, input } = await fixture();
    const card = await service.managed.upsert(owner, thread.id, {
      ...input,
      expectedReplyAt: at(5).toISOString(),
    });
    const sent = await service.managed.send(
      owner.userId,
      thread.id,
      { expectedVersion: card.version, body: "Checking." },
      async ({ draftId }) => {
        await client.db
          .update(mailDrafts)
          .set({ sendStatus: "sent", sentAt: at(1) })
          .where(eq(mailDrafts.id, draftId));
      },
    );
    current = at(6);
    const followUp = required(await service.managed.getDecision(owner.userId, thread.id));
    if (!followUp) throw new Error("Missing follow-up decision");
    expect(followUp.title).toBe("Follow up");
    await receive(
      thread.id,
      thread.from.address,
      4,
      "I’m away until Monday and will respond when I return",
    );
    const before = await stored();
    const app = managedRoute(reader(owner));
    const response = await app.request("/v1/mail/managed/state");
    expect(response.status).toBe(200);
    expect(await stored()).toEqual(before);
    const { decisions } = await response.json();
    expect(decisions).toContainEqual(
      expect.objectContaining({ threadId: thread.id, title: "Check the response", candidates: [] }),
    );
    const path = `/v1/mail/managed/decisions/${thread.id}`;
    expect((await app.request(path)).status).toBe(200);
    expect(await stored()).toEqual(before);
    expect(await waiting(thread.id)).toBe(true);
    expect(await visibleWait(thread.id)).toBe(true);
    const resolve = (principal: Principal, expectedVersion: number) =>
      managedRoute(principal).request(path, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ expectedVersion, action: "resolve" }),
      });
    expect((await resolve(reader(owner), sent.version)).status).toBe(403);
    // An agent the owner directs gets as far as the owner does, and no further.
    expect((await resolve({ ...owner, actorType: "agent" }, sent.version)).status).toBe(409);
    expect((await resolve(other, sent.version)).status).toBe(404);
    expect((await resolve(owner, card.version)).status).toBe(409);
    expect((await resolve(owner, followUp.version)).status).toBe(409);
    expect(await stored()).toEqual(before);
    expect(decisions[0].version).not.toBe(followUp.version);
    await expect(
      service.managed.send(
        owner.userId,
        thread.id,
        { expectedVersion: decisions[0].version, body: "Do not send." },
        send,
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    expect(send).not.toHaveBeenCalled();
    const earlier = await receive(thread.id, thread.from.address, 3, "Another message");
    expect((await resolve(owner, decisions[0].version)).status).toBe(409);
    expect(await stored()).toEqual(before);
    const refreshed = (await (await app.request(path)).json()).decision;
    expect(refreshed.version).not.toBe(decisions[0].version);
    await client.db
      .update(mailMessages)
      .set({ providerRevision: "corrected" })
      .where(eq(mailMessages.id, earlier.id));
    expect((await resolve(owner, refreshed.version)).status).toBe(409);
    expect(await stored()).toEqual(before);
    const latest = (await (await app.request(path)).json()).decision;
    expect((await resolve(owner, latest.version)).status).toBe(200);
    expect(await waiting(thread.id)).toBe(false);
    expect(await visibleWait(thread.id)).toBe(false);
    expect(
      (await service.managed.getDecision(owner.userId, thread.id))?.expectedReplyAt,
    ).toBeNull();
  });
  it("keeps a confirmed wait through noise, duplicate sync, other inbox and aliases, then finds a buried participant reply", async () => {
    const { thread, msg, input } = await fixture();
    const { thread: otherThread } = await fixture(thread.from.address, secondId);
    const participant = "reply@example.com";
    await client.db
      .update(mailMessages)
      .set({ replyTo: [addr(participant)] })
      .where(eq(mailMessages.id, msg.id));
    const card = await service.managed.upsert(owner, thread.id, {
      ...input,
      expectedReplyAt: at(60).toISOString(),
    });
    await service.managed.send(
      owner.userId,
      thread.id,
      { expectedVersion: card.version, body: "Please send an update." },
      async ({ draftId }) => {
        await client.db
          .update(mailDrafts)
          .set({ sendStatus: "sent", sentAt: at(2) })
          .where(eq(mailDrafts.id, draftId));
      },
    );
    await receive(thread.id, participant, 2);
    await receive(thread.id, participant, 1);
    await receive(thread.id, participant, 3, "Synced again", required(msg.messageId ?? undefined));
    await receive(thread.id, participant, 4, "Automatic reply: on leave");
    await receive(thread.id, participant, 5, "Delivery Status Notification (Failure)");
    await receive(thread.id, participant, 6, "Sent copy", randomUUID(), ["SENT"]);
    await receive(thread.id, "alias@example.com", 7);
    await receive(otherThread.id, participant, 8);
    await receive(thread.id, "bystander@example.com", 10);
    current = at(12);
    expect(await waiting(thread.id)).toBe(true);
    expect(await inbox(thread.id)).toBe(false);
    expect(await visibleWait(thread.id)).toBe(true);
    expect(await visibleWait(thread.id, [secondId])).toBe(false);
    const glance = async (ids = [accountId, secondId]) =>
      (await service.glance(owner.userId, { accountIds: ids })).waitingOn.find(
        (row) => row.threadId === thread.id,
      );
    expect(await glance()).toMatchObject({
      accountId,
      person: { address: participant },
      since: at(2).toISOString(),
    });
    expect(await glance([secondId])).toBeUndefined();
    await service.screenSender(context(), { address: thread.from.address, decision: "blocked" });
    expect(await visibleWait(thread.id)).toBe(false);
    await service.screenSender(context(), { address: thread.from.address, decision: null });
    await service.snoozeThread(owner.userId, thread.id, at(30));
    expect(await visibleWait(thread.id)).toBe(false);
    expect(await glance()).toBeUndefined();
    await service.unsnoozeThread(owner.userId, thread.id);
    expect(await visibleWait(thread.id, [accountId])).toBe(true);
    expect(await glance([accountId])).toMatchObject({
      person: { address: participant },
      since: at(2).toISOString(),
    });
    await client.db
      .update(mailThreads)
      .set({ remoteMailboxIds: ["SENT"] })
      .where(eq(mailThreads.id, thread.id));
    expect(await visibleWait(thread.id)).toBe(true);
    await client.db
      .update(mailThreads)
      .set({ remoteMailboxIds: ["inbox"] })
      .where(eq(mailThreads.id, thread.id));
    const reply = await receive(thread.id, "REPLY@example.com", 9, "Thanks!", "human");
    await receive(thread.id, participant, 9, "Thanks!", "human");
    expect(await waiting(thread.id)).toBe(true);
    current = at(61);
    const version = required((await service.managed.getDecision(owner.userId, thread.id))?.version);
    const evidence = {
      userId: owner.userId,
      accountId,
      threadId: thread.id,
      messageId: reply.id,
      providerRevision: "fresh",
    };
    const reconcile = (proof: typeof evidence, principal = owner) =>
      createManagedMailService(
        client.db,
        () => current,
        () => proof,
      ).reconcileReply(principal, thread.id, version);
    await expect(reconcile(evidence, reader(owner))).rejects.toMatchObject({ code: "forbidden" });
    for (const invalid of [
      { accountId: secondId },
      { userId: other.userId },
      { threadId: otherThread.id },
      { providerRevision: "stale" },
      { messageId: msg.id },
    ]) {
      expect(await reconcile({ ...evidence, ...invalid })).toBe(false);
    }
    expect(await waiting(thread.id)).toBe(true);
    expect(await reconcile(evidence)).toBe(true);
    expect(await reconcile(evidence)).toBe(false);
    expect(await inbox(thread.id)).toBe(true);
    expect(await visibleWait(thread.id)).toBe(false);
    expect(await glance()).toBeUndefined();
    expect(await waiting(thread.id)).toBe(false);
    expect(
      (await service.managed.getDecision(owner.userId, thread.id))?.expectedReplyAt,
    ).toBeNull();
    expect(await waiting(thread.id)).toBe(false);
  });
  it("withholds ambiguous wait attribution and keeps ordinary single-recipient waits", async () => {
    const { thread, msg } = await fixture("owner@example.com");
    const row = async () =>
      (await service.glance(owner.userId)).waitingOn.find((item) => item.threadId === thread.id);
    try {
      await client.db
        .update(mailMessages)
        .set({ to: [addr("one@example.com"), addr("two@example.com")] })
        .where(eq(mailMessages.id, msg.id));
      expect(await row()).toMatchObject({ person: { name: null, address: "" } });
      await client.db
        .update(mailMessages)
        .set({ to: [addr("one@example.com")] })
        .where(eq(mailMessages.id, msg.id));
      expect(await row()).toMatchObject({
        person: { address: "one@example.com" },
        since: start.toISOString(),
      });
    } finally {
      await client.db.delete(mailThreads).where(eq(mailThreads.id, thread.id));
    }
  });
  it("holds a late follow-up for Reply later and never redirects it to the latest bystander", async () => {
    const { thread, input } = await fixture();
    const card = await service.managed.upsert(owner, thread.id, {
      ...input,
      expectedReplyAt: at(5).toISOString(),
    });
    await service.managed.send(
      owner.userId,
      thread.id,
      { expectedVersion: card.version, body: "Checking." },
      async ({ draftId }) => {
        await client.db
          .update(mailDrafts)
          .set({ sendStatus: "sent", sentAt: at(1) })
          .where(eq(mailDrafts.id, draftId));
      },
    );
    await service.snoozeThread(owner.userId, thread.id, at(10));
    current = at(6);
    await receive(thread.id, "someone@example.com", 3);
    const decision = async () =>
      (await service.managed.state(owner.userId)).decisions.find(
        (item) => item.threadId === thread.id,
      );
    expect(await decision()).toBeUndefined();
    await service.unsnoozeThread(owner.userId, thread.id);
    const late = required(await decision());
    expect(late).toMatchObject({
      category: "follow_up",
      recipients: [thread.from.address],
      sourceMessageId: card.sourceMessageId,
    });
    await expect(
      service.managed.send(
        owner.userId,
        thread.id,
        { expectedVersion: late.version, body: "Checking again." },
        send,
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    expect(await decision()).toEqual(late);
    await receive(thread.id, thread.from.address, 2);
    const check = required(await decision());
    expect(check).toMatchObject({ title: "Check the response", candidates: [] });
    await service.managed.change(owner.userId, thread.id, {
      action: "resolve",
      expectedVersion: check.version,
    });
    expect(await decision()).toBeUndefined();
  });
  it("projects one overdue reminder after a send crash and restores Waiting on authorized replay", async () => {
    const { thread, input } = await fixture();
    const managed = service.managed;
    const card = await managed.upsert(owner, thread.id, {
      ...input,
      expectedReplyAt: at(5).toISOString(),
    });
    const request = { expectedVersion: card.version, body: "Please check." };
    const dispatch = vi.fn(async ({ draftId }: { draftId: string }) => {
      await client.db
        .update(mailDrafts)
        .set({ sendStatus: "sent", sentAt: at(1) })
        .where(eq(mailDrafts.id, draftId));
      throw new Error("Interrupted after send");
    });
    await expect(managed.send(owner.userId, thread.id, request, dispatch)).rejects.toThrow(
      "Interrupted after send",
    );
    const before = await stored();
    const app = managedRoute(reader(owner));
    const state = async () =>
      (await (await app.request("/v1/mail/managed/state")).json()).decisions.filter(
        (d: { threadId: string }) => d.threadId === thread.id,
      );
    current = at(3);
    expect(await state()).toEqual([]);
    current = at(6);
    const due = await state();
    expect(due).toEqual([
      expect.objectContaining({ state: "open", category: "follow_up", title: "Follow up" }),
    ]);
    expect(await state()).toEqual(due);
    expect(await managed.getDecision(owner.userId, thread.id)).toEqual(due[0]);
    expect(await stored()).toEqual(before);
    expect(await waiting(thread.id)).toBe(false);
    for (let i = 0; i < 2; i++) {
      await managed.send(owner.userId, thread.id, request, dispatch);
      expect(await waiting(thread.id)).toBe(true);
      expect(await visibleWait(thread.id)).toBe(true);
      expect(await state()).toEqual(due);
    }
    expect(dispatch).toHaveBeenCalledTimes(1);
    await managed.change(owner.userId, thread.id, {
      action: "resolve",
      expectedVersion: due[0].version,
    });
    expect(await state()).toEqual([]);
    expect(await waiting(thread.id)).toBe(false);
  });
  it("does not start a wait without confirmed dispatch", async () => {
    const { thread, input } = await fixture();
    const card = await service.managed.upsert(owner, thread.id, {
      ...input,
      expectedReplyAt: at(5).toISOString(),
    });
    await expect(
      service.managed.send(
        owner.userId,
        thread.id,
        { expectedVersion: card.version, body: "Checking." },
        async () => {},
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    expect(await waiting(thread.id)).toBe(false);
  });
  it("keeps manual Waiting membership, respects list opt-out and ignores an owner alias as the expected sender", async () => {
    const { thread, msg, input } = await fixture("alias@example.com");
    const list = required(
      (await service.managed.state(owner.userId)).lists.find((item) => item.kind === "waiting"),
    );
    await service.managed.upsert(owner, thread.id, {
      ...input,
      category: "follow_up",
      expectedReplyAt: at(20).toISOString(),
    });
    await receive(thread.id, "alias@example.com", 1);
    expect(await waiting(thread.id)).toBe(true);
    await service.managed.updateList(owner, list.id, { agentManaged: false });
    const second = await fixture();
    await service.managed.link(owner, list.id, second.msg.id);
    await receive(second.thread.id, second.thread.from.address, 3);
    expect(await waiting(second.thread.id)).toBe(true);
    expect(await visibleWait(second.thread.id)).toBe(true);
    await service.managed.updateList(owner, list.id, { enabled: false });
    expect(await inbox(second.thread.id)).toBe(true);
    expect(await visibleWait(second.thread.id)).toBe(false);
    expect(await inbox(thread.id)).toBe(true);
    expect(
      (await service.managed.state(owner.userId)).lists
        .find((item) => item.id === list.id)
        ?.messages.map((item) => item.messageId),
    ).toContain(msg.id);
    await service.managed.updateList(owner, list.id, { enabled: true, agentManaged: true });
  });
  it("requires confirmation for a filed sent-source obligation and retains one attention item", async () => {
    const { thread, msg } = await fixture();
    const steward = createMailStewardshipService({ db: client.db, now: () => current });
    await client.db
      .update(mailThreads)
      .set({ remoteMailboxIds: [] })
      .where(eq(mailThreads.id, thread.id));
    await client.db
      .update(mailMessages)
      .set({ from: addr("owner@example.com"), to: [thread.from], providerMailboxIds: ["SENT"] })
      .where(eq(mailMessages.id, msg.id));
    const obligation = await steward.createObligation(
      owner.userId,
      thread.id,
      {
        dueAt: null,
        goalIds: [],
        kind: "follow_up",
        nextReviewAt: null,
        owner: { kind: "other", relationshipRef: null },
        rationale: "Waiting for one answer",
        sourceMessageId: msg.id,
        sourceThreadRevision: thread.updatedAt.toISOString(),
      },
      context(),
    );
    const item = {
      kind: "important" as const,
      importance: "high" as const,
      expiresAt: null,
      occursAt: null,
      title: "Review",
      summary: "Follow up",
    };
    const first = await service.upsertAttentionItem(thread.id, item, context());
    expect((await service.upsertAttentionItem(thread.id, item, context())).id).toBe(first.id);
    const snapshot = () =>
      steward.snapshot(owner.userId, { type: "target", entityType: "mail_thread", id: thread.id });
    await receive(thread.id, "other@example.com", 1);
    await receive(thread.id, thread.from.address, 2, "Out of office");
    expect(assessMail(await snapshot(), MAIL_PLAYBOOK).obligationTransitions).toEqual([]);
    await receive(
      thread.id,
      thread.from.address,
      3,
      "I’m away until Monday and will respond when I return",
    );
    const before = await snapshot();
    expect(before.threads[0]?.attentionLinked).toBe(true);
    const assessment = assessMail(before, MAIL_PLAYBOOK);
    expect(assessment.obligationTransitions).toEqual([]);
    await steward.reconcileAssessment(owner.userId, before, assessment);
    await steward.updateObligation(
      owner.userId,
      obligation.id,
      { expectedVersion: obligation.version, state: "resolved" },
      context(),
    );
    expect(assessMail(await snapshot(), MAIL_PLAYBOOK).obligationTransitions).toEqual([]);
    expect(
      await client.db.select().from(mailObligations).where(eq(mailObligations.id, obligation.id)),
    ).toMatchObject([{ state: "resolved", version: 2 }]);
    expect(
      await client.db
        .select()
        .from(attentionItems)
        .where(eq(attentionItems.relatedEntityId, thread.id)),
    ).toHaveLength(1);
  });
  it("keeps a corrected filing in Inbox across upkeep and preserves prior screening", async () => {
    const { thread, input } = await fixture("receipts@example.com");
    await service.screenSenders(context(), {
      items: [{ address: thread.from.address, decision: "allowed" }],
    });
    const card = await service.managed.upsert(owner, thread.id, {
      ...input,
      category: "receipt",
      consequential: false,
    });
    expect(await inbox(thread.id)).toBe(false);
    await service.undoRecapItem(owner.userId, { kind: "filed", id: thread.id }, context());
    await service.managed.upsert(owner, thread.id, {
      ...input,
      category: "receipt",
      consequential: false,
      expectedVersion: card.version,
    });
    expect(await inbox(thread.id)).toBe(true);
    await service.screenSenders(context(), {
      items: [{ address: thread.from.address, decision: "blocked" }],
    });
    expect(await inbox(thread.id)).toBe(false);
    await service.keepInInbox(owner.userId, thread.id, { kept: true });
    expect(await inbox(thread.id)).toBe(false);
  });
  it("names the senders waiting after the first, so several can be answered in a row", async () => {
    const before = await service.senderScreening(owner.userId);
    for (const address of ["one@new.example", "two@new.example", "three@new.example"]) {
      const { thread } = await fixture(address);
      await client.db
        .update(mailThreads)
        .set({ receivedAt: current })
        .where(eq(mailThreads.id, thread.id));
    }
    const { next, after, upcoming, pending } = await service.senderScreening(owner.userId);
    expect(pending).toBe(before.pending + 3);
    expect(upcoming).toHaveLength(pending);
    expect(upcoming?.slice(0, 2)).toEqual([next, after]);
    await service.screenSender(context(), { address: "two@new.example", decision: "allowed" });
    const rest = await service.senderScreening(owner.userId);
    expect(rest.pending).toBe(pending - 1);
    expect(rest.upcoming?.map(({ address }) => address)).not.toContain("two@new.example");
  });
  it("shows filed, listed and waiting mail under All, screened-out senders included", async () => {
    const all = async (threadId: string) =>
      (
        await service.listThreads(owner.userId, { mailboxRole: "inbox", rules: "all" } as never)
      ).some((item) => item.id === threadId);
    const change = (threadId: string, set: Partial<typeof mailThreads.$inferInsert>) =>
      client.db.update(mailThreads).set(set).where(eq(mailThreads.id, threadId));

    const filed = (await fixture("noreply@store.example")).thread;
    await change(filed.id, { subject: "Someone posted", receivedAt: current });
    expect(await inbox(filed.id)).toBe(false);
    expect(await all(filed.id)).toBe(true);
    // Mail that asks the person to act is not filed in the first place.
    for (const subject of [
      "Your account has been locked",
      "Your subscription will renew soon",
      "Your order was canceled",
    ]) {
      await change(filed.id, { subject });
      expect(await inbox(filed.id), subject).toBe(true);
    }

    const { thread: receipt, input } = await fixture("receipts@store.example");
    await service.managed.upsert(owner, receipt.id, {
      ...input,
      category: "receipt",
      consequential: false,
    });
    expect(await inbox(receipt.id)).toBe(false);
    expect(await all(receipt.id)).toBe(true);
    await service.screenSenders(context(), {
      items: [{ address: receipt.from.address, decision: "blocked" }],
    });
    expect(await all(receipt.id)).toBe(true);
    expect(await inbox(receipt.id)).toBe(false);

    // Starred mail stays after it is archived; unstarred mail leaves, and Trash always does.
    const kept = (await fixture("friend@example.com")).thread;
    await change(kept.id, { remoteMailboxIds: [], starred: false });
    expect(await all(kept.id)).toBe(false);
    await change(kept.id, { starred: true });
    expect(await all(kept.id)).toBe(true);
    await change(kept.id, { remoteMailboxIds: ["TRASH"] });
    expect(await all(kept.id)).toBe(false);
  });
  it("asks for replies only to people, and files expired codes but never account notices", async () => {
    const needed = async (threadId: string) =>
      (
        await service.listThreads(owner.userId, {
          mailboxRole: "inbox",
          query: "reply:needed",
        } as never)
      ).some((item) => item.id === threadId);
    const day = 86_400_000;
    const change = (threadId: string, set: Partial<typeof mailThreads.$inferInsert>) =>
      client.db.update(mailThreads).set(set).where(eq(mailThreads.id, threadId));

    const person = (await fixture("person@example.com")).thread.id;
    await change(person, { unread: true, starred: false, receivedAt: current });
    expect(await needed(person)).toBe(true);
    await change(person, { receivedAt: new Date(current.getTime() - 31 * day) });
    expect(await needed(person)).toBe(false);
    await change(person, { starred: true });
    expect(await needed(person)).toBe(true);

    const machine = (await fixture("friends-noreply@example.com")).thread.id;
    await change(machine, { unread: true, subject: "Security alert", receivedAt: current });
    expect(await inbox(machine)).toBe(true);
    expect(await needed(machine)).toBe(false);
    await change(machine, { subject: "Someone posted" });
    expect(await inbox(machine)).toBe(false);
    await service.keepInInbox(owner.userId, machine, { kept: true });
    expect(await inbox(machine)).toBe(true);
    expect(await needed(machine)).toBe(false);

    const code = (await fixture("no_reply@example.com")).thread.id;
    await change(code, { subject: "Your verification code is 000000", receivedAt: current });
    expect(await inbox(code)).toBe(true);
    await change(code, { receivedAt: new Date(current.getTime() - 60 * 60_000) });
    expect(await inbox(code)).toBe(false);
  });
  it("counts recent and starred mail from people, but never one mass email", async () => {
    const needed = async () => (await service.glance(owner.userId)).counts.needReply;
    const before = await needed();
    const { thread } = await fixture("writer@example.com");
    const change = (set: Partial<typeof mailThreads.$inferInsert>) =>
      client.db.update(mailThreads).set(set).where(eq(mailThreads.id, thread.id));
    const old = new Date(current.getTime() - 31 * 86_400_000);
    try {
      await change({ unread: true });
      expect(await needed()).toBe(before + 1);
      await change({ bodyText: "News for you. Click here to unsubscribe." });
      expect(await needed()).toBe(before);
      // An answered conversation is no mass email, whatever its text says.
      await change({ messageCount: 2 });
      expect(await needed()).toBe(before + 1);
      await change({ messageCount: 1, bodyText: "Hello", receivedAt: old });
      expect(await needed()).toBe(before);
      await change({ starred: true });
      expect(await needed()).toBe(before + 1);
    } finally {
      await client.db.delete(mailThreads).where(eq(mailThreads.id, thread.id));
    }
  });
  it("finds a wait by its newest message, even when the conversation carries an older date", async () => {
    const { thread, msg } = await fixture("owner@example.com");
    const waits = async () =>
      (await service.glance(owner.userId)).waitingOn.some((item) => item.threadId === thread.id);
    const daysAgo = (days: number) => new Date(current.getTime() - days * 86_400_000);
    const written = (receivedAt: Date) =>
      client.db.update(mailMessages).set({ receivedAt }).where(eq(mailMessages.id, msg.id));
    try {
      await client.db
        .update(mailThreads)
        .set({ receivedAt: daysAgo(40) })
        .where(eq(mailThreads.id, thread.id));
      await written(daysAgo(13));
      expect(await waits()).toBe(true);
      await written(daysAgo(15));
      expect(await waits()).toBe(false);
    } finally {
      await client.db.delete(mailThreads).where(eq(mailThreads.id, thread.id));
    }
  });
  it("reads without compiling queries, which cost short reads more than it saved", async () => {
    const { rows } = await client.db.execute<{ jit: string }>(sql`show jit`);
    expect(rows).toEqual([{ jit: "off" }]);
  });
  it("guards recap Undo when a newer manual snooze commits during the delete", async () => {
    const { thread } = await fixture();
    await service.snoozeThread(owner.userId, thread.id, at(1), {
      actorId: "fixture",
      actorType: "agent",
    });
    const [row] = await client.db
      .select()
      .from(mailHandledActions)
      .where(eq(mailHandledActions.threadId, thread.id));
    const input = { kind: "snoozed" as const, id: required(row).id };
    await expect(
      service.undoRecapItem(other.userId, input, { principal: other, requestId: "foreign" }),
    ).rejects.toMatchObject({ code: "not_found" });
    let undo: Promise<unknown> | undefined;
    await client.db.transaction(async (tx) => {
      await tx
        .update(mailSnoozes)
        .set({ until: at(2) })
        .where(eq(mailSnoozes.threadId, thread.id));
      undo = service.undoRecapItem(owner.userId, input, context()).catch((error: unknown) => error);
      await vi.waitFor(
        async () => {
          const result = await tx.execute(
            sql`select 1 from pg_locks where not granted and pg_backend_pid()=any(pg_blocking_pids(pid))`,
          );
          expect(result.rows.length).toBeGreaterThan(0);
        },
        { timeout: 5000 },
      );
    });
    expect(await undo).toMatchObject({ code: "conflict" });
    expect(
      await client.db.select().from(mailSnoozes).where(eq(mailSnoozes.threadId, thread.id)),
    ).toMatchObject([{ until: at(2) }]);
    await service.snoozeThread(owner.userId, thread.id, at(1));
    await service.undoRecapItem(owner.userId, input, context());
    expect(
      await client.db.select().from(mailSnoozes).where(eq(mailSnoozes.threadId, thread.id)),
    ).toMatchObject([{ until: at(1) }]);
  });
});
