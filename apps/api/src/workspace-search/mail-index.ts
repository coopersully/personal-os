import type { DatabaseClient } from "@personal-os/database";

const index = "mail_messages_search_idx";

/**
 * Builds the index Mail search looks words up in, once per database. It takes minutes on a full
 * mailbox, longer than a start may take, so it is built while the app runs instead of in a
 * migration. Until it is ready, a search that runs out of time answers from subjects and people.
 */
export async function ensureMailSearchIndex(
  pool: DatabaseClient["pool"],
  signal: AbortSignal,
): Promise<"built" | "ready" | "busy"> {
  signal.throwIfAborted();
  const client = await pool.connect();
  let cancel: (() => void) | undefined;
  try {
    const { rows } = await client.query<{ acquired: boolean; pid: number }>(
      "SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS acquired, pg_backend_pid() AS pid",
      [index],
    );
    if (!rows[0]?.acquired) return "busy";
    const found = await client.query<{ valid: boolean }>(
      "SELECT indisvalid AS valid FROM pg_index WHERE indexrelid = to_regclass($1)",
      [index],
    );
    if (found.rows[0]?.valid) return "ready";
    const { pid } = rows[0];
    cancel = () => void pool.query("SELECT pg_cancel_backend($1)", [pid]).catch(() => undefined);
    signal.addEventListener("abort", cancel, { once: true });
    signal.throwIfAborted();
    await client.query("SET statement_timeout = 0");
    await client.query("SET maintenance_work_mem = '128MB'");
    await client.query("CREATE EXTENSION IF NOT EXISTS pg_trgm");
    // A build that was cut short leaves an index PostgreSQL keeps updating but never reads.
    if (found.rows.length) await client.query(`DROP INDEX CONCURRENTLY ${index}`);
    await client.query(
      `CREATE INDEX CONCURRENTLY ${index} ON mail_messages USING gin (body_text gin_trgm_ops, (from_address::text) gin_trgm_ops, (to_addresses::text) gin_trgm_ops)`,
    );
    return "built";
  } catch (error) {
    signal.throwIfAborted();
    throw error;
  } finally {
    if (cancel) signal.removeEventListener("abort", cancel);
    // The server notices a closed connection a moment later, so the lock is let go of first: a call
    // right after this one would find it taken.
    await client.query("SELECT pg_advisory_unlock_all()").catch(() => undefined);
    // Closing the connection drops its settings.
    client.release(true);
  }
}
