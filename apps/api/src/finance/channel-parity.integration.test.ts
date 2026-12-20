import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createDatabaseClient, type DatabaseClient, migrateDatabase } from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { drainFinanceChannelOutbox } from "./channel-outbox.js";
import { insertFinanceChatMessage } from "./chat-messages.js";

const parity = readFileSync(resolve("scripts/finance-channel-parity.sql"), "utf8");

describe("Finance channel retirement evidence", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve("packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  async function report() {
    const client = await database.pool.connect();
    try {
      await client.query("BEGIN READ ONLY");
      return (await client.query(parity)).rows;
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
  }

  it("checks the archived subset by owner and sequence without disclosing messages", async () => {
    const owner = randomUUID();
    const other = randomUUID();
    const { pool } = database;
    for (const id of [owner, other]) {
      await pool.query(
        "INSERT INTO users(id,email,display_name,password_hash) VALUES ($1,$2,'Finance','unused')",
        [id, `${id}@example.test`],
      );
    }

    // Both copies lose the case link on case deletion, without losing the message.
    const caseId = randomUUID();
    await pool.query(
      `WITH account AS (
         INSERT INTO finance_accounts (user_id,provider,institution,name)
         VALUES ($1,'manual','Cash','Cash') RETURNING id
       ), charge AS (
         INSERT INTO finance_transactions (user_id,account_id,amount_cents,merchant,direction,transaction_date)
         SELECT $1,id,500,'Corner','expense','2026-12-01' FROM account RETURNING id
       )
       INSERT INTO finance_review_cases(id,user_id,transaction_id,stable_key,reason,reason_code,rationale)
       SELECT $2,$1,id,'case','unknown_merchant','missing_provenance','Missing evidence' FROM charge`,
      [owner, caseId],
    );

    const first = randomUUID();
    const second = randomUUID();
    const sources = [first, second];
    const stamp = "2026-12-08T12:00:00.123456Z";
    await pool.query(
      `INSERT INTO finance_conversation_messages
         (user_id,id,sequence,author_kind,text,idempotency_key,created_at,case_owner_id,case_id,source_message_ids)
       VALUES ($1,$2,1,'user','first','first',$5,$1,$4,'[]'),
              ($1,$3,2,'user','second','second',$5,NULL,NULL,'[]'),
              ($1,gen_random_uuid(),3,'agent','reply','reply',$5,NULL,NULL,$6)`,
      [owner, first, second, caseId, stamp, JSON.stringify(sources)],
    );
    const drain = () =>
      drainFinanceChannelOutbox({ db: database.db, now: () => new Date(Date.now() + 60_000) });
    expect(await drain()).toEqual({ delivered: 3, retried: 0, conflicts: 0 });
    await pool.query("DELETE FROM finance_review_cases WHERE id=$1", [caseId]);
    const post = {
      userId: owner,
      createdAt: new Date(stamp),
      authorKind: "agent" as const,
      text: "reply",
    };
    const newId = randomUUID();
    await insertFinanceChatMessage(database.db, {
      ...post,
      id: newId,
      sequence: 4n,
      idempotencyKey: "after-cutover",
    });
    expect(await report()).toEqual([
      {
        archived_owners: "1",
        affected_owners: "0",
        archived_messages: "3",
        missing_messages: "0",
        changed_messages: "0",
        outbox_pending: "0",
        held_conflicts: "0",
        deferred_pending: "0",
        deferred_over_retry: "0",
      },
    ]);

    // The old existence-only check misses reversed sources, a changed sequence and
    // changed content. A matching ID under the wrong owner must not count as copied.
    for (const [index, kind] of ["sources", "sequence", "body", "held"].entries()) {
      const sequence = index + 5;
      const id = randomUUID();
      const key = kind === "held" ? "after-cutover" : kind;
      await pool.query(
        `INSERT INTO finance_conversation_messages
           (user_id,id,sequence,author_kind,text,idempotency_key,created_at,source_message_ids)
         VALUES ($1,$2,$3,'agent','reply',$4,$5,$6)`,
        [owner, id, sequence, key, stamp, JSON.stringify(sources)],
      );
      if (kind === "held") continue;
      await insertFinanceChatMessage(database.db, {
        ...post,
        id,
        sequence: BigInt(kind === "sequence" ? 20 : sequence),
        idempotencyKey: key,
        text: kind === "body" ? "changed" : post.text,
        sourceMessageIds: kind === "sources" ? [second, first] : sources,
      });
    }
    // The drain holds content and idempotency collisions. A same-ID replay
    // can still have different Finance facts even when the outbox is clear.
    expect(await drain()).toEqual({ delivered: 2, retried: 0, conflicts: 2 });
    await pool.query(
      `INSERT INTO finance_conversation_messages
         (user_id,id,sequence,author_kind,text,idempotency_key,created_at)
       VALUES ($1,$2,4,'agent','reply','after-cutover',$3)`,
      [other, newId, stamp],
    );
    await pool.query(
      `INSERT INTO finance_chat_deferred_posts
         (user_id,id,author_kind,text,idempotency_key,attempts,created_at)
       VALUES ($1,gen_random_uuid(),'agent','pending','pending',3,$2),
              ($1,gen_random_uuid(),'agent','delayed','delayed',4,$2)`,
      [owner, stamp],
    );
    expect(await report()).toEqual([
      {
        archived_owners: "2",
        affected_owners: "2",
        archived_messages: "8",
        missing_messages: "2",
        changed_messages: "3",
        outbox_pending: "3",
        held_conflicts: "2",
        deferred_pending: "2",
        deferred_over_retry: "1",
      },
    ]);
  }, 30_000);
});
