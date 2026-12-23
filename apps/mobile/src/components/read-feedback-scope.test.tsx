// @vitest-environment jsdom
import { QueryObserver } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { decisionSourceFailure } from "../features/decisions/source-feedback";
import { createMobileQueryClient } from "../features/tasks/data";
import { RefreshClient, usePageRefresh } from "./page-refresh";
import { isReadFailureOwned, ownReadFailure } from "./read-feedback-scope";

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
vi.mock("./refresh-mark", () => ({ PageRefreshMark: () => null }));
vi.mock("../theme", () => ({ useTheme: () => ({ ink: "black" }) }));
vi.mock("../features/auth/context", () => ({ useAuth: () => ({ state: undefined }) }));
vi.mock("../features/auth/origin", () => ({ mobileApiOrigin: "https://api.example.test" }));
vi.mock("sonner-native", () => ({ toast: h }));

afterEach(cleanup);

it("announces a failed pull once, even where the page reports its own failures", async () => {
  const client = createMobileQueryClient();
  const read = vi.fn(async (): Promise<string[]> => []);
  const observer = new QueryObserver(client, {
    queryKey: ["decisions", "owner", "tasks"],
    queryFn: read,
    meta: { scopedReadFeedback: true },
  });
  const stop = observer.subscribe(() => {});
  await vi.waitFor(() => expect(observer.getCurrentResult().isSuccess).toBe(true));
  const failure = () =>
    decisionSourceFailure([{ workspace: "tasks", ...observer.getCurrentResult() }]);
  const { result } = renderHook(() => usePageRefresh(["decisions"]), {
    wrapper: ({ children }: PropsWithChildren) => (
      <RefreshClient.Provider value={client}>{children}</RefreshClient.Provider>
    ),
  });
  read.mockRejectedValueOnce(new Error("offline"));
  await act(() => result.current.refresh());
  expect(h.error).toHaveBeenCalledExactlyOnceWith("Couldn’t refresh. Pull down to try again.");
  expect(failure()).toMatchObject({ announced: true, retryable: ["tasks"] });
  // Outside a pull the page still speaks for itself.
  read.mockRejectedValueOnce(new Error("offline"));
  await act(() => observer.refetch());
  expect(failure()).toMatchObject({ announced: false, retryable: ["tasks"] });
  stop();
  client.clear();
});

it("owns only real errors", () => {
  ownReadFailure("offline");
  expect(isReadFailureOwned("offline")).toBe(false);
});
