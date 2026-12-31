import {
  financeBudgets,
  financeMerchants,
  financeReviewCases,
  financeTransactions,
} from "@personal-os/database";
import { type FinanceReviewCase, toCents } from "@personal-os/domain";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  ilike,
  inArray,
  lt,
  lte,
  ne,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { AppError } from "../../errors.js";
import { categoryBudgetStatus } from "../category-budget-status.js";
import type { FinanceTransaction as SourceAdmissionTransaction } from "../context.js";
import { ownerPostingDay, ownerTransactionColumns } from "../posting-day.js";
import { manualEntryReceipt } from "../transaction-edit.js";
import type { FinanceCategories } from "./categories.js";
import type { FinanceRecords } from "./records.js";
import {
  categoryValue,
  decodeTransactionCursor,
  encodeTransactionCursor,
  type Options,
  type TransactionListQuery,
  transactionFilterConditions,
} from "./support.js";

/** Paged transaction and review-queue reads. */
export function createFinanceTransactionLists(
  options: Options,
  { records, categories }: { records: FinanceRecords; categories: FinanceCategories },
) {
  const { db, now } = options;
  const { ownedTransaction, enrichTransaction, enrichTransactions } = records;
  const { existingCategories } = categories;
  /** The open review queue with its total, so a capped page never hides held reviews. */
  async function listReviewQueuePage(
    userId: string,
    {
      forPerson = false,
      id,
      limit = 50,
      offset = 0,
      transactionId,
    }: {
      /** Leaves out moves between the person's own accounts, which are matched and never asked. */
      forPerson?: boolean;
      id?: string | undefined;
      limit?: number;
      offset?: number;
      transactionId?: string | undefined;
    },
  ): Promise<{ nextOffset: number | null; reviews: FinanceReviewCase[]; total: number }> {
    const categories = new Map((await existingCategories(userId)).map((item) => [item.id, item]));
    const where = and(
      eq(financeReviewCases.userId, userId),
      id ? eq(financeReviewCases.id, id) : undefined,
      forPerson ? ne(financeReviewCases.reason, "possible_transfer") : undefined,
      transactionId ? eq(financeReviewCases.transactionId, transactionId) : undefined,
      inArray(financeReviewCases.status, ["deferred", "open"]),
    );
    // One snapshot, so the page and its total always agree.
    const { reviews, total } = await db.transaction(
      async (tx) => {
        const reviews = await tx
          .select()
          .from(financeReviewCases)
          .where(where)
          .orderBy(desc(financeReviewCases.updatedAt), desc(financeReviewCases.id))
          .limit(limit)
          .offset(offset);
        const [count] = await tx
          .select({ total: sql<number>`count(*)::int` })
          .from(financeReviewCases)
          .where(where);
        return { reviews, total: count?.total ?? 0 };
      },
      { accessMode: "read only", isolationLevel: "repeatable read" },
    );
    return {
      nextOffset: offset + reviews.length < total ? offset + reviews.length : null,
      reviews: await Promise.all(
        reviews.map(async (review) => {
          const current = await ownedTransaction(userId, review.transactionId);
          const suggestedCategory = review.suggestedCategoryId
            ? categories.get(review.suggestedCategoryId)
            : undefined;
          return {
            createdAt: review.createdAt.toISOString(),
            revision: review.contextualRevision.toString(),
            transactionRevision: current.contextualRevision.toString(),
            id: review.id,
            rationale: review.rationale,
            reason: review.reason,
            status: review.status,
            suggestedCategory: suggestedCategory ? categoryValue(suggestedCategory) : null,
            transaction: await enrichTransaction(current),
          };
        }),
      ),
      total,
    };
  }
  async function listTransactionsPage(
    userId: string,
    query: TransactionListQuery,
    executor: SourceAdmissionTransaction,
  ) {
    const conditions = [eq(financeTransactions.userId, userId)];
    let shares: Map<string, number> | undefined;
    if (query.budgetId) {
      const [selected] = await executor
        .select()
        .from(financeBudgets)
        .where(and(eq(financeBudgets.id, query.budgetId), eq(financeBudgets.userId, userId)))
        .limit(1);
      if (!selected) throw new AppError("not_found", "Budget not found.");
      const projection = (
        await categoryBudgetStatus(db, executor, userId, now(), selected.month, { drillDown: true })
      ).find((item) => item.budget.id === selected.id);
      shares = projection?.contributions;
      const ids = [...(shares?.keys() ?? [])];
      conditions.push(ids.length ? inArray(financeTransactions.id, ids) : sql`false`);
    }
    const sortBy = query.sortBy ?? "date";
    const sortDirection = query.sortDirection ?? "desc";
    for (const condition of transactionFilterConditions(query)) conditions.push(condition);
    const displayName = sql<string>`coalesce((select ${financeMerchants.displayName} from ${financeMerchants} where ${financeMerchants.id}=${financeTransactions.merchantId} and ${financeMerchants.userId}=${financeTransactions.userId}), ${financeTransactions.merchant})`;
    if (query.search) {
      const literal = `%${query.search.replace(/[\\%_]/g, "\\$&")}%`;
      const match = or(
        ilike(financeTransactions.merchant, literal),
        ilike(displayName, literal),
        ilike(financeTransactions.notes, literal),
      );
      if (match) conditions.push(match);
    }
    if (query.from) conditions.push(gte(ownerPostingDay(userId), query.from));
    if (query.to) conditions.push(lte(ownerPostingDay(userId), query.to));
    if (query.pending !== undefined)
      conditions.push(eq(financeTransactions.pending, query.pending));
    // Upkeep can defer a question while keeping its flag. Enrichment can also open a case
    // independently. Match either before paging without multiplying transactions by case count.
    // Qualify the outer id explicitly. A single-table SELECT may otherwise strip table names.
    const openCase = (reason: SQL) => sql<boolean>`exists (
      select 1 from ${financeReviewCases}
      where ${financeReviewCases.transactionId} = ${financeTransactions}.${sql.identifier(financeTransactions.id.name)}
        and ${financeReviewCases.userId} = ${userId}
        and ${financeReviewCases.status} in ('open', 'deferred')
        and ${financeReviewCases.reason} ${reason}
    )`;
    const hasOpenReview = openCase(sql`is not null`);
    // Its only open question is which of the person's own accounts it moved between. That is matched
    // for them, so it waits on upkeep and never on them.
    const matchingTransfer = sql<boolean>`(${openCase(sql`= 'possible_transfer'`)}
      and not ${openCase(sql`<> 'possible_transfer'`)})`;
    const needsReview = query.forPerson
      ? sql`((${financeTransactions.needsReview} or ${hasOpenReview}) and not ${matchingTransfer})`
      : sql`(${financeTransactions.needsReview} or ${hasOpenReview})`;
    if (query.review === "needs_review")
      conditions.push(query.flaggedOnly ? eq(financeTransactions.needsReview, true) : needsReview);
    if (query.review === "resolved") conditions.push(sql`not ${needsReview}`);
    const sortColumn =
      sortBy === "amount"
        ? sql`${financeTransactions.amount}`
        : sortBy === "merchant"
          ? displayName
          : ownerPostingDay(userId);
    if (query.cursor) {
      const cursor = decodeTransactionCursor(query.cursor);
      if (cursor.sortBy !== sortBy || cursor.direction !== sortDirection) {
        throw new AppError("invalid_request", "The transaction cursor does not match this sort.");
      }
      const isAscending = sortDirection === "asc";
      const paginationCondition = or(
        isAscending ? gt(sortColumn, cursor.value) : lt(sortColumn, cursor.value),
        and(
          eq(sortColumn, cursor.value),
          isAscending
            ? gt(financeTransactions.id, cursor.id)
            : lt(financeTransactions.id, cursor.id),
        ),
      );
      if (paginationCondition) conditions.push(paginationCondition);
    }
    const rows = await executor
      .select({
        row: ownerTransactionColumns(userId),
        displayName,
        manualEntry: manualEntryReceipt,
        hasOpenReview,
        matchingTransfer,
      })
      .from(financeTransactions)
      .where(and(...conditions))
      .orderBy(
        sortDirection === "asc" ? asc(sortColumn) : desc(sortColumn),
        sortDirection === "asc" ? asc(financeTransactions.id) : desc(financeTransactions.id),
      )
      .limit(query.limit + 1);
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    const items = await enrichTransactions(
      page.map((entry) => entry.row),
      executor,
    );
    items.forEach((item, index) => {
      item.manualEntry = page[index]?.manualEntry === true;
      item.hasOpenReview = page[index]?.hasOpenReview === true;
      item.matchingTransfer = page[index]?.matchingTransfer === true;
      const share = shares?.get(item.id);
      if (share !== undefined) item.matchingCategoryAmount = Math.abs(share) / 100;
    });
    if (query.categoryId && !query.budgetId)
      for (const item of items) {
        item.matchingCategoryAmount = item.allocations?.length
          ? item.allocations.reduce(
              (sum, allocation) =>
                sum +
                (allocation.state === "active" && allocation.categoryId === query.categoryId
                  ? toCents(allocation.amount)
                  : 0),
              0,
            ) / 100
          : item.amount;
      }
    return {
      items,
      nextCursor:
        rows.length > query.limit && last
          ? encodeTransactionCursor(
              { ...last.row, merchant: last.displayName },
              sortBy,
              sortDirection,
            )
          : null,
    };
  }
  return {
    listTransactionsPage,
    operations: {
      async listTransactions(userId: string, query: TransactionListQuery) {
        return db.transaction((tx) => listTransactionsPage(userId, query, tx), {
          isolationLevel: "repeatable read",
          accessMode: "read only",
        });
      },
      async listReviewQueue(userId: string, limit = 50, id?: string): Promise<FinanceReviewCase[]> {
        return (await listReviewQueuePage(userId, { id, limit })).reviews;
      },
      listReviewQueuePage,
    },
  };
}

export type FinanceTransactionLists = ReturnType<typeof createFinanceTransactionLists>;
