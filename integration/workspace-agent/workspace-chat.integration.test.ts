import {
  financeAccounts,
  financeConversationMessages,
  financeTransactions,
  workspaceChatMessages,
} from "@personal-os/database";
import { and, eq } from "drizzle-orm";
import { drainFinanceChannelOutbox } from "../../apps/api/src/finance/channel-outbox.js";
import { workspaceChat } from "../../apps/api/src/workspace-chat.js";
import { createMcpWorkspaceFixture, type WorkspaceFixture } from "./fixture.js";

describe("Shared workspace channel", () => {
  let f: WorkspaceFixture;
  beforeAll(async () => {
    f = await createMcpWorkspaceFixture();
  }, 120_000);
  afterAll(async () => {
    await f?.close();
  });

  it("stores agent posts once, with record links, and never queues them for an answer", async () => {
    const accountId = crypto.randomUUID();
    await f.db.insert(financeAccounts).values({
      id: accountId,
      userId: f.owner.id,
      provider: "manual",
      institution: "Manual",
      name: "Cash",
    });
    const transactionId = crypto.randomUUID();
    const anotherId = crypto.randomUUID();
    await f.db.insert(financeTransactions).values(
      [transactionId, anotherId].map((id) => ({
        id,
        userId: f.owner.id,
        accountId,
        amount: 1200,
        merchant: "Lunch",
        direction: "expense" as const,
        transactionDate: "2026-10-18",
      })),
    );
    const post = {
      text: "I sorted 4 transactions. One needs you.",
      idempotencyKey: "run-1-summary",
      recordRefs: [{ kind: "transaction", id: transactionId }],
    };
    const first = await f.db.transaction((tx) =>
      workspaceChat(tx, f.owner.id, "finances").post(post),
    );
    const retry = await f.db.transaction((tx) =>
      workspaceChat(tx, f.owner.id, "finances").post(post),
    );
    expect(first.created).toBe(true);
    expect(retry).toEqual({ id: first.id, created: false });
    await expect(
      f.db.transaction((tx) =>
        workspaceChat(tx, f.owner.id, "finances").post({ ...post, text: "Something else" }),
      ),
    ).rejects.toMatchObject({ code: "conflict" });

    for (const recordRefs of [[], [{ kind: "transaction", id: anotherId }]]) {
      await expect(
        f.db.transaction((tx) =>
          workspaceChat(tx, f.owner.id, "finances").post({ ...post, recordRefs }),
        ),
      ).rejects.toMatchObject({ code: "conflict" });
    }
    await expect(
      f.db.transaction((tx) => workspaceChat(tx, f.otherOwner.id, "finances").post(post)),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      f.db.transaction((tx) => workspaceChat(tx, f.owner.id, "mail").post(post)),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await expect(
      f.db.transaction((tx) =>
        workspaceChat(tx, f.owner.id, "finances").post({
          ...post,
          idempotencyKey: "invalid-budget",
          recordRefs: [{ kind: "budget_plan", id: accountId }],
        }),
      ),
    ).rejects.toMatchObject({ code: "invalid_request" });
    const history = await f.db.transaction((tx) =>
      workspaceChat(tx, f.owner.id, "finances").history(),
    );
    expect(history.queued).toBe(0);
    expect(history.messages).toEqual([
      expect.objectContaining({
        id: first.id,
        text: post.text,
        direction: "outbound",
        authorKind: "agent",
        recordRefs: post.recordRefs,
      }),
    ]);
    await f.db.delete(financeTransactions).where(eq(financeTransactions.id, transactionId));
    expect(
      await f.db.transaction((tx) => workspaceChat(tx, f.owner.id, "finances").post(post)),
    ).toEqual(retry);
    await expect(
      f.db.transaction((tx) =>
        workspaceChat(tx, f.owner.id, "finances").post({ ...post, idempotencyKey: "missing" }),
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    // Another workspace's channel stays separate.
    const mail = await f.db.transaction((tx) => workspaceChat(tx, f.owner.id, "mail").history());
    expect(mail.messages).toEqual([]);
  });

  it("deduplicates concurrent posts within one owner and workspace and isolates deliveries", async () => {
    const post = { text: "Review", idempotencyKey: "concurrent" };
    const send = (userId: string, workspace: "tasks" | "mail") =>
      f.db.transaction((tx) => workspaceChat(tx, userId, workspace).post(post));
    const results = await Promise.all([send(f.owner.id, "tasks"), send(f.owner.id, "tasks")]);
    expect(results.filter((r) => r.created)).toHaveLength(1);
    const id = results[0]?.id;
    if (!id) throw new Error("Missing post");
    expect(results[1]?.id).toBe(id);
    expect((await send(f.otherOwner.id, "tasks")).created).toBe(true);
    expect((await send(f.owner.id, "mail")).created).toBe(true);
    const question = crypto.randomUUID(),
      host = crypto.randomUUID(),
      now = new Date();
    await f.db.transaction((tx) => workspaceChat(tx, f.owner.id, "tasks").send(question, "Help"));
    const pending = await f.db.transaction((tx) =>
      workspaceChat(tx, f.owner.id, "tasks").claim(host, now),
    );
    expect(pending.map((m) => m.id)).toEqual([question]);
    const delivery = pending[0]?.deliveryId;
    if (!delivery) throw new Error("Missing delivery");
    await expect(
      f.db.transaction((tx) => workspaceChat(tx, f.otherOwner.id, "tasks").history(question)),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      f.db.transaction((tx) =>
        workspaceChat(tx, f.otherOwner.id, "tasks").reply(host, delivery, question, "No", now),
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      f.db.transaction((tx) =>
        workspaceChat(tx, f.owner.id, "tasks").reply(
          crypto.randomUUID(),
          delivery,
          question,
          "No",
          now,
        ),
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      f.db.transaction((tx) =>
        workspaceChat(tx, f.owner.id, "tasks").reply(host, delivery, id, "No", now),
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await f.db.transaction((tx) =>
      workspaceChat(tx, f.owner.id, "tasks").reply(host, delivery, question, "Yes", now),
    );
    expect(
      (await f.db.transaction((tx) => workspaceChat(tx, f.owner.id, "tasks").history())).queued,
    ).toBe(0);
  });

  it("resumes an expired delivery without accepting stale or cross-channel replies", async () => {
    const id = crypto.randomUUID();
    const host = crypto.randomUUID();
    const start = new Date("2026-12-12T12:00:00Z");
    const expires = new Date(start.getTime() + 120_000);
    const owner = f.otherOwner.id;
    // The message ID is unique only inside one owner's workspace.
    const neighbors = [
      [f.owner.id, "calendar", "Other owner"],
      [owner, "finances", "Other workspace"],
    ] as const;
    await f.db.transaction((tx) => workspaceChat(tx, owner, "calendar").send(id, "Schedule"));
    for (const [user, workspace, text] of neighbors) {
      await f.db.transaction((tx) => workspaceChat(tx, user, workspace).send(id, text));
    }
    const claim = (at: Date) =>
      f.db.transaction((tx) => workspaceChat(tx, owner, "calendar").claim(host, at));
    const reply = (delivery: string, at: Date, text = "Confirmed") =>
      f.db.transaction((tx) =>
        workspaceChat(tx, owner, "calendar").reply(host, delivery, id, text, at),
      );
    const [first] = await claim(start);
    if (!first) throw new Error("Missing first delivery");
    expect(first).toMatchObject({ id, text: "Schedule" });
    expect(await claim(new Date(expires.getTime() - 1))).toEqual([]);
    await expect(reply(first.deliveryId, expires)).rejects.toMatchObject({ code: "conflict" });
    const [next] = await claim(expires);
    if (!next) throw new Error("Missing resumed delivery");
    expect(next.deliveryId).not.toBe(first.deliveryId);
    await expect(reply(first.deliveryId, expires)).rejects.toMatchObject({ code: "conflict" });
    for (const [user, workspace] of neighbors) {
      await expect(
        f.db.transaction((tx) =>
          workspaceChat(tx, user, workspace).reply(
            host,
            next.deliveryId,
            id,
            "Wrong channel",
            expires,
          ),
        ),
      ).rejects.toMatchObject({ code: "conflict" });
    }
    const receipt = await reply(next.deliveryId, expires);
    const later = new Date(expires.getTime() + 120_000);
    expect(await reply(next.deliveryId, later)).toEqual(receipt);
    await expect(reply(next.deliveryId, later, "Changed")).rejects.toMatchObject({
      code: "conflict",
    });
    expect(await claim(later)).toEqual([]);
    for (const [user, workspace, text] of neighbors) {
      expect(
        await f.db.transaction((tx) => workspaceChat(tx, user, workspace).claim(host, expires)),
      ).toEqual([expect.objectContaining({ id, text })]);
    }
  });

  it("resumes tied history exactly once and rejects another owner's or workspace's cursor", async () => {
    const owner = f.otherOwner.id;
    const ids = Array.from({ length: 62 }, () => crypto.randomUUID()).sort();
    const createdAt = new Date("2020-01-01T10:00:00.123Z");
    await f.db.insert(workspaceChatMessages).values(
      ids.map((id) => ({
        userId: owner,
        workspace: "mail",
        id,
        body: id,
        authorKind: "agent" as const,
        createdAt,
      })),
    );
    const history = (before?: string) =>
      f.db.transaction((tx) => workspaceChat(tx, owner, "mail").history(before));
    const latest = await history();
    expect(latest.messages.map((m) => m.id)).toEqual(ids.slice(2));
    const cursor = latest.before;
    if (!cursor) throw new Error("Missing history cursor");
    expect(cursor).toBe(ids[2]);
    await f.db.transaction((tx) =>
      workspaceChat(tx, owner, "mail").send(crypto.randomUUID(), "New arrival"),
    );
    const older = await history(cursor);
    expect(older.messages.map((m) => m.id)).toEqual(ids.slice(0, 2));
    expect(older.before).toBeNull();
    expect(older.queued).toBe(1);
    for (const [user, workspace] of [
      [f.owner.id, "mail"],
      [owner, "tasks"],
    ] as const) {
      await expect(
        f.db.transaction((tx) => workspaceChat(tx, user, workspace).history(cursor)),
      ).rejects.toMatchObject({ code: "not_found" });
    }
  });

  it("marks the person's messages and rejects an agent reply stored as the person", async () => {
    const id = crypto.randomUUID();
    await f.db.transaction((tx) => workspaceChat(tx, f.owner.id, "tasks").send(id, "Hello"));
    const [row] = await f.db
      .select()
      .from(workspaceChatMessages)
      .where(eq(workspaceChatMessages.id, id));
    expect(row).toMatchObject({ authorKind: "person", recordRefs: [], idempotencyKey: null });
    await expect(
      f.db.insert(workspaceChatMessages).values({
        userId: f.owner.id,
        workspace: "tasks",
        body: "Bad reply",
        replyTo: id,
        authorKind: "person",
      }),
    ).rejects.toThrow();
  });

  it("copies every Finance chat message into the Finance channel under the same id", async () => {
    const transactionId = crypto.randomUUID();
    const createdAt = new Date("2026-12-08T12:00:00.000Z");
    const [person, agent] = await f.db
      .insert(financeConversationMessages)
      .values([
        {
          userId: f.owner.id,
          sequence: 900n,
          authorKind: "user",
          text: "Why is dining over?",
          idempotencyKey: "finance-person",
          createdAt,
        },
        {
          userId: f.owner.id,
          sequence: 901n,
          authorKind: "agent",
          text: "Three dinners out this week.",
          idempotencyKey: "finance-agent",
          recordRefs: [{ kind: "transaction", id: transactionId }],
          createdAt: new Date(createdAt.getTime() + 1000),
        },
      ])
      .returning();
    // Finance writes only queue delivery; the drain copies them in its own transaction.
    await drainFinanceChannelOutbox({ db: f.db, userId: f.owner.id });
    const channel = await f.db
      .select()
      .from(workspaceChatMessages)
      .where(
        and(
          eq(workspaceChatMessages.userId, f.owner.id),
          eq(workspaceChatMessages.workspace, "finances"),
        ),
      );
    expect(channel.filter((row) => row.id === person?.id || row.id === agent?.id)).toHaveLength(2);
    expect(channel).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: person?.id,
          body: "Why is dining over?",
          authorKind: "person",
          recordRefs: [],
          createdAt,
        }),
        expect.objectContaining({
          id: agent?.id,
          body: "Three dinners out this week.",
          createdAt: new Date(createdAt.getTime() + 1000),
          authorKind: "agent",
          recordRefs: [{ kind: "transaction", id: transactionId }],
        }),
      ]),
    );
  });
});
