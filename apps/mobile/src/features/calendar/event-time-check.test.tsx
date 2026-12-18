// @vitest-environment jsdom
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { useEditorTimeCheck } from "./event-conflicts";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({ check: vi.fn(), owner: "owner-a", selected: true }));
vi.mock("./data", () => ({
  useCalendarScope: () => ({ api: { checkCalendarTime: h.check }, owner: h.owner, epoch: 1 }),
  useCalendars: () => ({
    data: [{ id: "work", isSelected: h.selected }],
    isError: false,
    isFetching: false,
  }),
  useEventsDuring: vi.fn(),
  useNow: () => new Date(),
}));
vi.mock("./ui", () => ({}));
vi.mock("../../components/forms/form-rows", () => ({}));
vi.mock("../../components/forms/section-content", () => ({}));
vi.mock("../../components/record-row", () => ({}));
vi.mock("../../components/icons", () => ({}));
vi.mock("react-native", () => ({}));
vi.mock("../../theme", () => ({}));
afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
  h.check.mockReset();
  h.owner = "owner-a";
  h.selected = true;
});
it("withholds old free results for a new zone, selection, owner, offline state and failed refresh", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const wrapper = ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const span = { startsAt: "2026-12-09T17:00:00Z", endsAt: "2026-12-09T18:00:00Z" };
  h.check.mockResolvedValue({ state: "free" });
  const read = renderHook(({ zone }) => useEditorTimeCheck(span, undefined, zone), {
    initialProps: { zone: "UTC" },
    wrapper,
  });
  await waitFor(() => expect(read.result.current.state).toBe("free"));
  const deferred = Promise.withResolvers<{ state: "busy" }>();
  h.check.mockReturnValue(deferred.promise);
  read.rerender({ zone: "Europe/London" });
  expect(read.result.current.state).toBe("unknown");
  await act(async () => deferred.resolve({ state: "busy" }));
  await waitFor(() => expect(read.result.current.state).toBe("busy"));
  h.check.mockRejectedValue(new Error("offline"));
  h.selected = false;
  read.rerender({ zone: "Europe/London" });
  await waitFor(() => expect(read.result.current.isError).toBe(true));
  expect(read.result.current.state).toBe("unknown");
  act(() => onlineManager.setOnline(false));
  expect(read.result.current.state).toBe("unknown");
  h.owner = "owner-b";
  read.rerender({ zone: "Europe/London" });
  expect(read.result.current.state).toBe("unknown");
  read.unmount();
  client.clear();
});
