import type { FinanceQuestion } from "../finance.js";

/** The name of the one answer a person gives in plain words or choices. */
export const personAnswerField = "answer";
/** Profile fields only an agent fills in: they version the change, not describe the person. */
export const agentProfileFields = ["effectiveDate", "expectedVersion", "idempotencyKey"] as const;
const agentFields: ReadonlySet<string> = new Set(agentProfileFields);

/**
 * Whether a person could answer this Finance question. An agent whose change was refused gets a
 * question back asking for record ids, a list of changes or a fresh read. That one is the agent's
 * to answer: it stays in the agent's list and never becomes a decision, a count or a notification.
 * A person is asked for a fact about themselves, about money owed back, or for one plain answer.
 */
export function personCanAnswerFinanceQuestion(
  question: Pick<FinanceQuestion, "actionKind" | "expectedAnswer">,
): boolean {
  const { actionKind, expectedAnswer = [] } = question;
  return (
    expectedAnswer.length > 0 &&
    expectedAnswer.every((field) => {
      if (!field.required) return true;
      // A reimbursement's answer is an object the app builds from plain choices.
      if (field.name === personAnswerField && actionKind === "reimbursement") return true;
      if (field.type === "object" || field.type === "object_array") return false;
      return (
        field.name === personAnswerField ||
        (actionKind === "profile" && !agentFields.has(field.name))
      );
    })
  );
}
