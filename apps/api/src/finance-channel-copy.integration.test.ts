import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { resolve } from "node:path";
import { createDatabaseClient, type DatabaseClient, migrateDatabase } from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { drainFinanceChannelOutbox } from "./finance/channel-outbox.js";
import { createFinanceConversationService } from "./finance/conversation-persistence.js";
import { migrationsWithout } from "./test-migrations.js";
import { workspaceChat } from "./workspace-chat.js";

const migrations = resolve("packages/database/migrations");
const owner = randomUUID();
const other = randomUUID();
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe.sequential("Finance channel copy", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  function source(n: number, user = owner) {
    return database.pool.query(
      `INSERT INTO finance_conversation_messages
         (user_id,id,sequence,author_kind,text,record_refs,idempotency_key,created_at)
       VALUES ($1,$2,$3,$4,$5,'[{"kind":"transaction","id":"00000000-0000-4000-8000-000000000010"}]',$6,
               '2026-12-08 12:00:00.123456+00')`,
      [user, id(n), 100 - n, n % 2 ? "agent" : "user", `message ${n}`, `key-${n}`],
    );
  }
  async function batch(size: number | null) {
    return (await database.pool.query("SELECT copy_finance_channel_batch($1) AS scanned", [size]))
      .rows[0].scanned;
  }
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    const prior = await migrationsWithout(migrations, "nohmi-finance-copy-", [
      "0227_finance_channel_copy",
    ]);
    try {
      await migrateDatabase(database.db, prior);
    } finally {
      await rm(prior, { recursive: true, force: true });
    }
    for (const user of [owner, other]) {
      await database.pool.query(
        "INSERT INTO users(id,email,display_name,password_hash,planning_timezone) VALUES($1,$2,'Finance','unused','UTC')",
        [user, `${user}@example.test`],
      );
    }
    for (const n of [2, 3, 4, 5]) await source(n);
    await database.pool.query(
      `INSERT INTO workspace_chat_messages(user_id,workspace,id,body) VALUES
       ($1,'finances',$3,'conflict'),($2,'finances',$4,'private'),($1,'mail',$4,'mail')`,
      [owner, other, id(4), id(2)],
    );
    // These cases exercise the copy machinery as released before 0238 made the channel the store.
    const copyRelease = await migrationsWithout(migrations, "nohmi-finance-copy-release-", [
      "0238_finance_chat_on_channel",
    ]);
    try {
      await migrateDatabase(database.db, copyRelease);
    } finally {
      await rm(copyRelease, { recursive: true, force: true });
    }
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  it("resumes at the last committed batch after reconnecting and accepts exact replays", async () => {
    const ids = async (user: string) =>
      (
        await database.pool.query(
          "SELECT id FROM finance_conversation_messages WHERE user_id=$1 ORDER BY sequence",
          [user],
        )
      ).rows.map((row) => row.id);
    expect(await ids(owner)).toEqual([5, 4, 3, 2].map(id));
    expect(
      (await database.pool.query("SELECT count(*) FROM workspace_chat_messages")).rows[0].count,
    ).toBe("3");
    for (const size of [0, -1, 501, null])
      await expect(batch(size)).rejects.toMatchObject({ code: "22023" });
    expect(await batch(1)).toBe(1);
    await source(1, other); // A new write behind the cursor is queued for the outbox drain.
    expect(
      (await database.pool.query("SELECT user_id, message_id FROM finance_channel_outbox")).rows,
    ).toEqual([{ user_id: other, message_id: id(1) }]);
    await expect(batch(2)).rejects.toMatchObject({ code: "23505" });
    // A replacement worker must recover using only committed database state.
    await database.close();
    database = createDatabaseClient(container.getConnectionUri());
    const { pool } = database;
    const progress = async () =>
      (await pool.query("SELECT last_id, processed FROM finance_channel_copy_progress")).rows[0];
    expect(await progress()).toEqual({ last_id: id(2), processed: "1" });
    expect(
      (await pool.query("SELECT body FROM workspace_chat_messages WHERE id=$1", [id(3)])).rows,
    ).toEqual([]);
    expect(
      (await pool.query("SELECT body FROM workspace_chat_messages WHERE id=$1", [id(4)])).rows,
    ).toEqual([{ body: "conflict" }]);
    await pool.query("DELETE FROM workspace_chat_messages WHERE id=$1 AND user_id=$2", [
      id(4),
      owner,
    ]);
    expect(await Promise.all([batch(1), batch(1)])).toEqual([1, 1]);
    expect(await batch(500)).toBe(1);
    expect(await batch(1)).toBe(0);
    expect(await progress()).toEqual({ last_id: id(5), processed: "4" });
    await pool.query("UPDATE finance_channel_copy_progress SET last_id=NULL,processed=0");
    expect(await batch(5)).toBe(5);
    expect(await batch(5)).toBe(0);
    expect(await progress()).toEqual({ last_id: id(5), processed: "5" });
    expect(await ids(owner)).toEqual([5, 4, 3, 2].map(id));
    expect(await ids(other)).toEqual([id(1)]);
    // The channel rounds to milliseconds. Ties cannot replace the Finance sequence.
    const original = await pool.query(
      `SELECT sequence, extract(microseconds from created_at)::int AS micros
       FROM finance_conversation_messages WHERE user_id=$1 ORDER BY sequence`,
      [owner],
    );
    expect(original.rows).toEqual(
      [95, 96, 97, 98].map((n) => ({ sequence: String(n), micros: 123456 })),
    );
    expect(
      (
        await pool.query(`SELECT count(*) FROM finance_conversation_messages f
      JOIN workspace_chat_messages c USING(user_id,id)
      WHERE c.workspace='finances' AND c.body=f.text AND c.record_refs=f.record_refs
        AND c.created_at=f.created_at::timestamptz(3)
        AND c.author_kind=CASE f.author_kind WHEN 'user' THEN 'person' ELSE 'agent' END`)
      ).rows[0].count,
    ).toBe("5");
    expect(
      (await pool.query("SELECT body FROM workspace_chat_messages ORDER BY body")).rows.map(
        (r) => r.body,
      ),
    ).toEqual(["mail", "message 1", "message 2", "message 3", "message 4", "message 5", "private"]);
  });

  it("isolates the same message ID across owners and workspaces in channel history", async () => {
    const history = (userId: string, workspace: "finances" | "mail", cursor?: string) =>
      database.db.transaction((tx) => workspaceChat(tx, userId, workspace).history(cursor));
    const otherChannel = await history(other, "finances");
    expect(otherChannel.messages.filter((message) => message.id === id(2))).toEqual([
      expect.objectContaining({ text: "private" }),
    ]);
    expect(otherChannel.messages.some((message) => message.id === id(4))).toBe(false);
    expect((await history(owner, "mail")).messages).toEqual([
      expect.objectContaining({ id: id(2), text: "mail" }),
    ]);
    await expect(history(other, "finances", id(4))).rejects.toMatchObject({ code: "not_found" });
    await expect(history(owner, "mail", id(4))).rejects.toMatchObject({ code: "not_found" });
  });

  it("accepts a live write when only the linked records differ and holds its delivery", async () => {
    const { pool } = database;
    await pool.query(
      `INSERT INTO workspace_chat_messages(user_id,workspace,id,body,author_kind,created_at)
       VALUES($1,'finances',$2,'message 8','person','2026-12-08 12:00:00.123+00')`,
      [owner, id(8)],
    );
    // Channel state never rolls back a Finance write; the conflict stays on the outbox row.
    await source(8);
    await expect(
      drainFinanceChannelOutbox({
        db: database.db,
        userId: owner,
        now: () => new Date(Date.now() + 60_000),
      }),
    ).resolves.toEqual({ delivered: 0, retried: 0, conflicts: 1 });
    expect(
      (
        await pool.query(
          "SELECT attempts, last_error_code FROM finance_channel_outbox WHERE message_id=$1",
          [id(8)],
        )
      ).rows,
    ).toEqual([{ attempts: 1, last_error_code: "23505" }]);
    expect(
      (
        await pool.query("SELECT body,record_refs FROM workspace_chat_messages WHERE id=$1", [
          id(8),
        ])
      ).rows,
    ).toEqual([{ body: "message 8", record_refs: [] }]);
  });

  it("moves Finance chat onto the channel at 0238, failing closed on a conflicting record", async () => {
    const { pool } = database;
    const count = async (table: string) =>
      Number((await pool.query(`SELECT count(*) FROM ${table}`)).rows[0].count);
    // The held conflict from the previous case stops the upgrade with nothing applied.
    await expect(migrateDatabase(database.db, migrations)).rejects.toMatchObject({
      cause: expect.objectContaining({ code: "23505" }),
    });
    expect(
      (await pool.query("SELECT to_regclass('finance_chat_message_facts') AS facts")).rows,
    ).toEqual([{ facts: null }]);
    expect(await count("finance_channel_outbox")).toBe(2);
    // An operator resolves it by removing the stray channel row, keeping the Finance record.
    await pool.query(
      "DELETE FROM workspace_chat_messages WHERE user_id=$1 AND workspace='finances' AND id=$2",
      [owner, id(8)],
    );
    await migrateDatabase(database.db, migrations);
    await migrateDatabase(database.db, migrations);
    expect(await count("finance_chat_message_facts")).toBe(
      await count("finance_conversation_messages"),
    );
    expect(await count("finance_channel_outbox")).toBe(0);
    const finance = createFinanceConversationService({ db: database.db });
    const owned = await finance.history(owner);
    // Ids, order (the Finance sequence) and content survive; the channel keeps milliseconds.
    expect(owned.messages.map((message) => [message.id, message.sequence, message.text])).toEqual(
      [8, 5, 4, 3, 2].map((n) => [id(n), String(100 - n), `message ${n}`]),
    );
    expect(owned.messages.map((message) => message.authorKind)).toEqual([
      "user",
      "agent",
      "user",
      "agent",
      "user",
    ]);
    expect(new Set(owned.messages.map((message) => message.createdAt))).toEqual(
      new Set(["2026-12-08T12:00:00.123Z"]),
    );
    expect(owned.messages[0]?.recordRefs).toEqual([
      { kind: "transaction", id: "00000000-0000-4000-8000-000000000010" },
    ]);
    expect((await finance.history(other)).messages.map((message) => message.id)).toEqual([id(1)]);

    // A previous-release instance can still insert into the archive during the switch; the
    // outbox delivers it with its facts.
    await source(9);
    await expect(
      drainFinanceChannelOutbox({ db: database.db, now: () => new Date(Date.now() + 60_000) }),
    ).resolves.toEqual({ delivered: 1, retried: 0, conflicts: 0 });
    expect((await finance.history(owner)).messages.map((message) => message.id)).toEqual(
      [9, 8, 5, 4, 3, 2].map(id),
    );

    // The ledger stays immutable on the channel; only delivery leases may change.
    await expect(
      pool.query("UPDATE workspace_chat_messages SET body='forged' WHERE id=$1", [id(2)]),
    ).rejects.toMatchObject({ code: "P0001" });
    await expect(
      pool.query("UPDATE finance_chat_message_facts SET sequence=1000 WHERE id=$1", [id(2)]),
    ).rejects.toMatchObject({ code: "P0001" });
    await pool.query(
      "UPDATE workspace_chat_messages SET delivery_until=now() WHERE user_id=$1 AND id=$2",
      [owner, id(2)],
    );
    await pool.query("UPDATE workspace_chat_messages SET body='edited' WHERE workspace='mail'");
  });
});
