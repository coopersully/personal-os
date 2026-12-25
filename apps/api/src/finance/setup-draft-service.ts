import { createHash } from "node:crypto";
import {
  auditEvents,
  type Database,
  financeAccounts,
  financeCategories,
  financeIncomeStreams,
  financeProfileVersions,
  financeRecurringObligations,
  financeTransactions,
  users,
} from "@personal-os/database";
import {
  type AddFinanceSetupBillInput,
  type AddFinanceSetupBillResult,
  type ConfirmFinanceSetupDraftInput,
  type ConfirmFinanceSetupDraftResult,
  type FinanceProvenance,
  type FinanceSetupDraft,
  type FinanceSetupNotSpending,
  financeProvenanceSchema,
  financeSetupBillTolerance,
  financeSetupChargeIsBill,
  financeSetupMonthlyCents,
  financeSetupNextDateAfter,
  financeSetupPlanningSchema,
  financeSetupReserveCents,
  matchesFinanceBillDate,
  nextPayCalendarDate,
  projectFinanceSetupDraft,
} from "@personal-os/domain";
import { and, desc, eq, gte, inArray, isNotNull, lte, or, sql } from "drizzle-orm";
import { auditValues } from "../audit.js";
import { AppError } from "../errors.js";
import {
  qualifyPayday,
  readFinanceLeftToSpendRows,
  readFinancePlanningDate,
} from "./payday-read.js";
import { ownerPostingDay } from "./posting-day.js";

export { readFinanceLeftToSpendRows, readFinancePlanningDate } from "./payday-read.js";

import { detectBill, expectedBillAmount } from "./bill-detection.js";
import { isCreditCardPaymentMovement } from "./card-payment.js";
import { executeFinanceIdempotently, type FinanceMutationContext } from "./context.js";
import { normalizedMerchant, titleCaseMerchant } from "./merchant-identity.js";
import { correctedPayCadence, resolvePayrollLinks } from "./payroll-links.js";
import { appendFinanceProfile } from "./profile-writer.js";
import { resolveFinanceSpendingEvidence } from "./recognition.js";
import { carrySchedule } from "./schedule-revision.js";
import { financeSpendingLocalDate, projectFinanceSpending } from "./spending-contributions.js";
import { loadFinanceSpendingEvidence } from "./spending-evidence.js";
import { localPostingDates } from "./spending-local-date.js";

type Reader = Pick<Database, "select">;

/**
 * The charges that show a bill, newest first. A bill whose amount varies was found from its whole
 * series, so matching each charge to the expected amount would hide its evidence.
 */
function billCharges(
  bill: Parameters<typeof financeSetupChargeIsBill>[0],
  history: readonly (typeof financeTransactions.$inferSelect)[],
) {
  const own = history.filter(
    (row) =>
      (!bill.accountId || row.accountId === bill.accountId) &&
      (!bill.currencyCode || row.currencyCode === bill.currencyCode) &&
      ((bill.merchantId !== null && row.merchantId === bill.merchantId) ||
        normalizedMerchant(row.merchant) === normalizedMerchant(bill.merchant)),
  );
  const found = detectBill(own, own.at(-1)?.transactionDate ?? "");
  // A bill the person added is tied to one charge's dates, and another series can share its price.
  const isThisBill =
    found &&
    !bill.anchorDate &&
    found.cadence.cadence === bill.cadence &&
    Math.abs(expectedBillAmount(found.rows) - bill.expectedAmountCents) <=
      financeSetupBillTolerance(bill);
  const rows = isThisBill
    ? found.rows
    : own.filter((row) =>
        financeSetupChargeIsBill(bill, {
          accountId: row.accountId,
          amountCents: row.amount,
          currencyCode: row.currencyCode,
          date: row.transactionDate,
          merchant: row.merchant,
          merchantId: row.merchantId,
        }),
      );
  return rows
    .slice(-3)
    .reverse()
    .map((row) => ({ date: row.transactionDate, amountCents: row.amount }));
}

export async function lockSetupSources(tx: Reader, userId: string) {
  await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("update");
  await tx
    .select({ id: financeAccounts.id })
    .from(financeAccounts)
    .where(eq(financeAccounts.userId, userId))
    .orderBy(financeAccounts.id)
    .for("share");
  await tx
    .select({ id: financeIncomeStreams.id })
    .from(financeIncomeStreams)
    .where(eq(financeIncomeStreams.userId, userId))
    .orderBy(financeIncomeStreams.id)
    .for("update");
  await tx
    .select({ id: financeRecurringObligations.id })
    .from(financeRecurringObligations)
    .where(eq(financeRecurringObligations.userId, userId))
    .orderBy(financeRecurringObligations.id)
    .for("update");
}

/** How far back a quarterly or yearly bill's category is looked for. */
const setAsideHistoryDays = 730;
const notSpendingWindowDays = 60;
/** How far back a bill added by hand looks for earlier charges from the same merchant. */
const addedBillWindowDays = 366;

const isoDaysBefore = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);

/**
 * Guided setup over synced facts: reads what nohmi found and applies the person's yes/no
 * answers. Manual accounts never contribute, and nothing here invents a value.
 */
export function createFinanceSetupDraftService({ db, now }: { db: Database; now: () => Date }) {
  const today = (tx: Reader, userId: string) => readFinancePlanningDate(tx, userId, now());

  async function readDraft(tx: Reader, userId: string): Promise<FinanceSetupDraft> {
    return (await readSetup(tx, userId)).draft;
  }

  /**
   * The category of each quarterly or yearly bill's latest categorized payment over two years.
   * Such a bill often has no charge in the spending window, so the window alone can't say where
   * its set-aside belongs.
   */
  async function setAsideHistoryCategories(
    tx: Reader,
    userId: string,
    asOf: string,
    obligations: readonly (typeof financeRecurringObligations.$inferSelect)[],
  ): Promise<Map<string, string>> {
    const bills = obligations.filter(
      (row) =>
        row.status !== "cancelled" && (row.cadence === "quarterly" || row.cadence === "yearly"),
    );
    const found = new Map<string, string>();
    if (!bills.length) return found;
    const ranges = bills.map((row) => {
      const tolerance = financeSetupBillTolerance({
        expectedAmountCents: row.expectedAmount,
        amountToleranceCents: row.amountTolerance,
      });
      return and(
        gte(financeTransactions.amount, row.expectedAmount - tolerance),
        lte(financeTransactions.amount, row.expectedAmount + tolerance),
      );
    });
    const charges = await tx
      .select({
        amount: financeTransactions.amount,
        date: ownerPostingDay(userId),
        accountId: financeTransactions.accountId,
        currencyCode: financeTransactions.currencyCode,
        categoryId: financeTransactions.categoryId,
        merchant: financeTransactions.merchant,
        merchantId: financeTransactions.merchantId,
      })
      .from(financeTransactions)
      .where(
        and(
          eq(financeTransactions.userId, userId),
          eq(financeTransactions.direction, "expense"),
          eq(financeTransactions.pending, false),
          lte(ownerPostingDay(userId), asOf),
          isNotNull(financeTransactions.categoryId),
          gte(ownerPostingDay(userId), isoDaysBefore(asOf, setAsideHistoryDays)),
          or(...ranges),
        ),
      )
      .orderBy(desc(ownerPostingDay(userId)), desc(financeTransactions.id))
      .limit(2_000);
    for (const bill of bills) {
      const latest = charges.find((charge) =>
        financeSetupChargeIsBill(
          {
            merchant: bill.merchant,
            accountId: bill.accountId,
            currencyCode: bill.sourceCurrencyCode,
            cadence: bill.cadence,
            anchorDate: bill.anchorTransactionId ? bill.lastObservedDate : null,
            merchantId: bill.merchantId,
            expectedAmountCents: bill.expectedAmount,
            amountToleranceCents: bill.amountTolerance,
          },
          { ...charge, amountCents: charge.amount },
        ),
      );
      if (latest?.categoryId) found.set(bill.id, latest.categoryId);
    }
    return found;
  }

  /** The draft, plus the reserve balance its accounts show, from one read. */
  async function readSetup(
    tx: Reader,
    userId: string,
  ): Promise<{ draft: FinanceSetupDraft; reserveCents: number | null }> {
    const at = now();
    const [owner] = await tx
      .select({ timezone: users.planningTimezone })
      .from(users)
      .where(eq(users.id, userId));
    if (!owner) throw new AppError("not_found", "Finance owner unavailable.");
    const asOf = financeSpendingLocalDate(at.toISOString(), owner.timezone);
    const facts = await readFinanceLeftToSpendRows(tx, userId, at);
    const synced = facts.synced;
    const historyCategories = await setAsideHistoryCategories(
      tx,
      userId,
      asOf,
      facts.obligationRecords,
    );
    const connectedIds = synced
      .filter((account) => account.status === "connected" && account.includeInPlanning)
      .map((account) => account.id);
    // The first posting tells us nothing about quiet days. Only complete
    // account/date evidence may enter the rolling average or the history label.
    const monthStart = (monthsAgo: number) =>
      new Date(Date.UTC(Number(asOf.slice(0, 4)), Number(asOf.slice(5, 7)) - 1 - monthsAgo, 1))
        .toISOString()
        .slice(0, 10);
    const scope = {
      from: monthStart(12),
      through: asOf,
      timezone: owner.timezone,
      accountIds: connectedIds,
      categoryIds: null,
      basis: "personal_cost" as const,
      includePending: false,
      subtractRefunds: true,
    };
    const load = () => loadFinanceSpendingEvidence(tx, userId, at.toISOString(), scope);
    const ledger = await load().catch((error: unknown) => {
      if (!(error instanceof AppError) || error.code !== "conflict") throw error;
      // Retain an exact three-month projection when a full year exceeds the
      // bounded history read. A second incomplete read must never certify zero.
      scope.from = monthStart(3);
      return load();
    });
    const snapshot = projectFinanceSpending(ledger, scope);
    const postings = localPostingDates(ledger.transactions, owner.timezone);
    const { evidence: recognized } = resolveFinanceSpendingEvidence({
      ...ledger,
      transactions: postings,
    });
    const byId = new Map(ledger.transactions.map((row) => [row.id, row]));
    const missingMonths = new Set(
      snapshot.bins.filter((bin) => bin.coverage !== "complete").map((bin) => bin.date.slice(0, 7)),
    );
    const coveredMonths = [...new Set(snapshot.bins.map((bin) => bin.date.slice(0, 7)))].filter(
      (month) => !missingMonths.has(month) && month < asOf.slice(0, 7),
    );
    const selected = new Set(connectedIds);
    const rows = postings
      .filter((row) => selected.has(row.accountId))
      .filter((row) => row.transactionDate >= monthStart(3) && row.transactionDate <= asOf);
    const cardPayments = recognized.cardPayments;
    const refundIds = recognized.refundTransactionIds;
    const recentFrom = isoDaysBefore(asOf, notSpendingWindowDays);
    const notSpending: FinanceSetupNotSpending[] = [];
    const seenGroups = new Set<string>();
    for (const row of rows) {
      if (row.pending || row.transactionDate < recentFrom) continue;
      const kind = cardPayments.has(row.id)
        ? "card_payment"
        : recognized.transferTransactionIds.has(row.id)
          ? "transfer"
          : row.direction === "income" && refundIds.has(row.id)
            ? "refund"
            : null;
      if (!kind) continue;
      if (row.transferGroupId) {
        if (seenGroups.has(row.transferGroupId)) continue;
        seenGroups.add(row.transferGroupId);
      }
      notSpending.push({
        id: row.transferGroupId ?? row.id,
        kind,
        name: row.merchant,
        amountCents: row.amount,
        date: row.transactionDate,
      });
    }
    const categoryNames = new Map(
      (
        await tx
          .select({ id: financeCategories.id, name: financeCategories.name })
          .from(financeCategories)
          .where(eq(financeCategories.userId, userId))
      ).map((row) => [row.id, row.name]),
    );
    const setupAccounts = facts.accounts;
    // A yearly bill may last have been charged long before the spending average starts.
    const billHistory = postings
      .filter((row) => !row.pending && row.direction === "expense")
      .toSorted((a, b) => a.transactionDate.localeCompare(b.transactionDate));
    const draft = projectFinanceSetupDraft({
      asOf,
      incomeStreams: facts.incomeStreams,
      obligations: facts.obligations.map((row) => ({
        ...row,
        historyCategoryId: historyCategories.get(row.id) ?? null,
        recentCharges: billCharges(row, billHistory),
      })),
      accounts: setupAccounts,
      expenses: snapshot.contributions
        .filter((c) => c.date >= monthStart(3))
        .map((c) => {
          const row = byId.get(c.transactionId);
          if (!row) throw new AppError("conflict", "A spending source changed. Reopen setup.");
          return {
            id: c.id,
            date: c.date,
            accountId: c.accountId,
            currencyCode: c.currencyCode,
            amountCents: c.netCents,
            sourceAmountCents: c.netCents < 0 ? c.netCents : row.amount,
            merchant: row.merchant,
            merchantId: row.merchantId,
            categoryId: c.categoryId,
            categoryName: c.categoryId ? (categoryNames.get(c.categoryId) ?? null) : null,
            notSpending: false,
          };
        }),
      spendingBlocker: rows.some(
        (row) =>
          !row.pending &&
          row.direction === "expense" &&
          row.currencyCode &&
          row.currencyCode !== "USD",
      )
        ? "mixed_currency"
        : undefined,
      notSpending,
      coveredMonths,
    });
    const projection = await qualifyPayday(db, tx, userId, now(), asOf, facts, true);
    draft.verdict = projection.left.verdict;
    draft.reviewRevision = createHash("sha256")
      .update(
        JSON.stringify([
          userId,
          asOf,
          [...setupAccounts].sort((a, b) => a.id.localeCompare(b.id)),
          [...facts.incomeStreams].sort((a, b) => a.id.localeCompare(b.id)),
          [...facts.obligations].sort((a, b) => a.id.localeCompare(b.id)),
          draft.verdict,
          draft.plan,
          coveredMonths,
          ledger.coverageIntervals.map((row) => [row.id, row.recordedAt]),
          snapshot.contributions,
          draft.unavailableReason,
        ]),
      )
      .digest("hex");
    return { draft, reserveCents: financeSetupReserveCents(setupAccounts) };
  }

  return {
    readReviewedDraft: readDraft,
    getFinanceSetupDraft(userId: string) {
      return db.transaction((tx) => readDraft(tx, userId), {
        isolationLevel: "repeatable read",
        accessMode: "read only",
      });
    },

    /**
     * Adds a bill nohmi missed, from one of the person's own synced charges. The amount, next
     * date and earlier charges come from that merchant's charges over the last year; nothing is
     * typed in. A bill the person removed earlier is brought back rather than added twice.
     */
    async addFinanceSetupBill(
      input: AddFinanceSetupBillInput,
      context: FinanceMutationContext,
    ): Promise<AddFinanceSetupBillResult> {
      return executeFinanceIdempotently(
        db,
        context,
        {
          idempotencyKey: input.idempotencyKey,
          operation: "add_finance_setup_bill",
          lockIdentities: [`finance-recurring:${context.userId}`],
          payload: input,
        },
        async (tx) => {
          const stamp = now();
          const userId = context.userId;
          const asOf = await today(tx, userId);
          const [charge] = await tx
            .select({
              id: financeTransactions.id,
              accountId: financeTransactions.accountId,
              category: financeTransactions.category,
              categoryId: financeTransactions.categoryId,
              categorySource: financeTransactions.categorySource,
              direction: financeTransactions.direction,
              merchant: financeTransactions.merchant,
              merchantId: financeTransactions.merchantId,
              pending: financeTransactions.pending,
              provider: financeAccounts.provider,
              accountCurrency: financeAccounts.currencyCode,
              amount: financeTransactions.amount,
              currencyCode: financeTransactions.currencyCode,
              date: ownerPostingDay(userId),
              included: financeAccounts.includeInPlanning,
              accountStatus: financeAccounts.status,
              providerCategoryDetailed: financeTransactions.providerCategoryDetailed,
            })
            .from(financeTransactions)
            .innerJoin(financeAccounts, eq(financeAccounts.id, financeTransactions.accountId))
            .where(
              and(
                eq(financeTransactions.userId, userId),
                eq(financeTransactions.id, input.transactionId),
                eq(financeAccounts.userId, userId),
              ),
            )
            .limit(1)
            .for("update");
          if (!charge || charge.provider === "manual")
            throw new AppError("not_found", "That charge was not found in your linked accounts.");
          if (
            charge.pending ||
            !charge.date ||
            charge.date > asOf ||
            !charge.included ||
            charge.accountStatus !== "connected" ||
            charge.amount <= 0 ||
            !charge.currencyCode ||
            charge.currencyCode !== charge.accountCurrency
          )
            throw new AppError(
              "unprocessable",
              "Choose a settled charge in the currency of a connected planning account.",
            );
          if (charge.direction !== "expense")
            throw new AppError("unprocessable", "Only spending can be added as a bill.");
          if (isCreditCardPaymentMovement(charge, !charge.pending))
            throw new AppError(
              "unprocessable",
              "A card payment isn't a bill: the charges on the card are counted instead.",
            );
          const key = normalizedMerchant(charge.merchant);
          const known = await tx
            .select()
            .from(financeRecurringObligations)
            .where(
              and(
                eq(financeRecurringObligations.userId, userId),
                eq(financeRecurringObligations.accountId, charge.accountId),
              ),
            )
            .for("update");
          const existing = known
            .filter(
              (row) =>
                row.anchorTransactionId === charge.id ||
                (row.cadence === input.cadence &&
                  (!row.sourceCurrencyCode || row.sourceCurrencyCode === charge.currencyCode) &&
                  ((charge.merchantId !== null && row.merchantId === charge.merchantId) ||
                    normalizedMerchant(row.merchant) === key) &&
                  Math.abs(row.expectedAmount - charge.amount) <= row.amountTolerance &&
                  (!row.lastObservedDate ||
                    matchesFinanceBillDate(row.lastObservedDate, row.cadence, charge.date))),
            )
            .sort(
              (a, b) =>
                Number(b.anchorTransactionId === charge.id) -
                Number(a.anchorTransactionId === charge.id),
            );
          const live = existing.find((row) => row.status !== "cancelled");
          if (live)
            throw new AppError(
              "conflict",
              live.status === "paused"
                ? `${live.displayName} is already a bill, paused in Finances settings.`
                : `${live.displayName} is already a bill.`,
            );
          // Refresh can retain a differently keyed inferred alias while the canonical key
          // stays withdrawn. A weak display name never transfers ownership to that alias,
          // but compatible retained peers must prevent resurrecting a second active bill.
          // Key occupancy survives stale amounts/dates; compatibility belongs to the live alias.
          const withdrawn = known.filter(
            (row) =>
              row.status === "cancelled" &&
              row.source === "inferred" &&
              !row.anchorTransactionId &&
              normalizedMerchant(row.merchant) === key,
          );
          const aliases =
            !charge.merchantId && withdrawn.length
              ? known.filter(
                  (row) =>
                    row.status !== "cancelled" &&
                    row.source === "inferred" &&
                    normalizedMerchant(row.merchant) !== key &&
                    normalizedMerchant(row.displayName) === key &&
                    row.cadence === input.cadence &&
                    row.lastObservedDate &&
                    (!row.sourceCurrencyCode || row.sourceCurrencyCode === charge.currencyCode) &&
                    Math.abs(row.expectedAmount - charge.amount) <= row.amountTolerance &&
                    matchesFinanceBillDate(row.lastObservedDate, row.cadence, charge.date),
                )
              : [];
          if (aliases.length) {
            const alias = aliases[0];
            const corroborated =
              aliases.length === 1 &&
              alias?.merchantId &&
              withdrawn.every((row) => row.merchantId === alias.merchantId);
            throw new AppError(
              "conflict",
              corroborated
                ? `${alias.displayName} is already a bill${alias.status === "paused" ? ", paused in Finances settings" : ""}.`
                : "A compatible bill has an uncertain merchant identity. Review existing bills before adding this charge.",
            );
          }
          const tolerance = Math.min(
            Math.max(300, Math.round(charge.amount * 0.08)),
            Math.floor(charge.amount * 0.2),
          );
          const matches = (
            await tx
              .select({
                id: financeTransactions.id,
                date: ownerPostingDay(userId),
                merchant: financeTransactions.merchant,
                merchantId: financeTransactions.merchantId,
              })
              .from(financeTransactions)
              .where(
                and(
                  eq(financeTransactions.userId, userId),
                  eq(financeTransactions.accountId, charge.accountId),
                  eq(financeTransactions.currencyCode, charge.currencyCode),
                  eq(financeTransactions.direction, "expense"),
                  eq(financeTransactions.pending, false),
                  gte(financeTransactions.amount, charge.amount - tolerance),
                  lte(financeTransactions.amount, charge.amount + tolerance),
                  gte(ownerPostingDay(userId), isoDaysBefore(asOf, addedBillWindowDays)),
                  lte(ownerPostingDay(userId), asOf),
                ),
              )
          ).filter(
            (row) =>
              ((charge.merchantId !== null && row.merchantId === charge.merchantId) ||
                normalizedMerchant(row.merchant) === key) &&
              matchesFinanceBillDate(charge.date, input.cadence, row.date),
          );
          const values = {
            accountId: charge.accountId,
            amountTolerance: tolerance,
            anchorTransactionId: charge.id,
            sourceCurrencyCode: charge.currencyCode,
            cadence: input.cadence,
            confidence: 10_000,
            expectedAmount: charge.amount,
            kind: "bill" as const,
            lastObservedDate: charge.date,
            merchantId: charge.merchantId,
            nextExpectedDate: financeSetupNextDateAfter(charge.date, input.cadence, asOf),
            source: "user" as const,
            status: "active" as const,
          };
          const removed = existing[0];
          const [saved] = removed
            ? await tx
                .update(financeRecurringObligations)
                .set({
                  ...values,
                  revision: sql`${financeRecurringObligations.revision} + 1`,
                  updatedAt: stamp,
                })
                .where(eq(financeRecurringObligations.id, removed.id))
                .returning()
            : await tx
                .insert(financeRecurringObligations)
                .values({
                  ...values,
                  displayName: titleCaseMerchant(charge.merchant),
                  merchant: key,
                  userId,
                })
                .returning();
          if (!saved) throw new AppError("internal_error", "The bill could not be saved.");
          await tx.insert(auditEvents).values(
            auditValues({
              action: removed
                ? "finance.recurring_obligation_updated"
                : "finance.recurring_obligation_created",
              before: removed
                ? {
                    status: removed.status,
                    cadence: removed.cadence,
                    expectedAmount: removed.expectedAmount,
                    nextExpectedDate: removed.nextExpectedDate,
                  }
                : null,
              after: {
                status: saved.status,
                cadence: saved.cadence,
                expectedAmount: saved.expectedAmount,
                nextExpectedDate: saved.nextExpectedDate,
                fromTransactionId: charge.id,
                via: "finance_setup",
              },
              entityId: saved.id,
              entityType: "finance_recurring_obligation",
              principal: context,
              requestId: context.requestId,
            }),
          );
          const draft = await readDraft(tx, userId);
          const bill = draft.bills.find((row) => row.id === saved.id);
          if (!bill) throw new AppError("internal_error", "The bill could not be read back.");
          const [category] = charge.categoryId
            ? await tx
                .select({ name: financeCategories.name })
                .from(financeCategories)
                .where(
                  and(
                    eq(financeCategories.userId, userId),
                    eq(financeCategories.id, charge.categoryId),
                  ),
                )
                .limit(1)
            : [];
          return {
            bill,
            linkedCharges: matches.filter((row) => row.id !== charge.id).length,
            categoryName: category?.name ?? null,
            restored: Boolean(removed),
            draft,
          };
        },
      );
    },

    /** Applies every answer, the derived profile facts and the audit trail in one commit. */
    async confirmFinanceSetupDraft(
      input: ConfirmFinanceSetupDraftInput,
      context: FinanceMutationContext,
    ): Promise<ConfirmFinanceSetupDraftResult> {
      if (input.payReview && context.actorType !== "user")
        throw new AppError("forbidden", "The account owner must confirm these pay sources.");
      return executeFinanceIdempotently(
        db,
        context,
        {
          idempotencyKey: input.idempotencyKey,
          operation: "confirm_finance_setup_draft",
          lockIdentities: [
            `finance-profile:${context.userId}`,
            `finance-recurring:${context.userId}`,
          ],
          payload: input,
        },
        async (tx) => {
          const stamp = now();
          const userId = context.userId;
          const asOf = await today(tx, userId);
          if (input.reviewRevision) await lockSetupSources(tx, userId);
          const observed =
            input.reviewRevision || input.payReview?.manual ? await readDraft(tx, userId) : null;
          if (input.reviewRevision && observed) {
            const payIds = new Set(input.pay.map((row) => row.id));
            const billIds = new Set(input.bills.map((row) => row.id));
            if (
              input.reviewRevision !== observed.reviewRevision ||
              (input.payReview && observed.pay.some((row) => !payIds.has(row.id))) ||
              (!input.payReview &&
                (observed.bills.length !== billIds.size ||
                  observed.bills.some((row) => !billIds.has(row.id)))) ||
              (input.payReview && input.bills.length)
            )
              throw new AppError(
                "conflict",
                "Setup changed. Reload the full review before confirming.",
              );
          }
          const streams = input.pay.length
            ? await tx
                .select()
                .from(financeIncomeStreams)
                .where(eq(financeIncomeStreams.userId, userId))
                .orderBy(financeIncomeStreams.id)
                .for("update")
            : [];
          const bills = input.bills.length
            ? await tx
                .select()
                .from(financeRecurringObligations)
                .where(
                  and(
                    eq(financeRecurringObligations.userId, userId),
                    inArray(
                      financeRecurringObligations.id,
                      input.bills.map((row) => row.id),
                    ),
                  ),
                )
                .for("update")
            : [];
          for (const [decisions, found, label] of [
            [input.pay, streams, "pay"],
            [input.bills, bills, "bill"],
          ] as const)
            for (const decision of decisions) {
              const row = found.find((item) => item.id === decision.id);
              if (!row) throw new AppError("not_found", `A ${label} item was not found.`);
              if (row.revision !== decision.revision)
                throw new AppError(
                  "conflict",
                  "Something changed since this was shown. Reload setup and check again.",
                );
            }
          const change = input.payReview?.transition;
          const transition = change
            ? { ...change, effectiveDate: change.effectiveDate ?? asOf }
            : undefined;
          if (transition && transition.effectiveDate > asOf)
            throw new AppError("invalid_request", "Choose the date this change took effect.");
          const previous = streams.find((stream) => stream.id === transition?.previousId);
          const current = streams.find((stream) => stream.id === transition?.currentId);
          const links = resolvePayrollLinks(streams, input, asOf);
          if (input.payReview?.transition || input.payReview?.unlinkId) {
            for (const before of streams) {
              const changed = links.get(before.id);
              if (
                !changed ||
                !before.payrollJobId ||
                changed.payrollJobId === before.payrollJobId ||
                input.pay.some((row) => row.id === before.id)
              )
                continue;
              await tx
                .update(financeIncomeStreams)
                .set({
                  ...changed,
                  revision: before.revision + 1,
                  scheduleCarry: carrySchedule(before, {}),
                  updatedAt: stamp,
                })
                .where(eq(financeIncomeStreams.id, before.id));
              await tx.insert(auditEvents).values(
                auditValues({
                  action: "finance.income_stream_updated",
                  before: { jobId: before.payrollJobId },
                  after: { jobId: changed.payrollJobId, via: "finance_setup" },
                  entityId: before.id,
                  entityType: "finance_income_stream",
                  principal: context,
                  requestId: context.requestId,
                }),
              );
            }
          }
          if (change && (!previous || !current || current.id === previous.id))
            throw new AppError("invalid_request", "Select both deposits for this pay change.");
          if (change?.kind === "split_deposit" && previous && current) {
            const dateOf = (row: typeof current) =>
              input.pay.find((decision) => decision.id === row.id)?.nextDate ??
              row.nextExpectedDate;
            const cadenceOf = (row: typeof current) =>
              correctedPayCadence(
                row,
                input.pay.find((decision) => decision.id === row.id),
              );
            if (
              !previous.accountId ||
              !current.accountId ||
              previous.accountId === current.accountId ||
              cadenceOf(previous) !== cadenceOf(current) ||
              dateOf(previous) !== dateOf(current) ||
              !dateOf(current)
            )
              throw new AppError(
                "invalid_request",
                "Split pay needs separate accounts with the same payday and frequency.",
              );
          }
          for (const decision of input.pay) {
            const before = streams.find((row) => row.id === decision.id);
            if (!before) continue;
            if (decision.keep === null) {
              if (
                !input.payReview ||
                before.setupPayReviewedAt ||
                !observed?.pay.some((row) => row.id === before.id && !row.reviewed)
              ) {
                throw new AppError("conflict", "Only unconfirmed pay can be left for later.");
              }
              continue;
            }
            if (!input.payReview && before.setupPayReviewedAt)
              throw new AppError(
                "conflict",
                "Review these pay sources in the current version of setup.",
              );
            if (
              input.reviewRevision &&
              decision.keep &&
              before.cadence !== "irregular" &&
              (decision.nextDate ?? before.nextExpectedDate ?? "") <= asOf
            )
              throw new AppError(
                "invalid_request",
                "Confirm an upcoming date for each current deposit.",
              );
            if (input.payReview && decision.nextDate && decision.nextDate <= asOf)
              throw new AppError("invalid_request", "Choose an upcoming payday.");
            const correctedDays = decision.semimonthlyDays;
            const anchor = decision.nextDate ?? before.nextExpectedDate;
            const cadence = correctedPayCadence(before, decision);
            if (
              (correctedDays && (!input.payReview || cadence !== "semimonthly")) ||
              (input.payReview &&
                decision.keep &&
                cadence === "semimonthly" &&
                (!anchor ||
                  !nextPayCalendarDate(anchor, cadence, correctedDays ?? before.payCalendarDays)))
            )
              throw new AppError(
                "invalid_request",
                "Enter both monthly paydays, including the upcoming date.",
              );
            const payCalendarDays =
              correctedDays ??
              (decision.nextDate &&
              decision.nextDate !== before.nextExpectedDate &&
              before.cadence === "monthly"
                ? [Number(decision.nextDate.slice(8))]
                : before.payCalendarDays);
            const review = input.payReview
              ? { setupPayReviewedAt: stamp, ...links.get(before.id), payCalendarDays }
              : {};
            const [after] = await tx
              .update(financeIncomeStreams)
              .set({
                source: "user",
                ...review,
                cadence,
                status: decision.keep ? "active" : "paused",
                scheduleCarry: carrySchedule(before, {
                  cadence,
                  payCalendarDays: input.payReview ? payCalendarDays : before.payCalendarDays,
                  status: decision.keep ? "active" : "paused",
                  expectedAmount: decision.amountCents ?? before.expectedAmount,
                  nextExpectedDate: decision.nextDate ?? before.nextExpectedDate,
                }),
                ...(decision.amountCents !== undefined
                  ? {
                      expectedAmount: decision.amountCents,
                      ...(input.payReview ? { confidence: 10_000 } : {}),
                    }
                  : {}),
                ...(decision.nextDate !== undefined ? { nextExpectedDate: decision.nextDate } : {}),
                revision: sql`${financeIncomeStreams.revision} + 1`,
                updatedAt: stamp,
              })
              .where(eq(financeIncomeStreams.id, before.id))
              .returning();
            await tx.insert(auditEvents).values(
              auditValues({
                action: "finance.income_stream_updated",
                before: {
                  cadence: before.cadence,
                  jobId: before.payrollJobId,
                  transition: before.payrollTransition,
                  status: before.status,
                  expectedAmount: before.expectedAmount,
                  nextExpectedDate: before.nextExpectedDate,
                },
                after: {
                  cadence: after?.cadence,
                  status: after?.status,
                  expectedAmount: after?.expectedAmount,
                  nextExpectedDate: after?.nextExpectedDate,
                  via: "finance_setup",
                  reviewed: Boolean(input.payReview),
                  jobId: after?.payrollJobId,
                  transition: after?.payrollTransition,
                },
                entityId: before.id,
                entityType: "finance_income_stream",
                principal: context,
                requestId: context.requestId,
              }),
            );
          }
          const manual = input.payReview?.manual;
          if (manual) {
            if (manual.nextDate <= asOf)
              throw new AppError("invalid_request", "Choose an upcoming payday.");
            const options = observed?.fundingAccounts ?? [];
            const funding =
              options.find((row) => row.id === manual.accountId) ??
              (!manual.accountId && options.length === 1 ? options[0] : undefined);
            if (!funding)
              throw new AppError(
                "invalid_request",
                "Choose the current checking account this pay goes into.",
              );
            const id = crypto.randomUUID();
            await tx.insert(financeIncomeStreams).values({
              id,
              userId,
              payer: `manual:${id}`,
              accountId: funding.id,
              displayName: manual.name,
              cadence: manual.cadence,
              sourceCurrencyCode: "USD",
              payCalendarDays:
                manual.semimonthlyDays ??
                (manual.cadence === "monthly" ? [Number(manual.nextDate.slice(8))] : null),
              expectedAmount: manual.amountCents,
              amountTolerance: 0,
              nextExpectedDate: manual.nextDate,
              confidence: 10_000,
              source: "user",
              status: "active",
              setupPayReviewedAt: stamp,
              payrollJobId: id,
            });
            await tx.insert(auditEvents).values(
              auditValues({
                action: "finance.income_stream_updated",
                before: null,
                after: { status: "active", reviewed: true, via: "finance_setup" },
                entityId: id,
                entityType: "finance_income_stream",
                principal: context,
                requestId: context.requestId,
              }),
            );
          }
          for (const decision of input.bills) {
            const before = bills.find((row) => row.id === decision.id);
            if (!before) continue;
            const [after] = await tx
              .update(financeRecurringObligations)
              .set({
                source: "user",
                status: decision.keep ? "active" : "cancelled",
                scheduleCarry: carrySchedule(before, {
                  status: decision.keep ? "active" : "cancelled",
                  expectedAmount: decision.amountCents ?? before.expectedAmount,
                  nextExpectedDate: decision.nextDate ?? before.nextExpectedDate,
                }),
                ...(decision.amountCents !== undefined
                  ? { expectedAmount: decision.amountCents }
                  : {}),
                ...(decision.nextDate !== undefined ? { nextExpectedDate: decision.nextDate } : {}),
                revision: sql`${financeRecurringObligations.revision} + 1`,
                updatedAt: stamp,
              })
              .where(eq(financeRecurringObligations.id, before.id))
              .returning();
            await tx.insert(auditEvents).values(
              auditValues({
                action: "finance.recurring_obligation_updated",
                before: {
                  status: before.status,
                  expectedAmount: before.expectedAmount,
                  nextExpectedDate: before.nextExpectedDate,
                },
                after: {
                  status: after?.status,
                  expectedAmount: after?.expectedAmount,
                  nextExpectedDate: after?.nextExpectedDate,
                  via: "finance_setup",
                },
                entityId: before.id,
                entityType: "finance_recurring_obligation",
                principal: context,
                requestId: context.requestId,
              }),
            );
          }

          const { draft, reserveCents } = await readSetup(tx, userId);
          if (
            input.reviewRevision &&
            draft.unavailableReason &&
            (input.pay.some((row) => row.keep) ||
              input.payReview?.manual ||
              input.bills.some((row) => row.keep))
          )
            throw new AppError(
              "conflict",
              "Review the account balances and currencies before confirming.",
            );
          const keptPay = draft.pay.filter((row) => row.reviewed && row.status === "active");
          const keptBills = draft.bills.filter((row) =>
            input.bills.some((decision) => decision.id === row.id && decision.keep),
          );
          const prior = await tx.query.financeProfileVersions.findFirst({
            orderBy: [desc(financeProfileVersions.version)],
            where: eq(financeProfileVersions.userId, userId),
          });
          const provenance: FinanceProvenance = {
            actorId: context.actorId,
            actorType: context.actorType,
            confidence: 1,
            evidence: { source: "finance_setup", asOf },
            maintenanceRunId: null,
            observedAt: stamp.toISOString(),
            requestId: context.requestId,
            sourceId: null,
          };
          const monthlyIncome = draft.plan.incomeMonthlyCents;
          const payday =
            keptPay
              .filter((row) => row.cadence !== "irregular" && row.nextDate && row.nextDate > asOf)
              .map((row) => row.nextDate as string)
              .sort()[0] ?? null;
          const priorPlanning = prior?.planning
            ? financeSetupPlanningSchema.parse(prior.planning)
            : null;
          const priorTakeHome = financeProvenanceSchema.safeParse(
            prior?.provenance.expectedMonthlyTakeHome,
          );
          const updateTakeHome =
            prior?.expectedMonthlyTakeHome == null ||
            (priorTakeHome.success && priorTakeHome.data.evidence.source === "finance_setup");
          const changes = {
            ...(input.payReview && keptPay.length
              ? {
                  incomeStability:
                    monthlyIncome !== null ? ("stable" as const) : ("variable" as const),
                }
              : {}),
            ...(input.payReview && updateTakeHome
              ? { expectedMonthlyTakeHome: monthlyIncome === null ? null : monthlyIncome / 100 }
              : {}),
            // Reserves are savings-like accounts, never checking, and never overwrite an answer.
            ...(reserveCents !== null && reserveCents >= 0 && prior?.liquidReserves == null
              ? { liquidReserves: reserveCents / 100 }
              : {}),
            planning: financeSetupPlanningSchema.parse({
              ...(priorPlanning ?? {}),
              recurringIncome:
                input.payReview &&
                (!priorPlanning?.recurringIncome ||
                  priorPlanning.recurringIncome.provenance.evidence.source === "finance_setup")
                  ? monthlyIncome === null
                    ? null
                    : { amountCents: monthlyIncome, nextDate: payday, provenance }
                  : (priorPlanning?.recurringIncome ?? null),
              obligations: input.bills.length
                ? [
                    ...(priorPlanning?.obligations ?? []).filter(
                      (prior) => !input.bills.some((row) => row.id === prior.id),
                    ),
                    ...keptBills.map((row) => ({
                      id: row.id,
                      name: row.name,
                      amountCents: financeSetupMonthlyCents(row.amountCents, row.cadence),
                      dueDay: row.nextDate ? Number(row.nextDate.slice(8, 10)) : null,
                      provenance,
                      debtAccountId: null,
                    })),
                  ]
                : (priorPlanning?.obligations ?? []),
            }),
          } as const;
          const profile = await appendFinanceProfile(
            tx,
            { changes, keepUnchanged: true },
            context,
            stamp,
            {
              evidence: { source: "finance_setup", asOf },
            },
          );
          return { draft, profileVersion: profile.version };
        },
      );
    },
  };
}
