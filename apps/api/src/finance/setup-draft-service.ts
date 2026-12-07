import {
  auditEvents,
  type Database,
  financeAccounts,
  financeCategories,
  financeIncomeStreams,
  financeProfileVersions,
  financeRecurringObligations,
  financeTransactionRelationships,
  financeTransactions,
  users,
} from "@personal-os/database";
import {
  type ConfirmFinanceSetupDraftInput,
  type ConfirmFinanceSetupDraftResult,
  type FinanceProvenance,
  type FinanceSetupDraft,
  type FinanceSetupNotSpending,
  financeSetupMonthlyCents,
  financeSetupPlanningSchema,
  financeSetupReserveCents,
  localDateAt,
  localDateToIso,
  projectFinanceSetupDraft,
} from "@personal-os/domain";
import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { auditValues } from "../audit.js";
import { AppError } from "../errors.js";
import { observesCardPurchases, settledCardPaymentIds } from "./card-payment.js";
import {
  executeFinanceIdempotently,
  type FinanceMutationContext,
  type FinanceTransaction,
} from "./context.js";
import { appendFinanceProfile } from "./profile-writer.js";

type Reader = Database | FinanceTransaction;
const spendingWindowDays = 130;
const notSpendingWindowDays = 60;

const isoDaysBefore = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);

/** The owner's planning-timezone date at `at`. */
export async function readFinancePlanningDate(tx: Reader, userId: string, at: Date) {
  const [user] = await tx
    .select({ timezone: users.planningTimezone })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!user) throw new AppError("not_found", "Account not found.");
  return localDateToIso(localDateAt(at, user.timezone));
}

/**
 * The owner's pay, bills and synced accounts in the shape the shared left-to-spend projection
 * reads. Manual accounts never contribute. Guided setup and the Finances glance both use it.
 */
export async function readFinanceLeftToSpendRows(tx: Reader, userId: string) {
  // A transaction holds one connection: read one after another, never concurrently.
  const streams = await tx
    .select()
    .from(financeIncomeStreams)
    .where(eq(financeIncomeStreams.userId, userId));
  const obligations = await tx
    .select()
    .from(financeRecurringObligations)
    .where(eq(financeRecurringObligations.userId, userId));
  const accounts = await tx
    .select()
    .from(financeAccounts)
    .where(eq(financeAccounts.userId, userId));
  const synced = accounts.filter((account) => account.provider !== "manual");
  const setupAccounts = synced.map((account) => ({
    id: account.id,
    kind: account.kind,
    providerType: account.providerType ?? null,
    providerSubtype: account.providerSubtype ?? null,
    connectionId: account.providerItemRecordId ?? account.providerItemId ?? null,
    confirmedRole: account.confirmedRole,
    name: account.name,
    connected: account.status === "connected",
    syncCurrent: account.syncState === "current",
    includeInPlanning: account.includeInPlanning,
    balanceCents: account.balance,
    currencyCode: account.currencyCode,
  }));
  const incomeStreams = streams.map((row) => ({
    id: row.id,
    revision: row.revision,
    displayName: row.displayName,
    cadence: row.cadence,
    expectedAmountCents: row.expectedAmount,
    nextExpectedDate: row.nextExpectedDate,
    confidenceBasisPoints: row.confidence,
    status: row.status,
  }));
  const obligationRows = obligations.map((row) => ({
    id: row.id,
    revision: row.revision,
    displayName: row.displayName,
    merchant: row.merchant,
    merchantId: row.merchantId,
    kind: row.kind,
    cadence: row.cadence,
    expectedAmountCents: row.expectedAmount,
    nextExpectedDate: row.nextExpectedDate,
    status: row.status,
  }));
  return { synced, accounts: setupAccounts, incomeStreams, obligations: obligationRows };
}

/**
 * Guided setup over synced facts: reads what nohmi found and applies the person's yes/no
 * answers. Manual accounts never contribute, and nothing here invents a value.
 */
export function createFinanceSetupDraftService({ db, now }: { db: Database; now: () => Date }) {
  const today = (tx: Reader, userId: string) => readFinancePlanningDate(tx, userId, now());

  async function readDraft(tx: Reader, userId: string): Promise<FinanceSetupDraft> {
    return (await readSetup(tx, userId)).draft;
  }

  /** The draft, plus the reserve balance its accounts show, from one read. */
  async function readSetup(
    tx: Reader,
    userId: string,
  ): Promise<{ draft: FinanceSetupDraft; reserveCents: number | null }> {
    const asOf = await today(tx, userId);
    const facts = await readFinanceLeftToSpendRows(tx, userId);
    const synced = facts.synced;
    const connectedIds = synced
      .filter((account) => account.status === "connected" && account.includeInPlanning)
      .map((account) => account.id);
    const rows = connectedIds.length
      ? await tx
          .select({
            id: financeTransactions.id,
            accountId: financeTransactions.accountId,
            amount: financeTransactions.amount,
            category: financeTransactions.category,
            categoryId: financeTransactions.categoryId,
            categorySource: financeTransactions.categorySource,
            direction: financeTransactions.direction,
            merchant: financeTransactions.merchant,
            merchantId: financeTransactions.merchantId,
            pending: financeTransactions.pending,
            providerCategoryDetailed: financeTransactions.providerCategoryDetailed,
            transactionDate: financeTransactions.transactionDate,
            transferGroupId: financeTransactions.transferGroupId,
          })
          .from(financeTransactions)
          .where(
            and(
              eq(financeTransactions.userId, userId),
              inArray(financeTransactions.accountId, connectedIds),
              gte(financeTransactions.transactionDate, isoDaysBefore(asOf, spendingWindowDays)),
            ),
          )
          .orderBy(desc(financeTransactions.transactionDate))
          .limit(5_000)
      : [];
    const [earliest] = connectedIds.length
      ? await tx
          .select({ date: sql<string | null>`min(${financeTransactions.transactionDate})` })
          .from(financeTransactions)
          .where(
            and(
              eq(financeTransactions.userId, userId),
              inArray(financeTransactions.accountId, connectedIds),
            ),
          )
      : [];
    const cards = new Set(
      synced.filter((account) => observesCardPurchases(account)).map((account) => account.id),
    );
    const cardPayments = settledCardPaymentIds(rows, cards);
    const refundIds = new Set(
      (
        await tx
          .select({ ids: financeTransactionRelationships.transactionIds })
          .from(financeTransactionRelationships)
          .where(
            and(
              eq(financeTransactionRelationships.userId, userId),
              eq(financeTransactionRelationships.relationship, "refund"),
            ),
          )
      ).flatMap((row) => row.ids),
    );
    const recentFrom = isoDaysBefore(asOf, notSpendingWindowDays);
    const notSpending: FinanceSetupNotSpending[] = [];
    const seenGroups = new Set<string>();
    for (const row of rows) {
      if (row.pending || row.transactionDate < recentFrom) continue;
      const kind = cardPayments.has(row.id)
        ? "card_payment"
        : row.direction === "transfer"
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
    const draft = projectFinanceSetupDraft({
      asOf,
      incomeStreams: facts.incomeStreams,
      obligations: facts.obligations,
      accounts: setupAccounts,
      expenses: rows
        .filter((row) => row.direction === "expense" && !row.pending)
        .map((row) => ({
          id: row.id,
          date: row.transactionDate,
          amountCents: row.amount,
          merchant: row.merchant,
          merchantId: row.merchantId,
          categoryId: row.categoryId,
          categoryName: row.categoryId ? (categoryNames.get(row.categoryId) ?? null) : null,
          notSpending: cardPayments.has(row.id),
        })),
      notSpending,
      earliestTransactionDate: earliest?.date ?? null,
    });
    return { draft, reserveCents: financeSetupReserveCents(setupAccounts) };
  }

  return {
    getFinanceSetupDraft(userId: string) {
      return db.transaction((tx) => readDraft(tx, userId), {
        isolationLevel: "repeatable read",
        accessMode: "read only",
      });
    },

    /** Applies every answer, the derived profile facts and the audit trail in one commit. */
    async confirmFinanceSetupDraft(
      input: ConfirmFinanceSetupDraftInput,
      context: FinanceMutationContext,
    ): Promise<ConfirmFinanceSetupDraftResult> {
      return executeFinanceIdempotently(
        db,
        context,
        {
          idempotencyKey: input.idempotencyKey,
          operation: "confirm_finance_setup_draft",
          lockIdentities: [`finance-profile:${context.userId}`],
          payload: input,
        },
        async (tx) => {
          const stamp = now();
          const userId = context.userId;
          const asOf = await today(tx, userId);
          const streams = input.pay.length
            ? await tx
                .select()
                .from(financeIncomeStreams)
                .where(
                  and(
                    eq(financeIncomeStreams.userId, userId),
                    inArray(
                      financeIncomeStreams.id,
                      input.pay.map((row) => row.id),
                    ),
                  ),
                )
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
          for (const decision of input.pay) {
            const before = streams.find((row) => row.id === decision.id);
            if (!before) continue;
            const [after] = await tx
              .update(financeIncomeStreams)
              .set({
                source: "user",
                status: decision.keep ? "active" : "paused",
                ...(decision.amountCents !== undefined
                  ? { expectedAmount: decision.amountCents }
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
          const keptPay = draft.pay.filter((row) =>
            input.pay.some((decision) => decision.id === row.id && decision.keep),
          );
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
          const steady = keptPay.filter((row) => row.steady);
          const monthlyIncome = steady.length
            ? steady.reduce(
                (sum, row) => sum + (financeSetupMonthlyCents(row.amountCents, row.cadence) ?? 0),
                0,
              )
            : null;
          const payday =
            keptPay
              .filter((row) => row.cadence !== "irregular" && row.nextDate)
              .map((row) => row.nextDate as string)
              .sort()[0] ?? null;
          const priorPlanning = prior?.planning
            ? financeSetupPlanningSchema.parse(prior.planning)
            : null;
          const changes = {
            ...(keptPay.length
              ? {
                  incomeStability:
                    steady.length === keptPay.length ? ("stable" as const) : ("variable" as const),
                }
              : {}),
            ...(monthlyIncome !== null ? { expectedMonthlyTakeHome: monthlyIncome / 100 } : {}),
            // Reserves are savings-like accounts, never checking, and never overwrite an answer.
            ...(reserveCents !== null && reserveCents >= 0 && prior?.liquidReserves == null
              ? { liquidReserves: reserveCents / 100 }
              : {}),
            planning: financeSetupPlanningSchema.parse({
              ...(priorPlanning ?? {}),
              recurringIncome:
                monthlyIncome !== null
                  ? { amountCents: monthlyIncome, nextDate: payday, provenance }
                  : (priorPlanning?.recurringIncome ?? null),
              obligations: keptBills.map((row) => ({
                id: row.id,
                name: row.name,
                amountCents: financeSetupMonthlyCents(row.amountCents, row.cadence),
                dueDay: row.nextDate ? Number(row.nextDate.slice(8, 10)) : null,
                provenance,
                debtAccountId: null,
              })),
            }),
          } as const;
          const profile = await appendFinanceProfile(tx, { changes }, context, stamp, {
            evidence: { source: "finance_setup", asOf },
          });
          return { draft, profileVersion: profile.version };
        },
      );
    },
  };
}
