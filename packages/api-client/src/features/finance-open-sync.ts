import { type FinanceSyncRequestResult, financeSyncPending } from "@personal-os/domain";

/** One request per owner per minute covers rapid tab switches and app/tab refocus. */
export const FINANCE_OPEN_SYNC_MIN_INTERVAL_MS = 60_000;
/**
 * The API scheduler runs once a minute and a sync usually takes seconds, so reading again after
 * this delay shows what the requested sync brought in. It is a single refresh, not a poll.
 */
export const FINANCE_OPEN_SYNC_REFRESH_DELAY_MS = 90_000;

// The request and its deadline outlive a screen. Only mounted screens receive the refresh.
type OwnerSync = {
  lastRequest?: number;
  timer?: ReturnType<typeof setTimeout>;
  listeners: Set<() => void>;
};
const owners = new Map<string, OwnerSync>();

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
  const state: OwnerSync = owners.get(options.owner) ?? { listeners: new Set() };
  owners.set(options.owner, state);
  let disposed = false;

  async function request(at: number) {
    try {
      const result = await options.request();
      if (!result || financeSyncPending(result) === 0 || state.timer !== undefined) return;
      state.timer = setTimeout(() => {
        delete state.timer;
        for (const refresh of state.listeners) refresh();
      }, FINANCE_OPEN_SYNC_REFRESH_DELAY_MS);
    } catch {
      if (state.lastRequest === at) delete state.lastRequest;
    }
  }

  return {
    trigger() {
      if (disposed) return;
      state.listeners.add(options.refresh);
      const at = now();
      if (
        state.lastRequest !== undefined &&
        at - state.lastRequest < FINANCE_OPEN_SYNC_MIN_INTERVAL_MS
      )
        return;
      state.lastRequest = at;
      void request(at);
    },
    dispose() {
      disposed = true;
      state.listeners.delete(options.refresh);
    },
  };
}

/** Test seam: forget per-owner throttling between isolated cases. */
export function resetFinanceOpenSyncThrottle() {
  for (const state of owners.values()) clearTimeout(state.timer);
  owners.clear();
}
