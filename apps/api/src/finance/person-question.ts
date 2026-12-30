import { agentProfileFields, type FinanceQuestion, personAnswerField } from "@personal-os/domain";
import { type SQL, sql } from "drizzle-orm";

/**
 * The stored form of `personCanAnswerFinanceQuestion`, negated: true for a pending question that
 * only an agent can answer. `row` is an alias of finance_agent_action_reviews.
 */
export const agentOnlyQuestion = (row: string): SQL => {
  const question = sql.raw(`${row}.private_payload->'question'`);
  const fields = sql`CASE WHEN jsonb_typeof(${question}->'expectedAnswer') = 'array'
    THEN ${question}->'expectedAnswer' ELSE '[]'::jsonb END`;
  const agentFields = sql.join(
    agentProfileFields.map((name) => sql`${name}`),
    sql`, `,
  );
  return sql`(${sql.raw(row)}.action_kind = 'question' AND (
    jsonb_array_length(${fields}) = 0 OR EXISTS (
      SELECT 1 FROM jsonb_array_elements(${fields}) field
      WHERE field->>'required' = 'true'
        AND NOT (field->>'name' = ${personAnswerField} AND ${question}->>'actionKind' = 'reimbursement')
        AND (field->>'type' IN ('object', 'object_array') OR NOT (
          field->>'name' = ${personAnswerField}
          OR (${question}->>'actionKind' = 'profile' AND field->>'name' NOT IN (${agentFields}))
        ))
    )
  ))`;
};

/** What a missing profile fact is, in the person's words. */
const profilePrompts: Record<string, string> = {
  dependents: "How many people depend on your income?",
  employer: "Who do you work for?",
  employmentType: "How do you work?",
  expectedNetPay: "How much lands in your account each payday?",
  grossAnnualIncome: "How much do you earn a year before tax?",
  householdSize: "How many people live in your home?",
  housingStatus: "Do you rent or own your home?",
  investmentRiskCapacity: "How much could you afford to lose on investments?",
  investmentRiskWillingness: "How much risk are you comfortable with when you invest?",
  monthlyHousingCost: "How much does your home cost each month?",
  nextPayday: "When is your next payday?",
  payAccountId: "Which account does your pay go into?",
  payFrequency: "How often are you paid?",
  reserveTargetMonths: "How many months of spending do you want to keep in reserve?",
  role: "What is your job?",
};

/** A plain question for a fact the person knows; anything else is the agent's to answer. */
export const profileQuestionPrompt = (question: Pick<FinanceQuestion, "expectedAnswer">) =>
  profilePrompts[question.expectedAnswer[0]?.name ?? ""];
