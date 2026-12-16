// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  useCalendarEvent,
  useCalendarLayoutPreferences,
  useCalendarTaskItems,
  useTasksInCalendar,
} from "./data";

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
  api: {
    getWorkspaceSettings: vi.fn(),
    updateWorkspaceSettings: vi.fn(),
    listTaskWorkspace: vi.fn(),
    getEvent: vi.fn(),
  },
}));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  AppState: { addEventListener: () => ({ remove: () => {} }) },
}));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { status: "signedIn", user: { id: "owner-a", planningTimezone: "America/New_York" } },
    session: { api: () => h.api, epoch: () => 1 },
  }),
}));
vi.mock("../notifications/events", () => ({ refreshDueAlerts: () => {} }));
vi.mock("../auth/origin", () => ({ mobileApiOrigin: "https://api.example.test" }));
vi.mock("sonner-native", () => ({
  toast: { error: h.error, success: vi.fn(), loading: vi.fn(), dismiss: vi.fn() },
}));

let client: QueryClient;
function wrapper({ children }: PropsWithChildren) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
const settings = (preferences: Record<string, unknown>, revision = 3) => ({
  revision,
  preferences,
});

beforeEach(() => {
  vi.clearAllMocks();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  cleanup();
  client.clear();
});

it("uses the account's saved grid choices once they are read", async () => {
  h.api.getWorkspaceSettings.mockResolvedValue(
    settings({ calendarView: "month", showWeekends: false, autoFollowToday: false }),
  );
  const { result } = renderHook(() => useCalendarLayoutPreferences(), { wrapper });
  expect(result.current.ready).toBe(false);
  await waitFor(() => expect(result.current.ready).toBe(true));
  expect(result.current).toEqual({
    ready: true,
    calendarView: "month",
    showWeekends: false,
    autoFollowToday: false,
  });
});

it("ignores a flip before the saved choice is known and restores it when hiding fails", async () => {
  let resolve!: (value: unknown) => void;
  h.api.getWorkspaceSettings.mockReturnValue(
    new Promise((done) => {
      resolve = done;
    }),
  );
  const { result } = renderHook(() => useTasksInCalendar(), { wrapper });
  await act(() => result.current.toggle());
  expect(h.api.updateWorkspaceSettings).not.toHaveBeenCalled();

  await act(async () => resolve(settings({ showTasksAndReminders: true })));
  await waitFor(() => expect(result.current.shown).toBe(true));
  h.api.updateWorkspaceSettings.mockRejectedValue(new Error("offline"));
  // A second tap while the first save runs is ignored.
  await act(async () => {
    const first = result.current.toggle();
    await result.current.toggle();
    await first;
  });
  expect(h.api.updateWorkspaceSettings).toHaveBeenCalledOnce();
  expect(h.api.updateWorkspaceSettings).toHaveBeenCalledWith("calendar", {
    expectedRevision: 3,
    preferences: { showTasksAndReminders: false },
  });
  expect(h.error).toHaveBeenCalledWith("Couldn’t hide tasks and reminders", expect.anything());
  expect(result.current.shown).toBe(true);
});

it("reads every page of a range's dated tasks and reminders", async () => {
  const item = (id: string) => ({ kind: "task", record: { id } });
  h.api.listTaskWorkspace
    .mockResolvedValueOnce({ items: [item("a")], nextCursor: "page-2" })
    .mockResolvedValueOnce({ items: [item("b")], nextCursor: null });
  const { result } = renderHook(
    () => useCalendarTaskItems({ year: 2026, month: 11, day: 17 }, 7, true),
    { wrapper },
  );
  await waitFor(() => expect(result.current.data).toHaveLength(2));
  expect(h.api.listTaskWorkspace).toHaveBeenCalledTimes(2);
  expect(h.api.listTaskWorkspace.mock.calls[0]?.[0]).not.toHaveProperty("cursor");
  expect(h.api.listTaskWorkspace.mock.calls[1]?.[0]).toMatchObject({ cursor: "page-2" });
});

it("stops after five pages of dated items", async () => {
  h.api.listTaskWorkspace.mockResolvedValue({ items: [{ kind: "task" }], nextCursor: "more" });
  const { result } = renderHook(
    () => useCalendarTaskItems({ year: 2026, month: 11, day: 17 }, 7, true),
    { wrapper },
  );
  await waitFor(() => expect(result.current.data).toHaveLength(5));
  expect(h.api.listTaskWorkspace).toHaveBeenCalledTimes(5);
});

it("follows the client's retry policy for an event read, but never retries a deleted event", async () => {
  const failing = new Error("offline");
  const read = async (retry: unknown, error: Error) => {
    client = new QueryClient({
      defaultOptions: { queries: { retry: retry as never, retryDelay: 0 } },
    });
    h.api.getEvent.mockReset().mockRejectedValue(error);
    const { result, unmount } = renderHook(() => useCalendarEvent("event-1"), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
    unmount();
    return h.api.getEvent.mock.calls.length;
  };
  expect(await read((failures: number) => failures < 1, failing)).toBe(2);
  expect(await read(2, failing)).toBe(3);
  expect(await read(false, failing)).toBe(1);
  expect(
    await read(3, new ApiClientError({ code: "not_found", message: "Gone", status: 404 })),
  ).toBe(1);
});
