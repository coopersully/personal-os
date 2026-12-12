/** Only unique two-sided evidence is actionable. A familiar route or account name
 * does not disambiguate competing transactions. */
export type TransferLadderRung = "exact_pair" | "one_to_many";
export type TransferLeg = {
  id: string;
  accountId: string;
  amountCents: number;
  /** YYYY-MM-DD. */
  date: string;
  direction: "in" | "out";
  currencyCode: string | null;
};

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
  exactOnly?: boolean;
}): TransferLadderMatch[] {
  const legs = input.legs
    .filter((leg) => leg.currencyCode && leg.amountCents > 0)
    .toSorted(byDateThenId);
  const possible: TransferLadderMatch[] = [];
  const contested = new Set<string>();
  const seen = new Set<string>();
  function propose(match: TransferLadderMatch) {
    for (const id of [...match.inIds, ...match.outIds]) {
      if (seen.has(id)) contested.add(id);
      seen.add(id);
    }
    if (![...match.inIds, ...match.outIds].some((id) => contested.has(id))) possible.push(match);
  }
  let first = 0;
  for (const whole of legs) {
    while (first < legs.length && daysApart(whole.date, (legs[first] as TransferLeg).date) > 3)
      first++;

    const parts: TransferLeg[] = [];
    for (let i = first; i < legs.length; i++) {
      const other = legs[i] as TransferLeg;
      if (daysApart(whole.date, other.date) > 3) break;
      if (
        other.direction === whole.direction ||
        other.accountId === whole.accountId ||
        other.currencyCode !== whole.currencyCode
      )
        continue;
      if (whole.direction === "out" && other.amountCents === whole.amountCents) {
        propose({ rung: "exact_pair", outIds: [whole.id], inIds: [other.id] });
      }
      if (other.date === whole.date && other.amountCents < whole.amountCents) parts.push(other);
    }
    if (parts.length < 2) continue;
    // Refuse oversized searches and all affected legs instead of picking a convenient subset.
    if (parts.length > 10) {
      for (const leg of [whole, ...parts]) contested.add(leg.id);
      continue;
    }
    const groups: TransferLeg[][] = [];
    for (let size = 2; size <= parts.length && groups.length < 2; size++)
      groups.push(...subsetsSumming(parts, whole.amountCents, size));
    if (groups.length > 1) {
      for (const leg of [whole, ...parts]) contested.add(leg.id);
      continue;
    }
    if (!groups[0]) continue;
    const ids = groups[0].map((leg) => leg.id).toSorted();
    propose(
      whole.direction === "out"
        ? { rung: "one_to_many", outIds: [whole.id], inIds: ids }
        : { rung: "one_to_many", outIds: ids, inIds: [whole.id] },
    );
  }
  return possible.filter(
    (match) =>
      (!input.exactOnly || match.rung === "exact_pair") &&
      ![...match.outIds, ...match.inIds].some((id) => contested.has(id)),
  );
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
