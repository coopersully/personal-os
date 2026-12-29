import { z } from "zod";
import { addDays } from "../time.js";

/**
 * Whether an account's posted transactions explain the bank's own balance. The balance the bank
 * reported at the close of the first settled day, plus every posted movement after it, must equal
 * the balance it reported at the close of the last settled day, within a cent. A difference is
 * money that moved without a transaction nohmi holds, so a number built on that balance is not
 * trustworthy.
 *
 * Days younger than `settleDays` are left out: a bank can report a balance before the posted
 * transaction that explains it arrives.
 *
 * A movement dated on the first or last day can post after that day's balance was read, so the
 * date alone can't say which side of the balance it falls on. A gap those movements account for
 * exactly is timing, not missing money.
 */
export const financeBalanceReconciliationWindowDays = 35;
export const financeBalanceReconciliationSettleDays = 2;
export const financeBalanceReconciliationToleranceCents = 1;

export const financeAccountReconciliationSchema = z.discriminatedUnion("state", [
  z.object({
    state: z.literal("reconciled"),
    accountId: z.string(),
    from: z.iso.date(),
    through: z.iso.date(),
  }),
  z.object({
    state: z.literal("broken"),
    accountId: z.string(),
    from: z.iso.date(),
    through: z.iso.date(),
    /** Balance change the posted transactions do not explain, in cents, in the balance's sense. */
    gapCents: z.int(),
  }),
  z.object({
    state: z.literal("unverifiable"),
    accountId: z.string(),
    /** Clients must tolerate reasons added later. */
    reason: z.string(),
  }),
]);
export type FinanceAccountReconciliation = z.infer<typeof financeAccountReconciliationSchema>;

export type FinanceBalanceSnapshotInput = {
  observedOn: string;
  observedAt: string;
  balanceCents: number | null;
  currencyCode: string | null;
};
/** A posted or pending movement's signed effect on the reported balance; null when unknown. */
export type FinanceBalanceMovementInput = {
  date: string;
  effectCents: number | null;
  pending: boolean;
};

/** The first day whose snapshots a reconciliation on `today` reads. */
export function financeBalanceReconciliationStart(today: string) {
  return addDays(today, -financeBalanceReconciliationWindowDays);
}

/** The last snapshot of each day stands for that day's closing balance. */
function dailyCloses<T extends FinanceBalanceSnapshotInput>(
  snapshots: readonly T[],
  from: string,
  through: string,
) {
  const closes = new Map<string, T>();
  for (const snapshot of snapshots
    .filter((row) => row.observedOn >= from && row.observedOn <= through)
    .toSorted(
      (a, b) =>
        a.observedOn.localeCompare(b.observedOn) || a.observedAt.localeCompare(b.observedAt),
    ))
    closes.set(snapshot.observedOn, snapshot);
  return [...closes.values()];
}

/** Posted movement after one closing balance and up to another; null when a direction is unknown. */
function explainedCents(
  movements: readonly FinanceBalanceMovementInput[],
  after: string,
  through: string,
) {
  let total = 0;
  for (const movement of movements) {
    if (movement.pending || movement.date <= after || movement.date > through) continue;
    if (movement.effectCents === null) return null;
    total += movement.effectCents;
  }
  return total;
}

/** Above this many edge-day movements, only whole days are tried, so a match stays meaningful. */
const maximumEdgeMovements = 8;

/**
 * Whether movements dated on the opening or closing day, posted after that day's balance was
 * read, account for a gap. One missing from the opening balance adds its effect to the gap; one
 * missing from the closing balance removes it.
 */
function edgeDayTimingExplains(
  gapCents: number,
  movements: readonly FinanceBalanceMovementInput[],
  opening: string,
  closing: string,
) {
  const effectsOn = (date: string, sign: 1 | -1) =>
    movements.flatMap((row) =>
      !row.pending && row.date === date && row.effectCents ? [sign * row.effectCents] : [],
    );
  const days = [effectsOn(opening, 1), effectsOn(closing, -1)];
  const each = days.flat();
  const shifts =
    each.length <= maximumEdgeMovements
      ? each
      : days.map((day) => day.reduce((sum, effect) => sum + effect, 0));
  let totals = [0];
  for (const shift of shifts) totals = totals.flatMap((total) => [total, total + shift]);
  return totals.some(
    (total) => Math.abs(gapCents - total) <= financeBalanceReconciliationToleranceCents,
  );
}

export function reconcileFinanceAccountBalance(input: {
  accountId: string;
  /** The account's kind; only cash and debt balances move by transactions alone. */
  accountKind: string;
  currencyCode: string | null;
  /** The owner's planning date. */
  today: string;
  snapshots: readonly FinanceBalanceSnapshotInput[];
  movements: readonly FinanceBalanceMovementInput[];
}): FinanceAccountReconciliation {
  const unverifiable = (reason: string) =>
    ({ state: "unverifiable", accountId: input.accountId, reason }) as const;
  if (input.accountKind !== "cash" && input.accountKind !== "debt")
    return unverifiable("unsupported_kind");
  const start = financeBalanceReconciliationStart(input.today);
  const settled = addDays(input.today, -financeBalanceReconciliationSettleDays);
  const days = dailyCloses(input.snapshots, start, settled);
  const first = days[0];
  const last = days.at(-1);
  if (!first || !last || first === last) return unverifiable("too_few_snapshots");
  if (first.balanceCents === null || last.balanceCents === null)
    return unverifiable("balance_unknown");
  if (
    !input.currencyCode ||
    first.currencyCode !== input.currencyCode ||
    last.currencyCode !== input.currencyCode
  )
    return unverifiable("currency_changed");
  const explained = explainedCents(input.movements, first.observedOn, last.observedOn);
  if (explained === null) return unverifiable("direction_unknown");
  const gapCents = last.balanceCents - first.balanceCents - explained;
  return !edgeDayTimingExplains(gapCents, input.movements, first.observedOn, last.observedOn)
    ? {
        state: "broken",
        accountId: input.accountId,
        from: first.observedOn,
        through: last.observedOn,
        gapCents,
      }
    : {
        state: "reconciled",
        accountId: input.accountId,
        from: first.observedOn,
        through: last.observedOn,
      };
}

/** Direction at this account, before interpreting a liability balance. Classification stays separate. */
export function financeMovementDirection(item: {
  direction: string;
  providerDirection?: "expense" | "income" | null | undefined;
}) {
  return (
    item.providerDirection ??
    (item.direction === "income" || item.direction === "expense" ? item.direction : null)
  );
}

/**
 * How a stored transaction moves its account's reported balance. A card's balance is what is
 * owed, so spending raises it; a cash balance is what is held, so spending lowers it. A transfer
 * without the bank's own direction is unknown.
 */
export function financeBalanceMovementEffect(
  accountKind: string,
  item: {
    amountCents: number;
    direction: string;
    providerDirection: "expense" | "income" | null;
  },
): number | null {
  const direction = financeMovementDirection(item);
  if (!direction) return null;
  const raises = accountKind === "debt" ? direction === "expense" : direction === "income";
  const size = Math.abs(item.amountCents);
  return raises ? size : -size;
}

/** How far outside a period its opening and closing balances may be observed. */
export const financePeriodBalanceMarginDays = 10;

/** The days whose snapshots and movements can prove a period. */
export function financePeriodBalanceWindow(period: { from: string; through: string }) {
  return {
    from: addDays(period.from, -financePeriodBalanceMarginDays),
    through: addDays(period.through, financePeriodBalanceMarginDays),
  };
}

/** The first planning day a period ending on `through` can be proven from bank balances. */
export function financePeriodProvableOn(through: string) {
  return addDays(through, 2 * financeBalanceReconciliationSettleDays);
}

/**
 * Proves an account holds every posted transaction in a finished period: a balance the bank
 * reported before the period, plus every posted movement since, equals a balance it reported
 * after the period, within a cent. The later balance is at least `settleDays` past the period, so
 * a bank that had not refreshed yet can't hide the last days, and is itself settled. One of the
 * latest three closing days must agree: a missing transaction breaks all of them once the bank
 * catches up, while a single day's posting delay breaks only one.
 */
export function reconcileFinanceBalancePeriod<T extends FinanceBalanceSnapshotInput>(input: {
  accountKind: string;
  currencyCode: string | null;
  from: string;
  through: string;
  /** The owner's planning date. */
  today: string;
  snapshots: readonly T[];
  movements: readonly FinanceBalanceMovementInput[];
}):
  | { state: "reconciled"; opening: T; closing: T }
  | { state: "broken" }
  | { state: "unverifiable"; reason: string } {
  const unverifiable = (reason: string) => ({ state: "unverifiable", reason }) as const;
  if (input.accountKind !== "cash" && input.accountKind !== "debt")
    return unverifiable("unsupported_kind");
  const window = financePeriodBalanceWindow(input);
  const usable = (row: T) =>
    row.balanceCents !== null && !!input.currencyCode && row.currencyCode === input.currencyCode;
  const openings = dailyCloses(input.snapshots, window.from, addDays(input.from, -1))
    .filter(usable)
    .toReversed();
  const settled = addDays(input.today, -financeBalanceReconciliationSettleDays);
  const closings = dailyCloses(
    input.snapshots,
    addDays(input.through, financeBalanceReconciliationSettleDays),
    settled < window.through ? settled : window.through,
  )
    .filter(usable)
    .slice(-3)
    .toReversed();
  if (!openings.length) return unverifiable("opening_balance_missing");
  if (!closings.length) return unverifiable("closing_balance_missing");
  let unknown = false;
  for (const opening of openings)
    for (const closing of closings) {
      const explained = explainedCents(input.movements, opening.observedOn, closing.observedOn);
      if (explained === null) {
        unknown = true;
        continue;
      }
      const gap = (closing.balanceCents as number) - (opening.balanceCents as number) - explained;
      if (Math.abs(gap) <= financeBalanceReconciliationToleranceCents)
        return { state: "reconciled", opening, closing };
    }
  return unknown ? unverifiable("direction_unknown") : { state: "broken" };
}
