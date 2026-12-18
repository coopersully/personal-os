import { type Database, financeChannelOutbox } from "@personal-os/database";
import { and, asc, eq, lte, sql } from "drizzle-orm";

export type FinanceChannelOutboxDrainResult = {
  delivered: number;
  retried: number;
  /** Rows whose channel copy conflicts with a different existing record; kept for an operator. */
  conflicts: number;
};

const LOCK_TIMEOUT = "2s";
const STATEMENT_TIMEOUT = "5s";
const CONFLICT_RETRY_MS = 6 * 60 * 60_000;

/** The SQLSTATE of a database error, looking through wrapped causes; never its message. */
export function sqlState(error: unknown): string {
  let current: unknown = error;
  for (let depth = 0; current && depth < 4; depth += 1) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === "string" && /^[0-9A-Z]{5}$/.test(code)) return code;
    current = (current as { cause?: unknown }).cause;
  }
  return "unknown";
}

/**
 * Copies queued Finance messages into the shared Finance channel. Each row is delivered in its own
 * short transaction with bounded lock waits, so channel contention only delays delivery; the
 * Finance write that queued it has already committed. The projection is idempotent, so a row that
 * is copied but not removed (for example after a lost commit acknowledgment) replays safely.
 * Logs and stored errors carry SQLSTATE codes only, never message content.
 */
export async function drainFinanceChannelOutbox(input: {
  db: Database;
  limit?: number;
  now?: () => Date;
  userId?: string;
  signal?: AbortSignal;
}): Promise<FinanceChannelOutboxDrainResult> {
  const now = input.now ?? (() => new Date());
  const limit = Math.max(1, Math.min(input.limit ?? 100, 500));
  const result: FinanceChannelOutboxDrainResult = { delivered: 0, retried: 0, conflicts: 0 };
  const due = await input.db
    .select({ userId: financeChannelOutbox.userId, messageId: financeChannelOutbox.messageId })
    .from(financeChannelOutbox)
    .where(
      and(
        lte(financeChannelOutbox.nextAttemptAt, now()),
        input.userId ? eq(financeChannelOutbox.userId, input.userId) : undefined,
      ),
    )
    .orderBy(asc(financeChannelOutbox.nextAttemptAt), asc(financeChannelOutbox.messageId))
    .limit(limit);
  for (const row of due) {
    if (input.signal?.aborted) break;
    const key = and(
      eq(financeChannelOutbox.userId, row.userId),
      eq(financeChannelOutbox.messageId, row.messageId),
    );
    try {
      const delivered = await input.db.transaction(async (tx) => {
        await tx.execute(sql.raw(`SET LOCAL lock_timeout = '${LOCK_TIMEOUT}'`));
        await tx.execute(sql.raw(`SET LOCAL statement_timeout = '${STATEMENT_TIMEOUT}'`));
        // Another drain holding this row is already delivering it.
        const [claimed] = await tx
          .select({ attempts: financeChannelOutbox.attempts })
          .from(financeChannelOutbox)
          .where(and(key, lte(financeChannelOutbox.nextAttemptAt, now())))
          .for("update", { skipLocked: true });
        if (!claimed) return false;
        await tx.execute(sql`SELECT public.copy_finance_channel_message(${row.messageId}::uuid)`);
        await tx.delete(financeChannelOutbox).where(key);
        return true;
      });
      if (delivered) result.delivered += 1;
    } catch (error) {
      const code = sqlState(error);
      if (code === "23505") result.conflicts += 1;
      else result.retried += 1;
      await input.db
        .update(financeChannelOutbox)
        .set({
          attempts: sql`${financeChannelOutbox.attempts} + 1`,
          lastErrorCode: code,
          nextAttemptAt: sql`${now()}::timestamptz + make_interval(secs => ${
            code === "23505" ? CONFLICT_RETRY_MS / 1000 : 0
          } + least(3600, 15 * power(2, least(${financeChannelOutbox.attempts}, 8))))`,
        })
        .where(key)
        .catch(() => undefined);
    }
  }
  return result;
}
