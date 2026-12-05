// @vitest-environment jsdom
import { resetFinanceOpenSyncThrottle } from "@personal-os/api-client/finance-open-sync";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { isFinanceQueryKey, useFinanceOpenSync } from "./use-finance-open-sync";

const requestFinanceSync = vi.hoisted(() => vi.fn());
vi.mock("../../api.js", () => ({ api: { requestFinanceSync } }));
const toast = vi.hoisted(() => ({ error: vi.fn(), loading: vi.fn(), success: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

const pending = { alreadyDue: 0, fresh: 0, inFlight: 0, requested: 1, unavailable: 0 };

beforeEach(() => {
  vi.useFakeTimers();
  resetFinanceOpenSyncThrottle();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.resetAllMocks();
});

function fixture(owner: string | null = "owner") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (owner) client.setQueryData(["me"], { id: owner });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, wrapper };
}

it("requests a sync when Finances opens and refreshes only Finance reads once it may be done", async () => {
  requestFinanceSync.mockResolvedValue(pending);
  const { client, wrapper } = fixture();
  const invalidate = vi.spyOn(client, "invalidateQueries");
  renderHook(useFinanceOpenSync, { wrapper });
  expect(requestFinanceSync).toHaveBeenCalledTimes(1);
  await act(() => vi.advanceTimersByTimeAsync(90_000));
  expect(invalidate).toHaveBeenCalledTimes(1);
  const predicate = invalidate.mock.calls[0]?.[0]?.predicate;
  expect(predicate).toBeTypeOf("function");
  expect(isFinanceQueryKey(["finance-accounts"])).toBe(true);
  expect(isFinanceQueryKey(["me"])).toBe(false);
  expect(isFinanceQueryKey([{ finance: true }])).toBe(false);
});

it("asks again when the tab becomes visible after the throttle, and not before", async () => {
  requestFinanceSync.mockResolvedValue({ ...pending, requested: 0, fresh: 1 });
  const { wrapper } = fixture();
  const mounted = renderHook(useFinanceOpenSync, { wrapper });
  document.dispatchEvent(new Event("visibilitychange"));
  expect(requestFinanceSync).toHaveBeenCalledTimes(1);
  await act(() => vi.advanceTimersByTimeAsync(60_000));
  document.dispatchEvent(new Event("visibilitychange"));
  expect(requestFinanceSync).toHaveBeenCalledTimes(2);
  mounted.unmount();
  await act(() => vi.advanceTimersByTimeAsync(60_000));
  document.dispatchEvent(new Event("visibilitychange"));
  expect(requestFinanceSync).toHaveBeenCalledTimes(2);
});

it("waits for a signed-in owner and stays silent when the request fails", async () => {
  requestFinanceSync.mockRejectedValue(new Error("offline"));
  renderHook(useFinanceOpenSync, { wrapper: fixture(null).wrapper });
  expect(requestFinanceSync).not.toHaveBeenCalled();
  renderHook(useFinanceOpenSync, { wrapper: fixture().wrapper });
  await act(() => vi.advanceTimersByTimeAsync(90_000));
  expect(requestFinanceSync).toHaveBeenCalledTimes(1);
  expect(toast.error).not.toHaveBeenCalled();
  expect(document.body.textContent).toBe("");
});
