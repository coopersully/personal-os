import type { Database } from "@personal-os/database";

function isSerializationFailure(error: unknown): boolean {
  let current = error;
  while (typeof current === "object" && current !== null) {
    if ("code" in current && (current as { code?: unknown }).code === "40001") return true;
    current = "cause" in current ? (current as { cause?: unknown }).cause : undefined;
  }
  return false;
}

export async function retrySerializationFailure<Result>(
  db: Database,
  operation: (executor: Parameters<Parameters<Database["transaction"]>[0]>[0]) => Promise<Result>,
  maxAttempts: number,
): Promise<Result> {
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      return await db.transaction(operation, { isolationLevel: "repeatable read" });
    } catch (error) {
      if (!isSerializationFailure(error) || attempt === maxAttempts - 1) throw error;
    }
  }
  throw new Error("Unreachable serialization retry state.");
}
