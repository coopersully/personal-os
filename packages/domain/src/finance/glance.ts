import { z } from "zod";
import { idSchema, isoDateTimeSchema } from "../common.js";
import { addDays, dayNumber } from "../time.js";
import {
  type FinanceInboxCase,
  financeCategoryProposal,
  financeReviewResolutionSchema,
} from "./inbox.js";
import { financePlanningEvidenceCurrencySchema } from "./planning-evidence.js";
import {
  type FinanceLeftToSpend,
  type FinanceSetupVerdict,
  financeSetupOccurrencesBetween,
} from "./setup-draft.js";
import type { FinanceSpendingAccountAssumption } from "./spending-accounts.js";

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
  "unsupported_currency",
  "stale_source",
  "missing_source",
  "unconfirmed_schedule",
  "incomplete_history",
  "balance_review",
  "reconnect_needed",
  "syncing",
  "not_set_up",
]);
export type FinanceGlanceReasonCode = z.infer<typeof financeGlanceReasonCodeSchema>;

/** At most this many budget categories appear on the glance, chosen or by default. */
export const financeGlanceCategoryLimit = 4;

/** Payday is at most a year away, so this is one bill day for each day. */
export const financeGlanceBillDayLimit = 366;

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
  leftToSpend: z
    .object({
      amountCents: centsSchema,
      untilDate: isoDateSchema,
      /** Payday came and the paycheck hasn't, so `untilDate` is only today. */
      waitingForPay: z.literal(true).optional(),
    })
    .nullable(),
  categories: z.array(financeGlanceCategorySchema).max(financeGlanceCategoryLimit),
  nextBill: z
    .object({
      name: z.string(),
      amountCents: centsSchema,
      dueDate: isoDateSchema,
      currencyCode: z.string().optional(),
      coveredBeforePayday: z.boolean().nullable(),
    })
    .nullable(),
  /**
   * What each day takes out before payday, in date order, so a widget can draw the way there from
   * left-to-spend. Totals by day only, never names. Null when that way can't be drawn truthfully:
   * no amount, a late paycheck, or money that lands before payday. Absent from older servers.
   */
  billsToPayday: z
    .array(z.object({ dueDate: isoDateSchema, amountCents: centsSchema.positive() }))
    .max(financeGlanceBillDayLimit)
    .nullable()
    .optional(),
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
  /**
   * When the oldest spending-account balance behind the verdict was read: a bank account's last
   * sync, a manual account's last edit. The request time only when no spending account exists.
   */
  computedAt: isoDateTimeSchema,
  /**
   * The person's planning time zone: `untilDate` and `dueDate` are days there, so a widget or Siri
   * says "today" for the same day nohmi means. Absent only from servers released before it.
   */
  timeZone: z.string().min(1).optional(),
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

/**
 * The one Finance question a widget can ask: a proposed category a yes or no settles. It carries
 * everything the ordinary Inbox answer needs, bound to the revisions the person was shown.
 */
export const financeGlanceQuestionSchema = z.object({
  id: idSchema,
  revision: z.string(),
  transactionRevision: z.string(),
  merchant: z.string(),
  amountCents: centsSchema.nonnegative(),
  currencyCode: z.string().nullable(),
  direction: z.enum(["income", "expense", "transfer"]),
  date: isoDateSchema,
  category: z.string(),
  /** Sent back unchanged as the answer's `resolution` when the person says yes. */
  proposal: financeReviewResolutionSchema.refine((value) => "categoryId" in value),
});
export type FinanceGlanceQuestion = z.infer<typeof financeGlanceQuestionSchema>;
export const financeGlanceNeedsYouSchema = z.object({
  /** Null when no question the Inbox shows now can be settled by a yes or no. */
  question: financeGlanceQuestionSchema.nullable(),
  /** The same count as the glance: everything in Finances waiting on the person. */
  openQuestions: z.number().int().nonnegative(),
});
export type FinanceGlanceNeedsYou = z.infer<typeof financeGlanceNeedsYouSchema>;

/**
 * The first open category question, in Inbox order. Skips a case the person put off for today,
 * one already waiting on a note they left, and one whose category is gone. `cases` is the Inbox's
 * own short list, so putting its questions off never brings up more than the app would ask.
 */
export function selectFinanceGlanceQuestion(
  cases: readonly FinanceInboxCase[],
  categories: ReadonlyMap<string, string>,
  deferred: ReadonlyMap<string, string>,
): FinanceGlanceQuestion | null {
  for (const item of cases) {
    const found = financeCategoryProposal(item);
    const category = found && categories.get(found.proposal.categoryId);
    if (!found || !category || !found.transaction.revision) continue;
    if (found.note !== undefined || typeof item.evidence.clarification === "string") continue;
    if (deferred.get(found.id) === found.revision) continue;
    return {
      id: found.id,
      revision: found.revision,
      transactionRevision: found.transaction.revision,
      merchant: found.transaction.merchant,
      amountCents: Math.round(Math.abs(found.transaction.amount) * 100),
      currencyCode: found.transaction.currencyCode,
      direction: found.transaction.direction,
      date: found.transaction.date,
      category,
      proposal: found.proposal,
    };
  }
  return null;
}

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
    unsupported_currency: "Check the currency of your accounts",
    stale_source: "Your bank balances need an update",
    missing_source: "Check your accounts and ownership",
    unconfirmed_schedule: "Confirm your payment schedule",
    incomplete_history: "Review missing statement dates",
    balance_review: "Check which payments your balance includes",
  };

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
  /** Spending accounts whose posted transactions do not explain the bank's balance change. */
  unreconciledAccounts?: readonly string[];
  /** A stale balance alone is not evidence of a running or scheduled sync. */
  syncPending?: boolean;
  historyBlock?: string | null;
}

/** Why a balance the ledger cannot explain withholds the amount, naming the account. */
export function financeUnreconciledBalanceWords(accounts: readonly string[]): string {
  return accounts.length === 1
    ? `${accounts[0]}’s balance changed by more than its transactions explain`
    : `${accounts.length} accounts’ balances changed by more than their transactions explain`;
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
  if (input.historyBlock) return cantTell("incomplete_history", input.historyBlock);
  if (input.leftToSpend.source === "syncing")
    return input.syncPending
      ? cantTell("syncing", "nohmi is still syncing your accounts")
      : cantTell("stale_source", "Your bank balances need an update");
  const verdict = input.leftToSpend.verdict;
  if (verdict.state === "unknown")
    return cantTell(
      verdict.reason,
      verdict.reason === "balance_review" && input.unreconciledAccounts?.length
        ? financeUnreconciledBalanceWords(input.unreconciledAccounts)
        : unknownReasons[verdict.reason],
    );
  if (!financePlanningEvidenceCurrencySchema.safeParse(currencyCode).success)
    return cantTell("mixed_currency", unknownReasons.mixed_currency);
  const when = verdict.waitingForPay
    ? "your paycheck arrives"
    : financeGlanceDayWords(verdict.untilDate, input.asOf);
  const leftToSpend = {
    amountCents: verdict.amountCents,
    untilDate: verdict.untilDate,
    ...(verdict.waitingForPay && { waitingForPay: true as const }),
  };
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
  const low = verdict.amountCents + (verdict.protectedFloorCents ?? 0);
  return {
    state: "heads_up",
    headline: headlines.heads_up,
    reason: verdict.protectedFloorCents
      ? low < 0
        ? `You could go ${financeGlanceMoneyWords(low, currencyCode, "up")} below zero, ${short} below your protected minimum`
        : `You’re ${short} below your protected minimum ${verdict.waitingForPay ? "until" : "by"} ${when}`
      : verdict.billsBeforePaydayCount > 0
        ? verdict.waitingForPay
          ? `Bills due now leave you ${short} short until ${when}`
          : `Bills before ${when} leave you ${short} short`
        : `You’re ${short} short until ${when}`,
    reasonCode: "short_before_payday",
    currencyCode,
    leftToSpend,
  };
}

/* ---------- left to spend ---------- */

export interface FinanceGlanceSafeToSpendInput {
  /** The owner's planning date. */
  asOf: string;
  /** The saved next payday, else the earliest expected pay; null when nohmi knows neither. */
  horizon: string | null;
  /** The accounts Safe to spend counts, manual ones included. */
  spendingAccounts: readonly {
    balanceCents: number | null;
    currencyCode: string | null;
    /** A manual account is always current; a bank account only after its latest sync. */
    syncCurrent: boolean;
  }[];
  /** Cash or checking accounts in planning that Safe to spend could have counted. */
  cashAccountCount: number;
  /** The forecast's lowest balance through the horizon. */
  lowestBalanceCents: number;
  /** Active bills due from today through the horizon, and their total. */
  billsBeforePaydayCount: number;
  billsBeforePaydayCents: number;
  /** Connected credit cards whose balances Safe to spend does not subtract. */
  cardBalancesExcluded: boolean;
  /** Accounts nohmi had to guess about, as Safe to spend counted them. */
  assumptions: readonly FinanceSpendingAccountAssumption[];
}

/**
 * The glance's left-to-spend, from the same forecast as the Finances page's Safe to spend: when
 * the lowest balance before payday is not negative it is exactly Safe to spend; below zero it is
 * the shortfall. A spending account still syncing means nohmi can't tell yet.
 */
export function projectFinanceGlanceLeftToSpend(
  input: FinanceGlanceSafeToSpendInput,
): Pick<FinanceLeftToSpend, "source" | "currencyCode" | "verdict"> {
  const accounts = input.spendingAccounts;
  const source = !accounts.length
    ? "none"
    : accounts.every((account) => account.syncCurrent)
      ? "ready"
      : "syncing";
  const currencies = new Set(
    accounts.map(
      (account) =>
        financePlanningEvidenceCurrencySchema.safeParse(account.currencyCode).data ?? null,
    ),
  );
  const currencyCode = currencies.size === 1 ? ([...currencies][0] ?? null) : null;
  let verdict: FinanceSetupVerdict;
  if (accounts.length && !currencyCode) verdict = { state: "unknown", reason: "mixed_currency" };
  else if (!input.horizon || input.horizon < input.asOf)
    verdict = { state: "unknown", reason: "no_payday" };
  else if (!accounts.length)
    verdict = {
      state: "unknown",
      reason: input.cashAccountCount ? "no_spending_account" : "no_balance",
    };
  else if (accounts.some((account) => account.balanceCents === null))
    verdict = { state: "unknown", reason: "no_balance" };
  else
    verdict = {
      state: "estimate",
      amountCents: input.lowestBalanceCents,
      untilDate: input.horizon,
      balanceCents: accounts.reduce((sum, account) => sum + (account.balanceCents ?? 0), 0),
      billsBeforePaydayCents: input.billsBeforePaydayCents,
      billsBeforePaydayCount: input.billsBeforePaydayCount,
      cardBalancesExcluded: input.cardBalancesExcluded,
      assumptions: input.assumptions.map((row) => ({
        accountId: row.accountId,
        name:
          row.name ??
          (row.assumption === "counted_as_spending" ? "Cash management" : "Cash account"),
        assumption: row.assumption,
      })),
    };
  return { source, currencyCode, verdict };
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
 * The earliest outstanding bill or subscription, including an overdue remainder.
 * When it falls on or before payday,
 * it is covered if left-to-spend, which already subtracts it, is not negative, and not covered
 * otherwise. A bill after payday, or any bill without a left-to-spend amount, is null.
 */
export function selectFinanceGlanceNextBill(
  leftToSpend: Pick<FinanceLeftToSpend, "bills">,
  verdict: Pick<FinanceGlanceVerdict, "leftToSpend"> & { currencyCode?: string | null },
  asOf: string,
  billCurrencies: ReadonlyMap<string, string | null>,
): FinanceGlance["nextBill"] {
  const horizon = addDays(asOf, 400);
  const next = leftToSpend.bills
    .filter((bill) => bill.status === "active" && bill.kind !== "savings")
    .flatMap((bill) => {
      // A past date here represents an unpaid occurrence. Advancing the
      // calendar would hide an outstanding bill and mislabel its due date.
      const dueDate = bill.outstanding
        ? bill.nextDate
        : financeSetupOccurrencesBetween(bill.nextDate, bill.cadence, asOf, horizon)[0];
      return dueDate ? [{ bill, dueDate }] : [];
    })
    .sort(
      (a, b) => a.dueDate.localeCompare(b.dueDate) || a.bill.name.localeCompare(b.bill.name),
    )[0];
  if (!next) return null;
  const currencyCode = financePlanningEvidenceCurrencySchema.safeParse(
    billCurrencies.get(next.bill.id),
  ).data;
  if (!currencyCode) return null;
  const left = verdict.currencyCode === currencyCode ? verdict.leftToSpend : null;
  return {
    currencyCode,
    name: next.bill.name,
    amountCents: next.bill.amountCents,
    dueDate: next.dueDate,
    // Only a bill due by payday is judged against left-to-spend; a later one is unknown.
    coveredBeforePayday: !left || next.dueDate > left.untilDate ? null : left.amountCents >= 0,
  };
}

/**
 * The bills between today and payday, one total a day. An overdue bill is left out because
 * left-to-spend already sets it aside today.
 */
export function selectFinanceGlanceBillsToPayday(
  { verdict: estimate }: Pick<FinanceLeftToSpend, "verdict">,
  verdict: Pick<FinanceGlanceVerdict, "leftToSpend">,
  asOf: string,
  depositBeforePayday: boolean,
): FinanceGlance["billsToPayday"] {
  const left = verdict.leftToSpend;
  if (!left || left.waitingForPay || depositBeforePayday) return null;
  if (estimate.state !== "estimate" || !estimate.remainingBills) return null;
  const days = new Map<string, number>();
  for (const bill of estimate.remainingBills)
    if (bill.date >= asOf && bill.date <= left.untilDate)
      days.set(bill.date, (days.get(bill.date) ?? 0) + bill.amountCents);
  return [...days]
    .filter(([, amountCents]) => amountCents > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dueDate, amountCents]) => ({ dueDate, amountCents }));
}

/* ---------- goal ---------- */

const goalPriority = { high: 0, medium: 1, low: 2 } as const;

export interface FinanceGlanceGoalRow {
  id: string;
  name: string;
  /** Null until someone confirms what is saved. */
  currentAmountCents: number | null;
  targetAmountCents: number | null;
  deadline: string | null;
  priority: keyof typeof goalPriority;
  status: "active" | "completed" | "paused" | "removed";
  createdAt: string;
}

/**
 * The highest-priority active goal; ties go to the nearest deadline, then the oldest goal. A goal
 * whose savings nobody confirmed is left out, because this answer has no way to say "unknown".
 */
export function selectFinanceGlanceGoal(
  rows: readonly FinanceGlanceGoalRow[],
): FinanceGlance["goal"] {
  const goal = rows
    .flatMap((row) =>
      row.status === "active" && row.currentAmountCents !== null
        ? [{ ...row, currentAmountCents: row.currentAmountCents }]
        : [],
    )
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
