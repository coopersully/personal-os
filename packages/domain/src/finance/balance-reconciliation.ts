import { z } from "zod";

/**
 * Whether an account's transactions explain its balance. Each pair of balance snapshots on
 * different days must differ by exactly the posted movement between them, within a tolerance.
 * A gap names the first window where money moved that the ledger does not show.
 */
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
    /** Balance movement the ledger does not explain, in cents; positive is unexplained money in. */
    gapCents: z.int(),
  }),
  z.object({
    state: z.literal("unverifiable"),
    accountId: z.string(),
    reason: z.enum(["too_few_snapshots", "balance_unknown"]),
  }),
]);
export type FinanceAccountReconciliation = z.infer<typeof financeAccountReconciliationSchema>;

export type BalanceSnapshotInput = { observedOn: string; balanceCents: number | null };
/** A posted movement's effect on the account's reported balance, signed in that balance's sense. */
export type BalanceMovementInput = { date: string; effectCents: number; pending: boolean };

export const balanceReconciliationToleranceCents = 100;

export function reconcileAccountBalance(input: {
  accountId: string;
  snapshots: readonly BalanceSnapshotInput[];
  movements: readonly BalanceMovementInput[];
  toleranceCents?: number;
}): FinanceAccountReconciliation {
  const tolerance = input.toleranceCents ?? balanceReconciliationToleranceCents;
  // The last snapshot of each day stands for that day's closing balance.
  const byDay = new Map<string, number | null>();
  for (const snapshot of input.snapshots.toSorted((a, b) =>
    a.observedOn.localeCompare(b.observedOn),
  ))
    byDay.set(snapshot.observedOn, snapshot.balanceCents);
  const days = [...byDay.entries()];
  if (days.some(([, balance]) => balance === null))
    return { state: "unverifiable", accountId: input.accountId, reason: "balance_unknown" };
  if (days.length < 2)
    return { state: "unverifiable", accountId: input.accountId, reason: "too_few_snapshots" };
  const posted = input.movements.filter((movement) => !movement.pending);
  for (let index = 1; index < days.length; index += 1) {
    const [from, start] = days[index - 1] as [string, number];
    const [through, end] = days[index] as [string, number];
    const explained = posted
      .filter((movement) => movement.date > from && movement.date <= through)
      .reduce((total, movement) => total + movement.effectCents, 0);
    const gapCents = end - start - explained;
    if (Math.abs(gapCents) > tolerance)
      return { state: "broken", accountId: input.accountId, from, through, gapCents };
  }
  const [first] = days[0] as [string, number];
  const [last] = days[days.length - 1] as [string, number];
  return { state: "reconciled", accountId: input.accountId, from: first, through: last };
}

/**
 * How a stored transaction moves its account's reported balance. A card's balance is what is
 * owed, so spending raises it; a cash balance is what is held, so spending lowers it.
 */
export function balanceMovementEffect(
  accountKind: string,
  item: {
    amountCents: number;
    direction: string;
    providerDirection: "expense" | "income" | null;
  },
): number {
  const inflow =
    (item.providerDirection ?? (item.direction === "income" ? "income" : "expense")) === "income";
  const raises = accountKind === "debt" ? !inflow : inflow;
  const size = Math.abs(item.amountCents);
  return raises ? size : -size;
}
