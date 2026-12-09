/**
 * Which Finance questions deserve the person's attention. Questions are grouped by merchant, so
 * one answer settles every charge there; at most `limit` groups are asked, ranked by how much
 * money they move. A categorisation question that is too small to matter, or has gone unanswered
 * for `expiryDays`, is decided as an assumption nohmi labels and stops asking about. Questions
 * that are not about a category (a possible transfer, a duplicate, a refund) are never assumed.
 */
export const financeQuestionLimit = 3;
export const financeQuestionMaterialityCents = 2_500;
export const financeQuestionExpiryDays = 14;

const assumable = new Set(["ambiguous_merchant", "low_confidence", "one_time", "unknown_merchant"]);

export type FinanceQuestionCase = {
  id: string;
  merchantKey: string;
  reason: string;
  impactCents: number;
  firstSeenAt: string;
  /** The category nohmi would choose; without one there is nothing to assume. */
  suggestedCategoryId: string | null;
  /** The person already answered in words and nohmi owes the next step. */
  answered: boolean;
};

export type FinanceQuestionAssumption = { caseId: string; why: "expired" | "immaterial" };
export type FinanceQuestionGroup = { merchantKey: string; caseIds: string[]; impactCents: number };

export function planFinanceQuestionBudget(
  cases: readonly FinanceQuestionCase[],
  options: { now: string; limit?: number; materialityCents?: number; expiryDays?: number },
): {
  ask: FinanceQuestionGroup[];
  held: FinanceQuestionGroup[];
  assume: FinanceQuestionAssumption[];
  waiting: string[];
} {
  const limit = options.limit ?? financeQuestionLimit;
  const material = options.materialityCents ?? financeQuestionMaterialityCents;
  const expiry = (options.expiryDays ?? financeQuestionExpiryDays) * 86_400_000;
  const now = Date.parse(options.now);
  const assume: FinanceQuestionAssumption[] = [];
  const waiting: string[] = [];
  const groups = new Map<string, FinanceQuestionGroup>();
  for (const item of cases.toSorted((a, b) => a.id.localeCompare(b.id))) {
    if (item.answered) {
      waiting.push(item.id);
      continue;
    }
    const canAssume = assumable.has(item.reason) && item.suggestedCategoryId !== null;
    if (canAssume && now - Date.parse(item.firstSeenAt) >= expiry) {
      assume.push({ caseId: item.id, why: "expired" });
      continue;
    }
    if (canAssume && Math.abs(item.impactCents) < material) {
      assume.push({ caseId: item.id, why: "immaterial" });
      continue;
    }
    const group = groups.get(item.merchantKey) ?? {
      merchantKey: item.merchantKey,
      caseIds: [],
      impactCents: 0,
    };
    group.caseIds.push(item.id);
    group.impactCents += Math.abs(item.impactCents);
    groups.set(item.merchantKey, group);
  }
  const ranked = [...groups.values()].toSorted(
    (a, b) => b.impactCents - a.impactCents || a.merchantKey.localeCompare(b.merchantKey),
  );
  return { ask: ranked.slice(0, limit), held: ranked.slice(limit), assume, waiting };
}
