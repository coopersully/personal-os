import {
  type Database,
  financeAccounts,
  financeCategories,
  financeReviewCases,
  financeTransactions,
} from "@personal-os/database";
import { financeCategoryLabel, inferFinanceAccountRole } from "@personal-os/domain";
import { and, eq, gte, inArray, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { ownerPostingDay, readFinancePlanningDate } from "./posting-day.js";

/**
 * A card's purpose never changes how its charges are sorted. When a posted charge on a card with
 * a purpose is sorted into a different category, nohmi asks about it once; the person keeps the
 * category, picks another, or dismisses the question through the ordinary review paths.
 */
export const cardPurposeReviewReason = "card_purpose_mismatch" as const;

/** Only recent charges are asked about, so naming a purpose doesn't flood the queue with history. */
export const cardPurposeLookbackDays = 90;

/** Plaid primary categories that describe money moving, not something bought. */
const movementProviderCategories = new Set(["TRANSFER_IN", "TRANSFER_OUT", "LOAN_PAYMENTS"]);

export const cardPurposeStableKey = (transactionId: string) => `card-purpose:${transactionId}`;

type Executor = Pick<Database, "insert" | "select" | "update">;

type WithdrawCause =
  | "card_purpose_changed"
  | "card_purpose_cleared"
  | "category_changed"
  | "category_matches_purpose"
  | "no_longer_a_card"
  | "no_longer_applies";

const withdrawRationale: Record<WithdrawCause, string> = {
  card_purpose_changed: "The card’s purpose changed, so this question no longer applies.",
  card_purpose_cleared: "The card no longer has a purpose, so this question no longer applies.",
  category_changed: "The charge was sorted differently, so this question no longer applies.",
  category_matches_purpose: "The charge is now sorted as what the card is for.",
  no_longer_a_card: "This account is no longer a credit card, so this question no longer applies.",
  no_longer_applies:
    "This charge is no longer a posted purchase, so this question no longer applies.",
};

type TransactionFacts = {
  categoryId: string | null;
  direction: string;
  pending: boolean;
  providerCategory: string | null;
  reconciliationStatus: string;
  transferGroupId: string | null;
};

/** A posted purchase with a category: not pending, not a transfer, payment or refund. */
function isPurchase(transaction: TransactionFacts, groupOf: (id: string) => string | undefined) {
  return (
    !transaction.pending &&
    transaction.direction === "expense" &&
    transaction.transferGroupId === null &&
    transaction.reconciliationStatus === "not_applicable" &&
    transaction.categoryId !== null &&
    groupOf(transaction.categoryId) !== "Financial" &&
    !movementProviderCategories.has(transaction.providerCategory ?? "")
  );
}

export function cardPurposeRationale(input: {
  accountName: string;
  category: string;
  purpose: string;
}) {
  return `Charged to ${input.accountName}, which is for ${financeCategoryLabel(input.purpose)}, but sorted as ${financeCategoryLabel(input.category)}.`;
}

/**
 * Opens one review case for each recent posted purchase on a credit card whose category differs
 * from the card's purpose, and withdraws open ones that no longer apply. Never modifies a
 * transaction. A case the person answered or dismissed is never reopened; one nohmi withdrew may
 * be asked again if the charge later stops fitting again.
 *
 * Scope with `accountIds` to the accounts that just changed; omit it for all the person's accounts.
 */
export async function reconcileCardPurposeReviews(
  executor: Executor,
  input: { userId: string; accountIds?: readonly string[]; now: Date },
): Promise<{ opened: number; withdrawn: number }> {
  const result = { opened: 0, withdrawn: 0 };
  if (input.accountIds && input.accountIds.length === 0) return result;
  const accounts = await executor
    .select({
      id: financeAccounts.id,
      confirmedRole: financeAccounts.confirmedRole,
      name: financeAccounts.name,
      providerSubtype: financeAccounts.providerSubtype,
      providerType: financeAccounts.providerType,
      purposeCategoryId: financeAccounts.purposeCategoryId,
    })
    .from(financeAccounts)
    .where(
      and(
        eq(financeAccounts.userId, input.userId),
        input.accountIds ? inArray(financeAccounts.id, [...input.accountIds]) : undefined,
      ),
    );
  if (!accounts.length) return result;
  const categories = new Map(
    (
      await executor
        .select({
          id: financeCategories.id,
          group: financeCategories.group,
          name: financeCategories.name,
        })
        .from(financeCategories)
        .where(eq(financeCategories.userId, input.userId))
    ).map((category) => [category.id, category]),
  );
  const groupOf = (id: string) => categories.get(id)?.group;
  const isCard = (account: (typeof accounts)[number]) =>
    (account.confirmedRole ?? inferFinanceAccountRole(account)) === "credit_card";
  const cards = new Map(
    accounts.flatMap((account) => {
      const purpose = account.purposeCategoryId
        ? categories.get(account.purposeCategoryId)
        : undefined;
      return isCard(account) && purpose ? [[account.id, { account, purpose }] as const] : [];
    }),
  );
  const accountById = new Map(accounts.map((account) => [account.id, account]));

  const open = await executor
    .select({
      id: financeReviewCases.id,
      evidence: financeReviewCases.evidence,
      humanAction: financeReviewCases.humanAction,
      transaction: {
        accountId: financeTransactions.accountId,
        categoryId: financeTransactions.categoryId,
        direction: financeTransactions.direction,
        pending: financeTransactions.pending,
        providerCategory: financeTransactions.providerCategory,
        reconciliationStatus: financeTransactions.reconciliationStatus,
        transferGroupId: financeTransactions.transferGroupId,
      },
    })
    .from(financeReviewCases)
    .innerJoin(
      financeTransactions,
      and(
        eq(financeTransactions.id, financeReviewCases.transactionId),
        eq(financeTransactions.userId, financeReviewCases.userId),
      ),
    )
    .where(
      and(
        eq(financeReviewCases.userId, input.userId),
        eq(financeReviewCases.reason, cardPurposeReviewReason),
        inArray(financeReviewCases.status, ["open", "deferred"]),
        inArray(financeTransactions.accountId, [...accountById.keys()]),
      ),
    );
  for (const review of open) {
    const { transaction } = review;
    const card = cards.get(transaction.accountId);
    const account = accountById.get(transaction.accountId);
    const cause: WithdrawCause | null = !account
      ? null
      : !isCard(account)
        ? "no_longer_a_card"
        : !card
          ? "card_purpose_cleared"
          : review.evidence.purposeCategoryId !== card.purpose.id
            ? "card_purpose_changed"
            : transaction.categoryId === card.purpose.id
              ? "category_matches_purpose"
              : !isPurchase(transaction, groupOf)
                ? "no_longer_applies"
                : review.evidence.categoryId !== transaction.categoryId
                  ? "category_changed"
                  : null;
    // A question a maintenance run has taken up is settled by that run, not withdrawn here.
    if (!cause || review.humanAction.state !== "absent") continue;
    const [withdrawn] = await executor
      .update(financeReviewCases)
      .set({
        resolution: {
          cause,
          rationale: withdrawRationale[cause],
          type: "dismiss",
          withdrawn: true,
        },
        resolutionProvenance: { actorType: "system", source: "card_purpose_review" },
        resolvedAt: input.now,
        resolvedByActorId: "card_purpose_review",
        resolvedByActorType: "system",
        status: "resolved",
        updatedAt: input.now,
      })
      .where(
        and(
          eq(financeReviewCases.id, review.id),
          inArray(financeReviewCases.status, ["open", "deferred"]),
        ),
      )
      .returning({ id: financeReviewCases.id });
    if (withdrawn) result.withdrawn += 1;
  }

  if (!cards.size) return result;
  const today = await readFinancePlanningDate(executor, input.userId, input.now);
  const since = new Date(Date.parse(today) - cardPurposeLookbackDays * 86_400_000)
    .toISOString()
    .slice(0, 10);
  // Skip a charge with any active review (its own question comes first) and one whose card
  // question was already answered or dismissed by a person. A nohmi withdrawal doesn't block.
  const candidates = await executor
    .select({
      id: financeTransactions.id,
      accountId: financeTransactions.accountId,
      amount: financeTransactions.amount,
      categoryId: financeTransactions.categoryId,
      direction: financeTransactions.direction,
      merchant: financeTransactions.merchant,
      pending: financeTransactions.pending,
      providerCategory: financeTransactions.providerCategory,
      reconciliationStatus: financeTransactions.reconciliationStatus,
      transferGroupId: financeTransactions.transferGroupId,
    })
    .from(financeTransactions)
    .where(
      and(
        eq(financeTransactions.userId, input.userId),
        inArray(financeTransactions.accountId, [...cards.keys()]),
        eq(financeTransactions.pending, false),
        eq(financeTransactions.direction, "expense"),
        isNull(financeTransactions.transferGroupId),
        isNotNull(financeTransactions.categoryId),
        gte(ownerPostingDay(input.userId), since),
        lte(ownerPostingDay(input.userId), today),
        sql`NOT EXISTS (
          SELECT 1 FROM ${financeReviewCases} r
          WHERE r.user_id = ${financeTransactions.userId}
            AND r.transaction_id = ${financeTransactions.id}
            AND (
              r.status IN ('open', 'deferred')
              OR (
                r.stable_key = 'card-purpose:' || ${financeTransactions.id}::text
                AND COALESCE(r.resolution->>'withdrawn', 'false') <> 'true'
              )
            )
        )`,
      ),
    )
    .orderBy(financeTransactions.id);
  for (const transaction of candidates) {
    const card = cards.get(transaction.accountId);
    const category = transaction.categoryId ? categories.get(transaction.categoryId) : undefined;
    if (!card || !category || category.id === card.purpose.id) continue;
    if (!isPurchase(transaction, groupOf)) continue;
    const rationale = cardPurposeRationale({
      accountName: card.account.name,
      category: category.name,
      purpose: card.purpose.name,
    });
    const [created] = await executor
      .insert(financeReviewCases)
      .values({
        evidence: {
          accountId: card.account.id,
          accountName: card.account.name,
          category: category.name,
          categoryId: category.id,
          merchant: transaction.merchant,
          prompt: `${rationale} Was that on purpose?`,
          purposeCategory: card.purpose.name,
          purposeCategoryId: card.purpose.id,
        },
        impactAmount: Math.abs(transaction.amount),
        rationale,
        reason: cardPurposeReviewReason,
        reasonCode: cardPurposeReviewReason,
        stableKey: cardPurposeStableKey(transaction.id),
        status: "open",
        suggestedCategoryId: null,
        transactionId: transaction.id,
        userId: input.userId,
      })
      .onConflictDoNothing()
      .returning({ id: financeReviewCases.id });
    if (created) result.opened += 1;
  }
  return result;
}
