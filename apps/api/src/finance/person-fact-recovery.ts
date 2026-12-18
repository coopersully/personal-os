import type { Database } from "@personal-os/database";
import type { FinancePersonFactId } from "@personal-os/domain";
import { createFinancePersonFactQuestions } from "./person-fact-questions.js";
import { createFinancePersonFactsService } from "./person-facts-service.js";

/** Historical run gaps are actionable only while the owner still has an active missing question.
 * Reads never infer facts, reconcile questions or reset their expiration. */
export async function activeMissingFinancePersonFacts(
  db: Database,
  now: () => Date,
  userId: string,
  historical: readonly FinancePersonFactId[],
): Promise<FinancePersonFactId[]> {
  if (!historical.length) return [];
  const questions = createFinancePersonFactQuestions({ db, now });
  const current = await createFinancePersonFactsService({ db, now, questions }).read(userId);
  return historical.filter((fact) =>
    current.facts.some(
      (item) => item.fact === fact && item.state === "missing" && item.questionId !== null,
    ),
  );
}
