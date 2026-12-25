import { knowledgeFailureFields } from "./knowledge/workflow-memory.js";

/** The database's own reason for a failure: names from the schema, never a stored value. */
function databaseReason(error: unknown) {
  const cause = error instanceof Error ? error.cause : undefined;
  if (typeof cause !== "object" || cause === null) return {};
  const { code, constraint } = cause as { code?: unknown; constraint?: unknown };
  return {
    ...(typeof code === "string" ? { causeCode: code } : {}),
    ...(typeof constraint === "string" ? { constraint } : {}),
  };
}

/**
 * The log line for a failed background job. It leaves the message out, because a failed query's
 * message repeats every value it was given: mail, texts, phone numbers and amounts.
 */
export function jobFailureLine(job: string, error: unknown): string {
  const fields = { ...knowledgeFailureFields(error), ...databaseReason(error) };
  return `[personal-os] ${job} failed: ${JSON.stringify(fields)}\n`;
}
