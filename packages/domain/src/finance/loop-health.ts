import { z } from "zod";
import { isoDateTimeSchema } from "../common.js";

/** Finance upkeep is stalled once this long passes without a run that settled. */
export const financeLoopStallHours = 48;

/**
 * Whether Finance upkeep is actually finishing, judged by outcomes rather than by the schedule
 * firing. A schedule that runs every day but always stops at the same blocker reads as stalled.
 */
export const financeLoopHealthSchema = z.object({
  lastSettledAt: isoDateTimeSchema.nullable(),
  lastInvokedAt: isoDateTimeSchema.nullable(),
  state: z.enum(["healthy", "stalled", "not_started"]),
});
export type FinanceLoopHealth = z.infer<typeof financeLoopHealthSchema>;

export function financeLoopHealth(input: {
  lastSettledAt: Date | null;
  /** The earliest run still waiting to settle, or null when none is. */
  firstUnsettledAt: Date | null;
  lastInvokedAt: Date | null;
  now: Date;
}): FinanceLoopHealth {
  const iso = (value: Date | null) => value?.toISOString() ?? null;
  // Measure from the last success, or from the first run that has not yet succeeded.
  const reference = input.lastSettledAt ?? input.firstUnsettledAt;
  const state =
    reference === null
      ? "not_started"
      : input.now.getTime() - reference.getTime() > financeLoopStallHours * 3_600_000
        ? "stalled"
        : "healthy";
  return {
    lastSettledAt: iso(input.lastSettledAt),
    lastInvokedAt: iso(input.lastInvokedAt),
    state,
  };
}
