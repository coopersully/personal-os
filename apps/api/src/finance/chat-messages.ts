import { randomUUID } from "node:crypto";
import {
  type Database,
  financeChatDeferredPosts,
  financeChatMessageFacts,
  financeChatMessages,
  financeReviewCases,
  workspaceChatMessages,
} from "@personal-os/database";
import type { FinanceConversationSendInput } from "@personal-os/domain";
import { and, asc, eq, inArray, lte, sql } from "drizzle-orm";
import { enqueueNativePushEvent } from "../notifications/native-push-service.js";
import { sqlState } from "./channel-outbox.js";

type Writer = Pick<Database, "insert" | "delete">;

/** One Finance chat message as Finance reads it: the channel row plus its Finance facts. */
export type FinanceChatMessage = typeof financeChatMessages.$inferSelect;

export type FinanceChatMessageInsert = {
  id?: string;
  userId: string;
  sequence: bigint;
  authorKind: "user" | "agent";
  text: string;
  caseId?: string | null;
  caseOwnerId?: string | null;
  recordRefs?: FinanceConversationSendInput["recordRefs"];
  /** Supplied only by a verified turn or run at reply commit, never by the message sender. */
  replyScheduleId?: string;
  sourceMessageIds?: string[];
  runId?: string | null;
  sourceOperationId?: string | null;
  idempotencyKey: string;
  createdAt: Date;
};

/**
 * The length Finance chat limits, as PostgreSQL's `length(btrim(text))` counts it: only ASCII
 * spaces are trimmed from both ends, and characters are Unicode code points.
 */
export const financeChatTextLength = (text: string) => [...text.replace(/^ +| +$/g, "")].length;

const channelAuthor = (author: "user" | "agent") =>
  author === "user" ? ("person" as const) : ("agent" as const);

/**
 * Leaves out a question nohmi asked that no longer needs an answer: its review closed without the
 * person writing back, or it was about matching a move between their own accounts. Otherwise months
 * of settled questions bury the conversation. Anything the person replied to stays with its reply.
 * A group of decisions goes too, once every entry in it changed some other way: approving it could
 * no longer do anything. One the person approved stays, with what came of it.
 */
export function worthShowing(ownerId: string) {
  const m = financeChatMessages;
  return sql`not (${m.authorKind} = 'agent' and ${m.sourceOperationId} is not null
    and ${m.caseId} is not null
    and ${m.caseId} not in (select open_case.id from ${financeReviewCases} open_case
      where open_case.user_id = ${ownerId}::uuid and open_case.status in ('open', 'deferred')
        and open_case.reason <> 'possible_transfer')
    and ${m.caseId} not in (select reply.case_id from ${financeChatMessages} reply
      where reply.user_id = ${ownerId}::uuid and reply.author_kind = 'user'
        and reply.case_id is not null))
    and not (${m.authorKind} = 'agent' and ${m.recordRefs} @> '[{"kind":"review_batch"}]'::jsonb
      and not exists (select 1
        from jsonb_array_elements(${m.recordRefs}) ref
        join finance_review_batch_runs batch
          on batch.user_id = ${ownerId}::uuid and batch.id::text = ref->>'id'
        cross join lateral jsonb_array_elements(batch.manifest) entry
        where ref->>'kind' = 'review_batch'
          and (exists (select 1 from finance_review_batch_approvals approval
              where approval.user_id = batch.user_id and approval.batch_id = batch.id)
            or exists (select 1 from finance_active_transactions item
              where item.user_id = batch.user_id
                and item.id::text = coalesce(entry->'decision', entry)->>'transactionId'
                and item.contextual_revision::text =
                  coalesce(entry->'decision', entry)->>'expectedTransactionRevision'))))`;
}

/** The view's columns as a nested selection, e.g. `select({ message: financeChatMessageFields })`. */
export const financeChatMessageFields = {
  id: financeChatMessages.id,
  userId: financeChatMessages.userId,
  sequence: financeChatMessages.sequence,
  authorKind: financeChatMessages.authorKind,
  text: financeChatMessages.text,
  caseId: financeChatMessages.caseId,
  caseOwnerId: financeChatMessages.caseOwnerId,
  recordRefs: financeChatMessages.recordRefs,
  sourceMessageIds: financeChatMessages.sourceMessageIds,
  runId: financeChatMessages.runId,
  sourceOperationId: financeChatMessages.sourceOperationId,
  idempotencyKey: financeChatMessages.idempotencyKey,
  createdAt: financeChatMessages.createdAt,
};

/**
 * Stores Finance chat messages in the shared Finance channel with their Finance facts. Finance
 * keeps its own idempotency, sequence and operation uniqueness on the facts. With
 * `onConflict: "nothing"` a message whose facts collide is skipped, and its just-written channel
 * row is removed in the same transaction, so the channel never holds a Finance message without
 * facts. Returns the stored messages in input order.
 */
export async function insertFinanceChatMessages(
  tx: Writer,
  values: FinanceChatMessageInsert[],
  options: { onConflict?: "nothing" } = {},
): Promise<FinanceChatMessage[]> {
  if (!values.length) return [];
  const rows = values.map((value) => ({ ...value, id: value.id ?? randomUUID() }));
  for (const row of rows) {
    const length = financeChatTextLength(row.text);
    if (length < 1 || length > 10000)
      throw Object.assign(new Error("A Finance chat message needs 1 to 10000 characters."), {
        code: "23514",
      });
  }
  const channel = tx.insert(workspaceChatMessages).values(
    rows.map((row) => ({
      userId: row.userId,
      workspace: "finances",
      id: row.id,
      body: row.text,
      authorKind: channelAuthor(row.authorKind),
      deliveryHostId: row.authorKind === "agent" ? (row.replyScheduleId ?? null) : null,
      recordRefs: row.recordRefs ?? [],
      createdAt: row.createdAt,
    })),
  );
  const written = await (options.onConflict === "nothing"
    ? channel.onConflictDoNothing()
    : channel
  ).returning({ userId: workspaceChatMessages.userId, id: workspaceChatMessages.id });
  const writtenIds = new Set(written.map((row) => `${row.userId}:${row.id}`));
  const candidates = rows.filter((row) => writtenIds.has(`${row.userId}:${row.id}`));
  if (!candidates.length) return [];
  const facts = tx.insert(financeChatMessageFacts).values(
    candidates.map((row) => ({
      userId: row.userId,
      workspace: "finances" as const,
      id: row.id,
      sequence: row.sequence,
      authorKind: row.authorKind,
      caseId: row.caseId ?? null,
      caseOwnerId: row.caseOwnerId ?? null,
      sourceMessageIds: row.sourceMessageIds ?? [],
      runId: row.runId ?? null,
      sourceOperationId: row.sourceOperationId ?? null,
      idempotencyKey: row.idempotencyKey,
    })),
  );
  const kept = await (options.onConflict === "nothing"
    ? facts.onConflictDoNothing()
    : facts
  ).returning({ userId: financeChatMessageFacts.userId, id: financeChatMessageFacts.id });
  const keptIds = new Set(kept.map((row) => `${row.userId}:${row.id}`));
  const skipped = candidates.filter((row) => !keptIds.has(`${row.userId}:${row.id}`));
  for (const row of skipped)
    await tx
      .delete(workspaceChatMessages)
      .where(
        and(
          eq(workspaceChatMessages.userId, row.userId),
          eq(workspaceChatMessages.workspace, "finances"),
          eq(workspaceChatMessages.id, row.id),
        ),
      );
  // A JavaScript Date already has the channel's millisecond precision, so the stored row equals
  // its input.
  return candidates
    .filter((row) => keptIds.has(`${row.userId}:${row.id}`))
    .map((row) => ({
      id: row.id,
      userId: row.userId,
      sequence: row.sequence,
      authorKind: row.authorKind,
      text: row.text,
      caseId: row.caseId ?? null,
      caseOwnerId: row.caseOwnerId ?? null,
      recordRefs: row.recordRefs ?? [],
      sourceMessageIds: row.sourceMessageIds ?? [],
      runId: row.runId ?? null,
      sourceOperationId: row.sourceOperationId ?? null,
      idempotencyKey: row.idempotencyKey,
      createdAt: row.createdAt,
    }));
}

export async function insertFinanceChatMessage(
  tx: Writer,
  value: FinanceChatMessageInsert,
  options: { onConflict?: "nothing" } = {},
): Promise<FinanceChatMessage | undefined> {
  const [row] = await insertFinanceChatMessages(tx, [value], options);
  return row;
}

/** Allocates the owner's next Finance chat sequence under the conversation row lock. */
export async function nextFinanceChatSequence(
  tx: Pick<Database, "execute">,
  userId: string,
): Promise<bigint> {
  const result = await tx.execute<{ next_sequence: string }>(sql`
    INSERT INTO finance_conversations (user_id, next_sequence) VALUES (${userId}::uuid, 1)
    ON CONFLICT (user_id) DO UPDATE SET next_sequence = finance_conversations.next_sequence + 1
    RETURNING next_sequence`);
  // An upsert with RETURNING always yields exactly one row.
  const [row] = result.rows as [{ next_sequence: string }];
  return BigInt(row.next_sequence);
}

/**
 * Queues an agent post that must not wait on the shared channel, inside the caller's transaction.
 * The message id is reserved now so the caller can record it; `postDeferredFinanceChatMessages`
 * stores it later. Returns null, reserving nothing, when a post with this key is already queued
 * or already in the chat (where the post would be dropped).
 */
export async function deferFinanceChatPost(
  tx: Pick<Database, "insert" | "select">,
  input: {
    userId: string;
    text: string;
    recordRefs: FinanceConversationSendInput["recordRefs"];
    idempotencyKey: string;
    createdAt: Date;
  },
): Promise<string | null> {
  // Reads only Finance-owned facts, so it never waits on the shared channel.
  const [posted] = await tx
    .select({ id: financeChatMessageFacts.id })
    .from(financeChatMessageFacts)
    .where(
      and(
        eq(financeChatMessageFacts.userId, input.userId),
        eq(financeChatMessageFacts.authorKind, "agent"),
        eq(financeChatMessageFacts.idempotencyKey, input.idempotencyKey),
      ),
    )
    .limit(1);
  if (posted) return null;
  const [row] = await tx
    .insert(financeChatDeferredPosts)
    .values({ ...input, id: randomUUID(), authorKind: "agent", nextAttemptAt: input.createdAt })
    .onConflictDoNothing()
    .returning({ id: financeChatDeferredPosts.id });
  return row?.id ?? null;
}

/** `rescheduled` counts posts that failed this time and wait for a later attempt. */
export type FinanceChatDeferredPostResult = { posted: number; rescheduled: number };

const LOCK_TIMEOUT = "2s";
const STATEMENT_TIMEOUT = "5s";

/**
 * Posts queued Finance chat messages to the shared channel, each in its own short transaction with
 * bounded lock waits. A failure only delays the post: it backs off (15 s doubling, capped at one
 * hour) and records the SQLSTATE, never content. A post whose key is already in the chat is
 * dropped without a second message or notification.
 */
export async function postDeferredFinanceChatMessages(input: {
  db: Database;
  now?: () => Date;
  limit?: number;
  userId?: string;
  ids?: string[];
  signal?: AbortSignal;
}): Promise<FinanceChatDeferredPostResult> {
  const now = input.now ?? (() => new Date());
  const limit = Math.max(1, Math.min(input.limit ?? 100, 500));
  const result: FinanceChatDeferredPostResult = { posted: 0, rescheduled: 0 };
  if (input.ids && !input.ids.length) return result;
  const due = await input.db
    .select({ userId: financeChatDeferredPosts.userId, id: financeChatDeferredPosts.id })
    .from(financeChatDeferredPosts)
    .where(
      and(
        lte(financeChatDeferredPosts.nextAttemptAt, now()),
        input.userId ? eq(financeChatDeferredPosts.userId, input.userId) : undefined,
        input.ids ? inArray(financeChatDeferredPosts.id, input.ids) : undefined,
      ),
    )
    .orderBy(asc(financeChatDeferredPosts.nextAttemptAt), asc(financeChatDeferredPosts.id))
    .limit(limit);
  for (const row of due) {
    if (input.signal?.aborted) break;
    const key = and(
      eq(financeChatDeferredPosts.userId, row.userId),
      eq(financeChatDeferredPosts.id, row.id),
    );
    try {
      const posted = await input.db.transaction(async (tx) => {
        await tx.execute(sql.raw(`SET LOCAL lock_timeout = '${LOCK_TIMEOUT}'`));
        await tx.execute(sql.raw(`SET LOCAL statement_timeout = '${STATEMENT_TIMEOUT}'`));
        const [claimed] = await tx
          .select()
          .from(financeChatDeferredPosts)
          .where(and(key, lte(financeChatDeferredPosts.nextAttemptAt, now())))
          .for("update", { skipLocked: true });
        if (!claimed) return false;
        const message = await insertFinanceChatMessage(
          tx,
          {
            id: claimed.id,
            userId: claimed.userId,
            sequence: await nextFinanceChatSequence(tx, claimed.userId),
            authorKind: claimed.authorKind,
            text: claimed.text,
            recordRefs: claimed.recordRefs,
            idempotencyKey: claimed.idempotencyKey,
            createdAt: now(),
          },
          { onConflict: "nothing" },
        );
        if (message)
          await enqueueNativePushEvent(tx, {
            userId: message.userId,
            sourceId: message.id,
            kind: "reply",
            sourceRevision: "1",
            createdAt: message.createdAt,
          });
        await tx.delete(financeChatDeferredPosts).where(key);
        return true;
      });
      if (posted) result.posted += 1;
    } catch (error) {
      result.rescheduled += 1;
      await input.db
        .update(financeChatDeferredPosts)
        .set({
          attempts: sql`${financeChatDeferredPosts.attempts} + 1`,
          lastErrorCode: sqlState(error),
          nextAttemptAt: sql`${now()}::timestamptz + make_interval(secs => least(3600, 15 * power(2, least(${financeChatDeferredPosts.attempts}, 8))))`,
        })
        .where(key)
        .catch(() => undefined);
    }
  }
  return result;
}
