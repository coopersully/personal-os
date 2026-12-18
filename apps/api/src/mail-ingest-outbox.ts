import { randomUUID } from "node:crypto";
import { type Database, mailIngestOutbox } from "@personal-os/database";
import {
  MAIL_MESSAGE_INGESTED_SCHEMA_VERSION,
  type MailAddress,
  type MailAuthenticationEvidence,
  type MailboxRole,
  type MailIngestProvider,
  type MailMessageIngestedConsumer,
  type MailMessageIngestedEvent,
  mailIngestTextBody,
  mailMessageIngestedEventSchema,
  mailProviderAuthentication,
} from "@personal-os/domain";
import { and, eq, inArray, lt, sql } from "drizzle-orm";

type DatabaseTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** Mail stays the only writer of Mail tables; consumers receive only this payload. */
export const MAIL_INGEST_OUTBOX_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
export const MAIL_INGEST_CLAIM_LEASE_MS = 5 * 60 * 1000;
export const MAIL_INGEST_CONSUMER_TIMEOUT_MS = 30_000;
export const MAIL_INGEST_MAX_ATTEMPTS = 10;
/** Lease time kept back so the last row's fenced write lands before the claim can expire. */
export const MAIL_INGEST_CLAIM_MARGIN_MS = 30_000;
const RETRY_DELAYS_MS = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000] as const;
const PRUNE_BATCH = 1_000;

const NON_INBOUND_ROLES = new Set<MailboxRole>(["sent", "drafts", "spam", "trash"]);

export type IngestCandidateMessage = {
  authenticationResults?: string[];
  authenticationEvidence?: MailAuthenticationEvidence;
  bodyHtml?: string | null;
  bodyText: string;
  cc: MailAddress[];
  deliveredTo?: string | null;
  from: MailAddress;
  mailboxIds?: string[];
  messageId?: string | null;
  providerRevision?: string | null;
  receivedAt: Date;
  remoteMessageId: string;
  to: MailAddress[];
};

/**
 * Inbound means another sender's message that landed somewhere other than Sent, Drafts, Spam or
 * Trash. A message with no known mailbox membership is treated as inbound unless the account
 * itself sent it.
 */
export function isInboundMailMessage(input: {
  accountAddress: string | null;
  mailboxRoles: ReadonlyMap<string, MailboxRole>;
  message: Pick<IngestCandidateMessage, "from" | "mailboxIds">;
}): boolean {
  const sender = input.message.from.address.trim().toLowerCase();
  if (input.accountAddress && sender === input.accountAddress.trim().toLowerCase()) return false;
  const mailboxIds = input.message.mailboxIds ?? [];
  if (mailboxIds.length === 0) return true;
  return mailboxIds.some((id) => {
    const role = input.mailboxRoles.get(id);
    return role === undefined || !NON_INBOUND_ROLES.has(role);
  });
}

export function buildMailMessageIngestedEvent(input: {
  accountAddress: string | null;
  accountId: string;
  /** The receiving server's authserv-id(s), for a provider nohmi has no fixed name for. */
  authservIds?: readonly string[];
  message: IngestCandidateMessage;
  messageId: string;
  ownerId: string;
  provider: MailIngestProvider;
  subject: string;
  threadId: string;
}): MailMessageIngestedEvent {
  const recipients = [
    ...new Set(
      [...input.message.to, ...input.message.cc]
        .map((address) => address.address.trim().toLowerCase())
        .filter((address) => address && address.length <= 512),
    ),
  ].slice(0, 500);
  const deliveredTo = (input.message.deliveredTo ?? input.accountAddress ?? "")
    .trim()
    .toLowerCase();
  const name = input.message.from.name?.trim();
  return mailMessageIngestedEventSchema.parse({
    accountId: input.accountId,
    authentication: mailProviderAuthentication(
      input.provider,
      input.message.authenticationEvidence,
      input.authservIds,
    ),
    ...(deliveredTo ? { deliveredTo: deliveredTo.slice(0, 512) } : {}),
    from: {
      address: input.message.from.address.trim().toLowerCase().slice(0, 512),
      ...(name ? { name: name.slice(0, 512) } : {}),
    },
    messageId: input.messageId,
    ownerId: input.ownerId,
    provider: input.provider,
    providerRevision: input.message.providerRevision?.slice(0, 512) ?? null,
    receivedAt: (Number.isNaN(input.message.receivedAt.getTime())
      ? new Date(0)
      : input.message.receivedAt
    ).toISOString(),
    schemaVersion: MAIL_MESSAGE_INGESTED_SCHEMA_VERSION,
    subject: input.subject.slice(0, 2_000),
    textBody: mailIngestTextBody({
      bodyHtml: input.message.bodyHtml ?? null,
      bodyText: input.message.bodyText,
    }),
    threadId: input.threadId,
    to: recipients,
  });
}

/** The account-scoped identity that keeps a moved or re-projected message from re-announcing. */
export function mailIngestDedupeKey(
  message: Pick<IngestCandidateMessage, "messageId" | "remoteMessageId">,
) {
  const rfc = message.messageId?.trim().toLowerCase();
  return rfc ? `rfc822:${rfc.slice(0, 900)}` : `remote:${message.remoteMessageId.slice(0, 900)}`;
}

/** Writes the outbox row inside the projection transaction that first stored the message. */
export async function enqueueMailMessageIngested(
  transaction: DatabaseTransaction,
  input: { event: MailMessageIngestedEvent; dedupeKey: string; now: Date },
): Promise<boolean> {
  const inserted = await transaction
    .insert(mailIngestOutbox)
    .values({
      accountId: input.event.accountId,
      availableAt: input.now,
      createdAt: input.now,
      dedupeKey: input.dedupeKey,
      messageId: input.event.messageId,
      payload: input.event,
      schemaVersion: input.event.schemaVersion,
      updatedAt: input.now,
      userId: input.event.ownerId,
    })
    .onConflictDoNothing()
    .returning({ id: mailIngestOutbox.id });
  return inserted.length > 0;
}

export type MailIngestDrainResult = {
  claimed: number;
  delivered: number;
  failed: number;
  pruned: number;
  retried: number;
};

/**
 * Delivers due outbox rows to every registered consumer, at least once. A row is delivered only
 * after every consumer accepts it; any failure retries the whole row later, so consumers must
 * dedupe on `messageId`. Without a registered consumer, rows wait (bounded by retention) so a
 * consumer that ships later still receives recent mail.
 */
export async function drainMailIngestOutbox(input: {
  consumers: readonly MailMessageIngestedConsumer[];
  consumerTimeoutMs?: number;
  db: Database;
  limit?: number;
  log?: (entry: {
    code: "mail_ingest_delivery_failed" | "mail_ingest_delivery_retry";
    consumer?: string;
    outboxId: string;
  }) => void;
  now?: () => Date;
  signal?: AbortSignal;
}): Promise<MailIngestDrainResult> {
  const now = input.now ?? (() => new Date());
  const result: MailIngestDrainResult = {
    claimed: 0,
    delivered: 0,
    failed: 0,
    pruned: 0,
    retried: 0,
  };
  result.pruned = await pruneMailIngestOutbox(input.db, now());
  if (input.consumers.length === 0 || input.signal?.aborted) return result;

  // Every claimed row must finish inside the lease, or another drain could claim it and deliver
  // it twice. Each row can take every consumer's full timeout, so the batch is sized to fit.
  const budgetMs = MAIL_INGEST_CLAIM_LEASE_MS - MAIL_INGEST_CLAIM_MARGIN_MS;
  const consumerTimeoutMs = Math.max(
    1,
    Math.min(
      input.consumerTimeoutMs ?? MAIL_INGEST_CONSUMER_TIMEOUT_MS,
      Math.floor(budgetMs / input.consumers.length),
    ),
  );
  const rowBudgetMs = consumerTimeoutMs * input.consumers.length;
  const claimId = randomUUID();
  const claimedAt = now();
  const deadline = claimedAt.getTime() + budgetMs;
  const limit = Math.max(1, Math.min(input.limit ?? 50, 200, Math.floor(budgetMs / rowBudgetMs)));
  const claimed = await input.db
    .update(mailIngestOutbox)
    .set({
      claimExpiresAt: new Date(claimedAt.getTime() + MAIL_INGEST_CLAIM_LEASE_MS),
      claimId,
      updatedAt: claimedAt,
    })
    .where(
      inArray(
        mailIngestOutbox.id,
        sql`(
          SELECT ${mailIngestOutbox.id} FROM ${mailIngestOutbox}
          WHERE ${mailIngestOutbox.status} = 'pending'
            AND ${mailIngestOutbox.availableAt} <= ${claimedAt}
            AND (${mailIngestOutbox.claimId} IS NULL OR ${mailIngestOutbox.claimExpiresAt} < ${claimedAt})
          ORDER BY ${mailIngestOutbox.availableAt}, ${mailIngestOutbox.id}
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED
        )`,
      ),
    )
    .returning();
  result.claimed = claimed.length;

  for (const row of claimed) {
    // A row that might not finish before the lease ends goes back for the next drain.
    if (input.signal?.aborted || now().getTime() + rowBudgetMs > deadline) {
      await releaseClaim(input.db, row.id, claimId, now());
      continue;
    }
    const parsed = mailMessageIngestedEventSchema.safeParse(row.payload);
    let failureCode: string | null = parsed.success ? null : "invalid_payload";
    let failedConsumer: string | undefined;
    if (parsed.success) {
      for (const consumer of input.consumers) {
        try {
          await withTimeout(
            consumer.onMailMessageIngested(mailIngestEventForDispatch(parsed.data)),
            consumerTimeoutMs,
          );
        } catch {
          failureCode = "consumer_failed";
          failedConsumer = consumer.name;
          break;
        }
      }
    }
    const finishedAt = now();
    const fence = and(eq(mailIngestOutbox.id, row.id), eq(mailIngestOutbox.claimId, claimId));
    // Counts and logs only what this drain's claim actually wrote; a row whose claim was lost
    // belongs to whichever drain holds it now.
    if (!failureCode) {
      const written = await input.db
        .update(mailIngestOutbox)
        .set({
          attemptCount: row.attemptCount + 1,
          claimExpiresAt: null,
          claimId: null,
          deliveredAt: finishedAt,
          lastErrorCode: null,
          status: "delivered",
          updatedAt: finishedAt,
        })
        .where(fence)
        .returning({ id: mailIngestOutbox.id });
      if (written.length) result.delivered += 1;
      continue;
    }
    const attempts = row.attemptCount + 1;
    const terminal = failureCode === "invalid_payload" || attempts >= MAIL_INGEST_MAX_ATTEMPTS;
    const errorCode = failedConsumer
      ? `${failureCode}:${failedConsumer}`.slice(0, 200)
      : failureCode;
    const written = await input.db
      .update(mailIngestOutbox)
      .set({
        attemptCount: attempts,
        availableAt: new Date(finishedAt.getTime() + retryDelayMs(attempts)),
        claimExpiresAt: null,
        claimId: null,
        lastErrorCode: errorCode,
        status: terminal ? "failed" : "pending",
        updatedAt: finishedAt,
      })
      .where(fence)
      .returning({ id: mailIngestOutbox.id });
    if (!written.length) continue;
    input.log?.({
      code: terminal ? "mail_ingest_delivery_failed" : "mail_ingest_delivery_retry",
      ...(failedConsumer ? { consumer: failedConsumer } : {}),
      outboxId: row.id,
    });
    if (terminal) result.failed += 1;
    else result.retried += 1;
  }
  return result;
}

/** Version 1 stored verdicts inferred from raw headers. Preserve mail and identity on replay,
 * but never allow those legacy verdicts to create a financial signal. Version 2 producers
 * require connector attestation. Upgrade every producer/drainer before activating consumers;
 * older strict readers cannot understand version 2. No consumer is currently configured.
 */
export function mailIngestEventForDispatch(
  event: MailMessageIngestedEvent,
): MailMessageIngestedEvent {
  return event.schemaVersion === 1
    ? { ...event, authentication: { dkim: "unknown", dmarc: "unknown", spf: "unknown" } }
    : event;
}

export function retryDelayMs(attempt: number): number {
  return RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length) - 1] ?? RETRY_DELAYS_MS[0];
}

async function releaseClaim(db: Database, id: string, claimId: string, at: Date) {
  await db
    .update(mailIngestOutbox)
    .set({ claimExpiresAt: null, claimId: null, updatedAt: at })
    .where(and(eq(mailIngestOutbox.id, id), eq(mailIngestOutbox.claimId, claimId)));
}

/** Drops rows past retention in bounded batches, whatever their state. */
export async function pruneMailIngestOutbox(db: Database, at: Date): Promise<number> {
  const cutoff = new Date(at.getTime() - MAIL_INGEST_OUTBOX_RETENTION_MS);
  const removed = await db
    .delete(mailIngestOutbox)
    .where(
      inArray(
        mailIngestOutbox.id,
        db
          .select({ id: mailIngestOutbox.id })
          .from(mailIngestOutbox)
          .where(lt(mailIngestOutbox.createdAt, cutoff))
          .limit(PRUNE_BATCH),
      ),
    )
    .returning({ id: mailIngestOutbox.id });
  return removed.length;
}

async function withTimeout<T>(pending: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      pending,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error("Mail ingest consumer timed out.")), timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
