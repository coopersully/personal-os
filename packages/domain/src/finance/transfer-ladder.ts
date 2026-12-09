/**
 * Matches money moving between a person's own accounts, one rung at a time. Each match records
 * the rung that proved it, so a person can see why nohmi treated a movement as a transfer.
 * Rungs, in order: an exact pair (ties between interchangeable legs settle by date), a route
 * already confirmed before, the other account named in the description, and one movement that
 * equals the sum of several on the same day. What no rung proves stays for the person.
 */
export type TransferLadderRung =
  | "counterparty_identity"
  | "exact_pair"
  | "known_route"
  | "one_to_many";

export type TransferLeg = {
  id: string;
  accountId: string;
  amountCents: number;
  /** YYYY-MM-DD. */
  date: string;
  direction: "in" | "out";
  currencyCode: string | null;
  description: string;
};

export type TransferLadderAccount = { id: string; name: string; mask: string | null };
export type TransferRoute = { fromAccountId: string; toAccountId: string };

export type TransferLadderMatch = {
  rung: TransferLadderRung;
  outIds: string[];
  inIds: string[];
};

const dayMs = 86_400_000;

function daysApart(a: string, b: string): number {
  return Math.abs(Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / dayMs;
}

function byDateThenId(a: TransferLeg, b: TransferLeg): number {
  return a.date.localeCompare(b.date) || a.id.localeCompare(b.id);
}

function names(account: TransferLadderAccount | undefined): string[] {
  if (!account) return [];
  const words = [account.name.trim().toLowerCase()].filter((word) => word.length >= 4);
  if (account.mask && /^\d{4}$/.test(account.mask)) words.push(account.mask);
  return words;
}

function mentions(leg: TransferLeg, account: TransferLadderAccount | undefined): boolean {
  const text = leg.description.toLowerCase();
  return names(account).some((word) => text.includes(word));
}

/** Every way to choose `size` legs whose amounts add to `target`, stopping after two. */
function subsetsSumming(legs: TransferLeg[], target: number, size: number): TransferLeg[][] {
  const found: TransferLeg[][] = [];
  const walk = (start: number, chosen: TransferLeg[], total: number) => {
    if (found.length > 1) return;
    if (chosen.length === size) {
      if (total === target) found.push([...chosen]);
      return;
    }
    for (let index = start; index < legs.length; index += 1) {
      const leg = legs[index] as TransferLeg;
      if (total + leg.amountCents > target) continue;
      chosen.push(leg);
      walk(index + 1, chosen, total + leg.amountCents);
      chosen.pop();
    }
  };
  walk(0, [], 0);
  return found;
}

export function matchTransferLadder(input: {
  legs: readonly TransferLeg[];
  accounts: readonly TransferLadderAccount[];
  knownRoutes?: readonly TransferRoute[];
  windowDays?: number;
}): TransferLadderMatch[] {
  const windowDays = input.windowDays ?? 3;
  const accountById = new Map(input.accounts.map((account) => [account.id, account]));
  const routes = new Set(
    (input.knownRoutes ?? []).map((route) => `${route.fromAccountId}>${route.toAccountId}`),
  );
  const legs = input.legs.filter((leg) => leg.currencyCode !== null && leg.amountCents > 0);
  const paired = new Set<string>();
  const matches: TransferLadderMatch[] = [];
  const counterparts = (leg: TransferLeg) =>
    legs
      .filter(
        (other) =>
          !paired.has(other.id) &&
          other.direction !== leg.direction &&
          other.accountId !== leg.accountId &&
          other.currencyCode === leg.currencyCode &&
          other.amountCents === leg.amountCents &&
          daysApart(other.date, leg.date) <= windowDays,
      )
      .toSorted(byDateThenId);
  const route = (out: TransferLeg, into: TransferLeg) =>
    routes.has(`${out.accountId}>${into.accountId}`);

  for (const out of legs.filter((leg) => leg.direction === "out").toSorted(byDateThenId)) {
    if (paired.has(out.id)) continue;
    const options = counterparts(out);
    if (options.length === 0) continue;
    let chosen: TransferLeg | undefined;
    let rung: TransferLadderRung = "exact_pair";
    const accounts = new Set(options.map((leg) => leg.accountId));
    // Rival outflows from other accounts for the same inflow make the pair ambiguous too.
    const rivals = new Set(
      options.flatMap((into) => counterparts(into).map((leg) => leg.accountId)),
    );
    if (accounts.size === 1 && rivals.size === 1) {
      chosen = options[0];
    } else {
      const known = options.filter((into) => route(out, into));
      const named = options.filter(
        (into) =>
          mentions(out, accountById.get(into.accountId)) ||
          mentions(into, accountById.get(out.accountId)),
      );
      if (new Set(known.map((leg) => leg.accountId)).size === 1) {
        chosen = known[0];
        rung = "known_route";
      } else if (new Set(named.map((leg) => leg.accountId)).size === 1) {
        chosen = named[0];
        rung = "counterparty_identity";
      }
    }
    if (!chosen) continue;
    if (rung === "exact_pair" && route(out, chosen)) rung = "known_route";
    paired.add(out.id);
    paired.add(chosen.id);
    matches.push({ rung, outIds: [out.id], inIds: [chosen.id] });
  }

  // One movement that fans out to, or gathers from, several on the same day.
  for (const whole of legs.toSorted(byDateThenId)) {
    if (paired.has(whole.id)) continue;
    const parts = legs.filter(
      (part) =>
        !paired.has(part.id) &&
        part.direction !== whole.direction &&
        part.accountId !== whole.accountId &&
        part.currencyCode === whole.currencyCode &&
        part.date === whole.date &&
        part.amountCents < whole.amountCents,
    );
    if (parts.length < 2 || parts.length > 10) continue;
    const found: TransferLeg[][] = [];
    for (let size = 2; size <= Math.min(4, parts.length) && found.length < 2; size += 1)
      found.push(...subsetsSumming(parts, whole.amountCents, size));
    if (found.length !== 1) continue;
    const group = found[0] as TransferLeg[];
    for (const leg of [whole, ...group]) paired.add(leg.id);
    const ids = group.map((leg) => leg.id).toSorted();
    matches.push(
      whole.direction === "out"
        ? { rung: "one_to_many", outIds: [whole.id], inIds: ids }
        : { rung: "one_to_many", outIds: ids, inIds: [whole.id] },
    );
  }
  return matches;
}

/** Turns ladder matches into a per-rung count of legs resolved, for a preview. */
export function summarizeTransferLadder(
  candidateIds: readonly string[],
  matches: readonly TransferLadderMatch[],
): { candidates: number; resolvable: Record<string, number>; remaining: number } {
  const candidates = new Set(candidateIds);
  const resolvable: Record<string, number> = {};
  let resolved = 0;
  for (const match of matches) {
    const legs = [...match.outIds, ...match.inIds].filter((id) => candidates.has(id)).length;
    resolvable[match.rung] = (resolvable[match.rung] ?? 0) + legs;
    resolved += legs;
  }
  return { candidates: candidates.size, resolvable, remaining: candidates.size - resolved };
}
