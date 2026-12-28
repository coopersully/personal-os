// @vitest-environment jsdom
import { onlineManager, QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createMobileQueryClient } from "../tasks/data";
import { TimeCheck, useEditorTimeCheck } from "./event-conflicts";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({
  check: vi.fn(),
  realSources: false,
  loadSources: vi.fn(),
  sourceError: false,
  sourceRefresh: vi.fn(),
  owner: "owner-a",
  selected: true,
  rows: [] as Record<string, unknown>[],
  error: vi.fn(),
  success: vi.fn(),
  loading: vi.fn(() => "check-toast"),
}));
vi.mock("./data", () => ({
  useCalendarScope: () => ({ api: { checkCalendarTime: h.check }, owner: h.owner, epoch: 1 }),
  useCalendars: () => {
    const real = useQuery({
      queryKey: ["settings", h.owner, 1, "calendar-sources"],
      queryFn: h.loadSources,
      initialData: [{ id: "work", isSelected: true }],
      retry: false,
      enabled: h.realSources,
    });
    return h.realSources
      ? real
      : {
          data: [{ id: "work", isSelected: h.selected }],
          isError: h.sourceError,
          isFetching: false,
          refetch: h.sourceRefresh,
        };
  },
  useEventsDuring: () => ({
    data: h.rows,
    isError: false,
    isFetching: false,
    isPlaceholderData: false,
    refetch: vi.fn(async () => ({ isError: false })),
  }),
  useNow: () => new Date(),
}));
vi.mock("../auth/context", () => ({ useAuth: vi.fn() }));
vi.mock("../auth/origin", () => ({ mobileApiOrigin: () => "https://nohmi.invalid" }));
vi.mock("../notifications/events", () => ({ refreshDueAlerts: vi.fn() }));
vi.mock("./ui", () => ({}));
vi.mock("../../components/forms/form-rows", () => ({
  Action: ({
    label,
    onPress,
    disabled,
  }: {
    label: string;
    onPress: () => void;
    disabled?: boolean;
  }) => (
    <button type="button" disabled={disabled} onClick={onPress}>
      {label}
    </button>
  ),
}));
vi.mock("../../components/forms/section-content", () => ({
  SectionNote: ({ children }: PropsWithChildren) => <span>{children}</span>,
}));
vi.mock("../../components/record-row", () => ({}));
vi.mock("../../components/icons", () => ({}));
vi.mock("react-native", () => ({}));
vi.mock("../../theme", () => ({}));
vi.mock("../../components/action-toast", () => ({
  actionToast: (title: string) => ({
    error: (detail: unknown) => h.error(title, detail),
    success: (detail: unknown) => h.success(title, detail),
    problem: (detail: unknown) => h.error(title, detail),
    loading: h.loading,
  }),
  dismissToast: vi.fn(),
}));
beforeEach(() => {
  h.realSources = false;
  h.loadSources.mockReset();
  h.sourceError = false;
  h.sourceRefresh.mockReset().mockImplementation(async () => ({
    isError: false,
    data: [{ id: "work", isSelected: h.selected }],
  }));
});
afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
  h.check.mockReset();
  h.owner = "owner-a";
  h.selected = true;
  h.rows = [];
  h.error.mockClear();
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

it("removes cached shown-event detail immediately when its source is hidden or offline", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const props = {
    span: { startsAt: "2026-12-09T17:00:00Z", endsAt: "2026-12-09T18:00:00Z" },
    allDay: false,
    timeZone: "UTC",
  };
  h.rows = [
    {
      id: "event",
      calendarId: "work",
      title: "Private title",
      startsAt: props.span.startsAt,
      endsAt: props.span.endsAt,
      allDay: false,
      recurrence: [],
      status: "confirmed",
    },
  ];
  h.check.mockResolvedValue({ state: "busy" });
  const view = render(
    <QueryClientProvider client={client}>
      <TimeCheck {...props} />
    </QueryClientProvider>,
  );
  await waitFor(() =>
    expect(screen.getByText("This time overlaps another commitment.")).toBeVisible(),
  );
  expect(screen.queryByText(/Private title/)).toBeNull();
  h.selected = false;
  view.rerender(
    <QueryClientProvider client={client}>
      <TimeCheck {...props} />
    </QueryClientProvider>,
  );
  expect(screen.queryByText(/Private title/)).toBeNull();
  h.selected = true;
  view.rerender(
    <QueryClientProvider client={client}>
      <TimeCheck {...props} />
    </QueryClientProvider>,
  );
  act(() => onlineManager.setOnline(false));
  expect(screen.queryByText(/Private title/)).toBeNull();
  view.unmount();
  client.clear();
});

it("reports an explicit failed retry with Sonner rather than inline action-result copy", async () => {
  const client = createMobileQueryClient();
  h.check.mockRejectedValue(new Error("offline"));
  render(
    <QueryClientProvider client={client}>
      <TimeCheck
        span={{ startsAt: "2026-12-09T17:00:00Z", endsAt: "2026-12-09T18:00:00Z" }}
        allDay={false}
        timeZone="UTC"
      />
    </QueryClientProvider>,
  );
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Check this time again" })).toBeEnabled(),
  );
  fireEvent.click(screen.getByRole("button", { name: "Check this time again" }));
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Couldn’t check this time.", { id: "check-toast" }),
  );
  expect(screen.queryByText("Couldn’t check this time.")).toBeNull();
  cleanup();
  client.clear();
});

it("recovers failed sources before checking occupancy and rejects a changed selection", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const wrapper = ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const span = { startsAt: "2026-12-09T17:00:00Z", endsAt: "2026-12-09T18:00:00Z" };
  h.sourceError = true;
  h.check.mockResolvedValue({ state: "free" });
  const read = renderHook(() => useEditorTimeCheck(span, undefined, "UTC"), { wrapper });
  h.sourceRefresh.mockResolvedValueOnce({
    isError: true,
    data: [{ id: "work", isSelected: true }],
  });
  await expect(read.result.current.retry()).rejects.toThrow("Sources changed or unavailable");
  expect(h.check).not.toHaveBeenCalled();
  await expect(read.result.current.retry()).resolves.toEqual({ state: "free" });
  expect(h.sourceRefresh).toHaveBeenCalledTimes(2);
  const deferred = Promise.withResolvers<{
    isError: false;
    data: { id: string; isSelected: boolean }[];
  }>();
  h.sourceRefresh.mockReturnValueOnce(deferred.promise);
  const retry = read.result.current.retry();
  h.selected = false;
  read.rerender();
  deferred.resolve({ isError: false, data: [{ id: "work", isSelected: false }] });
  await expect(retry).rejects.toThrow("Sources changed or unavailable");
  read.unmount();
  client.clear();
});

it("owns one failure toast for a real source refetch and releases feedback ownership afterward", async () => {
  h.realSources = true;
  h.loadSources.mockRejectedValue(new Error("Source offline"));
  h.check.mockRejectedValue(new Error("Occupancy offline"));
  const client = createMobileQueryClient();
  render(
    <QueryClientProvider client={client}>
      <TimeCheck
        span={{ startsAt: "2026-12-09T17:00:00Z", endsAt: "2026-12-09T18:00:00Z" }}
        allDay={false}
        timeZone="UTC"
      />
    </QueryClientProvider>,
  );
  const button = screen.getByRole("button", { name: "Check this time again" });
  await waitFor(() => expect(button).toBeEnabled());
  expect(h.error).not.toHaveBeenCalled();
  fireEvent.click(button);
  fireEvent.click(button);
  await waitFor(() => expect(h.error).toHaveBeenCalledTimes(1));
  expect(h.error).toHaveBeenCalledWith("Couldn’t check this time.", { id: "check-toast" });
  expect(h.loadSources).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("Couldn’t check this time.")).toBeNull();
  await act(async () => {
    await client.refetchQueries({
      queryKey: ["settings", "owner-a", 1, "calendar-sources"],
      exact: true,
    });
  });
  expect(h.error).toHaveBeenCalledTimes(2);
  cleanup();
  client.clear();
});
