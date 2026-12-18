import { z } from "zod";

/**
 * Scores a recorded Safe to spend forecast once its period has ended. The forecast said the
 * lowest spending balance before payday would be `predictedLowestCents`; the bank's daily closing
 * balances say what it was. A forecast of room (zero or more) is a hit when the balance never
 * went below zero; a forecast of a shortfall is a hit when it did. Without a closing balance for
 * every account on every day, in the forecast's currency, the outcome is unmeasured.
 */
export const financeForecastOutcomeSchema = z.enum(["hit", "miss", "unmeasured"]);
export type FinanceForecastOutcome = z.infer<typeof financeForecastOutcomeSchema>;

/** A closing balance is carried forward over at most this many days without a sync. */
export const financeForecastCarryForwardDays = 3;

const dayMs = 86_400_000;
const shiftDay = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * dayMs).toISOString().slice(0, 10);

export function scoreFinanceForecast(input: {
  predictedLowestCents: number;
  recordedOn: string;
  untilDate: string;
  currencyCode: string;
  /** Each spending account and the owner's share of it, in basis points. */
  accounts: readonly { accountId: string; shareBps: number }[];
  snapshots: readonly {
    accountId: string;
    observedOn: string;
    observedAt: string;
    balanceCents: number | null;
    currencyCode: string | null;
  }[];
}): { outcome: FinanceForecastOutcome; actualLowestCents: number | null } {
  const unmeasured = { outcome: "unmeasured", actualLowestCents: null } as const;
  if (!input.accounts.length || input.untilDate < input.recordedOn) return unmeasured;
  const ordered = input.snapshots
    .filter(
      (row) =>
        row.observedOn >= input.recordedOn &&
        row.observedOn <= input.untilDate &&
        input.accounts.some((account) => account.accountId === row.accountId),
    )
    .toSorted(
      (a, b) =>
        a.observedOn.localeCompare(b.observedOn) || a.observedAt.localeCompare(b.observedAt),
    );
  const latest = new Map<string, { day: string; cents: number }>();
  let cursor = 0;
  let lowest: number | null = null;
  for (let day = input.recordedOn; day <= input.untilDate; day = shiftDay(day, 1)) {
    for (; cursor < ordered.length && (ordered[cursor]?.observedOn ?? "") <= day; cursor += 1) {
      const row = ordered[cursor];
      if (!row) continue;
      if (row.balanceCents === null || row.currencyCode !== input.currencyCode) return unmeasured;
      latest.set(row.accountId, { day: row.observedOn, cents: row.balanceCents });
    }
    let total = 0;
    for (const account of input.accounts) {
      const close = latest.get(account.accountId);
      if (!close || close.day < shiftDay(day, -financeForecastCarryForwardDays)) return unmeasured;
      total += Math.round((close.cents * account.shareBps) / 10_000);
    }
    lowest = lowest === null ? total : Math.min(lowest, total);
  }
  if (lowest === null) return unmeasured;
  const hit = input.predictedLowestCents >= 0 ? lowest >= 0 : lowest < 0;
  return { outcome: hit ? "hit" : "miss", actualLowestCents: lowest };
}

export const financeForecastScorecardSchema = z.object({
  /** Forecasts whose period ended and that could be measured against the bank's balances. */
  scored: z.int().nonnegative(),
  hits: z.int().nonnegative(),
  /** Share of scored forecasts that were right, or null when none could be measured. */
  hitRate: z.number().min(0).max(1).nullable(),
  /** Forecasts whose period ended without a complete daily balance record. */
  unmeasured: z.int().nonnegative(),
  /** Forecasts still waiting for their period to end. */
  pending: z.int().nonnegative(),
});
export type FinanceForecastScorecard = z.infer<typeof financeForecastScorecardSchema>;

export function financeForecastScorecard(
  outcomes: readonly (FinanceForecastOutcome | null)[],
): FinanceForecastScorecard {
  const scored = outcomes.filter((outcome) => outcome === "hit" || outcome === "miss");
  const hits = scored.filter((outcome) => outcome === "hit").length;
  return {
    scored: scored.length,
    hits,
    hitRate: scored.length ? hits / scored.length : null,
    unmeasured: outcomes.filter((outcome) => outcome === "unmeasured").length,
    pending: outcomes.filter((outcome) => outcome === null).length,
  };
}
