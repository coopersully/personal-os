import { createHash } from "node:crypto";
import { type Database, financeCategoryRules, financeTransactions } from "@personal-os/database";
import type { FinanceRulePreview, PreviewFinanceRuleInput } from "@personal-os/domain";
import { and, eq, sql } from "drizzle-orm";
import { AppError } from "../errors.js";
import { normalizedMerchant } from "./merchant-identity.js";

type Reader = Pick<Database, "select">;
export const nextRuleVersion = sql<Date>`greatest(clock_timestamp(), ${financeCategoryRules.updatedAt} + interval '1 millisecond')`;

// Historical matches explain scope but are not backfilled. Derive them from the same
// raw descriptors that the deterministic rule lookup consumes, never a display alias.
export async function previewRule(
  tx: Reader,
  userId: string,
  input: PreviewFinanceRuleInput,
): Promise<FinanceRulePreview> {
  return (await loadRulePreviews(tx, userId))(input);
}

/** Read each owner's evidence once for a multi-transaction review. Keep
 * the same ID order and digest for a single preview and a batch. */
export async function loadRulePreviews(tx: Reader, userId: string) {
  const rules = await tx
    .select()
    .from(financeCategoryRules)
    .where(eq(financeCategoryRules.userId, userId));
  const postings = await tx
    .select({
      id: financeTransactions.id,
      merchant: financeTransactions.merchant,
      category: financeTransactions.category,
    })
    .from(financeTransactions)
    .where(and(eq(financeTransactions.userId, userId), eq(financeTransactions.pending, false)))
    .orderBy(financeTransactions.id);
  const byMerchant = new Map<string, typeof postings>();
  for (const row of postings) {
    const key = normalizedMerchant(row.merchant);
    const matches = byMerchant.get(key) ?? [];
    matches.push(row);
    byMerchant.set(key, matches);
  }
  return (input: PreviewFinanceRuleInput): FinanceRulePreview => {
    const existing =
      input.operation === "create"
        ? rules.find((row) => row.merchantNormalized === normalizedMerchant(input.merchant))
        : rules.find((row) => row.id === input.ruleId);
    if (input.operation !== "create" && !existing)
      throw new AppError("not_found", "The Finance rule was not found.");
    const merchant =
      input.operation !== "remove" && input.merchant
        ? normalizedMerchant(input.merchant)
        : existing?.merchantNormalized;
    if (!merchant)
      throw new AppError("invalid_request", "Choose a merchant with an identifiable name.");
    const category =
      input.operation === "remove" ? null : (input.category ?? existing?.category ?? null);
    if (rules.some((row) => row.id !== existing?.id && row.merchantNormalized === merchant))
      throw new AppError(
        "conflict",
        "The destination merchant already has a rule. Review it separately.",
      );
    const historical = byMerchant.get(merchant) ?? [];
    const prior = existing
      ? {
          id: existing.id,
          createdAt: existing.createdAt.toISOString(),
          merchant: existing.merchantNormalized,
          category: existing.category,
          updatedAt: existing.updatedAt.toISOString(),
        }
      : null;
    const revision = createHash("sha256")
      .update(JSON.stringify([userId, input.operation, merchant, category, prior, historical]))
      .digest("hex");
    return {
      category,
      merchant,
      prior,
      revision,
      matches: historical.length,
      conflicts: historical.filter((row) => category && row.category && row.category !== category)
        .length,
      undo: prior
        ? "To undo, restore the previous merchant and category."
        : "To undo, remove this merchant rule.",
    };
  };
}

// All callers hold the owner topology lock before checking the preview. This covers
// inserts when no previous rule exists, in addition to replacements and removals.
export async function confirmRule(
  tx: Reader,
  userId: string,
  input: PreviewFinanceRuleInput,
  revision: string | undefined,
  snapshot?: Awaited<ReturnType<typeof loadRulePreviews>>,
) {
  if (
    !revision ||
    revision !== (snapshot ? snapshot(input) : await previewRule(tx, userId, input)).revision
  )
    throw new AppError(
      "conflict",
      "Preview the current merchant rule and its matches before confirming this change.",
    );
}
