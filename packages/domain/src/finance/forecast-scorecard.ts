import { z } from "zod";

/**
 * Scores a stored verdict once its period has ended. The verdict said the lowest spending
 * balance before payday would be `predictedCents`; the bank's daily balances say what it was.
 * "okay" is a hit when the balance never went below zero. "heads up" is a hit when it did.
 * Without a balance for every account every day the outcome is unmeasured.
 */
export function scoreFinanceVerdict(input: {
  state: "okay" | "heads_up";
  recordedOn: string;
  untilDate: string;
  accountIds: readonly string[];
  snapshots: readonly { accountId: string; observedOn: string; balanceCents: number | null }[];
}): { outcome: "hit" | "miss" | "unmeasured"; actualLowestCents: number | null } {
  if (!input.accountIds.length) return { outcome: "unmeasured", actualLowestCents: null };
  const days: string[] = [];
  for (
    let day = Date.parse(`${input.recordedOn}T00:00:00Z`);
    day <= Date.parse(`${input.untilDate}T00:00:00Z`);
    day += 86_400_000
  )
    days.push(new Date(day).toISOString().slice(0, 10));
  const latest = new Map<string, number | null>();
  let lowest: number | null = null;
  const ordered = input.snapshots
    .filter((row) => row.observedOn >= input.recordedOn && input.accountIds.includes(row.accountId))
    .toSorted((a, b) => a.observedOn.localeCompare(b.observedOn));
  let cursor = 0;
  for (const day of days) {
    latest.clear();
    while (cursor < ordered.length && (ordered[cursor]?.observedOn ?? "") <= day) {
      const row = ordered[cursor];
      if (row) latest.set(row.accountId, row.balanceCents);
      cursor += 1;
    }
    if (input.accountIds.some((id) => latest.get(id) === undefined || latest.get(id) === null))
      return { outcome: "unmeasured", actualLowestCents: null };
    const total = input.accountIds.reduce((sum, id) => sum + (latest.get(id) ?? 0), 0);
    lowest = lowest === null ? total : Math.min(lowest, total);
  }
  if (lowest === null) return { outcome: "unmeasured", actualLowestCents: null };
  const hit = input.state === "okay" ? lowest >= 0 : lowest < 0;
  return { outcome: hit ? "hit" : "miss", actualLowestCents: lowest };
}

export const financeForecastScorecardSchema = z.object({
  scored: z.number().int().nonnegative(),
  /** Share of scored verdicts that were right, or null when none could be measured. */
  verdictHitRate: z.number().min(0).max(1).nullable(),
  unmeasured: z.number().int().nonnegative(),
});
export type FinanceForecastScorecard = z.infer<typeof financeForecastScorecardSchema>;

export function financeForecastScorecard(
  outcomes: readonly ("hit" | "miss" | "unmeasured")[],
): FinanceForecastScorecard {
  const measured = outcomes.filter((outcome) => outcome !== "unmeasured");
  return {
    scored: measured.length,
    verdictHitRate: measured.length
      ? measured.filter((outcome) => outcome === "hit").length / measured.length
      : null,
    unmeasured: outcomes.length - measured.length,
  };
}
