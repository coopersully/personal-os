import {
  auditEvents,
  type Database,
  financeActiveTransactions,
  financeBudgetAllocations,
  financeGoals,
  financeIncomeStreams,
  financePaydayChoices,
} from "@personal-os/database";
import {
  type AnswerFinancePaydayInput,
  type ChangeFinancePaydayInput,
  type FinancePayday,
  type FinancePaydayPay,
  type FinanceSetupPay,
  financePaydaySchema,
  planFinancePayday,
  suggestedPaycheck,
} from "@personal-os/domain";
import { and, desc, eq, inArray, like } from "drizzle-orm";
import { auditValues } from "../audit.js";
import { sha256 } from "../digest.js";
import { AppError } from "../errors.js";
import { transactionWithRetry } from "../transaction-retry.js";
import type { Principal } from "../types.js";
import { selectApplicableBudgetVersion } from "./applicable-budget.js";
import { readChangedPaycheck } from "./changed-pay.js";
import { isPayrollDeposit } from "./merchant-identity.js";
import { readPayCorrection, undoPayCorrection } from "./pay-correction.js";
import { postedPaycheck, readPaydayHolds } from "./payday-holds.js";
import { readPaydayBasis } from "./payday-read.js";
import { ownerPostingDay, readFinancePlanningDate } from "./posting-day.js";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Context = { principal: Principal; requestId: string };
type Basis = Awaited<ReturnType<typeof readPaydayBasis>>;
type Choice = typeof financePaydayChoices.$inferSelect;

/** The owner's local posting day, which is what the schedule records. */
const paidOn = (userId: string) =>
  ownerPostingDay(userId, financeActiveTransactions.transactionDate);

/** One question per paycheck and goal, whoever reads it and however often. */
function choiceId(userId: string, transactionId: string, goalId: string) {
  const hex = sha256(`finance-payday:${userId}:${transactionId}:${goalId}`);
  // UUIDv8: a custom SHA-256 layout.
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** Schedules the person confirmed that pay into the accounts Safe to spend counts. */
function confirmedPay(basis: Basis) {
  const spending = new Set(basis.spendingAccounts.map((account) => account.id));
  return basis.left.pay.filter(
    (row): row is FinanceSetupPay & { accountId: string; nextDate: string } =>
      row.reviewed === true &&
      row.status === "active" &&
      row.nextDate !== null &&
      Boolean(row.accountId && spending.has(row.accountId)),
  );
}

/**
 * The deposit behind the latest confirmed payday. `lastDate` only advances on a posted deposit and
 * a disputed one sends the schedule back to review, so a prediction can never pass as a paycheck.
 * Two deposits that both fit prove neither.
 */
async function readPaycheck(tx: Transaction, userId: string, basis: Basis) {
  const [latest] = confirmedPay(basis)
    .filter((row) => row.lastDate && row.lastDate <= basis.today)
    .sort(
      (a, b) =>
        (b.lastDate as string).localeCompare(a.lastDate as string) ||
        b.amountCents - a.amountCents ||
        a.id.localeCompare(b.id),
    );
  if (!latest?.lastDate) return null;
  const schedule = basis.facts.paySchedules.get(latest.id);
  if (!schedule) return null;
  const deposits = (
    await tx
      .select({
        id: financeActiveTransactions.id,
        amount: financeActiveTransactions.amount,
        merchant: financeActiveTransactions.merchant,
      })
      .from(financeActiveTransactions)
      .where(
        and(
          postedPaycheck(userId),
          eq(financeActiveTransactions.accountId, latest.accountId),
          eq(paidOn(userId), latest.lastDate),
          eq(financeActiveTransactions.currencyCode, "USD"),
        ),
      )
  ).filter(
    (row) =>
      row.amount > 0 &&
      Math.abs(row.amount - latest.amountCents) <= schedule.amountTolerance &&
      isPayrollDeposit(schedule, row.merchant),
  );
  const [deposit] = deposits;
  if (!deposit || deposits.length > 1) return null;
  return {
    pay: latest,
    view: {
      transactionId: deposit.id,
      incomeStreamId: latest.id,
      name: latest.name,
      accountName:
        basis.spendingAccounts.find((account) => account.id === latest.accountId)?.name ?? "",
      amountCents: deposit.amount,
      receivedDate: latest.lastDate,
    },
  };
}

/** The last three posted deposits that match a suggested paycheck, oldest first. */
async function readSuggestedDeposits(
  tx: Transaction,
  userId: string,
  basis: Basis,
  suggested: { id: string; accountId?: string | null | undefined; amountCents: number },
) {
  const schedule = basis.facts.paySchedules.get(suggested.id);
  if (!schedule || !suggested.accountId) return [];
  const rows = await tx
    .select({
      amount: financeActiveTransactions.amount,
      date: paidOn(userId),
      merchant: financeActiveTransactions.merchant,
    })
    .from(financeActiveTransactions)
    .where(
      and(
        postedPaycheck(userId),
        eq(financeActiveTransactions.accountId, suggested.accountId),
        eq(financeActiveTransactions.currencyCode, "USD"),
      ),
    )
    .orderBy(desc(financeActiveTransactions.transactionDate))
    // Enough to reach past an account's other deposits without reading its whole history.
    .limit(200);
  return rows
    .filter(
      (row) =>
        row.amount > 0 &&
        Math.abs(row.amount - suggested.amountCents) <= schedule.amountTolerance &&
        isPayrollDeposit(schedule, row.merchant),
    )
    .slice(0, 3)
    .reverse()
    .map((row) => ({ date: row.date, amountCents: row.amount }));
}

/** The month's approved goal lines, or null when no budget was approved for it. */
async function readGoalBudget(tx: Transaction, userId: string, month: string) {
  const version = await selectApplicableBudgetVersion(tx, userId, month);
  if (!version) return new Map<string, { cents: number; automatic: boolean }>();
  const lines = await tx
    .select({
      goalId: financeBudgetAllocations.goalId,
      amount: financeBudgetAllocations.amount,
      obligationId: financeBudgetAllocations.obligationId,
    })
    .from(financeBudgetAllocations)
    .where(
      and(
        eq(financeBudgetAllocations.userId, userId),
        eq(financeBudgetAllocations.budgetVersionId, version.id),
      ),
    );
  const goals = new Map<string, { cents: number; automatic: boolean }>();
  for (const line of lines) {
    if (!line.goalId) continue;
    const goal = goals.get(line.goalId) ?? { cents: 0, automatic: false };
    goals.set(line.goalId, {
      cents: goal.cents + line.amount,
      automatic: goal.automatic || line.obligationId !== null,
    });
  }
  return goals;
}

const words = (cents: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: cents % 100 ? 2 : 0,
  }).format(cents / 100);
/** A plain date, with its year when that is not this year: a goal can be due years from now. */
const dayWords = (date: string, today: string) =>
  new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    ...(date.slice(0, 4) === today.slice(0, 4) ? {} : { year: "numeric" as const }),
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));

export function createFinancePaydayService({
  db,
  now = () => new Date(),
}: {
  db: Database;
  now?: () => Date;
}) {
  async function load(tx: Transaction, userId: string): Promise<FinancePayday> {
    const basis = await readPaydayBasis(db, tx, userId, now());
    const verdict = basis.left.verdict;
    const goals = await tx.select().from(financeGoals).where(eq(financeGoals.userId, userId));
    const names = new Map(goals.map((goal) => [goal.id, goal.name]));
    const held = await readPaydayHolds(
      tx,
      userId,
      basis.today,
      basis.spendingAccounts.map((account) => account.id),
    );
    // The last paycheck is nearly spent when the next one is due: wait for that one instead.
    const paycheck =
      verdict.state === "estimate" && verdict.waitingForPay
        ? null
        : await readPaycheck(tx, userId, basis);
    const choices = paycheck
      ? await tx
          .select()
          .from(financePaydayChoices)
          .where(
            and(
              eq(financePaydayChoices.userId, userId),
              eq(financePaydayChoices.transactionId, paycheck.view.transactionId),
            ),
          )
      : [];
    const suggested = suggestedPaycheck(basis.left.pay, basis.today);
    const deposits = suggested ? await readSuggestedDeposits(tx, userId, basis, suggested) : [];
    const streams = await tx
      .select()
      .from(financeIncomeStreams)
      .where(eq(financeIncomeStreams.userId, userId))
      .orderBy(financeIncomeStreams.nextExpectedDate, financeIncomeStreams.id);
    let changed: FinancePayday["changedPaycheck"];
    for (const row of streams) {
      const deposit = await readChangedPaycheck(tx, userId, row, streams, basis.today);
      if (!deposit) continue;
      changed = {
        incomeStreamId: row.id,
        revision: row.revision,
        name: row.displayName,
        transactionId: deposit.transactionId,
        expectedCents: row.expectedAmount,
        amountCents: deposit.amountCents,
        receivedDate: deposit.receivedDate,
      };
      break;
    }
    const correction = await readPayCorrection(tx, streams);
    const view = {
      asOf: basis.today,
      ...(correction ? { correctedPayday: correction } : {}),
      ...(changed ? { changedPaycheck: changed } : {}),
      ...(suggested?.nextDate && suggested.amountCents > 0
        ? {
            suggestedPaycheck: {
              incomeStreamId: suggested.id,
              revision: suggested.revision,
              name: suggested.name,
              accountName: suggested.accountLabel ?? null,
              amountCents: suggested.amountCents,
              cadence: suggested.cadence,
              lastDate: suggested.lastDate ?? null,
              nextDate: suggested.nextDate,
              ...(deposits.length ? { recentDeposits: deposits } : {}),
              ...(suggested.accountId &&
              !basis.spendingAccounts.some((account) => account.id === suggested.accountId)
                ? { landsInSavings: true as const }
                : {}),
            },
          }
        : {}),
      ...(verdict.state === "estimate" && verdict.payLandsInSavings
        ? { payLandsInSavings: true as const }
        : {}),
      paycheck: paycheck?.view ?? null,
      nextPayday: basis.horizon,
      heldCents: verdict.state === "estimate" ? (verdict.heldCents ?? 0) : 0,
      holds: held.map((row) => ({
        id: row.id,
        revision: row.revision,
        goalId: row.goalId,
        goalName: names.get(row.goalId) ?? "",
        amountCents: row.amount,
        untilDate: row.holdUntil,
      })),
      settled: choices.flatMap((row) =>
        row.status === "declined" || row.status === "moved"
          ? [
              {
                id: row.id,
                revision: row.revision,
                goalId: row.goalId,
                goalName: names.get(row.goalId) ?? "",
                amountCents: row.amount,
                status: row.status,
              },
            ]
          : [],
      ),
    };
    if (verdict.state === "unknown" || !basis.horizon)
      return financePaydaySchema.parse({
        ...view,
        state: "unavailable",
        unavailableReason: verdict.state === "unknown" ? verdict.reason : "no_payday",
        billsBeforePaydayCents: null,
        billsBeforePaydayCount: null,
        safeToSpendCents: null,
        decisions: [],
      });
    const until = basis.horizon;
    const decisions = paycheck
      ? await questions(tx, userId, basis, paycheck, choices, goals, verdict.amountCents)
      : [];
    return financePaydaySchema.parse({
      ...view,
      state: paycheck ? "ready" : "waiting",
      unavailableReason: null,
      billsBeforePaydayCents: verdict.billsBeforePaydayCents,
      billsBeforePaydayCount: verdict.billsBeforePaydayCount,
      safeToSpendCents: verdict.amountCents,
      decisions: decisions.map(({ deadline, ...row }) => ({
        ...row,
        reason: [
          row.basis === "budget"
            ? `This paycheck’s share of your budget for ${row.goalName}.`
            : `Keeps ${row.goalName} on track for ${dayWords(deadline as string, basis.today)}.`,
          row.amountCents < row.plannedCents
            ? `The plan was ${words(row.plannedCents)}, but this is all that’s left after bills through ${dayWords(until, basis.today)}.`
            : `Bills through ${dayWords(until, basis.today)} are already covered.`,
        ].join(" "),
      })),
    });
  }

  async function questions(
    tx: Transaction,
    userId: string,
    basis: Basis,
    paycheck: NonNullable<Awaited<ReturnType<typeof readPaycheck>>>,
    choices: Choice[],
    goals: (typeof financeGoals.$inferSelect)[],
    safeToSpendCents: number,
  ) {
    const { receivedDate, transactionId } = paycheck.view;
    const month = receivedDate.slice(0, 7);
    const budget = await readGoalBudget(tx, userId, month);
    const active = goals.filter((goal) => goal.status === "active");
    // Every hold from a paycheck that arrived this month and still stands counts toward the month's budget line,
    // and every unexpired one toward the target, so no goal is asked for twice.
    const earlier = active.length
      ? await tx
          .select({
            goalId: financePaydayChoices.goalId,
            status: financePaydayChoices.status,
            amount: financePaydayChoices.amount,
          })
          .from(financePaydayChoices)
          .innerJoin(
            financeActiveTransactions,
            eq(financeActiveTransactions.id, financePaydayChoices.transactionId),
          )
          .where(
            and(
              eq(financePaydayChoices.userId, userId),
              inArray(financePaydayChoices.status, ["held", "moved"]),
              postedPaycheck(userId),
              like(paidOn(userId), `${month}-%`),
            ),
          )
      : [];
    const open = await readPaydayHolds(
      tx,
      userId,
      basis.today,
      basis.spendingAccounts.map((account) => account.id),
    );
    const sum = (rows: { goalId: string; amount: number }[], goalId: string) =>
      rows.reduce((total, row) => total + (row.goalId === goalId ? row.amount : 0), 0);
    const revisions = new Map(choices.map((row) => [row.id, row.revision]));
    const planned = planFinancePayday({
      receivedDate,
      payId: paycheck.pay.id,
      pay: confirmedPay(basis).map(
        (row): FinancePaydayPay => ({
          id: row.id,
          amountCents: row.amountCents,
          cadence: row.cadence,
          payCalendarDays: row.payCalendarDays ?? null,
          nextDate: row.nextDate,
        }),
      ),
      safeToSpendCents,
      answered: new Set(choices.flatMap((row) => (row.status === "open" ? [] : [row.goalId]))),
      goals: active.map((goal) => ({
        id: goal.id,
        name: goal.name,
        targetCents: goal.targetAmount,
        currentCents: goal.currentAmount,
        deadline: goal.deadline,
        priority: goal.priority,
        monthlyCents: budget.get(goal.id)?.cents ?? null,
        automatic: budget.get(goal.id)?.automatic ?? false,
        heldThisMonthCents: sum(earlier, goal.id),
        openHeldCents: sum(open, goal.id),
      })),
    });
    return planned.map((row) => {
      const id = choiceId(userId, transactionId, row.goalId);
      return {
        ...row,
        id,
        revision: revisions.get(id) ?? 0,
        deadline: active.find((goal) => goal.id === row.goalId)?.deadline ?? null,
      };
    });
  }

  const changed = () =>
    new AppError("conflict", "This payday choice changed. Read payday again before answering.");

  async function save(
    tx: Transaction,
    context: Context,
    row: Choice | undefined,
    values: Pick<Choice, "id" | "transactionId" | "goalId" | "status" | "amount" | "holdUntil">,
  ) {
    const userId = context.principal.userId;
    const revision = (row?.revision ?? 0) + 1;
    const updatedAt = now();
    const [saved] = row
      ? await tx
          .update(financePaydayChoices)
          .set({ ...values, revision, updatedAt })
          .where(
            and(
              eq(financePaydayChoices.id, row.id),
              eq(financePaydayChoices.userId, userId),
              eq(financePaydayChoices.revision, row.revision),
            ),
          )
          .returning()
      : await tx
          .insert(financePaydayChoices)
          .values({ ...values, userId, revision, updatedAt })
          .onConflictDoNothing()
          .returning();
    if (!saved) throw changed();
    await tx.insert(auditEvents).values(
      auditValues({
        ...context,
        action: `finance.payday_choice_${saved.status === "open" ? "reopened" : saved.status}`,
        entityType: "finance_payday_choice",
        entityId: saved.id,
        before: row ? { status: row.status, amountCents: row.amount } : null,
        after: { status: saved.status, amountCents: saved.amount, holdUntil: saved.holdUntil },
      }),
    );
  }

  const stored = async (tx: Transaction, userId: string, id: string) =>
    (
      await tx
        .select()
        .from(financePaydayChoices)
        .where(and(eq(financePaydayChoices.userId, userId), eq(financePaydayChoices.id, id)))
    )[0];

  /** Every write is judged against one snapshot; a concurrent answer replays it. */
  const write = (operation: (tx: Transaction) => Promise<void>, userId: string) =>
    transactionWithRetry(
      db,
      async (tx) => {
        await operation(tx);
        return load(tx, userId);
      },
      "repeatable read",
    );

  return {
    async read(userId: string) {
      return db.transaction((tx) => load(tx, userId), {
        isolationLevel: "repeatable read",
        accessMode: "read only",
      });
    },
    /** Yes holds the amount until the next payday; no only settles the question. */
    async answer(context: Context, input: AnswerFinancePaydayInput) {
      const userId = context.principal.userId;
      return write(async (tx) => {
        const payday = await load(tx, userId);
        const card = payday.decisions.find((row) => row.id === input.id);
        if (
          !card ||
          !payday.paycheck ||
          !payday.nextPayday ||
          card.revision !== input.expectedRevision ||
          card.amountCents !== input.amountCents
        )
          throw changed();
        await save(tx, context, await stored(tx, userId, input.id), {
          id: card.id,
          transactionId: payday.paycheck.transactionId,
          goalId: card.goalId,
          status: input.answer === "hold" ? "held" : "declined",
          amount: card.amountCents,
          holdUntil: payday.nextPayday,
        });
      }, userId);
    },
    /** The person moved the money themselves, so the balance already shows it. */
    async markMoved(context: Context, input: ChangeFinancePaydayInput) {
      const userId = context.principal.userId;
      return write(async (tx) => {
        const row = await stored(tx, userId, input.id);
        if (!row) throw new AppError("not_found", "Payday choice not found.");
        if (row.revision !== input.expectedRevision || row.status !== "held") throw changed();
        await save(tx, context, row, { ...row, status: "moved" });
      }, userId);
    },
    /** Puts back the schedule nohmi corrected by itself, and never sets that rhythm again. */
    async undoCorrection(context: Context, input: ChangeFinancePaydayInput) {
      const userId = context.principal.userId;
      return write(async (tx) => {
        const at = now();
        const today = await readFinancePlanningDate(tx, userId, at);
        await undoPayCorrection(tx, context, input, { today, now: at });
      }, userId);
    },
    /** Takes back the last answer: a moved hold is held again, anything else is asked again. */
    async undo(context: Context, input: ChangeFinancePaydayInput) {
      const userId = context.principal.userId;
      return write(async (tx) => {
        const row = await stored(tx, userId, input.id);
        if (!row) throw new AppError("not_found", "Payday choice not found.");
        if (row.revision !== input.expectedRevision || row.status === "open") throw changed();
        await save(tx, context, row, { ...row, status: row.status === "moved" ? "held" : "open" });
      }, userId);
    },
  };
}
