// @vitest-environment jsdom
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PageRefreshIndicator, RefreshClient, usePageRefresh } from "./page-refresh";
import { isReadFeedbackHeld } from "./read-feedback-scope";
import { PageRefreshMark } from "./refresh-mark.ios";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({
  error: vi.fn(),
  reduced: false,
  start: vi.fn(),
  stop: vi.fn(),
  tint: vi.fn(),
}));
vi.mock("react-native", async () => {
  const { createElement } = await import("react");
  return {
    Animated: {
      Value: class {},
      timing: () => ({}),
      sequence: () => ({}),
      loop: () => ({ start: h.start, stop: h.stop }),
      Image: ({ testID }: { testID: string }) => createElement("i", { "data-testid": testID }),
    },
    Platform: { OS: "ios" },
    RefreshControl: ({ tintColor }: { tintColor: string }) => {
      h.tint(tintColor);
      return null;
    },
    View: ({ children, style }: PropsWithChildren<{ style: object }>) =>
      createElement("div", { "data-style": JSON.stringify(style) }, children),
  };
});
vi.mock("react-native-reanimated", () => ({ useReducedMotion: () => h.reduced }));
vi.mock("sonner-native", () => ({ toast: { error: h.error } }));
vi.mock("../theme", () => ({ useTheme: () => ({ ink: "black" }) }));

let client: QueryClient;
function wrapper({ children }: PropsWithChildren) {
  return <RefreshClient.Provider value={client}>{children}</RefreshClient.Provider>;
}
/** Registers an active query under `key` whose reads come from `read`. */
function observe(key: string[], read: () => Promise<unknown>) {
  const observer = new QueryObserver(client, { queryKey: key, queryFn: read, retry: false });
  return observer.subscribe(() => {});
}

beforeEach(() => {
  vi.clearAllMocks();
  h.reduced = false;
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
  const { result } = renderHook(() => usePageRefresh(["tasks"]), { wrapper });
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
  const { result } = renderHook(() => usePageRefresh(["calendar"]), { wrapper });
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

it("reports two failed reads once and leaves their own errors to the pull", async () => {
  const held: boolean[] = [];
  const fail = (key: string) => async () => {
    const query = client.getQueryCache().find({ queryKey: ["tasks", key] });
    held.push(!!query && isReadFeedbackHeld(query));
    if (held.length > 2) throw new Error("offline");
    return [];
  };
  const stop = [observe(["tasks", "a"], fail("a")), observe(["tasks", "b"], fail("b"))];
  await vi.waitFor(() => expect(client.getQueryData(["tasks", "b"])).toEqual([]));
  const { result } = renderHook(() => usePageRefresh(["tasks"]), { wrapper });
  await act(() => result.current.refresh());
  expect(held).toEqual([false, false, true, true]);
  expect(h.error).toHaveBeenCalledOnce();
  const query = client.getQueryCache().find({ queryKey: ["tasks", "a"] });
  expect(query && isReadFeedbackHeld(query)).toBe(false);
  for (const unsubscribe of stop) unsubscribe();
});

it("pulses the nohmi mark in place of the native spinner only while refreshing", () => {
  const refresh = { refreshing: true, refresh: async () => {}, enabled: true };
  render(<PageRefreshIndicator refresh={refresh} />);
  expect(h.tint).toHaveBeenCalledWith("transparent");
  const { rerender } = render(<PageRefreshMark refreshing={false} top={90} />);
  expect(screen.queryByTestId("refresh-mark")).toBeNull();
  rerender(<PageRefreshMark refreshing top={90} />);
  const style = screen.getByTestId("refresh-mark").parentElement?.getAttribute("data-style");
  // It floats over the gap, so the page never moves to make room for it.
  expect(JSON.parse(style ?? "{}")).toMatchObject({ position: "absolute", top: 90, height: 0 });
  expect(h.start).toHaveBeenCalledOnce();
  rerender(<PageRefreshMark refreshing={false} top={90} />);
  expect(h.stop).toHaveBeenCalledOnce();
});

it("keeps the mark still with Reduce Motion on", () => {
  h.reduced = true;
  render(<PageRefreshMark refreshing />);
  expect(screen.getByTestId("refresh-mark")).toBeTruthy();
  expect(h.start).not.toHaveBeenCalled();
});
