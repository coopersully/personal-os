import {
  type Database,
  financeAccounts,
  financeBalanceSnapshots,
  financeBudgetCloseRevisions,
  financeCategories,
  financeIncomeStreams,
  financeRecurringObligations,
  financeTransactions,
  users,
} from "@personal-os/database";
import {
  addDays,
  addMonths,
  dateIn,
  daysInRange,
  type FinanceMonth,
  type FinanceMonthState,
  type FinanceMonths,
  finalDayOfMonth,
  financeMonthFinishedDay,
  financeMonthsAveraged,
  financeMonthsSchema,
} from "@personal-os/domain";
import { and, asc, desc, eq, inArray, isNotNull, min } from "drizzle-orm";
import { AppError } from "../errors.js";
import type { FinanceTransaction } from "./context.js";
import { type MonthMovement, netWorthAt } from "./months-balances.js";
import {
  averageFinanceMonths,
  averageNotes,
  comingNotes,
  type MonthFacts,
  monthNotes,
  type ProjectedMonth,
  projectFinanceMonth,
} from "./months-projection.js";
import { financePostingDay } from "./posting-day.js";
import { providerGapRanges } from "./provider-history-gaps.js";
import { createFinanceRecurringOccurrenceService } from "./recurring-occurrence-service.js";
import { loadFinanceSpendingEvidence } from "./spending-evidence.js";

/** History that starts this early in a month still covers it. */
const fullMonthDays = 5;

/** The balances and movements behind net worth, for every account in the plan. */
async function readNetWorth(
  tx: FinanceTransaction,
  userId: string,
  accounts: (typeof financeAccounts.$inferSelect)[],
  gaps: Awaited<ReturnType<typeof providerGapRanges>>,
  timezone: string,
  dates: string[],
) {
  const ids = accounts.map((account) => account.id);
  if (!ids.length) return dates.map(() => null);
  const snapshots = await tx
    .selectDistinctOn([financeBalanceSnapshots.accountId, financeBalanceSnapshots.observedOn], {
      accountId: financeBalanceSnapshots.accountId,
      date: financeBalanceSnapshots.observedOn,
      balanceCents: financeBalanceSnapshots.balanceCents,
    })
    .from(financeBalanceSnapshots)
    .where(
      and(
        eq(financeBalanceSnapshots.userId, userId),
        inArray(financeBalanceSnapshots.accountId, ids),
        isNotNull(financeBalanceSnapshots.balanceCents),
      ),
    )
    .orderBy(
      asc(financeBalanceSnapshots.accountId),
      asc(financeBalanceSnapshots.observedOn),
      desc(financeBalanceSnapshots.observedAt),
    );
  const day = financePostingDay(timezone);
  const rows = await tx
    .select({
      accountId: financeTransactions.accountId,
      date: day,
      cents: financeTransactions.amount,
      direction: financeTransactions.direction,
      providerDirection: financeTransactions.providerDirection,
    })
    .from(financeTransactions)
    .where(
      and(
        eq(financeTransactions.userId, userId),
        inArray(financeTransactions.accountId, ids),
        eq(financeTransactions.pending, false),
      ),
    );
  const movements = rows.flatMap((row): MonthMovement[] => {
    const direction = row.providerDirection ?? row.direction;
    return row.date && direction !== "transfer"
      ? [
          {
            accountId: row.accountId,
            date: row.date,
            cents: row.cents,
            direction: direction === "income" ? "in" : "out",
          },
        ]
      : [];
  });
  return netWorthAt({
    accounts,
    snapshots: snapshots.flatMap((row) =>
      row.balanceCents === null ? [] : [{ ...row, balanceCents: row.balanceCents }],
    ),
    movements,
    gaps,
    dates,
  });
}

/** Paychecks and bills still due this month, from the schedules the person confirmed. */
async function readComing(
  db: Database,
  tx: FinanceTransaction,
  userId: string,
  range: { from: string; to: string },
  savings: ReadonlySet<string>,
  at: Date,
) {
  const { listFinanceRecurringOccurrences } = createFinanceRecurringOccurrenceService({
    db,
    now: () => at,
  });
  const page = await listFinanceRecurringOccurrences(userId, range, tx).catch((error: unknown) => {
    // Schedules that can't be read leave the month's own figures standing.
    if (error instanceof AppError && error.code === "conflict") return null;
    throw error;
  });
  if (!page) return null;
  const waiting = page.occurrences
    .filter(
      (row) =>
        row.inCurrentSchedule &&
        (row.matchState === "expected" || row.matchState === "partially_matched") &&
        row.currencyCode === "USD" &&
        !!row.remainingExpectedCents &&
        !savings.has(row.source.id),
    )
    .map((row) => ({
      kind: row.source.kind,
      name: row.displayName,
      date: row.localDate,
      cents: row.remainingExpectedCents ?? 0,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const of = (kind: string) =>
    waiting.filter((row) => row.kind === kind).map(({ kind: _, ...row }) => row);
  return { paychecks: of("income"), bills: of("obligation") };
}

/**
 * What came in, went out and was kept in each of the last months, and a usual month. Out is the
 * Spending page's own figure for the same dates. Each month is read by itself, so one that can't
 * be reconciled never takes the others away. Reading creates no questions and changes nothing.
 */
export function createFinanceMonthsService({
  db,
  now = () => new Date(),
}: {
  db: Database;
  now?: () => Date;
}) {
  const read = async (tx: FinanceTransaction, userId: string): Promise<FinanceMonths> => {
    const at = now();
    const [owner] = await tx
      .select({ timezone: users.planningTimezone })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!owner) throw new AppError("not_found", "Account not found.");
    const { timezone } = owner;
    const today = dateIn(timezone, at);
    const thisMonth = today.slice(0, 7);
    const all = await tx.select().from(financeAccounts).where(eq(financeAccounts.userId, userId));
    const accounts = all.filter((account) => account.includeInPlanning);
    const ids = accounts.map((account) => account.id);
    const nameOf = new Map(accounts.map((row) => [row.id, row.userAlias ?? row.name]));
    const spendingIds = accounts
      .filter((account) => account.kind === "cash" || account.kind === "debt")
      .map((account) => account.id);
    const [oldest] = spendingIds.length
      ? await tx
          .select({ date: min(financePostingDay(timezone)) })
          .from(financeTransactions)
          .where(
            and(
              eq(financeTransactions.userId, userId),
              inArray(financeTransactions.accountId, spendingIds),
            ),
          )
      : [];
    const historyFrom = oldest?.date ?? null;
    // A connected bank that has never finished a sync is still sending its past.
    const loading = accounts.some(
      (account) =>
        account.provider === "plaid" &&
        spendingIds.includes(account.id) &&
        account.status === "connected" &&
        !account.lastSyncedAt,
    );
    const categories = await tx
      .select({ id: financeCategories.id, name: financeCategories.name })
      .from(financeCategories)
      .where(eq(financeCategories.userId, userId));
    const obligations = await tx
      .select()
      .from(financeRecurringObligations)
      .where(eq(financeRecurringObligations.userId, userId));
    const streams = await tx
      .select()
      .from(financeIncomeStreams)
      .where(eq(financeIncomeStreams.userId, userId));
    const closes = await tx
      .select({ month: financeBudgetCloseRevisions.periodMonth })
      .from(financeBudgetCloseRevisions)
      .where(eq(financeBudgetCloseRevisions.userId, userId));
    const checked = new Set(closes.map((row) => row.month));
    const gaps = await providerGapRanges(tx, ids, at);
    const facts: MonthFacts = {
      categories,
      bills: obligations.filter((row) => row.kind !== "savings" && row.status !== "needs_review"),
      streams,
    };

    const wanted = Array.from({ length: financeMonthsAveraged + 1 }, (_, index) =>
      addMonths(thisMonth, index - financeMonthsAveraged),
    ).filter((month) => month === thisMonth || (historyFrom && historyFrom.slice(0, 7) <= month));
    const worth = await readNetWorth(tx, userId, accounts, gaps, timezone, [
      finalDayOfMonth(addMonths(wanted[0] as string, -1)),
      ...wanted.map((month) => (month === thisMonth ? today : finalDayOfMonth(month))),
    ]);

    const read: { month: FinanceMonth; projected: ProjectedMonth | null }[] = [];
    for (const [index, month] of wanted.entries()) {
      const from = `${month}-01`;
      const through = finalDayOfMonth(month);
      const scope = {
        from,
        through,
        timezone,
        accountIds: null,
        categoryIds: null,
        basis: "personal_cost" as const,
        includePending: true,
        subtractRefunds: true,
      };
      const projected = await loadFinanceSpendingEvidence(tx, userId, at.toISOString(), scope, {
        accounts: all,
      })
        .then((evidence) => projectFinanceMonth(evidence, scope, facts))
        .catch((error: unknown) => {
          if (error instanceof AppError && error.code === "conflict") return null;
          throw error;
        });
      const gap = gaps.find(
        (row) => spendingIds.includes(row.id) && row.from <= through && row.through >= from,
      );
      const state: FinanceMonthState =
        month === thisMonth
          ? projected
            ? "current"
            : "unreadable"
          : !projected
            ? "unreadable"
            : gap
              ? "gap"
              : historyFrom && historyFrom > addDays(from, fullMonthDays)
                ? "partial"
                : month === addMonths(thisMonth, -1) &&
                    Number(today.slice(8)) < financeMonthFinishedDay
                  ? "settling"
                  : "finished";
      const start = worth[index];
      const end = worth[index + 1];
      const changeCents = start && end ? end.cents - start.cents : null;
      read.push({
        projected,
        month: {
          month,
          from,
          through,
          state,
          totals: projected?.totals ?? null,
          pendingCents: projected?.pendingCents ?? 0,
          checked: checked.has(month),
          categories: projected?.categories ?? [],
          sources: projected?.sources ?? [],
          paychecks: projected?.paychecks ?? [],
          notIncome: projected?.notIncome ?? {
            paidBackCents: 0,
            betweenAccountsCents: 0,
            unsortedCents: 0,
          },
          netWorth:
            projected && changeCents !== null && end
              ? {
                  endCents: end.cents,
                  changeCents,
                  marketsCents: changeCents - projected.totals.keptCents,
                  workedOut: !!start?.workedOut || end.workedOut,
                }
              : null,
          expected: null,
          gap:
            gap && state === "gap"
              ? {
                  accountId: gap.id,
                  accountName: nameOf.get(gap.id) ?? "An account",
                  from: gap.from,
                  through: gap.through,
                }
              : null,
          notes: [],
        },
      });
    }

    const finished = read.flatMap(({ month, projected }) =>
      // While a bank is still sending its past, what has arrived would make a false average.
      projected && month.state === "finished" && !loading ? [{ month, projected }] : [],
    );
    const average = averageFinanceMonths(finished);
    for (const item of read) {
      const { month, projected } = item;
      if (!projected) continue;
      if (month.month !== thisMonth) {
        month.notes = monthNotes(
          { month, projected },
          average,
          finished.filter((other) => other.month !== month),
        );
        continue;
      }
      if (month.state !== "current") continue;
      const coming = await readComing(
        db,
        tx,
        userId,
        { from: today, to: month.through },
        new Set(obligations.flatMap((row) => (row.kind === "savings" ? row.id : []))),
        at,
      );
      if (!coming) continue;
      const total = (rows: readonly { cents: number }[]) =>
        rows.reduce((sum, row) => sum + row.cents, 0);
      const inCents = projected.totals.inCents + total(coming.paychecks);
      // Bills come from their schedules; the rest goes on at its usual pace for the days left.
      const days = daysInRange(month.from, month.through);
      const left = daysInRange(today, month.through) - 1;
      const outCents = average
        ? projected.totals.outCents +
          total(coming.bills) +
          Math.max(0, Math.round(((average.outCents - average.billsCents) * left) / days))
        : null;
      month.expected = {
        ...coming,
        inCents,
        outCents,
        keptCents: outCents === null ? null : inCents - outCents,
      };
      month.notes = comingNotes(month.expected);
    }
    return financeMonthsSchema.parse({
      asOf: today,
      timezone,
      currencyCode: "USD",
      history: { from: historyFrom, loading },
      months: read.map(({ month }) => month),
      average,
      notes: averageNotes(finished, average),
    });
  };
  return {
    read: (userId: string) =>
      db.transaction((tx) => read(tx, userId), {
        isolationLevel: "repeatable read",
        accessMode: "read only",
      }),
  };
}
