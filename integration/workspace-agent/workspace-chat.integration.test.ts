import { workspaceChatMessages } from "@personal-os/database";
import { eq } from "drizzle-orm";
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
});
