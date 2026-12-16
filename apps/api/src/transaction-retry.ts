import type { Database } from "@personal-os/database";

function isTransactionRollback(error: unknown): boolean {
  let current = error;
  const seen = new Set<unknown>();
  while (typeof current === "object" && current !== null && !seen.has(current)) {
    seen.add(current);
    // PostgreSQL explicitly aborted this transaction (serialization failure or deadlock).
    if ("code" in current && (current.code === "40001" || current.code === "40P01")) return true;
    current = "cause" in current ? current.cause : undefined;
  }
  return false;
}

/** Replay the entire transaction only. The caller must keep side effects and mutable state
 * outside it or recreate them per attempt. Never retry an unknown commit outcome. */
export async function transactionWithRetry<Result>(
  db: Database,
  operation: (executor: Parameters<Parameters<Database["transaction"]>[0]>[0]) => Promise<Result>,
  isolationLevel: "repeatable read" | "read committed" = "read committed",
): Promise<Result> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await db.transaction(operation, { isolationLevel });
    } catch (error) {
      if (!isTransactionRollback(error) || attempt === 3) throw error;
    }
  }
}
