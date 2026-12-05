import { z } from "zod";

const count = z.number().int().nonnegative();

/**
 * What asking for a Finance sync did, per Plaid Item. A request only makes Items due for the
 * scheduler; `requested`, `alreadyDue` and `inFlight` Items have a sync coming, the others do not.
 */
export const financeSyncRequestResultSchema = z.strictObject({
  alreadyDue: count,
  fresh: count,
  inFlight: count,
  requested: count,
  unavailable: count,
});
export type FinanceSyncRequestResult = z.infer<typeof financeSyncRequestResultSchema>;

/** Items that will sync soon because of, or regardless of, this request. */
export function financeSyncPending(result: FinanceSyncRequestResult): number {
  return result.requested + result.alreadyDue + result.inFlight;
}
