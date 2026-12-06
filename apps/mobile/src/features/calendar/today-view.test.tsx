// @vitest-environment jsdom
import type { Calendar, CalendarEvent, CalendarToday } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { PropsWithChildren, ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import CalendarRoute from "../../app/(workspaces)/calendar";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({
  timezone: "America/New_York" as string | undefined,
  params: {} as { id?: string },
  foreground: undefined as undefined | ((state: string) => void),
  refreshFailed: vi.fn(),
  push: vi.fn(),
  navigate: vi.fn(),
  openURL: vi.fn(),
  error: vi.fn(),
  success: vi.fn(),
  loading: vi.fn(),
  dismiss: vi.fn(),
  api: {
    listEvents: vi.fn(),
    listCalendars: vi.fn(),
    getEvent: vi.fn(),
    getWorkspaceSettings: vi.fn(),
    setCalendarSelected: vi.fn(),
    getCalendarToday: vi.fn(),
  },
}));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Linking: { openURL: h.openURL },
  AppState: {
    addEventListener: (_event: string, callback: (state: string) => void) => {
      h.foreground = callback;
      return { remove: () => {} };
    },
  },
}));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock("expo-router", () => ({
  router: { push: h.push, navigate: h.navigate },
  useLocalSearchParams: () => h.params,
  Stack: { Screen: () => null },
}));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { user: { id: "owner-a", planningTimezone: h.timezone } },
    session: { api: () => h.api, epoch: () => 1 },
  }),
}));
vi.mock("sonner-native", () => ({
  toast: { error: h.error, success: h.success, loading: h.loading, dismiss: h.dismiss },
}));
vi.mock("../../components/icons", () => ({
  Icon: ({ name, color }: { name: string; color?: string }) => (
    <span data-icon={name} data-color={color} />
  ),
}));
vi.mock("../../components/screen", () => ({
  Screen: ({ children, onRefresh }: PropsWithChildren<{ onRefresh?: () => Promise<unknown> }>) => (
    <main>
      {onRefresh && (
        <button type="button" onClick={() => void onRefresh().catch(h.refreshFailed)}>
          Pull to refresh
        </button>
      )}
      {children}
    </main>
  ),
}));

const zone = "America/New_York";
const calendarRecord = (id: string, name: string, extra: Partial<Calendar> = {}) =>
  ({
    id,
    name,
    provider: "google",
    color: "#005be6",
    isSelected: true,
    isWritable: true,
    isPrimary: false,
    lastSyncedAt: "2026-12-09T14:41:00.000Z",
    source: {
      accountLabel: "work@example.test",
      health: { state: "ready", message: null, nextSyncAt: null, recovery: null },
      remoteCalendarId: "primary",
      syncError: null,
      syncStatus: "idle",
    },
    ...extra,
  }) as Calendar;
const work = calendarRecord("work", "Work");
const sam = calendarRecord("sam", "Sam", { isWritable: false });

function occurrence(title: string, startsAt: string, endsAt: string, extra = {}) {
  return {
    event: {
      id: `id-${title}`,
      title,
      startsAt: "2026-11-04T18:00:00.000Z",
      endsAt: "2026-11-04T19:00:00.000Z",
      allDay: false,
      provider: "google",
      calendarId: "work",
      timezone: zone,
      status: "confirmed",
      recurrence: [],
      location: null,
      conferenceUrl: null,
      url: null,
      notes: null,
      ...extra,
    } as unknown as CalendarEvent,
    startsAt,
    endsAt,
    repeating: false,
  };
}

function answer(values: Partial<CalendarToday> = {}): CalendarToday {
  return {
    generatedAt: "2026-12-09T15:00:00.000Z",
    timeZone: zone,
    date: "2026-12-09",
    next: {
      occurrence: occurrence("Weekly 1:1", "2026-12-09T15:30:00.000Z", "2026-12-09T16:00:00.000Z"),
      startsInMinutes: 30,
    },
    happeningNow: [],
    later: [occurrence("Design review", "2026-12-09T18:00:00.000Z", "2026-12-09T19:00:00.000Z")],
    allDay: [],
    nothingLeft: false,
    ahead: {
      from: "2026-12-10",
      through: "2026-12-12",
      tasksIncluded: true,
      items: [
        {
          kind: "task_due",
          date: "2026-12-10",
          task: {
            id: "task-1",
            title: "Send the report",
            dueAt: "2026-12-10T22:00:00.000Z",
            estimateMinutes: 90,
          },
        },
      ],
    },
    freeTime: {
      window: { startsAt: "2026-12-09T15:00:00.000Z", endsAt: "2026-12-09T22:00:00.000Z" },
      blocks: [
        { startsAt: "2026-12-09T16:00:00.000Z", endsAt: "2026-12-09T18:00:00.000Z", minutes: 120 },
        { startsAt: "2026-12-09T19:00:00.000Z", endsAt: "2026-12-09T22:00:00.000Z", minutes: 180 },
      ],
      totalMinutes: 300,
      minimumBlockMinutes: 15,
      countedCalendarIds: ["work"],
      othersCalendars: [],
      unexpandedRepeatingEvents: 0,
    },
    ...values,
  } as CalendarToday;
}

let client: QueryClient;
function mount(node: ReactNode) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-09T15:00:00.000Z"));
  vi.clearAllMocks();
  h.timezone = zone;
  h.api.listEvents.mockReset().mockResolvedValue([]);
  h.api.listCalendars.mockReset().mockResolvedValue([work, sam]);
  h.api.getWorkspaceSettings
    .mockReset()
    .mockResolvedValue({ workspace: "calendar", preferences: { weekStartsOn: "sunday" } });
  h.api.getCalendarToday.mockReset().mockResolvedValue(answer());
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("opens on Next with Day one tap away, and reads events only for Day", async () => {
  mount(<CalendarRoute />);
  expect(await screen.findByText("Weekly 1:1")).toBeVisible();
  expect(h.api.listEvents).not.toHaveBeenCalled();
  press("Day");
  await screen.findByText("Nothing scheduled.");
  expect(h.api.listEvents).toHaveBeenCalledTimes(1);
});

it("answers what's next, then the rest of today with free blocks, then later this week", async () => {
  mount(<CalendarRoute />);
  expect(await screen.findByText("Weekly 1:1")).toBeVisible();
  expect(screen.getAllByRole("heading")[0]?.textContent).toBe("Today");
  expect(screen.queryByRole("button", { name: "Previous day" })).toBeNull();
  // The occurrence's own time, not the series' first date, with how long until it starts.
  expect(screen.getByRole("button", { name: /Weekly 1:1/ })).toHaveTextContent(
    "10:30 AM · In 30 min · Work",
  );
  const headings = screen.getAllByRole("heading").map((node) => node.textContent);
  expect(headings).toEqual(["Today", "Next", "Rest of today", "Later this week"]);
  expect(screen.getByText("5 hr free")).toBeVisible();
  const rows = screen.getAllByText(/^(Free · .*|Design review)$/).map((node) => node.textContent);
  expect(rows).toEqual(["Free · 2 hr", "Design review", "Free · 3 hr"]);
  expect(screen.getByText("11:00 AM – 1:00 PM")).toBeVisible();
  expect(screen.getByRole("button", { name: /Send the report/ })).toHaveTextContent(
    "Due Thu · 1 hr 30 min",
  );
  press(/Send the report/);
  expect(h.push).toHaveBeenCalledWith({
    pathname: "/task-editor",
    params: { id: "task-1", kind: "task" },
  });
});

it("says plainly when nothing is left today, and what free time cannot see", async () => {
  h.api.getCalendarToday.mockResolvedValue(
    answer({
      next: null,
      later: [],
      nothingLeft: true,
      ahead: { from: "2026-12-10", through: "2026-12-12", tasksIncluded: false, items: [] },
      freeTime: {
        ...answer().freeTime,
        blocks: [],
        totalMinutes: 0,
        othersCalendars: [{ id: "sam", name: "Sam" }],
        unexpandedRepeatingEvents: 2,
      },
    }),
  );
  mount(<CalendarRoute />);
  expect(await screen.findAllByText("Nothing left today.")).toHaveLength(2);
  expect(
    screen.getByText("Sam belongs to someone else and doesn’t reduce free time."),
  ).toBeVisible();
  expect(
    screen.getByText("2 repeating events couldn’t be read, so free time may be shorter."),
  ).toBeVisible();
  expect(screen.getByText("Nothing due later this week.")).toBeVisible();
  expect(screen.getByText("Deadlines from Tasks aren’t included.")).toBeVisible();
});

it("offers a retry when today's answer cannot be read", async () => {
  h.api.getCalendarToday.mockRejectedValueOnce(new Error("offline"));
  mount(<CalendarRoute />);
  expect(await screen.findByRole("button", { name: /Retry loading/ })).toBeVisible();
  h.api.getCalendarToday.mockResolvedValue(answer());
  press(/Retry loading/);
  expect(await screen.findByText("Weekly 1:1")).toBeVisible();
});
