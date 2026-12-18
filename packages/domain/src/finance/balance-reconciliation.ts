import { z } from "zod";

/**
 * Whether an account's posted transactions explain the bank's own balance. The balance the bank
 * reported at the close of the first settled day, plus every posted movement after it, must equal
 * the balance it reported at the close of the last settled day, within a cent. A difference is
 * money that moved without a transaction nohmi holds, so a number built on that balance is not
 * trustworthy.
 *
 * Days younger than `settleDays` are left out: a bank can report a balance before the posted
 * transaction that explains it arrives.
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

const dayMs = 86_400_000;
const shiftDay = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * dayMs).toISOString().slice(0, 10);

/** The first day whose snapshots a reconciliation on `today` reads. */
export function financeBalanceReconciliationStart(today: string) {
  return shiftDay(today, -financeBalanceReconciliationWindowDays);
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
  const settled = shiftDay(input.today, -financeBalanceReconciliationSettleDays);
  // The last snapshot of each day stands for that day's closing balance.
  const closes = new Map<string, FinanceBalanceSnapshotInput>();
  for (const snapshot of input.snapshots
    .filter((row) => row.observedOn >= start && row.observedOn <= settled)
    .toSorted(
      (a, b) =>
        a.observedOn.localeCompare(b.observedOn) || a.observedAt.localeCompare(b.observedAt),
    ))
    closes.set(snapshot.observedOn, snapshot);
  const days = [...closes.values()];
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
  let explained = 0;
  for (const movement of input.movements) {
    if (movement.pending || movement.date <= first.observedOn || movement.date > last.observedOn)
      continue;
    if (movement.effectCents === null) return unverifiable("direction_unknown");
    explained += movement.effectCents;
  }
  const gapCents = last.balanceCents - first.balanceCents - explained;
  return Math.abs(gapCents) > financeBalanceReconciliationToleranceCents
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
  const direction =
    item.providerDirection ??
    (item.direction === "income" || item.direction === "expense" ? item.direction : null);
  if (!direction) return null;
  const raises = accountKind === "debt" ? direction === "expense" : direction === "income";
  const size = Math.abs(item.amountCents);
  return raises ? size : -size;
}
