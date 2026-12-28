import { z } from "zod";
import {
  type FinancesWorkspacePreferences,
  financeCheckInDaySchema,
  financeRolloverLeftoverSchema,
  financeRolloverModeSchema,
  financeRolloverOverrunSchema,
} from "../workspace-settings.js";
import {
  type FinanceBudgetAllocation,
  type FinanceBudgetLineGroup,
  financeMonthSchema,
} from "./budget.js";
import { financeForecastScorecardSchema } from "./forecast-scorecard.js";

/** The person's rollover settings, as the month-close engine reads them. */
export const financeRolloverSettingsSchema = z.object({
  flexible: financeRolloverModeSchema,
  goals: financeRolloverModeSchema,
  setAsides: financeRolloverModeSchema,
  leftover: financeRolloverLeftoverSchema,
  leftoverGoalId: z.uuid().nullable(),
  overrun: financeRolloverOverrunSchema,
  checkInDay: financeCheckInDaySchema,
});
export type FinanceRolloverSettings = z.infer<typeof financeRolloverSettingsSchema>;

export function financeRolloverSettings(
  preferences: Pick<
    FinancesWorkspacePreferences,
    | "financeRolloverFlexible"
    | "financeRolloverGoals"
    | "financeRolloverSetAsides"
    | "financeRolloverLeftover"
    | "financeRolloverLeftoverGoalId"
    | "financeRolloverOverrun"
    | "financeCheckInDay"
  >,
): FinanceRolloverSettings {
  return {
    flexible: preferences.financeRolloverFlexible,
    goals: preferences.financeRolloverGoals,
    setAsides: preferences.financeRolloverSetAsides,
    leftover: preferences.financeRolloverLeftover,
    leftoverGoalId: preferences.financeRolloverLeftoverGoalId,
    overrun: preferences.financeRolloverOverrun,
    checkInDay: preferences.financeCheckInDay,
  };
}

/** Day index (0 = Sunday) a weekly check-in week starts on. */
export function financeCheckInDayIndex(day: FinanceRolloverSettings["checkInDay"]) {
  return financeCheckInDaySchema.options.indexOf(day);
}

/**
 * How month close treats a line. Bills, set-asides and committed lines (debt payments and
 * savings without a goal) never give way; committed lines are used in full.
 */
export const financeRolloverLineClassSchema = z.enum([
  "bill",
  "set_aside",
  "flexible",
  "goal",
  "committed",
  "buffer",
]);
export type FinanceRolloverLineClass = z.infer<typeof financeRolloverLineClassSchema>;

type LineShape = {
  kind: FinanceBudgetAllocation["kind"];
  group?: FinanceBudgetLineGroup | null | undefined;
  setAside?: boolean | undefined;
  goalId?: string | null | undefined;
  categoryId?: string | null | undefined;
  obligationId?: string | null | undefined;
  lineIdentity?: string | null | undefined;
};

export function financeRolloverLineClass(line: LineShape): FinanceRolloverLineClass {
  if (line.kind === "buffer") return "buffer";
  if (line.kind === "goal" || (line.kind === "savings" && line.goalId)) return "goal";
  if (line.kind === "savings" || line.kind === "debt") return "committed";
  if (line.setAside) return "set_aside";
  return line.group === "fixed" ? "bill" : "flexible";
}

/** Only a durable target and its role can identify a line across versions. */
export function financeBudgetLineIdentity(line: LineShape) {
  const role = financeRolloverLineClass(line);
  if (role === "goal" && line.goalId) return `goal:${line.goalId}`;
  if (role === "set_aside") return line.obligationId ? `bill:${line.obligationId}` : null;
  return line.categoryId ? `category:${role}:${line.categoryId}` : null;
}

/** Persisted rows provide an identity. Pure callers can supply an opaque stable key. */
export function financeRolloverLineIdentity(
  line: LineShape & { key: string },
): `goal:${string}` | `line:${string}` {
  return financeRolloverLineClass(line) === "goal" && line.goalId
    ? `goal:${line.goalId}`
    : `line:${line.lineIdentity ?? line.key}`;
}

export type FinanceRolloverLineInput = LineShape & {
  key: string;
  categoryId?: string | null | undefined;
  goalPriority?: "low" | "medium" | "high" | null | undefined;
  budgetedCents: number;
  carriedInCents?: number | undefined;
  spentCents?: number | undefined;
};

export type FinanceRolloverInput = {
  lines: readonly FinanceRolloverLineInput[];
  settings: FinanceRolloverSettings;
  /** Goals that are still active; leftover sent to any other goal falls back to savings. */
  activeGoalIds: readonly string[];
  /** Net spending in categories no line budgets for. Positive needs covering like an overrun. */
  unbudgetedSpentCents?: number | undefined;
  /** Money carried in for a line this month's budget no longer has. It gives way first. */
  unplacedCarryInCents?: number | undefined;
};

const cents = z.number().int().safe();
export const financeRolloverLineSchema = z.object({
  key: z.string(),
  identity: z.string(),
  lineClass: financeRolloverLineClassSchema,
  categoryId: z.string().nullable(),
  goalId: z.string().nullable(),
  budgetedCents: cents.nonnegative(),
  carriedInCents: cents.nonnegative(),
  availableCents: cents.nonnegative(),
  spentCents: cents,
  /** Debt payments and savings without a goal are used in full. */
  committedCents: cents.nonnegative(),
  overrunCents: cents.nonnegative(),
  gaveWayCents: cents.nonnegative(),
  leftCents: cents.nonnegative(),
  carryOutCents: cents.nonnegative(),
  toLeftoverCents: cents.nonnegative(),
});
export type FinanceRolloverLine = z.infer<typeof financeRolloverLineSchema>;

export const financeRolloverCoverageSchema = z.object({
  source: z.enum(["unplaced_carry", "line"]),
  key: z.string().nullable(),
  identity: z.string().nullable(),
  lineClass: financeRolloverLineClassSchema.nullable(),
  cents: cents.positive(),
});

/** What the month's overrun came from: a line spent past what it held, or spending no line budgets. */
export const financeRolloverOverrunSourceSchema = z.object({
  source: z.enum(["line", "unbudgeted"]),
  key: z.string().nullable(),
  identity: z.string().nullable(),
  /** "Unbudgeted spending" for spending in categories no line budgets; null for a line. */
  label: z.string().nullable(),
  cents: cents.positive(),
});
export const FINANCE_UNBUDGETED_SPENDING_LABEL = "Unbudgeted spending";

export const financeRolloverCloseSchema = z.object({
  lines: z.array(financeRolloverLineSchema),
  /** Where the overrun came from, lines by key then unbudgeted spending; it sums to overrunCents. */
  overruns: z.array(financeRolloverOverrunSourceSchema),
  /** Lines that gave way, in order, and how much each covered. */
  coverage: z.array(financeRolloverCoverageSchema),
  overrunCents: cents.nonnegative(),
  coveredCents: cents.nonnegative(),
  /** Overrun nothing could cover. It is never taken from next month. */
  uncoveredCents: cents.nonnegative(),
  unbudgetedSpentCents: cents,
  unplacedCarryInCents: cents.nonnegative(),
  carryOutCents: cents.nonnegative(),
  leftover: z.object({
    destination: financeRolloverLeftoverSchema,
    goalId: z.string().nullable(),
    cents: cents.nonnegative(),
    /** The chosen goal is gone or no longer active, so the leftover went to savings. */
    fellBack: z.boolean(),
  }),
});
export type FinanceRolloverClose = z.infer<typeof financeRolloverCloseSchema>;

const priorityOrder = { low: 0, medium: 1, high: 2 } as const;

function modeFor(lineClass: FinanceRolloverLineClass, settings: FinanceRolloverSettings) {
  if (lineClass === "flexible") return settings.flexible;
  if (lineClass === "goal") return settings.goals;
  if (lineClass === "set_aside") return settings.setAsides;
  return "reset" as const;
}

function whole(value: number, name: string, min = Number.MIN_SAFE_INTEGER) {
  if (!Number.isSafeInteger(value) || value < min)
    throw new RangeError(`${name} must be a whole number of cents${min === 0 ? " ≥ 0" : ""}.`);
  return value;
}

/**
 * Closes one month. Every line starts with its budget plus what it carried in; spending past
 * that is overrun. Overrun (and spending no line budgets for) is covered by lines giving way,
 * lowest priority first: carried or refunded money with no line, the buffer, flexible lines, then goal
 * lines low → medium → high unless goals are protected. Bills, set-asides and committed lines
 * never give way, and nothing is borrowed from next month: what can't be covered is reported
 * as uncovered. What's left carries over or goes to the leftover destination by the settings.
 */
export function projectFinanceRollover(input: FinanceRolloverInput): FinanceRolloverClose {
  const settings = financeRolloverSettingsSchema.parse(input.settings);
  const unbudgeted = whole(input.unbudgetedSpentCents ?? 0, "Unbudgeted spending");
  const unplacedCarryInCents = whole(input.unplacedCarryInCents ?? 0, "Unplaced carry", 0);
  // More refunds than spending where no line budgets is money with no line too.
  let unplaced = unplacedCarryInCents + Math.max(-unbudgeted, 0);
  const lines = input.lines.map((line) => {
    const lineClass = financeRolloverLineClass(line);
    const budgetedCents = whole(line.budgetedCents, `${line.key} budget`, 0);
    const carriedInCents = whole(line.carriedInCents ?? 0, `${line.key} carry`, 0);
    const availableCents = budgetedCents + carriedInCents;
    const committed = lineClass === "committed";
    const spentCents = committed ? 0 : whole(line.spentCents ?? 0, `${line.key} spending`);
    const net = committed ? 0 : availableCents - spentCents;
    return {
      key: line.key,
      identity: financeRolloverLineIdentity(line),
      lineClass,
      categoryId: line.categoryId ?? null,
      goalId: line.goalId ?? null,
      priority: line.goalPriority ?? "low",
      budgetedCents,
      carriedInCents,
      availableCents,
      spentCents,
      committedCents: committed ? availableCents : 0,
      overrunCents: Math.max(-net, 0),
      gaveWayCents: 0,
      leftCents: Math.max(net, 0),
      carryOutCents: 0,
      toLeftoverCents: 0,
    };
  });
  const overruns: FinanceRolloverClose["overruns"] = [
    ...lines
      .filter((line) => line.overrunCents > 0)
      .sort((a, b) => a.key.localeCompare(b.key))
      .map((line) => ({
        source: "line" as const,
        key: line.key,
        identity: line.identity,
        label: null,
        cents: line.overrunCents,
      })),
    ...(unbudgeted > 0
      ? [
          {
            source: "unbudgeted" as const,
            key: null,
            identity: null,
            label: FINANCE_UNBUDGETED_SPENDING_LABEL,
            cents: unbudgeted,
          },
        ]
      : []),
  ];
  const overrunCents = overruns.reduce((total, item) => total + item.cents, 0);
  let need = overrunCents;
  const coverage: FinanceRolloverClose["coverage"] = [];
  const fromUnplaced = Math.min(need, unplaced);
  if (fromUnplaced > 0) {
    coverage.push({
      source: "unplaced_carry",
      key: null,
      identity: null,
      lineClass: null,
      cents: fromUnplaced,
    });
    unplaced -= fromUnplaced;
    need -= fromUnplaced;
  }
  const byKey = (a: { key: string }, b: { key: string }) => a.key.localeCompare(b.key);
  const givers = [
    ...lines.filter((line) => line.lineClass === "buffer").sort(byKey),
    ...lines.filter((line) => line.lineClass === "flexible").sort(byKey),
    ...(settings.overrun === "protect_goals"
      ? []
      : lines
          .filter((line) => line.lineClass === "goal")
          .sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority] || byKey(a, b))),
  ];
  for (const line of givers) {
    if (need <= 0) break;
    const give = Math.min(need, line.leftCents);
    if (give <= 0) continue;
    line.leftCents -= give;
    line.gaveWayCents += give;
    need -= give;
    coverage.push({
      source: "line",
      key: line.key,
      identity: line.identity,
      lineClass: line.lineClass,
      cents: give,
    });
  }
  let leftoverCents = unplaced;
  let carryOutCents = 0;
  for (const line of lines) {
    line.carryOutCents = modeFor(line.lineClass, settings) === "carry_over" ? line.leftCents : 0;
    line.toLeftoverCents = line.leftCents - line.carryOutCents;
    carryOutCents += line.carryOutCents;
    leftoverCents += line.toLeftoverCents;
  }
  const wantsGoal = settings.leftover === "goal";
  const goalValid =
    wantsGoal &&
    settings.leftoverGoalId !== null &&
    input.activeGoalIds.includes(settings.leftoverGoalId);
  return {
    lines: lines.map(({ priority: _priority, ...line }) => line),
    overruns,
    coverage,
    overrunCents,
    coveredCents: overrunCents - need,
    uncoveredCents: need,
    unbudgetedSpentCents: unbudgeted,
    unplacedCarryInCents,
    carryOutCents,
    leftover: {
      destination: goalValid ? "goal" : "savings",
      goalId: goalValid ? settings.leftoverGoalId : null,
      cents: leftoverCents,
      fellBack: wantsGoal && !goalValid,
    },
  };
}

/**
 * Spreads one category's net spending over the lines that budget it: bills first up to their
 * amount, then flexible lines, then set-asides. Whatever is beyond all of them stays on the last
 * bill or flexible line as its overrun, so everyday overspending never drains a set-aside; only
 * a category no other line budgets leaves it on a set-aside. A refund (negative net) lands on
 * that same line. Pure and exact.
 */
export function attributeFinanceCategorySpending<
  T extends { lineClass: FinanceRolloverLineClass; availableCents: number },
>(lines: readonly T[], spentCents: number): number[] {
  const rank = (line: T) => (line.lineClass === "bill" ? 0 : line.lineClass === "flexible" ? 1 : 2);
  const order = lines
    .map((line, index) => ({ line, index }))
    .sort((a, b) => {
      return rank(a.line) - rank(b.line) || a.index - b.index;
    });
  const spent = lines.map(() => 0);
  if (!order.length) return spent;
  let rest = spentCents;
  for (const { line, index } of order) {
    const take = Math.max(0, Math.min(rest, line.availableCents));
    spent[index] = take;
    rest -= take;
  }
  const holder =
    [...order].reverse().find(({ line }) => line.lineClass !== "set_aside") ?? order.at(-1);
  if (holder) spent[holder.index] = (spent[holder.index] ?? 0) + rest;
  return spent;
}

/** A payment of the bill a set-aside line is for, in the month it was made. */
export type FinanceRolloverBillPayment = { categoryId: string | null; cents: number };

export const financeBudgetRolloverMonthSchema = z.object({
  month: financeMonthSchema,
  state: z.enum(["closed", "no_budget"]),
  verification: z.enum(["confirmed", "provisional", "no_budget"]).optional(),
  /** Present only for an explicitly recorded, posted-only close. */
  revision: z.number().int().positive().optional(),
  cutoff: z.iso.datetime().optional(),
  budget: z.object({ id: z.string(), version: z.number().int().positive() }).nullable(),
  /** Null when the month had no approved budget; carried money then could not be placed. */
  close: financeRolloverCloseSchema.nullable(),
  unplacedCarryInCents: cents.nonnegative(),
});
export type FinanceBudgetRolloverMonth = z.infer<typeof financeBudgetRolloverMonthSchema>;

export type FinanceRolloverChainMonth = {
  month: string;
  budget: { id: string; version: number } | null;
  /** Lines without carry-in or spending; null when the month had no approved budget. */
  lines: readonly Omit<FinanceRolloverLineInput, "carriedInCents" | "spentCents">[] | null;
  /** Net spending in the month by category id; null is uncategorized. */
  spendingByCategory: ReadonlyMap<string | null, number>;
  /**
   * Payments of each set-aside line's bill, by line key. A line with an entry is linked to its
   * bill: it takes exactly these payments and no other spending in its category.
   */
  billPayments?: ReadonlyMap<string, readonly FinanceRolloverBillPayment[]>;
};

/**
 * Puts each category's spending on the lines that budget it, by what each line holds after its
 * carry-in. A set-aside linked to its bill first takes that bill's payments, whatever their
 * category, and those payments leave their category's total. Spending in a category no line
 * budgets, or with no category, is unbudgeted.
 */
export function financeRolloverSpend<T extends FinanceRolloverLineInput>(
  lines: readonly T[],
  spendingByCategory: ReadonlyMap<string | null, number>,
  billPayments: ReadonlyMap<string, readonly FinanceRolloverBillPayment[]> = new Map(),
) {
  const spent = lines.map(() => 0);
  const remaining = new Map(spendingByCategory);
  const linked = new Set<number>();
  lines.forEach((line, index) => {
    if (financeRolloverLineClass(line) !== "set_aside") return;
    const payments = billPayments.get(line.key);
    if (!payments) return;
    linked.add(index);
    for (const payment of payments) {
      spent[index] = (spent[index] ?? 0) + payment.cents;
      remaining.set(payment.categoryId, (remaining.get(payment.categoryId) ?? 0) - payment.cents);
    }
  });
  let unbudgetedSpentCents = 0;
  for (const [categoryId, value] of remaining) {
    if (value === 0) continue;
    const indexes = lines.flatMap((line, index) =>
      categoryId !== null &&
      line.categoryId === categoryId &&
      !linked.has(index) &&
      ["bill", "flexible", "set_aside"].includes(financeRolloverLineClass(line))
        ? [index]
        : [],
    );
    if (!indexes.length) {
      unbudgetedSpentCents += value;
      continue;
    }
    const shares = attributeFinanceCategorySpending(
      indexes.map((index) => {
        const line = lines[index] as T;
        return {
          lineClass: financeRolloverLineClass(line),
          availableCents: line.budgetedCents + (line.carriedInCents ?? 0),
        };
      }),
      value,
    );
    indexes.forEach((index, position) => {
      spent[index] = (spent[index] ?? 0) + (shares[position] ?? 0);
    });
  }
  return {
    lines: lines.map((line, index) => ({ ...line, spentCents: spent[index] ?? 0 })),
    unbudgetedSpentCents,
  };
}

/**
 * What the next month starts with: each line's carry by identity, and leftover sent to a goal.
 * Leftover sent to a goal only joins a line for that goal; without one it already went there.
 */
export type FinanceRolloverCarry = {
  lines: Map<string, number>;
  goalLeftover: Map<string, number>;
};

/** Places carried money on this month's lines; carry with no matching line is unplaced. */
export function financeRolloverCarryIn<T extends LineShape & { key: string }>(
  carry: FinanceRolloverCarry,
  lines: readonly T[],
) {
  const identities = new Set<string>(lines.map((line) => financeRolloverLineIdentity(line)));
  let unplaced = 0;
  for (const [identity, value] of carry.lines) if (!identities.has(identity)) unplaced += value;
  // Two lines for one goal share an identity; its carry lands once, on the first.
  const placed = new Set<string>();
  return {
    lines: lines.map((line) => {
      const identity = financeRolloverLineIdentity(line);
      const first = !placed.has(identity);
      placed.add(identity);
      return {
        ...line,
        carriedInCents: first
          ? (carry.lines.get(identity) ?? 0) + (carry.goalLeftover.get(identity) ?? 0)
          : 0,
      };
    }),
    unplacedCarryInCents: unplaced,
  };
}

const emptyCarry = (): FinanceRolloverCarry => ({ lines: new Map(), goalLeftover: new Map() });

function carryFromClose(close: FinanceRolloverClose) {
  const carry = emptyCarry();
  for (const line of close.lines)
    if (line.carryOutCents > 0)
      carry.lines.set(line.identity, (carry.lines.get(line.identity) ?? 0) + line.carryOutCents);
  if (close.leftover.destination === "goal" && close.leftover.goalId && close.leftover.cents)
    carry.goalLeftover.set(`goal:${close.leftover.goalId}`, close.leftover.cents);
  return carry;
}

/**
 * Closes consecutive months in order, each starting with what the one before carried out.
 * Leftover sent to a goal joins that goal's line next month when it has one. A month with no
 * approved budget can't hold carried money, so the chain starts fresh after it.
 */
export function projectFinanceRolloverChain(input: {
  months: readonly FinanceRolloverChainMonth[];
  /** Last close before this window. Never reconstruct its priorities from current settings. */
  openingClose?: FinanceRolloverClose | undefined;
  recorded?: ReadonlyMap<string, FinanceBudgetRolloverMonth> | undefined;
  settings: FinanceRolloverSettings;
  activeGoalIds: readonly string[];
}) {
  let carry = input.openingClose ? carryFromClose(input.openingClose) : emptyCarry();
  const months: FinanceBudgetRolloverMonth[] = [];
  for (const month of input.months) {
    const frozen = input.recorded?.get(month.month);
    if (frozen) {
      if (frozen.month !== month.month || !frozen.close || frozen.verification !== "confirmed")
        throw new RangeError("Expected a confirmed close for the same month.");
      months.push({ ...frozen });
      carry = carryFromClose(frozen.close);
      continue;
    }
    if (!month.lines) {
      months.push({
        month: month.month,
        state: "no_budget",
        budget: null,
        close: null,
        unplacedCarryInCents: [...carry.lines.values()].reduce((total, value) => total + value, 0),
      });
      carry = emptyCarry();
      continue;
    }
    const placed = financeRolloverCarryIn(carry, month.lines);
    const spent = financeRolloverSpend(placed.lines, month.spendingByCategory, month.billPayments);
    const close = projectFinanceRollover({
      lines: spent.lines,
      settings: input.settings,
      activeGoalIds: input.activeGoalIds,
      unbudgetedSpentCents: spent.unbudgetedSpentCents,
      unplacedCarryInCents: placed.unplacedCarryInCents,
    });
    months.push({
      month: month.month,
      state: "closed",
      budget: month.budget,
      close,
      unplacedCarryInCents: placed.unplacedCarryInCents,
    });
    carry = carryFromClose(close);
  }
  return { months, carry };
}

const budgetRef = z.object({ id: z.string(), version: z.number().int().positive() });
export const financeBudgetRolloverCarriedInSchema = z.object({
  budget: budgetRef.nullable(),
  lines: z.array(
    z.object({
      key: z.string(),
      identity: z.string(),
      lineClass: financeRolloverLineClassSchema,
      categoryId: z.string().nullable(),
      goalId: z.string().nullable(),
      cents: cents.nonnegative(),
    }),
  ),
  /** Carried money with no line this month; it gives way first and then joins the leftover. */
  unplacedCents: cents.nonnegative(),
});
export type FinanceBudgetRolloverCarriedIn = z.infer<typeof financeBudgetRolloverCarriedInSchema>;

/** Month closes from the earliest approved budget in the last 12 months up to last month. */
export const financeBudgetRolloverReadSchema = z.object({
  currentMonth: financeMonthSchema,
  settings: financeRolloverSettingsSchema,
  /** Accounts spending was read from; null is every account. */
  accountIds: z.array(z.string()).nullable(),
  evidence: z.object({
    coverage: z.enum(["complete", "partial", "unknown", "none"]),
    freshness: z.string().nullable(),
    provisionalMonths: z.array(financeMonthSchema).optional(),
    recalculatedAt: z.iso.datetime().optional(),
  }),
  months: z.array(financeBudgetRolloverMonthSchema),
  /** Only amounts supported by the full consecutive evidence chain. */
  carriedIntoCurrent: financeBudgetRolloverCarriedInSchema,
  provisionalCarry: financeBudgetRolloverCarriedInSchema.optional(),
});
export type FinanceBudgetRolloverRead = z.infer<typeof financeBudgetRolloverReadSchema>;

export const financeBudgetRolloverQuerySchema = z.object({ month: financeMonthSchema.optional() });
export const financeBudgetRolloverResponseSchema = financeBudgetRolloverReadSchema.extend({
  /** The month asked for, or the last closed month. */
  month: financeMonthSchema,
  close: financeBudgetRolloverMonthSchema.nullable(),
});
export type FinanceBudgetRolloverResponse = z.infer<typeof financeBudgetRolloverResponseSchema>;

/** Why a finished month can't close yet. Clients must tolerate codes added later. */
export const financeMonthCloseBlockerSchema = z.object({
  code: z.string(),
  message: z.string(),
  accounts: z.array(z.object({ id: z.string(), name: z.string() })).optional(),
  /** Ledger records that need a decision first. */
  sourceIds: z.array(z.string()).optional(),
});
export type FinanceMonthCloseBlocker = z.infer<typeof financeMonthCloseBlockerSchema>;

export const financeMonthCloseRevisionSchema = z.object({
  revision: z.number().int().positive(),
  operation: z.enum(["close", "reopen", "rebase"]),
  closedAt: z.iso.datetime(),
  closedBy: z.enum(["user", "agent", "system"]),
  /** The earlier month's revision whose carry this close started with; null started fresh. */
  priorMonthRevision: z.number().int().positive().nullable(),
  close: financeRolloverCloseSchema,
});

export const financeMonthCloseSchema = z.object({
  month: financeMonthSchema,
  /**
   * `open` has not finished, `waiting` has blockers, `ready` can close now and `closed` is
   * recorded. `no_budget` had no approved budget, so there is nothing to close.
   */
  state: z.enum(["open", "no_budget", "waiting", "ready", "closed"]),
  /** The recorded close, or what closing now would record. Null while it can't be calculated. */
  result: financeBudgetRolloverMonthSchema.nullable(),
  blockers: z.array(financeMonthCloseBlockerSchema),
  /** Posted purchases without a category. They count as unbudgeted spending in the close. */
  uncategorized: z.object({ count: z.number().int().nonnegative(), netCents: cents }),
  /** An earlier budgeted month that isn't closed; closing now would leave its carry behind. */
  priorUnclosedMonth: financeMonthSchema.nullable(),
  /** Whether posted records changed after the close; null when they can't be verified now. */
  changedSinceClose: z.boolean().nullable(),
  /** How Safe to spend forecasts that ended this month held up. */
  forecasts: financeForecastScorecardSchema,
  /** Newest first. */
  revisions: z.array(financeMonthCloseRevisionSchema),
  /** Send these back unchanged to close or reopen exactly what was shown. */
  selection: z.object({
    accountIds: z.array(z.string()),
    entitlementRevision: z.number().int(),
    expectedRevision: z.number().int().nonnegative(),
  }),
});
export type FinanceMonthClose = z.infer<typeof financeMonthCloseSchema>;

export const recordFinanceMonthCloseInputSchema = z
  .object({
    month: financeMonthSchema,
    operation: z.enum(["close", "reopen"]),
    accountIds: z.array(z.uuid()).min(1),
    entitlementRevision: z.number().int().positive(),
    expectedRevision: z.number().int().nonnegative(),
    /** Close without an earlier unclosed month's carry. Nothing carries in from it. */
    startFresh: z.boolean().default(false),
    idempotencyKey: z.string().trim().min(1).max(200),
  })
  .strict()
  .refine((input) => (input.operation === "close") === (input.expectedRevision === 0), {
    message: "Close a month that has no close yet, or reopen its latest revision.",
    path: ["expectedRevision"],
  });
export type RecordFinanceMonthCloseInput = z.input<typeof recordFinanceMonthCloseInputSchema>;

export const financeMonthCloseReceiptSchema = z.object({
  /** The month itself, then any later closes whose carry changed with it. */
  affected: z.array(financeBudgetRolloverMonthSchema),
});
export type FinanceMonthCloseReceipt = z.infer<typeof financeMonthCloseReceiptSchema>;
