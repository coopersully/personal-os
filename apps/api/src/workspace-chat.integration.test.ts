import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  users,
} from "@personal-os/database";
import type { SpecialistWorkspace } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { workspaceChat } from "./workspace-chat.js";

describe.sequential("workspace chat channel", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  async function owner() {
    const userId = randomUUID();
    await database.db.insert(users).values({
      id: userId,
      email: `${userId}@example.com`,
      displayName: "Chat",
      passwordHash: "unused",
    });
    return userId;
  }

  const run = <T>(
    userId: string,
    workspace: SpecialistWorkspace,
    work: (chat: ReturnType<typeof workspaceChat>) => Promise<T>,
  ) => database.db.transaction((tx) => work(workspaceChat(tx, userId, workspace)));

  it("accepts an identical resend and rejects a different body for the same message ID", async () => {
    const userId = await owner();
    const id = randomUUID();
    expect(await run(userId, "calendar", (chat) => chat.send(id, "Move lunch"))).toEqual({
      id,
      created: true,
    });
    expect(await run(userId, "calendar", (chat) => chat.send(id, "Move lunch"))).toEqual({
      id,
      created: false,
    });
    await expect(run(userId, "calendar", (chat) => chat.send(id, "Cancel lunch"))).rejects.toThrow(
      "already has a different message",
    );
  });

  it("refuses replies to unknown, reassigned or expired deliveries", async () => {
    const userId = await owner();
    const host = randomUUID();
    const id = randomUUID();
    const at = new Date();
    await run(userId, "tasks", (chat) => chat.send(id, "Plan week"));
    await expect(
      run(userId, "tasks", (chat) => chat.reply(host, randomUUID(), randomUUID(), "Done", at)),
    ).rejects.toThrow("Queued message not found");
    const [claimed] = await run(userId, "tasks", (chat) => chat.claim(host, at));
    if (!claimed) throw new Error("Nothing claimed");
    expect(claimed).toMatchObject({ id, text: "Plan week" });
    await expect(
      run(userId, "tasks", (chat) => chat.reply(randomUUID(), claimed.deliveryId, id, "Done", at)),
    ).rejects.toThrow("no longer assigned");
    await expect(
      run(userId, "tasks", (chat) =>
        chat.reply(host, claimed.deliveryId, id, "Done", new Date(at.getTime() + 121_000)),
      ),
    ).rejects.toThrow("delivery expired");
    const reply = await run(userId, "tasks", (chat) =>
      chat.reply(host, claimed.deliveryId, id, "Done", at),
    );
    expect(reply?.id).toEqual(expect.any(String));
    expect(
      await run(userId, "tasks", (chat) => chat.reply(host, claimed.deliveryId, id, "Done", at)),
    ).toEqual({ id: reply?.id });
    await expect(
      run(userId, "tasks", (chat) => chat.reply(host, claimed.deliveryId, id, "Other", at)),
    ).rejects.toThrow("already has a reply");
    expect(await run(userId, "tasks", (chat) => chat.claim(host, at))).toEqual([]);
    expect(await run(userId, "tasks", (chat) => chat.recent())).toEqual([
      { id, text: "Plan week", replyTo: null, authorKind: "person" },
      {
        id: reply?.id,
        text: "Done",
        replyTo: id,
        authorKind: "agent",
        author: "tasks",
        answeredBy: null,
      },
    ]);
  });

  it("pages history from a cursor and rejects an unknown cursor", async () => {
    const userId = await owner();
    await run(userId, "finances", async (chat) => {
      for (let index = 0; index < 62; index += 1) await chat.send(randomUUID(), `Message ${index}`);
    });
    const first = await run(userId, "finances", (chat) => chat.history());
    expect(first).toMatchObject({ ready: true, queued: 62 });
    expect(first.messages).toHaveLength(60);
    expect(first.messages.every((message) => message.direction === "inbound")).toBe(true);
    expect(first.before).toBe(first.messages[0]?.id);
    const older = await run(userId, "finances", (chat) => chat.history(first.before ?? undefined));
    expect(older.before).toBeNull();
    expect(older.messages).toHaveLength(2);
    expect(
      new Set([...first.messages, ...older.messages].map((message) => message.text)).size,
    ).toBe(62);
    await expect(run(userId, "finances", (chat) => chat.history(randomUUID()))).rejects.toThrow(
      "Chat message not found",
    );
  });
});
