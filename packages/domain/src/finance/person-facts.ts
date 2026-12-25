import { z } from "zod";
import {
  financeSetupMonthlyCents,
  financeSetupOccurrencesBetween,
  nextPayCalendarDate,
} from "./setup-draft.js";
import { type FinancePersonFactId, financePersonFactIdSchema } from "./workflow-contracts.js";

/**
 * Owner-only Finance position inputs and where each stored value came from.
 *
 * - `person`: confirmed by the authenticated owner; legacy agent attribution stays qualified.
 * - `agent`: an agent set it on its own judgment.
 * - `inferred`: nohmi computed a default from recurring items and balance history. Upkeep uses
 *   it, qualified as `inferred_person_fact`, and keeps a question open so the person can confirm
 *   or correct it. It is refreshed on every upkeep run until a person or agent sets the fact.
 */
export const financePersonFactSourceSchema = z.enum(["person", "agent", "inferred"]);
export type FinancePersonFactSource = z.infer<typeof financePersonFactSourceSchema>;

/** Upper bound for a stored amount: $1 billion in cents. */
const maxFactCents = 100_000_000_000;

export const financePersonFactAmountSchema = z.number().int().min(0).max(maxFactCents);

export const financePersonFactSchema = z
  .object({
    fact: financePersonFactIdSchema,
    revision: z.number().int().positive().nullable(),
    /** `missing` has no amount; every other state carries the value upkeep uses. */
    state: z.enum(["set", "inferred", "missing"]),
    amountCents: financePersonFactAmountSchema.nullable(),
    source: financePersonFactSourceSchema.nullable(),
    /** Plain-language reason for the value: the person's words, the agent's basis or the rule. */
    basis: z.string().nullable(),
    /** The items the value was built from, such as each bill and its due date. */
    evidence: z.array(z.string()).max(50),
    /** Who wrote the value: the signed-in owner, an agent, or nohmi's inference. */
    recordedBy: z.enum(["user", "agent", "system"]).nullable(),
    /** When the person stated it, if an agent recorded the person's own words. */
    statedAt: z.iso.datetime({ offset: true }).nullable(),
    updatedAt: z.iso.datetime().nullable(),
    /** The open Finance question for this fact, while it is missing or only inferred. */
    questionId: z.uuid().nullable(),
  })
  .strict();
export type FinancePersonFact = z.infer<typeof financePersonFactSchema>;

export const financePersonFactsSchema = z
  .object({
    /** Always both facts, in `financePersonFactIds` order. */
    facts: z.array(financePersonFactSchema),
    /** Facts with no value at all. */
    missing: z.array(financePersonFactIdSchema),
    /** Facts upkeep is using as an estimate until the person confirms or corrects them. */
    inferred: z.array(financePersonFactIdSchema),
  })
  .strict();
export type FinancePersonFacts = z.infer<typeof financePersonFactsSchema>;

export const setFinancePersonFactInputSchema = z
  .object({
    fact: financePersonFactIdSchema,
    expectedRevision: z.number().int().positive().nullable(),
    amountCents: financePersonFactAmountSchema,
    /** Why this amount. Required from an agent acting on its own judgment. */
    basis: z.string().trim().min(1).max(1_000).optional(),
    /**
     * Deprecated attribution input. Rejected by the service: text cannot authenticate owner intent.
     */
    statedByPerson: z
      .object({
        statement: z.string().trim().min(1).max(1_000),
        statedAt: z.iso.datetime({ offset: true }),
      })
      .strict()
      .optional(),
  })
  .strict();
export type SetFinancePersonFactInput = z.infer<typeof setFinancePersonFactInputSchema>;

export const setFinancePersonFactsInputSchema = z
  .object({ facts: z.array(setFinancePersonFactInputSchema).min(1).max(2) })
  .strict()
  .superRefine((input, context) => {
    const seen = new Set<string>();
    for (const [index, item] of input.facts.entries()) {
      if (seen.has(item.fact))
        context.addIssue({
          code: "custom",
          message: "Each fact may appear only once.",
          path: ["facts", index, "fact"],
        });
      seen.add(item.fact);
    }
  });
export type SetFinancePersonFactsInput = z.infer<typeof setFinancePersonFactsInputSchema>;

export type FinancePersonFactInferenceInput = {
  /** The owner's planning date, YYYY-MM-DD. */
  today: string;
  incomeStreams: readonly {
    status: string;
    cadence: string;
    nextExpectedDate: string | null;
    payCalendarDays?: readonly number[] | null;
  }[];
  obligations: readonly {
    currencyCode?: string | null;
    displayName: string;
    kind: string;
    status: string;
    cadence: string;
    expectedAmountCents: number;
    nextExpectedDate: string | null;
    anchorDate?: string | null;
    /** Both days of the month when the person confirmed a twice-monthly schedule. */
    semimonthlyDays?: readonly number[] | null;
  }[];
  /** End-of-day owned balance of every spending account, by planning day. */
  spendingBalances: readonly { accountId: string; date: string; balanceCents: number }[];
};

export type FinancePersonFactInference = {
  fact: FinancePersonFactId;
  amountCents: number;
  basis: string;
  evidence: string[];
};

/** Commitments look ahead to the next payday, at most this many days. */
export const financeCommitmentHorizonDays = 45;
/**
 * Balance history window, and the minimum calendar days (from the first observation through
 * today) for a balance-based floor.
 */
export const financeProtectionHistoryDays = 90;
export const financeProtectionMinimumHistoryDays = 14;
/** Nearest-rank percentile of daily spending balance used as the floor. */
export const financeProtectionBalancePercentile = 10;

const fixedOutflowKinds = new Set(["bill", "subscription"]);

function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

function firstOfNextMonth(date: string): string {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  return new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
}

function dollars(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const value = Math.abs(cents);
  return `${sign}$${Math.floor(value / 100).toLocaleString("en-US")}.${String(value % 100).padStart(2, "0")}`;
}

/** A future date is already explicit. Advancing semimonthly pay requires both anchors. */
function nextPayAfter(
  nextExpectedDate: string,
  cadence: string,
  today: string,
  days?: readonly number[] | null,
): string | null {
  if (nextExpectedDate > today) return nextExpectedDate;
  if (cadence === "semimonthly" || (cadence === "monthly" && days)) {
    if (
      !days ||
      days.some((day) => !Number.isInteger(day) || day < 1 || day > 31) ||
      (cadence === "semimonthly" && (days[0] ?? 0) >= (days[1] ?? 0))
    )
      return null;
    let date = nextExpectedDate;
    for (let index = 0; index < 1_000 && date <= today; index += 1) {
      const next = nextPayCalendarDate(date, cadence, days);
      if (!next || next <= date) return null;
      date = next;
    }
    return date > today ? date : null;
  }
  return (
    occurrencesInWindow(nextExpectedDate, cadence, addDays(today, 1), addDays(today, 400))[0] ??
    null
  );
}

/** The setup helper evaluates at most 60 occurrences. Advance to the last one before
 * the window so old schedules cannot truncate it, keeping the original month-end anchor. */
function occurrencesInWindow(
  nextDate: string | null,
  cadence: string,
  from: string,
  until: string,
  anchorDate?: string | null,
  semimonthlyDays?: readonly number[] | null,
): string[] {
  if (!nextDate) return [];
  if (cadence === "semimonthly" && semimonthlyDays) {
    const dates: string[] = [];
    for (let date = nextDate > from ? nextDate : from; date < until; date = addDays(date, 1)) {
      const lastDay = Number(addDays(firstOfNextMonth(date), -1).slice(8));
      for (const day of semimonthlyDays)
        if (Math.min(day, lastDay) === Number(date.slice(8))) dates.push(date);
    }
    return dates;
  }
  const anchor = anchorDate ?? nextDate;
  let start = nextDate;
  for (let hop = 0; start < from && hop < 100; hop += 1) {
    const last = financeSetupOccurrencesBetween(start, cadence, start, from, anchor).at(-1);
    if (!last || last <= start) break;
    start = last;
  }
  return financeSetupOccurrencesBetween(start, cadence, from, until, anchor);
}

/**
 * Committed outflows before the next payday: every active bill, subscription and savings transfer
 * expected from today up to (not including) the next payday, or through the end of the month when
 * no steady payday is known, never more than 45 days ahead.
 */
export function inferFinanceCommitments(
  input: FinancePersonFactInferenceInput,
): FinancePersonFactInference | null {
  if (
    input.obligations.some(
      (row) =>
        row.status === "active" && row.currencyCode !== undefined && row.currencyCode !== "USD",
    )
  )
    return null;
  if (
    !input.obligations.some(
      (row) =>
        row.status === "active" && row.nextExpectedDate !== null && row.cadence !== "irregular",
    )
  )
    return null;
  const payday = input.incomeStreams
    .filter(
      (row) =>
        row.status === "active" && row.cadence !== "irregular" && row.nextExpectedDate !== null,
    )
    .map((row) =>
      nextPayAfter(row.nextExpectedDate as string, row.cadence, input.today, row.payCalendarDays),
    )
    .filter((date): date is string => date !== null)
    .toSorted()[0];
  const cap = addDays(input.today, financeCommitmentHorizonDays);
  const monthEnd = firstOfNextMonth(input.today);
  const until = [payday ?? monthEnd, cap].toSorted()[0] as string;
  const capped = until === cap && cap < (payday ?? monthEnd);
  const due = input.obligations
    .filter((row) => row.status === "active")
    .flatMap((row) =>
      occurrencesInWindow(
        row.nextExpectedDate,
        row.cadence,
        input.today,
        until,
        row.anchorDate,
        row.semimonthlyDays,
      ).map((date) => ({ date, name: row.displayName, cents: Math.abs(row.expectedAmountCents) })),
    )
    .toSorted((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  const amountCents = due.reduce((sum, item) => sum + item.cents, 0);
  const through = addDays(until, -1);
  const window = capped
    ? `through ${through}, the ${financeCommitmentHorizonDays}-day limit${payday ? ` (the next payday is ${payday})` : ""}`
    : payday
      ? `before the next payday on ${payday}`
      : `through ${through} (no steady payday is known)`;
  return {
    fact: "commitments",
    amountCents,
    basis: due.length
      ? `${due.length} active recurring ${due.length === 1 ? "item is" : "items are"} due from ${input.today} ${window}, totaling ${dollars(amountCents)}.`
      : `No active recurring item is due from ${input.today} ${window}.`,
    evidence: due.slice(0, 50).map((item) => `${item.date} ${item.name} ${dollars(item.cents)}`),
  };
}

/**
 * A conservative protection floor: the lower of one month of fixed recurring outflows (active
 * bills and subscriptions) and the 10th-percentile end-of-day spending balance over the last 90
 * days. The floor covers a month of fixed costs, but never asks the person to keep more than they
 * have actually kept on hand nine days in ten, so an estimate can't turn every day into an alarm.
 * With only one of the two signals, that one is used; with neither, the floor is unavailable.
 * Rounded down to whole dollars and never negative.
 */
export function inferFinanceProtectionFloor(
  input: FinancePersonFactInferenceInput,
): FinancePersonFactInference | null {
  const fixed = input.obligations.filter(
    (row) =>
      row.status === "active" &&
      fixedOutflowKinds.has(row.kind) &&
      (row.currencyCode === undefined || row.currencyCode === "USD"),
  );
  let monthlyFixed: number | null = null;
  for (const row of fixed) {
    const monthly = financeSetupMonthlyCents(Math.abs(row.expectedAmountCents), row.cadence);
    if (monthly !== null) monthlyFixed = (monthlyFixed ?? 0) + monthly;
  }
  const from = addDays(input.today, 1 - financeProtectionHistoryDays);
  const byDay = new Map<string, Map<string, number>>();
  for (const row of input.spendingBalances) {
    if (row.date < from || row.date > input.today) continue;
    const day = byDay.get(row.date) ?? new Map<string, number>();
    day.set(row.accountId, row.balanceCents);
    byDay.set(row.date, day);
  }
  // Every calendar day from the first observation through today counts once, carrying each
  // account's last known balance forward, so days between syncs weigh as much as synced days.
  const known = new Map<string, number>();
  const totals: number[] = [];
  const first = [...byDay.keys()].toSorted()[0];
  for (let date = first; date !== undefined && date <= input.today; date = addDays(date, 1)) {
    for (const [accountId, cents] of byDay.get(date) ?? []) known.set(accountId, cents);
    totals.push([...known.values()].reduce((sum, cents) => sum + cents, 0));
  }
  let lowBalance: number | null = null;
  if (totals.length >= financeProtectionMinimumHistoryDays) {
    const sorted = totals.toSorted((a, b) => a - b);
    const rank = Math.max(1, Math.ceil((financeProtectionBalancePercentile / 100) * sorted.length));
    lowBalance = sorted[rank - 1] ?? null;
  }
  const candidates = [monthlyFixed, lowBalance].filter((value): value is number => value !== null);
  if (!candidates.length) return null;
  const raw = Math.min(...candidates);
  const amountCents = Math.max(0, Math.floor(raw / 100) * 100);
  const parts: string[] = [];
  if (monthlyFixed !== null)
    parts.push(`one month of fixed bills and subscriptions is ${dollars(monthlyFixed)}`);
  if (lowBalance !== null)
    parts.push(
      `your spending balance was at or below ${dollars(lowBalance)} on 1 in 10 of the last ${totals.length} days`,
    );
  return {
    fact: "protection_policy",
    amountCents,
    basis: parts.length
      ? `Keep ${dollars(amountCents)} protected, the lower of: ${parts.join("; ")}.`
      : "No active bills or balance history yet, so nothing is protected until you set a floor.",
    evidence: [
      ...fixed.slice(0, 40).map((row) => {
        const monthly = financeSetupMonthlyCents(Math.abs(row.expectedAmountCents), row.cadence);
        return `${row.displayName} ${dollars(Math.abs(row.expectedAmountCents))} ${row.cadence}${monthly === null ? " (not counted)" : ""}`;
      }),
      ...(lowBalance !== null
        ? [
            `${totals.length} days of spending balance since ${from}; 10th percentile ${dollars(lowBalance)}`,
          ]
        : []),
    ],
  };
}

export function inferFinancePersonFacts(
  input: FinancePersonFactInferenceInput,
): Record<FinancePersonFactId, FinancePersonFactInference | null> {
  return {
    commitments: inferFinanceCommitments(input),
    protection_policy: inferFinanceProtectionFloor(input),
  };
}

export function formatFinancePersonFactAmount(cents: number): string {
  return dollars(cents);
}
