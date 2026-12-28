import { auditEvents, financeCategoryRules } from "@personal-os/database";
import type { ManageFinanceRuleInput, PreviewFinanceRuleInput } from "@personal-os/domain";
import { and, eq } from "drizzle-orm";
import { auditValues } from "../../audit.js";
import { AppError } from "../../errors.js";
import { executeFinanceIdempotently, type FinanceMutationContext } from "../context.js";
import { normalizedMerchant } from "../merchant-identity.js";
import { confirmRule, nextRuleVersion, previewRule } from "../rule-preview.js";
import { canonicalResult, legacyMutationContext, type Options } from "./support.js";

/** Rules a person approves. */
export function createFinanceRules(options: Options) {
  const { db } = options;

  return {
    async listFinanceRules(userId: string) {
      const rules = await db
        .select()
        .from(financeCategoryRules)
        .where(eq(financeCategoryRules.userId, userId))
        .orderBy(financeCategoryRules.merchantNormalized);
      return canonicalResult(
        rules.map((rule) => ({
          category: rule.category,
          createdAt: rule.createdAt.toISOString(),
          id: rule.id,
          merchant: rule.merchantNormalized,
          updatedAt: rule.updatedAt.toISOString(),
        })),
        `Found ${rules.length} deterministic categorization rules.`,
      );
    },
    async previewFinanceRule(userId: string, input: PreviewFinanceRuleInput) {
      return db.transaction((tx) => previewRule(tx, userId, input), {
        isolationLevel: "repeatable read",
        accessMode: "read only",
      });
    },
    async manageFinanceRule(input: ManageFinanceRuleInput, context: FinanceMutationContext) {
      return executeFinanceIdempotently(
        db,
        context,
        {
          idempotencyKey: input.idempotencyKey,
          lockLedgerTopology: true,
          operation: "finance.rule.manage",
          payload: input,
        },
        async (tx) => {
          await confirmRule(tx, context.userId, input, input.rulePreviewRevision);
          const auditContext = legacyMutationContext(context);
          if (input.operation === "create") {
            if (!input.category || !input.merchant)
              throw new AppError("invalid_request", "A merchant and category are required.");
            const normalized = normalizedMerchant(input.merchant);
            const [oldRule] = await tx
              .select()
              .from(financeCategoryRules)
              .where(
                and(
                  eq(financeCategoryRules.userId, context.userId),
                  eq(financeCategoryRules.merchantNormalized, normalized),
                ),
              );
            const [saved] = await tx
              .insert(financeCategoryRules)
              .values({
                category: input.category,
                merchantNormalized: normalized,
                userId: context.userId,
              })
              .onConflictDoUpdate({
                set: {
                  category: input.category,
                  updatedAt: nextRuleVersion,
                  rationale: null,
                  evidence: {},
                },
                target: [financeCategoryRules.userId, financeCategoryRules.merchantNormalized],
              })
              .returning();
            if (!saved)
              throw new AppError("internal_error", "The Finance rule could not be saved.");
            await tx.insert(auditEvents).values(
              auditValues({
                action: "finance.rule_saved",
                after: {
                  changedFields: ["category", "merchantNormalized"],
                  id: saved.id,
                  updatedAt: saved.updatedAt.toISOString(),
                },
                before: oldRule
                  ? {
                      id: oldRule.id,
                      category: oldRule.category,
                      updatedAt: oldRule.updatedAt.toISOString(),
                    }
                  : null,
                entityId: saved.id,
                entityType: "finance_category_rule",
                ...auditContext,
              }),
            );
            return canonicalResult(saved, "Categorization rule saved.");
          }
          if (!input.ruleId)
            throw new AppError("invalid_request", "A ruleId is required for this operation.");
          const [before] = await tx
            .select()
            .from(financeCategoryRules)
            .where(
              and(
                eq(financeCategoryRules.id, input.ruleId),
                eq(financeCategoryRules.userId, context.userId),
              ),
            )
            .limit(1);
          if (!before) throw new AppError("not_found", "The Finance rule was not found.");
          if (input.operation === "remove") {
            await tx.delete(financeCategoryRules).where(eq(financeCategoryRules.id, before.id));
            await tx.insert(auditEvents).values(
              auditValues({
                action: "finance.rule_removed",
                after: null,
                before: { id: before.id, updatedAt: before.updatedAt.toISOString() },
                entityId: before.id,
                entityType: "finance_category_rule",
                ...auditContext,
              }),
            );
            return canonicalResult(
              { id: before.id, removed: true },
              "Categorization rule removed.",
            );
          }
          const [saved] = await tx
            .update(financeCategoryRules)
            .set({
              category: input.category,
              merchantNormalized: input.merchant
                ? normalizedMerchant(input.merchant)
                : before.merchantNormalized,
              updatedAt: nextRuleVersion,
              rationale: null,
              evidence: {},
            })
            .where(eq(financeCategoryRules.id, before.id))
            .returning();
          if (!saved)
            throw new AppError("internal_error", "The Finance rule could not be updated.");
          await tx.insert(auditEvents).values(
            auditValues({
              action: "finance.rule_updated",
              after: {
                changedFields: ["category", "merchantNormalized"],
                id: saved.id,
                updatedAt: saved.updatedAt.toISOString(),
              },
              before: { id: before.id, updatedAt: before.updatedAt.toISOString() },
              entityId: saved.id,
              entityType: "finance_category_rule",
              ...auditContext,
            }),
          );
          return canonicalResult(saved, "Categorization rule updated.");
        },
      );
    },
  };
}

export type FinanceRules = ReturnType<typeof createFinanceRules>;
