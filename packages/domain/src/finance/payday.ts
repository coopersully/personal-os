import { z } from "zod";
import { idSchema } from "../common.js";
import {
  financeSetupPayCadenceSchema,
  financeSetupVerdictSchema,
  nextPayCalendarDate,
} from "./setup-draft.js";

/**
 * Payday (docs/product/finance-workspace-plan.md, "Payday"): when a paycheck has really arrived, nohmi asks
 * one yes/no question per goal, "Hold $200 of this paycheck for Emergency fund?". Yes lowers Safe
 * to spend until the next payday. It never moves money, changes the budget or counts as progress
 * on the goal. A predicted paycheck never starts it, and it works by hand with no agent.
 */

/** Amounts below this are not worth a question. */
export const FINANCE_PAYDAY_MINIMUM_CENTS = 100;
const day = 86_400_000;
const centsSchema = z.number().int();
const isoDateSchema = z.iso.date();

export const financePaydayChoiceStatusSchema = z.enum(["open", "held", "declined", "moved"]);
export type FinancePaydayChoiceStatus = z.infer<typeof financePaydayChoiceStatusSchema>;

const choiceSchema = z.object({
  /** Stable for this paycheck and goal, however often it is read. */
  id: idSchema,
  revision: z.number().int().nonnegative(),
  goalId: idSchema,
  goalName: z.string(),
  amountCents: centsSchema.positive(),
});

export const financePaydayDecisionSchema = choiceSchema.extend({
  /** What the plan asked for before Safe to spend limited it. */
  plannedCents: centsSchema.positive(),
  basis: z.enum(["budget", "deadline"]),
  reason: z.string(),
});
export type FinancePaydayDecision = z.infer<typeof financePaydayDecisionSchema>;

export const financePaydayHoldSchema = choiceSchema.extend({
  /** The hold ends by itself on this day, the payday it was answered for. */
  untilDate: isoDateSchema,
});
export type FinancePaydayHold = z.infer<typeof financePaydayHoldSchema>;

export const financePaydaySchema = z.object({
  asOf: isoDateSchema,
  /** `waiting`: no paycheck has arrived since the last payday nohmi can confirm. */
  state: z.enum(["waiting", "ready", "unavailable"]),
  /** Why Safe to spend, and so the questions, can't be worked out. */
  unavailableReason: financeSetupVerdictSchema.options[1].shape.reason.nullable(),
  paycheck: z
    .object({
      transactionId: idSchema,
      incomeStreamId: idSchema,
      name: z.string(),
      accountName: z.string(),
      amountCents: centsSchema.positive(),
      receivedDate: isoDateSchema,
    })
    .nullable(),
  nextPayday: isoDateSchema.nullable(),
  /** Confirmed pay lands in savings: it sets the day, but asks no hold questions. */
  payLandsInSavings: z.literal(true).optional(),
  /** The one deposit to confirm when nohmi has no current paycheck to work from. */
  suggestedPaycheck: z
    .object({
      incomeStreamId: idSchema,
      revision: z.number().int().positive(),
      name: z.string(),
      accountName: z.string().nullable(),
      amountCents: centsSchema.positive(),
      cadence: financeSetupPayCadenceSchema,
      lastDate: isoDateSchema.nullable(),
      nextDate: isoDateSchema,
      /** The latest posted deposits this suggestion came from, oldest first. */
      recentDeposits: z
        .array(z.object({ date: isoDateSchema, amountCents: centsSchema.positive() }))
        .max(3)
        .optional(),
      /** It arrives in an account Safe to spend leaves out, which still sets the payday. */
      landsInSavings: z.literal(true).optional(),
    })
    .nullish(),
  /** Money from a confirmed employer on payday, at an amount the schedule doesn't expect. */
  changedPaycheck: z
    .object({
      incomeStreamId: idSchema,
      revision: z.number().int().positive(),
      name: z.string(),
      transactionId: idSchema,
      expectedCents: centsSchema.positive(),
      amountCents: centsSchema.positive(),
      receivedDate: isoDateSchema,
    })
    .nullish(),
  /** nohmi corrected this confirmed schedule by itself. It can be undone until the next paycheck. */
  correctedPayday: z
    .object({
      incomeStreamId: idSchema,
      revision: z.number().int().positive(),
      name: z.string(),
      cadence: z.enum(["weekly", "biweekly", "semimonthly", "monthly"]),
      calendarDays: z.array(z.number().int()).nullable(),
      previousCadence: z.enum(["weekly", "biweekly", "semimonthly", "monthly"]),
      nextDate: isoDateSchema,
    })
    .nullish(),
  billsBeforePaydayCents: centsSchema.nullable(),
  billsBeforePaydayCount: z.number().int().nonnegative().nullable(),
  /** After bills, the protected minimum and everything already held. Negative when short. */
  safeToSpendCents: centsSchema.nullable(),
  /** What current holds take off Safe to spend. */
  heldCents: centsSchema.nonnegative(),
  decisions: z.array(financePaydayDecisionSchema),
  holds: z.array(financePaydayHoldSchema),
  /** Choices for this paycheck that were declined or marked as moved. */
  settled: z.array(choiceSchema.extend({ status: z.enum(["declined", "moved"]) })),
});
export type FinancePayday = z.infer<typeof financePaydaySchema>;
export const financePaydayResponseSchema = z.object({ payday: financePaydaySchema });

const target = { id: idSchema, expectedRevision: z.number().int().nonnegative() };
export const answerFinancePaydaySchema = z.strictObject({
  ...target,
  answer: z.enum(["hold", "skip"]),
  /** The amount on the card. A different current amount is refused, never held silently. */
  amountCents: centsSchema.positive(),
});
export type AnswerFinancePaydayInput = z.infer<typeof answerFinancePaydaySchema>;
export const changeFinancePaydaySchema = z.strictObject(target);
export type ChangeFinancePaydayInput = z.infer<typeof changeFinancePaydaySchema>;

export type FinancePaydayPay = {
  id: string;
  amountCents: number;
  cadence: string;
  payCalendarDays: readonly number[] | null;
  /** The next payday that has not arrived. */
  nextDate: string;
};

/** Paydays of one schedule inside a calendar month, or null when it has no fixed rhythm. */
export function financePaydaysInMonth(
  pay: Pick<FinancePaydayPay, "cadence" | "nextDate">,
  month: string,
): number | null {
  if (pay.cadence === "monthly") return 1;
  if (pay.cadence === "semimonthly") return 2;
  const step = pay.cadence === "weekly" ? 7 : pay.cadence === "biweekly" ? 14 : null;
  if (!step) return null;
  const first = Date.parse(`${month}-01`);
  const [year, number] = month.split("-").map(Number) as [number, number];
  const end = Date.UTC(year, number, 1);
  const offset = (Date.parse(pay.nextDate) - first) / day;
  let count = 0;
  for (let at = ((offset % step) + step) % step; first + at * day < end; at += step) count += 1;
  return count;
}

/** Paydays from the next one through a deadline; null without a fixed rhythm. */
export function financePaydaysThrough(pay: FinancePaydayPay, deadline: string): number | null {
  let count = 0;
  let date = pay.nextDate;
  while (date <= deadline) {
    count += 1;
    // Forty years of weekly pay: longer plans are not a schedule anyone can rely on.
    if (count > 2100) return null;
    const next = nextPayCalendarDate(date, pay.cadence, pay.payCalendarDays);
    if (!next || next <= date) return null;
    date = next;
  }
  return count;
}

export type FinancePaydayGoal = {
  id: string;
  name: string;
  targetCents: number;
  currentCents: number;
  deadline: string | null;
  priority: "high" | "medium" | "low";
  /** This month's approved budget for the goal; null when the budget does not mention it. */
  monthlyCents: number | null;
  /** A recurring transfer already pays into the goal, so there is nothing to ask. */
  automatic: boolean;
  /** Already held or moved for the goal from paychecks received this month. */
  heldThisMonthCents: number;
  /** Held and not yet moved, so not in the goal's own progress. */
  openHeldCents: number;
};

const rank = { high: 0, medium: 1, low: 2 } as const;
const share = (needed: number, paycheck: number, total: number) =>
  total > 0 ? Math.ceil((needed * paycheck) / total) : null;

/**
 * What each goal would ask of one paycheck, most important first, never more than Safe to spend
 * has left. The approved budget decides the amount; a goal it doesn't mention uses its deadline.
 * A goal with neither is never guessed at.
 */
export function planFinancePayday(input: {
  receivedDate: string;
  /** The schedule the paycheck belongs to. */
  payId: string;
  /** Every reviewed schedule that pays into spending accounts, this one included. */
  pay: readonly FinancePaydayPay[];
  safeToSpendCents: number;
  goals: readonly FinancePaydayGoal[];
  /** Goals already answered for this paycheck. */
  answered: ReadonlySet<string>;
}) {
  const current = input.pay.find((row) => row.id === input.payId);
  if (!current) return [];
  const month = input.receivedDate.slice(0, 7);
  const total = (count: (row: FinancePaydayPay) => number | null) => {
    let sum = 0;
    for (const row of input.pay) {
      const paydays = count(row);
      if (paydays === null) return null;
      sum += row.amountCents * paydays;
    }
    return sum;
  };
  const monthPay = total((row) => financePaydaysInMonth(row, month));
  let room = input.safeToSpendCents;
  return input.goals
    .filter((goal) => !goal.automatic && !input.answered.has(goal.id))
    .sort(
      (a, b) =>
        rank[a.priority] - rank[b.priority] ||
        (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999") ||
        a.name.localeCompare(b.name) ||
        a.id.localeCompare(b.id),
    )
    .flatMap((goal) => {
      const missing = goal.targetCents - goal.currentCents - goal.openHeldCents;
      let planned: number | null = null;
      if (goal.monthlyCents !== null) {
        const part =
          monthPay === null ? null : share(goal.monthlyCents, current.amountCents, monthPay);
        planned = part && Math.min(part, goal.monthlyCents - goal.heldThisMonthCents);
      } else if (goal.deadline && goal.deadline > input.receivedDate) {
        const deadline = goal.deadline;
        const later = total((row) => financePaydaysThrough(row, deadline));
        planned =
          later === null ? null : share(missing, current.amountCents, later + current.amountCents);
      }
      if (planned === null) return [];
      planned = Math.min(planned, missing);
      const amount = Math.min(planned, room);
      if (amount < FINANCE_PAYDAY_MINIMUM_CENTS) return [];
      room -= amount;
      return [
        {
          goalId: goal.id,
          goalName: goal.name,
          amountCents: amount,
          plannedCents: planned,
          basis: goal.monthlyCents === null ? ("deadline" as const) : ("budget" as const),
        },
      ];
    });
}
