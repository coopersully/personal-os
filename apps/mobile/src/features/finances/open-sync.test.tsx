// @vitest-environment jsdom
import { resetFinanceOpenSyncThrottle } from "@personal-os/api-client/finance-open-sync";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ShownPage } from "../../navigation/shown";
import { useFinanceOpenSync } from "./open-sync";

// The mobile package pins its own React; render with the single copy Testing Library uses.
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});

const h = vi.hoisted(() => ({
  listeners: [] as Array<(state: string) => void>,
  owner: "owner" as string | undefined,
  remove: vi.fn(),
  request: vi.fn(),
}));
vi.mock("react-native", () => ({
  AppState: {
    addEventListener: (_name: string, listener: (state: string) => void) => {
      h.listeners.push(listener);
      return { remove: h.remove };
    },
  },
}));
// A fresh client per render, as `session.api()` returns, must not restart the effect.
vi.mock("./data", () => ({
  useFinance: () => ({ api: { requestFinanceSync: h.request }, owner: h.owner }),
}));

const pending = { alreadyDue: 1, fresh: 0, inFlight: 0, requested: 0, unavailable: 0 };

beforeEach(() => {
  vi.useFakeTimers();
  resetFinanceOpenSyncThrottle();
  h.listeners = [];
  h.owner = "owner";
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.resetAllMocks();
});

function wrapper() {
  const client = new QueryClient();
  return {
    client,
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  };
}

it("requests on open, again on return to the foreground, and refreshes the owner's Finance reads", async () => {
  h.request.mockResolvedValue(pending);
  const { client, wrapper: Wrapper } = wrapper();
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const mounted = renderHook(useFinanceOpenSync, { wrapper: Wrapper });
  mounted.rerender();
  expect(h.request).toHaveBeenCalledTimes(1);
  await act(() => vi.advanceTimersByTimeAsync(90_000));
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ["finances", "owner"] });

  for (const listener of h.listeners) listener("background");
  for (const listener of h.listeners) listener("active");
  expect(h.request).toHaveBeenCalledTimes(2);
  mounted.unmount();
  expect(h.remove).toHaveBeenCalledTimes(1);
});

it("does nothing before sign-in and stays silent on failure", async () => {
  h.owner = undefined;
  renderHook(useFinanceOpenSync, { wrapper: wrapper().wrapper });
  expect(h.request).not.toHaveBeenCalled();
  h.owner = "owner";
  h.request.mockRejectedValue(new Error("offline"));
  renderHook(useFinanceOpenSync, { wrapper: wrapper().wrapper });
  await act(() => vi.advanceTimersByTimeAsync(90_000));
  expect(h.request).toHaveBeenCalledTimes(1);
});

it("keeps a refresh that is due after Finances is left, without reading or asking again", async () => {
  h.request.mockResolvedValue(pending);
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, "invalidateQueries");
  function Sync() {
    useFinanceOpenSync();
    return null;
  }
  const page = (shown: boolean) => (
    <QueryClientProvider client={client}>
      <ShownPage shown={shown}>
        <Sync />
      </ShownPage>
    </QueryClientProvider>
  );
  const { rerender } = render(page(false));
  expect(h.request).not.toHaveBeenCalled();
  rerender(page(true));
  expect(h.request).toHaveBeenCalledTimes(1);
  await act(() => vi.advanceTimersByTimeAsync(0));
  rerender(page(false));
  await act(() => vi.advanceTimersByTimeAsync(90_000));
  for (const listener of h.listeners) listener("active");
  expect(h.request).toHaveBeenCalledTimes(1);
  expect(invalidate).toHaveBeenCalledExactlyOnceWith({
    queryKey: ["finances", "owner"],
    refetchType: "none",
  });
});
