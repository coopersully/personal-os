import {
  createFinanceOpenSync,
  FINANCE_OPEN_SYNC_MIN_INTERVAL_MS,
  FINANCE_OPEN_SYNC_REFRESH_DELAY_MS,
  resetFinanceOpenSyncThrottle,
} from "./finance-open-sync.js";

const none = { alreadyDue: 0, fresh: 0, inFlight: 0, requested: 0, unavailable: 0 };

describe("Finance open sync", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetFinanceOpenSyncThrottle();
  });
  afterEach(() => vi.useRealTimers());

  it("requests once per owner per minute and refreshes once after a sync is pending", async () => {
    let clock = 1_000;
    const refresh = vi.fn();
    const request = vi.fn(async () => ({ ...none, requested: 1 }));
    const first = createFinanceOpenSync({ now: () => clock, owner: "a", refresh, request });
    first.trigger();
    first.trigger();
    // A remount for the same owner shares the throttle; another owner does not.
    createFinanceOpenSync({ now: () => clock, owner: "a", refresh, request }).trigger();
    createFinanceOpenSync({ now: () => clock, owner: "b", refresh: vi.fn(), request }).trigger();
    expect(request).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(FINANCE_OPEN_SYNC_REFRESH_DELAY_MS - 1);
    expect(refresh).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(refresh).toHaveBeenCalledTimes(1);
    clock += FINANCE_OPEN_SYNC_MIN_INTERVAL_MS;
    first.trigger();
    expect(request).toHaveBeenCalledTimes(3);
  });

  it.each([0, 10_000])("hands a pending refresh to a remount after %i ms", async (delay) => {
    const request = vi.fn(async () => ({ ...none, requested: 1 }));
    const original = vi.fn();
    const refresh = vi.fn();
    const first = createFinanceOpenSync({ owner: "a", request, refresh: original });
    first.trigger();
    if (delay) await vi.advanceTimersByTimeAsync(delay);
    first.dispose();
    const next = createFinanceOpenSync({ owner: "a", request, refresh });
    next.trigger();
    await vi.advanceTimersByTimeAsync(FINANCE_OPEN_SYNC_REFRESH_DELAY_MS - delay);
    expect(request).toHaveBeenCalledTimes(1);
    expect(original).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("does not refresh when nothing will sync or after the screen closes", async () => {
    const refresh = vi.fn();
    createFinanceOpenSync({
      owner: "a",
      refresh,
      request: async () => ({ ...none, fresh: 2, unavailable: 1 }),
    }).trigger();
    const closing = createFinanceOpenSync({
      owner: "b",
      refresh,
      request: async () => ({ ...none, alreadyDue: 1 }),
    });
    closing.trigger();
    await vi.advanceTimersByTimeAsync(0);
    closing.dispose();
    closing.trigger();
    await vi.advanceTimersByTimeAsync(FINANCE_OPEN_SYNC_REFRESH_DELAY_MS);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("stays silent on failure and lets the next open retry immediately", async () => {
    const request = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ ...none, inFlight: 1 });
    const refresh = vi.fn();
    const subject = createFinanceOpenSync({ owner: "a", refresh, request });
    subject.trigger();
    await vi.advanceTimersByTimeAsync(0);
    subject.trigger();
    expect(request).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(FINANCE_OPEN_SYNC_REFRESH_DELAY_MS);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("treats a request that throws synchronously as a silent failure", async () => {
    const refresh = vi.fn();
    const subject = createFinanceOpenSync({
      owner: "a",
      refresh,
      request: () => {
        throw new TypeError("not available");
      },
    });
    expect(() => subject.trigger()).not.toThrow();
    await vi.advanceTimersByTimeAsync(FINANCE_OPEN_SYNC_REFRESH_DELAY_MS);
    expect(refresh).not.toHaveBeenCalled();
  });
});
