import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { createDatabaseClient, type DatabaseClient, migrateDatabase } from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { createFinanceBatchApprovalService } from "./batch-approval-service.js";
import { drainFinanceChannelOutbox } from "./channel-outbox.js";
import {
  deferFinanceChatPost,
  financeChatTextLength,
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
        "SELECT body, author_kind, record_refs, delivery_host_id FROM workspace_chat_messages WHERE user_id=$1 AND workspace='finances' AND id=$2",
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
          delivery_host_id: null,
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
      { body: "someone else", author_kind: "person", record_refs: [], delivery_host_id: null },
    ]);
    expect(await channel(replayed)).toEqual([
      { body: "message 1", author_kind: "person", record_refs: [], delivery_host_id: null },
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

  it("holds an archive write whose Finance key a channel message already uses, leaving no orphan", async () => {
    // This release stores a message under key K.
    const current = await insertFinanceChatMessage(database.db, {
      userId: owner,
      sequence: 6000n,
      authorKind: "user",
      text: "Current release",
      idempotencyKey: "overlap-key",
      createdAt: new Date(),
    });
    // A previous-release instance writes the archive with the same key and a fresh sequence.
    const stale = randomUUID();
    await database.pool.query(
      `INSERT INTO finance_conversation_messages
         (user_id,id,sequence,author_kind,text,idempotency_key,created_at)
       VALUES ($1,$2,6001,'user','Previous release','overlap-key',now())`,
      [owner, stale],
    );
    await expect(drainFinanceChannelOutbox({ db: database.db, now: later(1) })).resolves.toEqual({
      delivered: 0,
      retried: 0,
      conflicts: 1,
    });
    // The channel insert rolled back with the facts, so no Finance row exists without facts.
    expect(await channel(stale)).toEqual([]);
    expect(await outbox()).toEqual([{ message_id: stale, attempts: 1, last_error_code: "23505" }]);
    const [kept] = (
      await database.pool.query(
        "SELECT id FROM finance_chat_messages WHERE user_id=$1 AND idempotency_key='overlap-key'",
        [owner],
      )
    ).rows;
    expect(kept).toEqual({ id: current?.id });
    // The operator runbook: the archive row is the duplicate, so removing it clears the hold.
    await database.pool.query("DELETE FROM finance_conversation_messages WHERE id=$1", [stale]);
    expect(await outbox()).toEqual([]);
  }, 30_000);

  it("limits Finance chat text exactly as the archive did", async () => {
    expect(financeChatTextLength("  a  ")).toBe(1);
    // Only spaces are trimmed; tabs and newlines count, as with PostgreSQL btrim.
    expect(financeChatTextLength("\ta\n")).toBe(3);
    expect(financeChatTextLength("\n")).toBe(1);
    expect(financeChatTextLength("   ")).toBe(0);
    // Code points, not UTF-16 units.
    expect(financeChatTextLength("😀".repeat(10000))).toBe(10000);
    const base = { userId: owner, authorKind: "agent" as const, createdAt: new Date() };
    const stored = await insertFinanceChatMessages(database.db, [
      { ...base, sequence: 7000n, text: ` ${"😀".repeat(10000)} `, idempotencyKey: "emoji-max" },
      { ...base, sequence: 7001n, text: "\n", idempotencyKey: "newline-only" },
    ]);
    expect(stored.map((message) => message.idempotencyKey)).toEqual(["emoji-max", "newline-only"]);
    for (const text of [`${"😀".repeat(10001)}`, "  ", ""])
      await expect(
        insertFinanceChatMessage(database.db, {
          ...base,
          sequence: 7002n,
          text,
          idempotencyKey: "too-long",
        }),
      ).rejects.toMatchObject({ code: "23514" });
    // The database enforces the same limit for any writer that bypasses the store.
    const raw = randomUUID();
    const client = await database.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "INSERT INTO workspace_chat_messages(user_id,workspace,id,body,author_kind) VALUES ($1,'finances',$2,$3,'agent')",
        [owner, raw, "😀".repeat(10001)],
      );
      await expect(
        client.query(
          "INSERT INTO finance_chat_message_facts(user_id,id,sequence,author_kind,idempotency_key) VALUES ($1,$2,7003,'agent','raw')",
          [owner, raw],
        ),
      ).rejects.toMatchObject({
        code: "23514",
        constraint: "finance_chat_message_facts_text_check",
      });
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
  });

  it("reserves no message id for a result whose key is already in the chat", async () => {
    const key = "approved-batch-result:already-posted";
    await insertFinanceChatMessage(database.db, {
      userId: owner,
      sequence: 8000n,
      authorKind: "agent",
      text: "Already posted",
      idempotencyKey: key,
      createdAt: new Date(),
    });
    await expect(
      database.db.transaction((tx) =>
        deferFinanceChatPost(tx, {
          userId: owner,
          text: "Already posted",
          recordRefs: [],
          idempotencyKey: key,
          createdAt: new Date(),
        }),
      ),
    ).resolves.toBeNull();
    expect(
      (
        await database.pool.query(
          "SELECT 1 FROM finance_chat_deferred_posts WHERE user_id=$1 AND idempotency_key=$2",
          [owner, key],
        )
      ).rows,
    ).toEqual([]);
    // An owner message with the same key does not stop an agent result.
    await insertFinanceChatMessage(database.db, {
      userId: owner,
      sequence: 8001n,
      authorKind: "user",
      text: "Owner",
      idempotencyKey: "approved-batch-result:owner-key",
      createdAt: new Date(),
    });
    await expect(
      database.db.transaction((tx) =>
        deferFinanceChatPost(tx, {
          userId: owner,
          text: "Agent",
          recordRefs: [],
          idempotencyKey: "approved-batch-result:owner-key",
          createdAt: new Date(),
        }),
      ),
    ).resolves.toEqual(expect.any(String));
    await database.pool.query("DELETE FROM finance_chat_deferred_posts WHERE user_id=$1", [owner]);
  });

  it("keeps turn and batch members consistent with the facts through deletion and overlap", async () => {
    const user = randomUUID();
    const { pool } = database;
    await pool.query(
      "INSERT INTO users(id,email,display_name,password_hash,planning_timezone) VALUES($1,$2,'Finance','unused','UTC')",
      [user, `${user}@example.test`],
    );
    const {
      rows: [account],
    } = await pool.query<{ id: string }>(
      "INSERT INTO finance_accounts (user_id,provider,institution,name) VALUES ($1,'manual','Cash','Cash') RETURNING id",
      [user],
    );
    const {
      rows: [transaction],
    } = await pool.query<{ id: string }>(
      `INSERT INTO finance_transactions (user_id, account_id, amount_cents, merchant, direction, transaction_date)
       VALUES ($1, $2, 500, 'Corner', 'expense', '2026-12-01') RETURNING id`,
      [user, account?.id],
    );
    const caseId = randomUUID();
    await pool.query(
      "INSERT INTO finance_review_cases(id,user_id,transaction_id,stable_key,reason,reason_code,rationale) VALUES($1,$2,$3,$4,'unknown_merchant','missing_provenance','Context requested by the person.')",
      [caseId, user, transaction?.id, `facts-case:${transaction?.id}`],
    );
    const scheduleId = randomUUID();
    await pool.query(
      `INSERT INTO automation_host_schedules (id, user_id, authorization_connection_id, schedule)
       VALUES ($1, $2, $3, '{"state":"active"}')`,
      [scheduleId, user, randomUUID()],
    );
    const runId = randomUUID();
    await pool.query(
      `INSERT INTO workspace_maintenance_runs (id, user_id, domain, scope, rulebook_version)
       VALUES ($1, $2, 'finances', '{"type":"all_outstanding"}', 'rules:finance')`,
      [runId, user],
    );
    const at = new Date();
    const [source, reply, batched] = await insertFinanceChatMessages(database.db, [
      {
        userId: user,
        sequence: 1n,
        authorKind: "user",
        text: "About this charge",
        caseId,
        caseOwnerId: user,
        idempotencyKey: "members-source",
        createdAt: at,
      },
      {
        userId: user,
        sequence: 2n,
        authorKind: "agent",
        text: "Noted",
        caseId,
        caseOwnerId: user,
        sourceMessageIds: [],
        runId,
        idempotencyKey: "members-reply",
        createdAt: at,
      },
      {
        userId: user,
        sequence: 3n,
        authorKind: "user",
        text: "Batched",
        idempotencyKey: "members-batched",
        createdAt: at,
      },
    ]);
    const turnId = randomUUID();
    await pool.query(
      `INSERT INTO finance_conversation_turns (id,user_id,automation_schedule_id,authorization_connection_id,cutoff_sequence,created_at)
       VALUES ($1,$2,$3,$4,1,now())`,
      [turnId, user, scheduleId, randomUUID()],
    );
    await pool.query(
      `INSERT INTO finance_conversation_turn_messages (user_id,turn_id,message_id,delivered_at,reply_message_id)
       VALUES ($1,$2,$3,now(),$4)`,
      [user, turnId, source?.id, reply?.id],
    );
    await pool.query(
      `INSERT INTO finance_conversation_batches (run_id,user_id,cursor_key,cutoff_sequence,captured_at)
       VALUES ($1,$2,'members',3,now())`,
      [runId, user],
    );
    await pool.query(
      "INSERT INTO finance_conversation_batch_messages (user_id,run_id,message_id,delivered_at) VALUES ($1,$2,$3,now())",
      [user, runId, batched?.id],
    );

    // Deleting the review case clears the facts' case link through the immutability trigger.
    await pool.query("DELETE FROM finance_review_cases WHERE id=$1", [caseId]);
    expect(
      (
        await pool.query(
          "SELECT id, case_id, case_owner_id FROM finance_chat_messages WHERE user_id=$1 ORDER BY sequence",
          [user],
        )
      ).rows,
    ).toEqual(
      [source, reply, batched].map((message) => ({
        id: message?.id,
        case_id: null,
        case_owner_id: null,
      })),
    );

    // A previous-release instance cannot attach a turn member to a message the drain has not
    // delivered: the member's foreign key now names the facts, and the host retries the turn.
    const undrained = randomUUID();
    await pool.query(
      `INSERT INTO finance_conversation_messages (user_id,id,sequence,author_kind,text,idempotency_key,created_at)
       VALUES ($1,$2,4,'user','From the old release','members-old',now())`,
      [user, undrained],
    );
    await expect(
      pool.query(
        "INSERT INTO finance_conversation_turn_messages (user_id,turn_id,message_id) VALUES ($1,$2,$3)",
        [user, turnId, undrained],
      ),
    ).rejects.toMatchObject({
      code: "23503",
      constraint: "finance_conversation_turn_messages_source_fk",
    });
    await expect(
      pool.query(
        "INSERT INTO finance_conversation_batch_messages (user_id,run_id,message_id) VALUES ($1,$2,$3)",
        [user, runId, undrained],
      ),
    ).rejects.toMatchObject({
      code: "23503",
      constraint: "finance_conversation_batch_messages_message_fk",
    });
    // Once drained, the same member is accepted.
    await drainFinanceChannelOutbox({ db: database.db, now: later(1) });
    await pool.query(
      "INSERT INTO finance_conversation_turn_messages (user_id,turn_id,message_id) VALUES ($1,$2,$3)",
      [user, turnId, undrained],
    );

    // Deleting the owner removes the channel rows, facts and every member together.
    await pool.query("DELETE FROM users WHERE id=$1", [user]);
    for (const table of [
      "workspace_chat_messages",
      "finance_chat_message_facts",
      "finance_conversation_turn_messages",
      "finance_conversation_batch_messages",
      "finance_conversation_messages",
    ])
      expect(
        (await pool.query(`SELECT count(*)::int AS count FROM ${table} WHERE user_id=$1`, [user]))
          .rows,
      ).toEqual([{ count: 0 }]);
  }, 30_000);
});
