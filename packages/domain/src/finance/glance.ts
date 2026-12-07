import { z } from "zod";
import { idSchema, isoDateTimeSchema } from "../common.js";
import {
  type FinanceLeftToSpend,
  type FinanceSetupVerdict,
  financeSetupOccurrencesBetween,
} from "./setup-draft.js";

/**
 * The Finances glance: one small answer to "Am I okay?" that widgets and Siri read without
 * opening Finances. The verdict leads; words come before numbers; a value nohmi cannot
 * establish is null, never a placeholder or an old figure presented as current. It carries no
 * account numbers and no list of charges.
 */
const centsSchema = z.number().int();
const isoDateSchema = z.iso.date();

export const financeGlanceStateSchema = z.enum(["okay", "heads_up", "cant_tell", "not_set_up"]);
export type FinanceGlanceState = z.infer<typeof financeGlanceStateSchema>;

export const financeGlanceReasonCodeSchema = z.enum([
  "okay",
  "short_before_payday",
  "no_payday",
  "no_balance",
  "no_spending_account",
  "mixed_currency",
  "reconnect_needed",
  "syncing",
  "not_set_up",
]);
export type FinanceGlanceReasonCode = z.infer<typeof financeGlanceReasonCodeSchema>;

/** At most this many budget categories appear on the glance, chosen or by default. */
export const financeGlanceCategoryLimit = 4;

export const financeGlanceCategorySchema = z.object({
  categoryId: idSchema,
  name: z.string(),
  budgetCents: centsSchema,
  /** Spent this month: pending charges count, refunds subtract. */
  spentCents: centsSchema,
  leftCents: centsSchema,
});
export type FinanceGlanceCategory = z.infer<typeof financeGlanceCategorySchema>;

export const financeGlanceSchema = z.object({
  state: financeGlanceStateSchema,
  headline: z.enum(["You’re okay", "Heads up", "Can’t tell yet", "Set up Finances"]),
  reason: z.string().nullable(),
  reasonCode: financeGlanceReasonCodeSchema,
  currencyCode: z.string().nullable(),
  leftToSpend: z.object({ amountCents: centsSchema, untilDate: isoDateSchema }).nullable(),
  categories: z.array(financeGlanceCategorySchema).max(financeGlanceCategoryLimit),
  nextBill: z
    .object({
      name: z.string(),
      amountCents: centsSchema,
      dueDate: isoDateSchema,
      coveredBeforePayday: z.boolean().nullable(),
    })
    .nullable(),
  /** Open Finance questions, reviews and approvals waiting on the person. */
  openQuestions: z.number().int().nonnegative(),
  goal: z
    .object({
      goalId: idSchema,
      name: z.string(),
      savedCents: centsSchema,
      targetCents: centsSchema.nullable(),
      targetDate: isoDateSchema.nullable(),
    })
    .nullable(),
  computedAt: isoDateTimeSchema,
  lastVerdictChange: z
    .object({
      from: financeGlanceStateSchema.nullable(),
      to: financeGlanceStateSchema,
      changedAt: isoDateTimeSchema,
    })
    .nullable(),
});
export type FinanceGlance = z.infer<typeof financeGlanceSchema>;
export const financeGlanceResponseSchema = z.object({ glance: financeGlanceSchema });

const headlines = {
  okay: "You’re okay",
  heads_up: "Heads up",
  cant_tell: "Can’t tell yet",
  not_set_up: "Set up Finances",
} as const satisfies Record<FinanceGlanceState, FinanceGlance["headline"]>;

const unknownReasons: Record<Extract<FinanceSetupVerdict, { state: "unknown" }>["reason"], string> =
  {
    no_payday: "nohmi hasn’t found a regular payday yet",
    no_balance: "nohmi can’t see your checking balance yet",
    no_spending_account: "nohmi can’t tell which account you spend from",
    mixed_currency: "Your accounts use more than one currency",
  };

const dayNumber = (value: string) => Date.parse(`${value}T00:00:00Z`) / 86_400_000;

/** "today", "tomorrow", a weekday within the week ahead, otherwise "Dec 18". */
export function financeGlanceDayWords(date: string, asOf: string): string {
  const days = dayNumber(date) - dayNumber(asOf);
  const at = new Date(`${date}T00:00:00Z`);
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days > 1 && days < 7)
    return at.toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
  return at.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

/**
 * Whole currency units for a sentence. Left-to-spend rounds down and a shortfall rounds up, so
 * the words never promise more room than the exact amount does. The exact cents stay in the data.
 */
export function financeGlanceMoneyWords(
  cents: number,
  currencyCode: string | null,
  round: "down" | "up",
): string {
  const whole =
    round === "down" ? Math.floor(Math.abs(cents) / 100) : Math.ceil(Math.abs(cents) / 100);
  if (!currencyCode) return whole.toLocaleString("en-US");
  try {
    return new Intl.NumberFormat("en-US", {
      currency: currencyCode,
      maximumFractionDigits: 0,
      minimumFractionDigits: 0,
      style: "currency",
    }).format(whole);
  } catch {
    return `${whole.toLocaleString("en-US")} ${currencyCode}`;
  }
}

export interface FinanceGlanceVerdictInput {
  asOf: string;
  /** False only before onboarding is complete and while no bank is connected. */
  setUp: boolean;
  /** Institutions of planning accounts whose connection needs the person to sign in again. */
  reconnectInstitutions: readonly string[];
  leftToSpend: Pick<FinanceLeftToSpend, "source" | "currencyCode" | "verdict">;
}

export type FinanceGlanceVerdict = Pick<
  FinanceGlance,
  "state" | "headline" | "reason" | "reasonCode" | "currencyCode" | "leftToSpend"
>;

/**
 * The verdict and its one plain line. A connection needing sign-in or an unfinished first sync
 * means nohmi can't tell, and no amount is sent: the balance it would use may be old.
 */
export function projectFinanceGlanceVerdict(
  input: FinanceGlanceVerdictInput,
): FinanceGlanceVerdict {
  const currencyCode = input.leftToSpend.currencyCode;
  const cantTell = (reasonCode: FinanceGlanceReasonCode, reason: string): FinanceGlanceVerdict => ({
    state: "cant_tell",
    headline: headlines.cant_tell,
    reason,
    reasonCode,
    currencyCode,
    leftToSpend: null,
  });
  if (!input.setUp)
    return {
      state: "not_set_up",
      headline: headlines.not_set_up,
      reason: "Connect your bank to see how you’re doing",
      reasonCode: "not_set_up",
      currencyCode: null,
      leftToSpend: null,
    };
  const institutions = [...new Set(input.reconnectInstitutions.map((name) => name.trim()))].filter(
    Boolean,
  );
  if (input.reconnectInstitutions.length)
    return cantTell(
      "reconnect_needed",
      institutions.length === 1
        ? `${institutions[0]} needs you to sign in again`
        : institutions.length > 1
          ? `${institutions.length} banks need you to sign in again`
          : "A bank needs you to sign in again",
    );
  if (input.leftToSpend.source === "syncing")
    return cantTell("syncing", "nohmi is still syncing your accounts");
  const verdict = input.leftToSpend.verdict;
  if (verdict.state === "unknown") return cantTell(verdict.reason, unknownReasons[verdict.reason]);
  const when = financeGlanceDayWords(verdict.untilDate, input.asOf);
  const leftToSpend = { amountCents: verdict.amountCents, untilDate: verdict.untilDate };
  if (verdict.amountCents >= 0)
    return {
      state: "okay",
      headline: headlines.okay,
      reason: `${financeGlanceMoneyWords(verdict.amountCents, currencyCode, "down")} left until ${when}`,
      reasonCode: "okay",
      currencyCode,
      leftToSpend,
    };
  const short = financeGlanceMoneyWords(verdict.amountCents, currencyCode, "up");
  return {
    state: "heads_up",
    headline: headlines.heads_up,
    reason:
      verdict.billsBeforePaydayCount > 0
        ? `Bills before ${when} leave you ${short} short`
        : `You’re ${short} short until ${when}`,
    reasonCode: "short_before_payday",
    currencyCode,
    leftToSpend,
  };
}

/* ---------- categories ---------- */

/** Category groups that hold bills, rent, insurance, taxes, income and transfers. */
const fixedCategoryGroups = new Set(["Essential", "Financial"]);
const fixedCategorySlugs = new Set(["subscriptions"]);

/** Flexible spending: what the person decides day to day, never bills, rent or fixed lines. */
export function isFinanceGlanceFlexibleCategory(category: { group: string; slug: string }) {
  return !fixedCategoryGroups.has(category.group) && !fixedCategorySlugs.has(category.slug);
}

export interface FinanceGlanceBudgetLine {
  categoryId: string;
  name: string;
  group: string;
  slug: string;
  budgetCents: number;
  spentCents: number;
}

/**
 * The person's chosen categories in their order, otherwise the flexible lines with the largest
 * budgets. Only lines in this month's approved budget appear; fixed lines never do.
 */
export function selectFinanceGlanceCategories(
  lines: readonly FinanceGlanceBudgetLine[],
  chosenIds: readonly string[] | null,
): FinanceGlanceCategory[] {
  const flexible = lines.filter(isFinanceGlanceFlexibleCategory);
  const picked = chosenIds
    ? chosenIds.flatMap((id) => flexible.filter((line) => line.categoryId === id).slice(0, 1))
    : [...flexible].sort((a, b) => b.budgetCents - a.budgetCents || a.name.localeCompare(b.name));
  return picked.slice(0, financeGlanceCategoryLimit).map((line) => ({
    categoryId: line.categoryId,
    name: line.name,
    budgetCents: line.budgetCents,
    spentCents: line.spentCents,
    leftCents: line.budgetCents - line.spentCents,
  }));
}

/* ---------- next bill ---------- */

/**
 * The next confirmed bill or subscription on or after `asOf`. When it falls on or before payday,
 * it is covered if left-to-spend, which already subtracts it, is not negative, and not covered
 * otherwise. A bill after payday, or any bill without a left-to-spend amount, is null.
 */
export function selectFinanceGlanceNextBill(
  leftToSpend: Pick<FinanceLeftToSpend, "bills">,
  verdict: Pick<FinanceGlanceVerdict, "leftToSpend">,
  asOf: string,
): FinanceGlance["nextBill"] {
  const horizon = new Date((dayNumber(asOf) + 400) * 86_400_000).toISOString().slice(0, 10);
  const next = leftToSpend.bills
    .filter((bill) => bill.status === "active" && bill.kind !== "savings")
    .flatMap((bill) => {
      const dueDate = financeSetupOccurrencesBetween(bill.nextDate, bill.cadence, asOf, horizon)[0];
      return dueDate ? [{ bill, dueDate }] : [];
    })
    .sort(
      (a, b) => a.dueDate.localeCompare(b.dueDate) || a.bill.name.localeCompare(b.bill.name),
    )[0];
  if (!next) return null;
  const left = verdict.leftToSpend;
  return {
    name: next.bill.name,
    amountCents: next.bill.amountCents,
    dueDate: next.dueDate,
    // Only a bill due by payday is judged against left-to-spend; a later one is unknown.
    coveredBeforePayday: !left || next.dueDate > left.untilDate ? null : left.amountCents >= 0,
  };
}

/* ---------- goal ---------- */

const goalPriority = { high: 0, medium: 1, low: 2 } as const;

export interface FinanceGlanceGoalRow {
  id: string;
  name: string;
  currentAmountCents: number;
  targetAmountCents: number | null;
  deadline: string | null;
  priority: keyof typeof goalPriority;
  status: "active" | "completed" | "paused" | "removed";
  createdAt: string;
}

/** The highest-priority active goal; ties go to the nearest deadline, then the oldest goal. */
export function selectFinanceGlanceGoal(
  rows: readonly FinanceGlanceGoalRow[],
): FinanceGlance["goal"] {
  const goal = rows
    .filter((row) => row.status === "active")
    .sort(
      (a, b) =>
        goalPriority[a.priority] - goalPriority[b.priority] ||
        (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999") ||
        a.createdAt.localeCompare(b.createdAt) ||
        a.id.localeCompare(b.id),
    )[0];
  if (!goal) return null;
  const targetDate =
    goal.deadline && isoDateSchema.safeParse(goal.deadline).success ? goal.deadline : null;
  return {
    goalId: goal.id,
    name: goal.name,
    savedCents: goal.currentAmountCents,
    targetCents: goal.targetAmountCents,
    targetDate,
  };
}
