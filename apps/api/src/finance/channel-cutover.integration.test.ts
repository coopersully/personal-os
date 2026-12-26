import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { resolve } from "node:path";
import {
  accessTokens,
  automationHostSchedules,
  createDatabaseClient,
  type DatabaseClient,
  executionPolicySettings,
  migrateDatabase,
} from "@personal-os/database";
import { automationHostScheduleSchema } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { workspaceChat } from "../agents/workspace-chat.js";
import { migrationsWithout } from "../test-migrations.js";
import type { Principal } from "../types.js";
import { createFinanceConversationService } from "./conversation-persistence.js";
import { recordFinanceConversationAcceptedAnswer } from "./conversation-service.js";
import { createFinanceConversationUnreadService } from "./conversation-unread-service.js";

const migrations = resolve("packages/database/migrations");
const parity = readFileSync(resolve("scripts/finance-channel-parity.sql"), "utf8");

describe("Finance conversation cutover", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    const prior = await migrationsWithout(migrations, "nohmi-finance-parity-", [
      "0238_finance_chat_on_channel",
    ]);
    try {
      await migrateDatabase(database.db, prior);
    } finally {
      await rm(prior, { recursive: true, force: true });
    }
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  async function verifyHost(userId: string, label = "Conversation") {
    const { db } = database;
    const authorizationConnectionId = randomUUID();
    const id = randomUUID();
    const actorId = randomUUID();
    const scopes = [
      "finances:read",
      "finances:write",
      "finances:execute",
      "finances:maintain",
    ] as const;
    await db.insert(accessTokens).values({
      id: actorId,
      userId,
      name: "Conversation host",
      authorizationConnectionId,
      tokenHash: randomUUID(),
      scopes: [...scopes],
    });
    const stamp = new Date().toISOString();
    await db.insert(automationHostSchedules).values({
      id,
      userId,
      authorizationConnectionId,
      schedule: automationHostScheduleSchema.parse({
        id,
        tenantAuthorizationConnectionId: authorizationConnectionId,
        hostSurface: "codex_desktop",
        hostAutomationId: id,
        label,
        effectiveScopes: [...scopes],
        trigger: {
          type: "recurring",
          recurrence: { type: "interval", everyMinutes: 2, timeZone: "America/New_York" },
        },
        state: "active",
        lastObservedAt: stamp,
        nextExpectedAt: stamp,
        version: 1,
        createdAt: stamp,
        updatedAt: stamp,
      }),
    });
    const agent: Principal = {
      userId,
      actorId,
      actorType: "agent",
      authorizationConnectionId,
      scopes: new Set(scopes),
    };
    const service = createFinanceConversationService({ db });
    const { challengeId } = await service.issueChallenge(
      { userId, actorId: userId, actorType: "user", scopes: new Set(["finances:write"]) },
      id,
    );
    const { nonce } = await service.advanceChallenge(agent, challengeId, { kind: "fetch" });
    if (!nonce) throw new Error("Missing challenge nonce");
    await service.advanceChallenge(agent, challengeId, { kind: "acknowledge", challengeId, nonce });
    await service.advanceChallenge(agent, challengeId, {
      kind: "respond",
      challengeId,
      response: "Ready",
    });
    return { agent, scheduleId: id, authorizationConnectionId };
  }

  async function partiallyAnsweredTurn(userId: string, answered: string, stamp: string) {
    const { pool } = database;
    const host = await verifyHost(userId);
    const turnId = randomUUID();
    const pending = randomUUID();
    const archived = randomUUID();
    await pool.query(
      `INSERT INTO finance_conversation_messages
         (user_id,id,sequence,author_kind,text,idempotency_key,source_message_ids,created_at)
       VALUES ($1,$2,2,'user','Second question','second','[]',$5),
              ($1,$3,3,'agent','First answer','first-answer',$4,$5)`,
      [userId, pending, archived, JSON.stringify([answered]), stamp],
    );
    await pool.query(
      `INSERT INTO finance_conversation_turns
         (user_id,id,automation_schedule_id,authorization_connection_id,cutoff_sequence,created_at)
       VALUES ($1,$2,$3,$4,2,$5)`,
      [userId, turnId, host.scheduleId, host.authorizationConnectionId, stamp],
    );
    await pool.query(
      `INSERT INTO finance_conversation_turn_messages
         (user_id,turn_id,message_id,delivered_at,reply_message_id)
       VALUES ($1,$2,$3,$6,$4),($1,$2,$5,$6,NULL)`,
      [userId, turnId, answered, archived, pending, stamp],
    );
    return { userId, host, turnId, answered, archived, pending };
  }

  async function resumeTurn({
    userId,
    host,
    turnId,
    answered,
    archived,
    pending,
  }: Awaited<ReturnType<typeof partiallyAnsweredTurn>>) {
    const { db } = database;
    const service = createFinanceConversationService({ db });
    const sibling = await verifyHost(userId, "Other connection");
    await expect(service.beginTurn(sibling.agent, host.scheduleId)).rejects.toMatchObject({
      code: "forbidden",
    });
    expect(await service.beginTurn(sibling.agent, sibling.scheduleId)).toEqual({
      turn: null,
      messages: [],
    });
    const resumed = await service.beginTurn(host.agent, host.scheduleId);
    expect(resumed.turn).toMatchObject({
      id: turnId,
      cutoffSequence: "2",
      automationScheduleId: host.scheduleId,
      authorizationConnectionId: host.authorizationConnectionId,
    });
    expect(resumed.messages.map((message) => message.id)).toEqual([pending]);
    // Replaying the first receipt still needs its original member-to-reply link.
    const first = await service.replyToTurn(host.agent, turnId, {
      text: "First answer",
      idempotencyKey: "first-answer",
      sourceMessageIds: [answered],
    });
    expect(first.id).toBe(archived);
    const input = {
      text: "Second answer",
      idempotencyKey: "second-answer",
      sourceMessageIds: [pending],
    };
    await expect(service.replyToTurn(sibling.agent, turnId, input)).rejects.toMatchObject({
      code: "forbidden",
    });
    const reply = await service.replyToTurn(host.agent, turnId, input);
    expect(reply).toMatchObject({ sequence: "4", sourceMessageIds: [pending] });
    expect(await service.replyToTurn(host.agent, turnId, input)).toEqual(reply);
    expect(await service.beginTurn(host.agent, host.scheduleId)).toEqual({
      turn: null,
      messages: [],
    });
    const history = await db.transaction((tx) => workspaceChat(tx, userId, "finances").history());
    const replies = history.messages.filter((message) => message.authorKind === "agent");
    expect(replies).toHaveLength(2);
    expect(replies.find((message) => message.id === archived)).toMatchObject({ answeredBy: null });
    expect(replies.find((message) => message.id === reply.id)).toMatchObject({
      answeredBy: "Conversation on Codex",
    });
  }

  it("replays migrated receipts, a fixed batch and a partially answered turn", async () => {
    const { db, pool } = database;
    const owner = randomUUID();
    const other = randomUUID();
    // Seed only columns present in 0237, even when the current users schema has grown.
    for (const id of [owner, other]) {
      await pool.query(
        "INSERT INTO users(id,email,display_name,password_hash) VALUES ($1,$2,'Finance','unused')",
        [id, `${id}@example.test`],
      );
      await db.insert(executionPolicySettings).values({ userId: id, reviewBypassEnabled: true });
    }
    const { agent, scheduleId, authorizationConnectionId } = await verifyHost(owner);
    const runId = randomUUID();
    const caseId = randomUUID();
    const transactionId = randomUUID();
    const operationId = randomUUID();
    const stamp = "2026-12-08T12:00:00.123Z";
    await pool.query(
      `WITH account AS (
         INSERT INTO finance_accounts(user_id,provider,institution,name)
         VALUES ($1,'manual','Cash','Cash') RETURNING id
       ), charge AS (
         INSERT INTO finance_transactions(id,user_id,account_id,amount_cents,merchant,direction,transaction_date)
         SELECT $2,$1,id,500,'Corner','expense','2026-12-01' FROM account RETURNING id
       )
       INSERT INTO finance_review_cases(id,user_id,transaction_id) SELECT $3,$1,id FROM charge`,
      [owner, transactionId, caseId],
    );
    await pool.query(
      `INSERT INTO workspace_maintenance_runs
         (id,user_id,domain,scope,rulebook_version,automation_schedule_id,authorization_connection_id)
       VALUES ($1,$2,'finances','{"type":"all_outstanding"}','finance',$3,$4)`,
      [runId, owner, scheduleId, authorizationConnectionId],
    );
    // The shared channel breaks timestamp ties by ID. Finance must do the opposite here.
    const answer = "ffffffff-ffff-4fff-8fff-ffffffffffff";
    const note = "00000000-0000-4000-8000-000000000001";
    const foreign = randomUUID();
    const reply = randomUUID();
    const sources = [note, answer];
    const refs = [
      { kind: "review_case", id: caseId },
      { kind: "transaction", id: transactionId },
    ];
    await pool.query(
      `INSERT INTO finance_conversation_messages
         (user_id,id,sequence,author_kind,text,idempotency_key,created_at)
       VALUES ($1,$2,2,'user','Note','note',$5),($3,$4,1,'user','Other','note',$5)`,
      [owner, note, other, foreign, stamp],
    );
    await pool.query(
      `INSERT INTO finance_conversation_messages
         (user_id,id,sequence,author_kind,text,idempotency_key,case_owner_id,case_id,
          record_refs,source_operation_id,created_at)
       VALUES ($1,$2,1,'user','Lunch',$3,$1,$4,$5,$6,$7)`,
      [owner, answer, `answer:${operationId}`, caseId, JSON.stringify(refs), operationId, stamp],
    );
    await pool.query(
      `INSERT INTO finance_conversation_batches
         (user_id,run_id,automation_schedule_id,authorization_connection_id,cursor_key,cutoff_sequence,captured_at)
       VALUES ($1,$2,$3,$4,'fixed',2,$5)`,
      [owner, runId, scheduleId, authorizationConnectionId, stamp],
    );
    await pool.query(
      `INSERT INTO finance_conversation_batch_messages
         (user_id,run_id,message_id,delivered_at,acknowledged_at)
       VALUES ($1,$2,$3,$5,$5),($1,$2,$4,$5,NULL)`,
      [owner, runId, answer, note, stamp],
    );
    await pool.query(
      `INSERT INTO finance_conversation_messages
         (user_id,id,sequence,author_kind,text,idempotency_key,run_id,source_message_ids,created_at)
       VALUES ($1,$2,3,'agent','Noted','reply',$3,$4,$5)`,
      [owner, reply, runId, JSON.stringify(sources), stamp],
    );
    const turn = await partiallyAnsweredTurn(other, foreign, stamp);
    await pool.query(
      "INSERT INTO finance_conversations(user_id,next_sequence) VALUES ($1,3),($2,3)",
      [owner, other],
    );
    await pool.query(
      "INSERT INTO finance_conversation_read_cursors(user_id,read_through_sequence,updated_at) VALUES ($1,2,$2)",
      [owner, stamp],
    );
    // Real upgrade with both already copied and still queued rows.
    await pool.query("SELECT copy_finance_channel_message($1)", [reply]);
    await migrateDatabase(db, migrations);

    const service = createFinanceConversationService({ db });
    const history = await service.history(owner);
    expect(history.messages.map((m) => m.id)).toEqual([answer, note, reply]);
    expect(await service.messageReceipt(owner, "note")).toEqual(history.messages[1]);
    expect(await service.messageReceipt(other, "note")).toMatchObject({ id: foreign });
    expect(history.messages[0]).toMatchObject({ caseId, recordRefs: refs });
    expect(history.messages[2]).toMatchObject({ runId, sourceMessageIds: sources });
    const members = await pool.query(
      `SELECT message_id, delivered_at, acknowledged_at
       FROM finance_conversation_batch_messages WHERE user_id=$1 AND run_id=$2 ORDER BY message_id`,
      [owner, runId],
    );
    expect(members.rows).toEqual([
      { message_id: note, delivered_at: new Date(stamp), acknowledged_at: null },
      { message_id: answer, delivered_at: new Date(stamp), acknowledged_at: new Date(stamp) },
    ]);
    const page = await service.pageBatch(agent, runId);
    expect(page.batch).toMatchObject({
      runId,
      cutoffSequence: "2",
      automationScheduleId: scheduleId,
    });
    expect(page.messages).toEqual(history.messages.slice(0, 2));
    const input = { runId, text: "Noted", idempotencyKey: "reply", sourceMessageIds: sources };
    expect(await service.reply(agent, input)).toEqual(history.messages[2]);
    await expect(
      service.reply(agent, { ...input, sourceMessageIds: [answer, note] }),
    ).rejects.toMatchObject({ code: "conflict" });
    expect(await createFinanceConversationUnreadService({ db }).readUnread(owner)).toEqual({
      readThroughSequence: "2",
      latestAgentSequence: "3",
      unreadCount: "1",
    });

    // Deletion clears both case FKs. The retained reference still proves the original answer.
    await pool.query("DELETE FROM finance_review_cases WHERE id=$1", [caseId]);
    const replay = await db.transaction((tx) =>
      recordFinanceConversationAcceptedAnswer(tx, {
        userId: owner,
        operationId,
        caseId,
        transactionId,
        text: "Lunch",
        recordedAt: new Date(stamp),
      }),
    );
    expect(replay).toMatchObject({ id: answer, sourceOperationId: operationId, caseId: null });
    expect(await service.history(owner)).toEqual(history);

    // Only a fresh reply carries the verified host. The same host replaying an archived
    // reply cannot turn the historical run binding into evidence of who answered.
    const fresh = await service.reply(agent, {
      ...input,
      text: "Follow-up",
      idempotencyKey: "follow-up",
      sourceMessageIds: [note],
    });
    expect(fresh.sequence).toBe("4");
    const channel = await db.transaction((tx) => workspaceChat(tx, owner, "finances").history());
    expect(channel.messages.find((m) => m.id === reply)).toMatchObject({ answeredBy: null });
    expect(channel.messages.find((m) => m.id === fresh.id)).toMatchObject({
      answeredBy: "Conversation on Codex",
    });
    await resumeTurn(turn);
    expect((await pool.query(parity)).rows).toMatchObject([
      {
        archived_owners: "2",
        archived_messages: "6",
        affected_owners: "0",
        outbox_pending: "0",
      },
    ]);
  }, 30_000);
});
