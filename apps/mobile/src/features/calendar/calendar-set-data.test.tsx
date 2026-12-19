// @vitest-environment jsdom
import type { Calendar } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { useCalendarSetApply } from "./calendar-set-data";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({ apply: vi.fn(), list: vi.fn(), error: vi.fn(), success: vi.fn() }));
vi.mock("./data", () => ({
  useCalendarScope: () => ({
    owner: "owner-a",
    epoch: 1,
    api: { applyCalendarSelection: h.apply, listCalendars: h.list },
  }),
}));
vi.mock("../../components/action-toast", () => ({
  actionToast: (title: string) => ({
    loading: () => "toast",
    success: (detail: unknown) => h.success(title, detail),
    error: (detail: unknown) => h.error(title, detail),
  }),
  dismissToast: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
const records = [
  { id: "a", isSelected: true },
  { id: "b", isSelected: false },
] as Calendar[];
function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["settings", "owner-a", 1, "calendar-sources"], records);
  const wrapper = ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { ...renderHook(useCalendarSetApply, { wrapper }), client };
}
it("applies one atomic snapshot despite repeated clicks", async () => {
  const deferred = Promise.withResolvers<Calendar[]>();
  h.apply.mockReturnValue(deferred.promise);
  const read = mount();
  let first!: Promise<boolean>;
  let second!: Promise<boolean>;
  act(() => {
    first = read.result.current.apply(records, ["b"]);
    second = read.result.current.apply(records, ["b"]);
  });
  expect(h.apply).toHaveBeenCalledOnce();
  expect(await second).toBe(false);
  await act(async () => {
    deferred.resolve(records.map((row) => ({ ...row, isSelected: row.id === "b" })));
    await first;
  });
  expect(h.apply).toHaveBeenCalledWith({
    expected: [
      { id: "a", isSelected: true },
      { id: "b", isSelected: false },
    ],
    selectedIds: ["b"],
  });
  expect(h.success).toHaveBeenCalledWith("Calendars applied", { id: "toast" });
  read.client.clear();
});
it("reconciles an uncertain write by reading without retrying or claiming unchanged", async () => {
  h.apply.mockRejectedValue(new Error("response lost"));
  const latest = records.map((row) => ({ ...row, isSelected: row.id === "b" }));
  h.list.mockResolvedValue(latest);
  const read = mount();
  await act(async () => {
    await read.result.current.apply(records, ["b"]);
  });
  expect(read.client.getQueryData(["settings", "owner-a", 1, "calendar-sources"])).toEqual(latest);
  expect(h.apply).toHaveBeenCalledOnce();
  expect(h.error).toHaveBeenCalledWith("Couldn’t confirm calendar selection.", expect.anything());
  read.client.clear();
});
