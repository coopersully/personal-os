// @vitest-environment jsdom
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { RefreshClient, RefreshScope, usePageRefresh } from "./page-refresh";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock("react-native", () => ({ Platform: { OS: "ios" }, RefreshControl: () => null }));
vi.mock("sonner-native", () => ({ toast: { error: h.error } }));
vi.mock("../theme", () => ({ useTheme: () => ({ ink: "black" }) }));

let client: QueryClient;
function provider(scope: readonly string[]) {
  return ({ children }: PropsWithChildren) => (
    <RefreshClient.Provider value={client}>
      <RefreshScope.Provider value={scope}>{children}</RefreshScope.Provider>
    </RefreshClient.Provider>
  );
}
/** Registers an active query under `key` whose reads come from `read`. */
function observe(key: string[], read: () => Promise<unknown>) {
  const observer = new QueryObserver(client, { queryKey: key, queryFn: read, retry: false });
  return observer.subscribe(() => {});
}

beforeEach(() => {
  h.error.mockReset();
  client = new QueryClient();
});
afterEach(() => {
  cleanup();
  client.clear();
});

it("is unavailable without a query client or custom refresh", async () => {
  const { result } = renderHook(() => usePageRefresh());
  expect(result.current.enabled).toBe(false);
  await act(() => result.current.refresh());
  expect(result.current.refreshing).toBe(false);
  expect(h.error).not.toHaveBeenCalled();
});

it("rereads only the active queries in its scope and reports a failed reread once", async () => {
  const tasks = vi.fn(async () => ["task"]);
  const mail = vi.fn(async () => ["mail"]);
  const stop = [observe(["tasks", "list"], tasks), observe(["mail", "inbox"], mail)];
  await vi.waitFor(() => expect(client.getQueryData(["tasks", "list"])).toEqual(["task"]));
  const { result } = renderHook(() => usePageRefresh(), { wrapper: provider(["tasks"]) });
  expect(result.current.enabled).toBe(true);
  await act(() => result.current.refresh());
  expect(tasks).toHaveBeenCalledTimes(2);
  expect(mail).toHaveBeenCalledTimes(1);
  tasks.mockRejectedValueOnce(new Error("offline"));
  await act(() => result.current.refresh());
  expect(h.error).toHaveBeenCalledExactlyOnceWith("Couldn’t refresh. Pull down to try again.");
  for (const unsubscribe of stop) unsubscribe();
});

it("does nothing when no active query is in scope", async () => {
  const { result } = renderHook(() => usePageRefresh(["calendar"]), {
    wrapper: provider(["tasks"]),
  });
  await act(() => result.current.refresh());
  expect(result.current.refreshing).toBe(false);
  expect(h.error).not.toHaveBeenCalled();
});

it("stays quiet about a failure that lands after the page closed", async () => {
  let fail!: (error: Error) => void;
  const custom = vi.fn(
    () =>
      new Promise((_, reject) => {
        fail = reject;
      }),
  );
  const { result, unmount } = renderHook(() => usePageRefresh(undefined, custom));
  let pending!: Promise<void>;
  act(() => {
    pending = result.current.refresh();
  });
  // A second pull while the first runs is ignored.
  await act(() => result.current.refresh());
  expect(custom).toHaveBeenCalledOnce();
  unmount();
  fail(new Error("offline"));
  await pending;
  expect(h.error).not.toHaveBeenCalled();
});
