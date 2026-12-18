import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { createDatabaseClient, type DatabaseClient, migrateDatabase } from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { createFinanceBatchApprovalService } from "./batch-approval-service.js";
import { drainFinanceChannelOutbox } from "./channel-outbox.js";

const fingerprint = `sha256:${"b".repeat(64)}`;

describe.sequential("Finance channel outbox", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  const owner = randomUUID();
  const later = (minutes: number) => () => new Date(Date.now() + minutes * 60_000);
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
    await database.pool.query(
      "INSERT INTO users(id,email,display_name,password_hash,planning_timezone) VALUES($1,$2,'Finance','unused','UTC')",
      [owner, `${owner}@example.test`],
    );
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });
  const outbox = async () =>
    (
      await database.pool.query(
        "SELECT message_id, attempts, last_error_code FROM finance_channel_outbox WHERE user_id=$1 ORDER BY created_at, message_id",
        [owner],
      )
    ).rows;
  const channel = async (id: string) =>
    (
      await database.pool.query(
        "SELECT body, author_kind, record_refs FROM workspace_chat_messages WHERE user_id=$1 AND workspace='finances' AND id=$2",
        [owner, id],
      )
    ).rows;

  it("commits an approval's terminal state while the channel is locked, then delivers it", async () => {
    const now = new Date();
    const batchId = randomUUID();
    const transactionId = randomUUID();
    await database.pool.query(
      `INSERT INTO finance_review_batch_runs
         (id,user_id,actor_type,actor_id,idempotency_key,fingerprint,manifest,outcomes)
       VALUES ($1,$2::uuid,'user',$2::text,'outbox-batch',$3,$4,$5)`,
      [
        batchId,
        owner,
        fingerprint,
        JSON.stringify([{ transactionId }]),
        JSON.stringify([
          {
            index: 0,
            transactionId,
            status: "applied",
            error: null,
            recovery: "none",
            completedAt: now.toISOString(),
          },
        ]),
      ],
    );
    const approvalId = randomUUID();
    await database.pool.query(
      `INSERT INTO finance_review_batch_approvals
         (id,user_id,batch_id,fingerprint,approved_by,approved_at,expires_at,next_attempt_at,updated_at)
       VALUES ($1,$2::uuid,$3,$4,$2::uuid,$5::timestamptz,$5::timestamptz + interval '1 day',$5::timestamptz,$5::timestamptz)`,
      [approvalId, owner, batchId, fingerprint, now],
    );
    const service = createFinanceBatchApprovalService({
      db: database.db,
      now: () => now,
      // Tight limits: before the outbox, the channel copy inside this transaction would time out.
      limits: { transactionMs: 1500, statementMs: 1000, lockMs: 200 },
      authorize: async () => {},
      find: async () => ({ id: batchId, fingerprint }),
      execute: async () => ({ id: batchId }) as never,
    });

    // Another session holds the shared channel for the whole finalization.
    const blocker = await database.pool.connect();
    try {
      await blocker.query("BEGIN");
      await blocker.query("LOCK TABLE workspace_chat_messages IN ACCESS EXCLUSIVE MODE");
      await expect(service.processApproved()).resolves.toEqual({ inspected: 1 });
      const [approval] = (
        await database.pool.query(
          "SELECT state, failures, failure_code FROM finance_review_batch_approvals WHERE id=$1",
          [approvalId],
        )
      ).rows;
      expect(approval).toEqual({ state: "completed", failures: 0, failure_code: null });
      const [message] = (
        await database.pool.query(
          "SELECT id, text FROM finance_conversation_messages WHERE user_id=$1 AND idempotency_key=$2",
          [owner, `approved-batch-result:${approvalId}`],
        )
      ).rows;
      expect(message.text).toBe("Batch finished: 1 changes applied.");
      expect(await outbox()).toEqual([
        { message_id: message.id, attempts: 0, last_error_code: null },
      ]);

      // A drain during the contention keeps the row and backs off instead of failing Finance.
      await expect(drainFinanceChannelOutbox({ db: database.db })).resolves.toEqual({
        delivered: 0,
        retried: 1,
        conflicts: 0,
      });
      expect(await outbox()).toEqual([
        { message_id: message.id, attempts: 1, last_error_code: "55P03" },
      ]);
      // Not due yet: the backoff holds the row even after the lock clears.
      await blocker.query("ROLLBACK");
      await expect(drainFinanceChannelOutbox({ db: database.db })).resolves.toEqual({
        delivered: 0,
        retried: 0,
        conflicts: 0,
      });
      await expect(drainFinanceChannelOutbox({ db: database.db, now: later(5) })).resolves.toEqual({
        delivered: 1,
        retried: 0,
        conflicts: 0,
      });
      expect(await outbox()).toEqual([]);
      expect(await channel(message.id)).toEqual([
        {
          body: "Batch finished: 1 changes applied.",
          author_kind: "agent",
          record_refs: [{ kind: "review_batch", id: batchId }],
        },
      ]);
      // The approval is not claimed again; its outcome never depended on delivery.
      await expect(service.processApproved()).resolves.toEqual({ inspected: 0 });
    } finally {
      await blocker.query("ROLLBACK").catch(() => undefined);
      blocker.release();
    }
  }, 30_000);

  it("keeps both records on a conflicting channel ID and replays an identical copy", async () => {
    const conflicting = randomUUID();
    const replayed = randomUUID();
    await database.pool.query(
      `INSERT INTO workspace_chat_messages(user_id,workspace,id,body,author_kind)
       VALUES ($1,'finances',$2,'someone else','person')`,
      [owner, conflicting],
    );
    for (const [n, id] of [conflicting, replayed].entries())
      await database.pool.query(
        `INSERT INTO finance_conversation_messages
           (user_id,id,sequence,author_kind,text,idempotency_key,created_at)
         VALUES ($1,$2,$3,'user',$4,$5,'2026-12-08 12:00:00.123456+00')`,
        [owner, id, 1000 + n, `message ${n}`, `outbox-${n}`],
      );
    // The history copy may already have projected a row; an exact replay is accepted.
    await database.pool.query("SELECT copy_finance_channel_message($1)", [replayed]);
    await expect(drainFinanceChannelOutbox({ db: database.db, now: later(60) })).resolves.toEqual({
      delivered: 1,
      retried: 0,
      conflicts: 1,
    });
    expect(await outbox()).toEqual([
      { message_id: conflicting, attempts: 1, last_error_code: "23505" },
    ]);
    expect(await channel(conflicting)).toEqual([
      { body: "someone else", author_kind: "person", record_refs: [] },
    ]);
    expect(await channel(replayed)).toEqual([
      { body: "message 1", author_kind: "person", record_refs: [] },
    ]);
    // Conflicts wait for an operator rather than retrying every tick.
    await expect(drainFinanceChannelOutbox({ db: database.db, now: later(90) })).resolves.toEqual({
      delivered: 0,
      retried: 0,
      conflicts: 0,
    });
    // Deleting the source (for example account deletion) removes its queued delivery.
    await database.pool.query("DELETE FROM finance_conversation_messages WHERE id=$1", [
      conflicting,
    ]);
    expect(await outbox()).toEqual([]);
  }, 30_000);
});
