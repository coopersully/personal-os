import {
  auditEvents,
  type Database,
  financeCategories,
  financeCategoryRules,
  financeClassificationDecisions,
  financeMerchants,
  financeTransactions,
} from "@personal-os/database";
import type {
  CreateFinanceCategoryInput,
  FinanceCategorizationProposal,
  FinanceCategory,
  FinanceTransaction,
  MaterialSourceReference,
} from "@personal-os/domain";
import { financeCategoryForProvider, isFinanceProviderCategoryCode } from "@personal-os/domain";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { auditValues } from "../../audit.js";
import { requireDatabaseRecord } from "../../database.js";
import { AppError } from "../../errors.js";
import { requireWorkspaceExecution } from "../../workspace-execution.js";
import { evaluateMerchantEvidence } from "../merchant-evidence.js";
import { normalizedMerchant } from "../merchant-identity.js";
import { nextRuleVersion } from "../rule-preview.js";
import type { FinanceRecords } from "./records.js";
import type { FinanceSubservices } from "./subservices.js";
import {
  categorization,
  categoryGroup,
  categoryValue,
  defaultCategories,
  defaultCategoryId,
  type FinanceReadExecutor,
  type FinanceWriteExecutor,
  initialAgentThreshold,
  type LearnedRule,
  legacyCategorySlug,
  type MutationContext,
  type Options,
} from "./support.js";

/** Category records, learned rules and category proposals. */
export function createFinanceCategories(
  options: Options,
  { subservices, records }: { subservices: FinanceSubservices; records: FinanceRecords },
) {
  const { db, now } = options;
  const { merchants } = subservices;
  const { financeTransactionSource, ownedTransaction } = records;
  async function seedCategories(
    userId: string,
    executor: Pick<Database, "insert" | "select"> = db,
  ) {
    const inserted = await executor
      .insert(financeCategories)
      .values(
        defaultCategories.map(([name, slug]) => ({
          group: categoryGroup(name),
          id: defaultCategoryId(userId, slug),
          isSystem: true,
          name,
          slug,
          userId,
        })),
      )
      .onConflictDoNothing()
      .returning({ id: financeCategories.id });
    const categories = await executor
      .select()
      .from(financeCategories)
      .where(eq(financeCategories.userId, userId))
      .orderBy(financeCategories.group, financeCategories.name);
    return { categories, inserted: inserted.length };
  }
  async function ensureCategories(
    userId: string,
    executor: Pick<Database, "insert" | "select"> = db,
  ) {
    return (await seedCategories(userId, executor)).categories;
  }
  async function existingCategories(userId: string) {
    return db
      .select()
      .from(financeCategories)
      .where(eq(financeCategories.userId, userId))
      .orderBy(financeCategories.group, financeCategories.name);
  }
  async function categoryForId(
    userId: string,
    categoryId: string,
    context?: MutationContext,
    executor: FinanceWriteExecutor = db,
  ) {
    let [row] = await executor
      .select()
      .from(financeCategories)
      .where(and(eq(financeCategories.id, categoryId), eq(financeCategories.userId, userId)))
      .limit(1);
    if (
      !row &&
      !context?.maintenanceClaim &&
      defaultCategories.some(([, slug]) => defaultCategoryId(userId, slug) === categoryId)
    ) {
      await ensureCategories(userId, executor);
      [row] = await executor
        .select()
        .from(financeCategories)
        .where(and(eq(financeCategories.id, categoryId), eq(financeCategories.userId, userId)))
        .limit(1);
    }
    if (!row) throw new AppError("not_found", "The finance category was not found.");
    return row;
  }
  async function categoryForName(
    userId: string,
    written: string,
    executor: FinanceWriteExecutor = db,
  ) {
    // A bank's raw code never becomes a category of its own.
    const name = financeCategoryForProvider(written) ?? written;
    const categories = await ensureCategories(userId, executor);
    const existing = categories.find((item) => item.name.toLowerCase() === name.toLowerCase());
    if (existing) return existing;
    // Custom names can share a readable slug (including entirely non-ASCII names).
    // Keep their identity distinct and never rename an existing category on creation.
    for (let retry = 0; retry < 32; retry += 1) {
      const slug = legacyCategorySlug(userId, name, retry);
      const [created] = await executor
        .insert(financeCategories)
        .values({ group: "Custom", isSystem: false, name, slug, userId })
        .onConflictDoNothing({ target: [financeCategories.userId, financeCategories.slug] })
        .returning();
      if (created) return created;
      const [concurrent] = await executor
        .select()
        .from(financeCategories)
        .where(and(eq(financeCategories.userId, userId), eq(financeCategories.slug, slug)))
        .limit(1);
      if (concurrent?.name.toLowerCase() === name.toLowerCase()) return concurrent;
    }
    throw new AppError("conflict", "Category identifiers are occupied. Try a different name.");
  }
  async function categoryForProposalName(
    userId: string,
    name: string,
    executor: FinanceReadExecutor = db,
  ): Promise<FinanceCategory | null> {
    const existing = (
      await executor
        .select()
        .from(financeCategories)
        .where(eq(financeCategories.userId, userId))
        .orderBy(financeCategories.group, financeCategories.name)
    ).find((item) => item.name.toLowerCase() === name.toLowerCase());
    if (existing) return categoryValue(existing);
    const defaultCategory = defaultCategories.find(
      ([defaultName]) => defaultName.toLowerCase() === name.toLowerCase(),
    );
    if (!defaultCategory) return null;
    const [defaultName, slug] = defaultCategory;
    return {
      color: null,
      group: categoryGroup(defaultName),
      id: defaultCategoryId(userId, slug),
      isSystem: true,
      name: defaultName,
      slug,
    };
  }
  const merchantFor = merchants.merchantFor;
  async function merchantConfidenceThreshold(
    userId: string,
    merchantId: string | null,
    categoryId: string,
    executor: FinanceReadExecutor = db,
  ) {
    if (!merchantId) return initialAgentThreshold;
    const decisions = await executor
      .select({
        categoryId: financeClassificationDecisions.categoryId,
        outcome: financeClassificationDecisions.outcome,
      })
      .from(financeClassificationDecisions)
      .where(
        and(
          isNull(financeClassificationDecisions.retractedAt),
          eq(financeClassificationDecisions.userId, userId),
          eq(financeClassificationDecisions.merchantId, merchantId),
        ),
      );
    const confirmations = decisions.filter(
      (item) => item.outcome === "confirmed" && item.categoryId === categoryId,
    ).length;
    const corrections = decisions.filter((item) => item.outcome === "corrected").length;
    return Math.max(0.9, initialAgentThreshold - confirmations * 0.0125 + corrections * 0.02);
  }
  async function learnedCategory(
    userId: string,
    merchant: string,
    executor: FinanceReadExecutor = db,
  ) {
    if (!normalizedMerchant(merchant)) return undefined;
    const [rule] = await executor
      .select({ category: financeCategoryRules.category })
      .from(financeCategoryRules)
      .where(
        and(
          eq(financeCategoryRules.userId, userId),
          eq(financeCategoryRules.merchantNormalized, normalizedMerchant(merchant)),
        ),
      )
      .limit(1);
    return rule?.category;
  }
  async function merchantCategoryEvidence(
    userId: string,
    merchantId: string | null,
    executor: FinanceReadExecutor = db,
  ) {
    if (!merchantId) return null;
    const [merchantRecord] = await executor
      .select()
      .from(financeMerchants)
      .where(and(eq(financeMerchants.id, merchantId), eq(financeMerchants.userId, userId)))
      .limit(1);
    if (!merchantRecord) return null;
    const decisions = await executor
      .select({
        categoryId: financeClassificationDecisions.categoryId,
        categoryName: financeClassificationDecisions.categoryName,
        outcome: financeClassificationDecisions.outcome,
      })
      .from(financeClassificationDecisions)
      .where(
        and(
          isNull(financeClassificationDecisions.retractedAt),
          eq(financeClassificationDecisions.userId, userId),
          eq(financeClassificationDecisions.merchantId, merchantId),
          inArray(financeClassificationDecisions.outcome, ["confirmed", "corrected"]),
        ),
      );
    const evaluation = evaluateMerchantEvidence({
      behavior: merchantRecord.behavior,
      merchantName: merchantRecord.displayName,
      observations: decisions
        .filter(
          (decision): decision is typeof decision & { categoryId: string } =>
            decision.categoryId !== null,
        )
        .map((decision) => ({
          category: decision.categoryName,
          outcome: decision.outcome as "confirmed" | "corrected",
        })),
    });
    if (!evaluation.category) return null;
    return {
      behavior: evaluation.behavior,
      category: evaluation.category,
      confidence: evaluation.confidence,
      confirmations: decisions.filter(
        (decision) =>
          decision.outcome === "confirmed" && decision.categoryName === evaluation.category,
      ).length,
      merchantOnlyEligible: evaluation.merchantOnlyEligible,
    };
  }
  async function automaticCategorization(
    userId: string,
    merchant: string,
    executor: FinanceReadExecutor = db,
  ) {
    return categorization(merchant, await learnedCategory(userId, merchant, executor));
  }
  async function categorizationProposal(
    userId: string,
    item: FinanceTransaction,
    source?: MaterialSourceReference,
    executor: FinanceReadExecutor = db,
  ): Promise<FinanceCategorizationProposal> {
    const rawMerchant = item.rawMerchant ?? item.merchant;
    const learned = await learnedCategory(userId, rawMerchant, executor);
    const automatic = categorization(rawMerchant, learned);
    const evidence = automatic.category
      ? null
      : await merchantCategoryEvidence(userId, item.merchantId ?? null, executor);
    const categoryName = automatic.category ?? evidence?.category ?? null;
    const suggestedCategory = categoryName
      ? await categoryForProposalName(userId, categoryName, executor)
      : null;
    const threshold = suggestedCategory
      ? evidence?.behavior === "mixed"
        ? initialAgentThreshold
        : await merchantConfidenceThreshold(
            userId,
            item.merchantId ?? null,
            suggestedCategory.id,
            executor,
          )
      : initialAgentThreshold;
    const confidence =
      automatic.confidence === null ? (evidence?.confidence ?? 0) : automatic.confidence / 10_000;
    return {
      confidence,
      meetsPolicyThreshold:
        suggestedCategory !== null &&
        // Past corrections raise the bar for a guess. A rule the person confirmed is not one.
        (learned !== undefined ||
          (confidence >= threshold &&
            (automatic.category !== null || evidence?.merchantOnlyEligible === true))),
      policy: "preview",
      rationale: automatic.category
        ? learned
          ? `Matched ${item.merchant} using a confirmed merchant rule.`
          : `Matched ${item.merchant} using a deterministic Finance classification.`
        : evidence
          ? `Matched ${item.merchant} to ${evidence.confirmations} user confirmation${evidence.confirmations === 1 ? "" : "s"}.`
          : "No durable merchant or category evidence is available yet.",
      source:
        source ??
        (await financeTransactionSource(
          userId,
          await ownedTransaction(userId, item.id, executor),
          executor,
        )),
      // Evidence remains visible for a review/deferred explanation even when
      // it is not durable enough to automate. `meetsPolicyThreshold` is the
      // gate that requires merchantOnlyEligible for an agent application.
      suggestionBasis: learned ? "merchant_rule" : evidence ? "transaction_evidence" : null,
      suggestedCategory,
      threshold,
      transaction: item,
    };
  }
  async function persistTransactionEnrichment(row: typeof financeTransactions.$inferSelect) {
    const merchant = row.merchantId
      ? (
          await db
            .select()
            .from(financeMerchants)
            .where(eq(financeMerchants.id, row.merchantId))
            .limit(1)
        )[0]
      : await merchantFor(row.userId, row.merchant, "provider");
    const category =
      row.categoryId === null && row.category
        ? await categoryForName(row.userId, row.category)
        : null;
    const next =
      row.merchantId === merchant?.id && (row.categoryId !== null || !category)
        ? row
        : requireDatabaseRecord(
            (
              await db
                .update(financeTransactions)
                .set({
                  categoryId: row.categoryId ?? category?.id ?? null,
                  merchantId: merchant?.id ?? null,
                  updatedAt: now(),
                })
                .where(eq(financeTransactions.id, row.id))
                .returning()
            )[0],
            "The transaction could not be enriched.",
          );
    return next;
  }
  async function learnCategoryRule(tx: FinanceWriteExecutor, rule: LearnedRule) {
    await tx
      .insert(financeCategoryRules)
      .values(rule)
      .onConflictDoUpdate({
        set: { category: rule.category, updatedAt: nextRuleVersion, rationale: null, evidence: {} },
        target: [financeCategoryRules.userId, financeCategoryRules.merchantNormalized],
      });
  }
  return {
    existingCategories,
    ensureCategories,
    categorizationProposal,
    categoryForId,
    merchantConfidenceThreshold,
    learnCategoryRule,
    categoryForName,
    learnedCategory,
    merchantFor,
    seedCategories,
    persistTransactionEnrichment,
    automaticCategorization,
    operations: {
      async createCategory(input: CreateFinanceCategoryInput, context: MutationContext) {
        return db.transaction(async (tx) => {
          await requireWorkspaceExecution(tx, context.principal, "finances", now());
          const category = await categoryForName(context.principal.userId, input.name, tx);
          await tx.insert(auditEvents).values(
            auditValues({
              action: "finance.category_saved",
              after: { saved: true },
              before: null,
              entityId: category.id,
              entityType: "finance_category",
              ...context,
            }),
          );
          return categoryValue(category);
        });
      },
      async listCategories(userId: string) {
        const existing = await existingCategories(userId);
        const bySlug = new Map(existing.map((item) => [item.slug, item]));
        const defaults = defaultCategories.map(([name, slug]) => {
          const persisted = bySlug.get(slug);
          return persisted
            ? categoryValue(persisted)
            : {
                color: null,
                group: categoryGroup(name),
                id: defaultCategoryId(userId, slug),
                isSystem: true,
                name,
                slug,
              };
        });
        const defaultSlugs = new Set<string>(defaultCategories.map(([, slug]) => slug));
        return [
          ...defaults,
          // A row left from when a bank's raw codes were categories. Old records still point at it.
          ...existing
            .filter(
              (item) => !defaultSlugs.has(item.slug) && !isFinanceProviderCategoryCode(item.name),
            )
            .map(categoryValue),
        ].sort(
          (left, right) =>
            left.group.localeCompare(right.group) || left.name.localeCompare(right.name),
        );
      },
    },
  };
}

export type FinanceCategories = ReturnType<typeof createFinanceCategories>;
