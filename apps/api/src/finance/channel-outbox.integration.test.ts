import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { createDatabaseClient, type DatabaseClient, migrateDatabase } from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { createFinanceBatchApprovalService } from "./batch-approval-service.js";
import { drainFinanceChannelOutbox } from "./channel-outbox.js";
import {
  deferFinanceChatPost,
  insertFinanceChatMessage,
  insertFinanceChatMessages,
  postDeferredFinanceChatMessages,
} from "./chat-messages.js";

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
      // The result waits in the Finance-owned queue under the id the audit recorded. The
      // immediate post attempt hit the lock and backed off instead of failing Finance.
      const [queued] = (
        await database.pool.query(
          "SELECT id, text, attempts, last_error_code FROM finance_chat_deferred_posts WHERE user_id=$1 AND idempotency_key=$2",
          [owner, `approved-batch-result:${approvalId}`],
        )
      ).rows;
      expect(queued).toMatchObject({
        text: "Batch finished: 1 changes applied.",
        attempts: 1,
        last_error_code: "55P03",
      });
      const [audit] = (
        await database.pool.query(
          "SELECT after->>'messageId' AS message_id FROM audit_events WHERE user_id=$1 AND action='finance_review_batch.continuation_completed'",
          [owner],
        )
      ).rows;
      expect(audit.message_id).toBe(queued.id);
      // Not due yet: the backoff holds the row even after the lock clears.
      await blocker.query("ROLLBACK");
      await expect(postDeferredFinanceChatMessages({ db: database.db })).resolves.toEqual({
        posted: 0,
        rescheduled: 0,
      });
      expect(await channel(queued.id)).toEqual([]);
      await expect(
        postDeferredFinanceChatMessages({ db: database.db, now: later(5) }),
      ).resolves.toEqual({ posted: 1, rescheduled: 0 });
      expect((await database.pool.query("SELECT 1 FROM finance_chat_deferred_posts")).rows).toEqual(
        [],
      );
      expect(await channel(queued.id)).toEqual([
        {
          body: "Batch finished: 1 changes applied.",
          author_kind: "agent",
          record_refs: [{ kind: "review_batch", id: batchId }],
        },
      ]);
      const [message] = (
        await database.pool.query(
          "SELECT id, sequence, author_kind FROM finance_chat_messages WHERE user_id=$1 AND idempotency_key=$2",
          [owner, `approved-batch-result:${approvalId}`],
        )
      ).rows;
      expect(message).toEqual({ id: queued.id, sequence: "1", author_kind: "agent" });
      expect(
        (
          await database.pool.query(
            "SELECT kind FROM native_push_events WHERE user_id=$1 AND source_id=$2",
            [owner, queued.id],
          )
        ).rows,
      ).toEqual([{ kind: "reply" }]);
      // Nothing touches the archived Finance table or its outbox.
      expect(await outbox()).toEqual([]);
      // The approval is not claimed again; its outcome never depended on delivery.
      await expect(service.processApproved()).resolves.toEqual({ inspected: 0 });
    } finally {
      await blocker.query("ROLLBACK").catch(() => undefined);
      blocker.release();
    }
  }, 30_000);

  it("posts a queued result once and drops a replay whose key is already in the chat", async () => {
    const now = new Date();
    const first = await database.db.transaction((tx) =>
      deferFinanceChatPost(tx, {
        userId: owner,
        text: "Queued once",
        recordRefs: [],
        idempotencyKey: "deferred-replay",
        createdAt: now,
      }),
    );
    expect(first).toEqual(expect.any(String));
    // The same key cannot queue twice.
    await expect(
      database.db.transaction((tx) =>
        deferFinanceChatPost(tx, {
          userId: owner,
          text: "Queued once",
          recordRefs: [],
          idempotencyKey: "deferred-replay",
          createdAt: now,
        }),
      ),
    ).resolves.toBeNull();
    await expect(postDeferredFinanceChatMessages({ db: database.db, ids: [] })).resolves.toEqual({
      posted: 0,
      rescheduled: 0,
    });
    await expect(
      postDeferredFinanceChatMessages({ db: database.db, userId: owner, now: later(1) }),
    ).resolves.toEqual({ posted: 1, rescheduled: 0 });
    // A post whose key already reached the chat (for example a lost commit acknowledgment)
    // is removed without a second message.
    await database.pool.query(
      `INSERT INTO finance_chat_deferred_posts(user_id,id,author_kind,text,idempotency_key,created_at,next_attempt_at)
       VALUES ($1,$2,'agent','Queued once','deferred-replay',now(),now())`,
      [owner, randomUUID()],
    );
    await expect(
      postDeferredFinanceChatMessages({ db: database.db, now: later(1) }),
    ).resolves.toEqual({ posted: 1, rescheduled: 0 });
    expect(
      (
        await database.pool.query(
          "SELECT count(*)::int AS count FROM finance_chat_messages WHERE user_id=$1 AND idempotency_key='deferred-replay'",
          [owner],
        )
      ).rows,
    ).toEqual([{ count: 1 }]);
    expect((await database.pool.query("SELECT 1 FROM finance_chat_deferred_posts")).rows).toEqual(
      [],
    );
    const aborted = new AbortController();
    aborted.abort();
    await database.db.transaction((tx) =>
      deferFinanceChatPost(tx, {
        userId: owner,
        text: "Waits",
        recordRefs: [],
        idempotencyKey: "deferred-aborted",
        createdAt: now,
      }),
    );
    await expect(
      postDeferredFinanceChatMessages({ db: database.db, now: later(1), signal: aborted.signal }),
    ).resolves.toEqual({ posted: 0, rescheduled: 0 });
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

  it("stores Finance chat in the channel with its facts and honours Finance uniqueness", async () => {
    const at = new Date("2026-12-18T10:00:00.123456Z");
    const base = { userId: owner, authorKind: "user" as const, createdAt: at };
    await expect(
      insertFinanceChatMessage(database.db, {
        ...base,
        sequence: 5000n,
        text: "   ",
        idempotencyKey: "blank",
      }),
    ).rejects.toMatchObject({ code: "23514" });
    const stored = await insertFinanceChatMessage(database.db, {
      ...base,
      sequence: 5000n,
      text: "Stored once",
      idempotencyKey: "store-once",
    });
    expect(stored).toMatchObject({
      sequence: 5000n,
      text: "Stored once",
      recordRefs: [],
      sourceMessageIds: [],
      createdAt: new Date("2026-12-18T10:00:00.123Z"),
    });
    // The same channel id or the same Finance key is skipped, and leaves no stray channel row.
    await expect(
      insertFinanceChatMessages(
        database.db,
        [
          {
            ...base,
            id: String(stored?.id),
            sequence: 5001n,
            text: "Same id",
            idempotencyKey: "other",
          },
          { ...base, sequence: 5002n, text: "Same key", idempotencyKey: "store-once" },
        ],
        { onConflict: "nothing" },
      ),
    ).resolves.toEqual([]);
    expect(
      (
        await database.pool.query(
          "SELECT count(*)::int AS count FROM workspace_chat_messages WHERE user_id=$1 AND body IN ('Same id','Same key')",
          [owner],
        )
      ).rows,
    ).toEqual([{ count: 0 }]);
    await expect(
      insertFinanceChatMessage(database.db, {
        ...base,
        sequence: 5003n,
        text: "Strict",
        idempotencyKey: "store-once",
      }),
    ).rejects.toMatchObject({ cause: expect.objectContaining({ code: "23505" }) });
    await expect(insertFinanceChatMessages(database.db, [])).resolves.toEqual([]);
  });
});
