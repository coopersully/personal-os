import { type FinanceSyncRequestResult, financeSyncPending } from "@personal-os/domain";

/** One request per owner per minute covers rapid tab switches and app/tab refocus. */
export const FINANCE_OPEN_SYNC_MIN_INTERVAL_MS = 60_000;
/**
 * The API scheduler runs once a minute and a sync usually takes seconds, so reading again after
 * this delay shows what the requested sync brought in. It is a single refresh, not a poll.
 */
export const FINANCE_OPEN_SYNC_REFRESH_DELAY_MS = 90_000;

const lastRequestByOwner = new Map<string, number>();

/**
 * Asks the API to sync the owner's stale Plaid Items when Finances opens or regains focus, then
 * refreshes Finance reads once after the scheduler has had time to run. Background behaviour:
 * a failed request is silent, and the six-hour poll and webhooks still keep data current.
 */
export function createFinanceOpenSync(options: {
  owner: string;
  refresh: () => void;
  request: () => Promise<FinanceSyncRequestResult>;
  now?: () => number;
}) {
  const now = options.now ?? Date.now;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  return {
    trigger() {
      if (disposed) return;
      const at = now();
      const last = lastRequestByOwner.get(options.owner);
      if (last !== undefined && at - last < FINANCE_OPEN_SYNC_MIN_INTERVAL_MS) return;
      lastRequestByOwner.set(options.owner, at);
      let pending: Promise<FinanceSyncRequestResult>;
      try {
        pending = options.request();
      } catch (error) {
        // A request that throws before returning a promise is handled like a rejected one.
        pending = Promise.reject(error);
      }
      pending.then(
        (result) => {
          if (disposed || !result || financeSyncPending(result) === 0) return;
          clearTimeout(timer);
          timer = setTimeout(() => {
            if (!disposed) options.refresh();
          }, FINANCE_OPEN_SYNC_REFRESH_DELAY_MS);
        },
        () => {
          // Allow the next open to try again instead of waiting out the interval.
          if (lastRequestByOwner.get(options.owner) === at)
            lastRequestByOwner.delete(options.owner);
        },
      );
    },
    dispose() {
      disposed = true;
      clearTimeout(timer);
    },
  };
}

/** Test seam: forget per-owner throttling between isolated cases. */
export function resetFinanceOpenSyncThrottle() {
  lastRequestByOwner.clear();
}
