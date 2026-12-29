import { addDays, financeOwnedBalanceCents } from "@personal-os/domain";

export type MonthAccount = {
  id: string;
  kind: "cash" | "debt" | "investment" | "other";
  provider: string;
  balance: number | null;
  ownershipType: "individual" | "joint" | "unknown";
  ownershipShareBps: number | null;
};
/** A posted movement on one account, in the owner's calendar. */
export type MonthMovement = {
  accountId: string;
  date: string;
  cents: number;
  direction: "in" | "out";
};
type Snapshot = { accountId: string; date: string; balanceCents: number };
type Known = { cents: number; workedOut: boolean };

/** How far a posting date can sit from the day the bank's balance moved. */
const postingDays = 3;

/**
 * What one account held at the end of a day. A balance the bank reported always wins. Before the
 * first one, a cash account or card is worked back through its own transactions, but only when
 * they explain every balance reported since, and no day between is missing. Investments move by
 * themselves, so they have no past to work out.
 */
export function accountBalanceAt(
  account: MonthAccount,
  snapshots: readonly Snapshot[],
  movements: readonly MonthMovement[],
  gaps: readonly { from: string; through: string }[],
) {
  const [first] = snapshots;
  const last = snapshots.at(-1);
  // A card's balance is what is owed, so a purchase raises it.
  const effect = (row: MonthMovement) =>
    (row.direction === "in") === (account.kind !== "debt") ? row.cents : -row.cents;
  const moved = (after: string, through: string) =>
    movements.reduce(
      (sum, row) => (row.date > after && row.date <= through ? sum + effect(row) : sum),
      0,
    );
  const explained = () => {
    if (!first || !last || first === last) return true;
    const change = last.balanceCents - first.balanceCents;
    for (let start = -postingDays; start <= postingDays; start++)
      for (let end = -postingDays; end <= postingDays; end++)
        if (moved(addDays(first.date, start), addDays(last.date, end)) === change) return true;
    return false;
  };
  const oldest = movements.map((row) => row.date).sort()[0] ?? "9999-12-31";
  let provable: boolean | undefined;
  return (date: string): Known | null => {
    // Kept by hand, or never read: it holds its value, so it never looks like money made or lost.
    if (!first)
      return account.balance === null ? null : { cents: account.balance, workedOut: false };
    const reported = snapshots.findLast((item) => item.date <= date);
    if (reported) return { cents: reported.balanceCents, workedOut: false };
    if (account.kind !== "cash" && account.kind !== "debt") return null;
    if (gaps.some((gap) => gap.through > date && gap.from <= first.date)) return null;
    provable ??= explained();
    if (!provable) return null;
    const cents = first.balanceCents - moved(date, first.date);
    // Older than the bank's own history: only an account that held nothing is known.
    return oldest <= date || cents === 0 ? { cents, workedOut: true } : null;
  };
}

/** Net worth at the end of each day, or null where any account's balance isn't known. */
export function netWorthAt(input: {
  accounts: readonly MonthAccount[];
  snapshots: readonly Snapshot[];
  movements: readonly MonthMovement[];
  gaps: readonly { id: string; from: string; through: string }[];
  dates: readonly string[];
}) {
  const group = <T>(rows: readonly T[], key: (row: T) => string) => {
    const map = new Map<string, T[]>();
    for (const row of rows) map.set(key(row), [...(map.get(key(row)) ?? []), row]);
    return map;
  };
  const snapshots = group(input.snapshots, (row) => row.accountId);
  const movements = group(input.movements, (row) => row.accountId);
  const gaps = group(input.gaps, (row) => row.id);
  const readers = input.accounts
    // An account with no balance at all, or no known share, is in no total anywhere.
    .filter(
      (account) =>
        (account.balance !== null || snapshots.has(account.id)) &&
        account.ownershipType !== "unknown" &&
        account.ownershipShareBps !== null,
    )
    .map((account) => ({
      account,
      at: accountBalanceAt(
        account,
        snapshots.get(account.id) ?? [],
        movements.get(account.id) ?? [],
        gaps.get(account.id) ?? [],
      ),
    }));
  return input.dates.map((date): Known | null => {
    if (!readers.length) return null;
    let cents = 0;
    let workedOut = false;
    for (const { account, at } of readers) {
      const known = at(date);
      const owned = known && financeOwnedBalanceCents(known.cents, account.ownershipShareBps);
      if (!known || owned === null) return null;
      cents += account.kind === "debt" ? -owned : owned;
      workedOut ||= known.workedOut;
    }
    return { cents, workedOut };
  });
}
