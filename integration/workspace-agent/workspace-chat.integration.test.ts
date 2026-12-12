import { financeConversationMessages, workspaceChatMessages } from "@personal-os/database";
import { and, eq } from "drizzle-orm";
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
    const transactionId = crypto.randomUUID();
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
    // Another workspace's channel stays separate.
    const mail = await f.db.transaction((tx) => workspaceChat(tx, f.owner.id, "mail").history());
    expect(mail.messages).toEqual([]);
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
