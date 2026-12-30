import {
  type Database,
  financeCategories,
  financeCategoryRules,
  financeClassificationDecisions,
  type financeReviewCases,
  financeTransactionAllocations,
  financeTransactions,
} from "@personal-os/database";
import type { FinanceReviewReason, FinanceReviewResolution } from "@personal-os/domain";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { normalizedMerchant } from "./merchant-identity.js";
import { paymentApp } from "./person-payment.js";

type Suggestion = Extract<FinanceReviewResolution, { type: "classify_transaction" }>;

/** Questions that naming a category settles. The others need a link, a fact or a new sign-in. */
const categoryReasons: ReadonlySet<FinanceReviewReason> = new Set([
  "category_ambiguity",
  "merchant_identity",
  "missing_provenance",
]);

/**
 * A category to put to the person for each open question that has none, so it reads as one yes or
 * no. It comes from what they already told nohmi about the same shop, then from the category the
 * charge arrived with. Nothing is applied until they answer. Payments to people get none, because
 * they all carry the payment app's name, and neither do split charges or transfers.
 */
export async function suggestReviewCategories(
  db: Pick<Database, "select">,
  userId: string,
  cases: readonly (typeof financeReviewCases.$inferSelect)[],
): Promise<Map<string, Suggestion>> {
  const suggestions = new Map<string, Suggestion>();
  const asking = cases.filter(
    (row) => !row.proposedResolution && categoryReasons.has(row.reasonCode),
  );
  if (!asking.length) return suggestions;
  const ids = [...new Set(asking.map((row) => row.transactionId))];
  const rows = await db
    .select({
      id: financeTransactions.id,
      merchant: financeTransactions.merchant,
      merchantId: financeTransactions.merchantId,
      categoryId: financeTransactions.categoryId,
      direction: financeTransactions.direction,
    })
    .from(financeTransactions)
    .where(and(eq(financeTransactions.userId, userId), inArray(financeTransactions.id, ids)));
  const splits = await db
    .select({ transactionId: financeTransactionAllocations.transactionId })
    .from(financeTransactionAllocations)
    .where(
      and(
        eq(financeTransactionAllocations.userId, userId),
        eq(financeTransactionAllocations.state, "active"),
        inArray(financeTransactionAllocations.transactionId, ids),
      ),
    );
  const shares = (id: string) => splits.filter((row) => row.transactionId === id).length;
  const sources = new Map(
    rows
      .filter(
        (row) => row.direction !== "transfer" && !paymentApp(row.merchant) && shares(row.id) <= 1,
      )
      .map((row) => [row.id, row]),
  );
  if (!sources.size) return suggestions;

  const merchantIds = [...sources.values()].flatMap((row) => row.merchantId ?? []);
  const said = merchantIds.length
    ? await db
        .select({
          merchantId: financeClassificationDecisions.merchantId,
          categoryId: financeClassificationDecisions.categoryId,
        })
        .from(financeClassificationDecisions)
        .where(
          and(
            eq(financeClassificationDecisions.userId, userId),
            isNull(financeClassificationDecisions.retractedAt),
            inArray(financeClassificationDecisions.merchantId, merchantIds),
            eq(financeClassificationDecisions.source, "user"),
            inArray(financeClassificationDecisions.outcome, ["confirmed", "corrected"]),
          ),
        )
        .orderBy(desc(financeClassificationDecisions.createdAt))
    : [];
  const names = [
    ...new Set([...sources.values()].map((row) => normalizedMerchant(row.merchant))),
  ].filter(Boolean);
  const rules = names.length
    ? await db
        .select({
          merchant: financeCategoryRules.merchantNormalized,
          category: financeCategoryRules.category,
        })
        .from(financeCategoryRules)
        .where(
          and(
            eq(financeCategoryRules.userId, userId),
            inArray(financeCategoryRules.merchantNormalized, names),
          ),
        )
    : [];
  const categories = await db
    .select({
      id: financeCategories.id,
      name: financeCategories.name,
      slug: financeCategories.slug,
    })
    .from(financeCategories)
    .where(eq(financeCategories.userId, userId));
  const usable = new Map(
    categories.filter((row) => row.slug !== "transfers").map((row) => [row.id, row]),
  );

  for (const row of asking) {
    const source = sources.get(row.transactionId);
    if (!source) continue;
    const before = said.flatMap((item) =>
      item.merchantId === source.merchantId && item.categoryId && usable.has(item.categoryId)
        ? [item.categoryId]
        : [],
    );
    const latest = before[0];
    // One shop can sell several kinds of thing, so its history counts only when it mostly agrees.
    const agreed = before.filter((id) => id === latest).length;
    const rule = rules.find((item) => item.merchant === normalizedMerchant(source.merchant));
    const ruled =
      rule &&
      [...usable.values()].find((item) => item.name.toLowerCase() === rule.category.toLowerCase());
    if (latest && agreed * 2 > before.length)
      suggestions.set(row.id, {
        type: "classify_transaction",
        categoryId: latest,
        meaning:
          agreed === 1
            ? "You filed your last charge from here there."
            : `You filed ${agreed} other charges from here there.`,
      });
    else if (ruled)
      suggestions.set(row.id, {
        type: "classify_transaction",
        categoryId: ruled.id,
        meaning: "Your rule for this shop files it there.",
      });
    else if (source.categoryId && usable.has(source.categoryId))
      suggestions.set(row.id, {
        type: "classify_transaction",
        categoryId: source.categoryId,
        meaning: "That is a best guess from the shop’s name. You haven’t confirmed it.",
      });
  }
  return suggestions;
}
