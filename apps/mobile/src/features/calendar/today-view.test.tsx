// @vitest-environment jsdom
import type { Calendar, CalendarEvent, CalendarToday } from "@personal-os/domain";
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren, ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BrowserCalendar } from "../../../test/browser-calendar";
import { attendanceLinks } from "./attendance";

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
  replaceTab: vi.fn(),
  closeTab: vi.fn(),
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
    applyCalendarSelection: vi.fn(),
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
vi.mock("react-native-svg", () => ({ default: "svg" }));
vi.mock("../../components/page-bar-backdrop", () => ({ PageBarBackdrop: () => null }));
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
      joinUrl: null,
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
      coverage: { complete: true, reasons: [] },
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
    checks: {
      meals: [
        meal("breakfast", "2026-12-09T12:00:00.000Z", "2026-12-09T15:00:00.000Z", true),
        meal("lunch", "2026-12-09T16:30:00.000Z", "2026-12-09T19:00:00.000Z", true),
        meal("dinner", "2026-12-09T22:30:00.000Z", "2026-12-10T01:30:00.000Z", true),
      ],
      overload: null,
      mustDos: { included: true, tasks: [], estimatedMinutes: 0, unestimated: 0, freeMinutes: 300 },
    },
    ...values,
  } as CalendarToday;
}

function meal(
  name: "breakfast" | "lunch" | "dinner",
  startsAt: string,
  endsAt: string,
  hasRoom: boolean,
) {
  return { meal: name, window: { startsAt, endsAt }, hasRoom };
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
  onlineManager.setOnline(true);
  h.timezone = zone;
  h.openURL.mockReset().mockResolvedValue(undefined);
  h.replaceTab.mockReset();
  h.closeTab.mockReset();
  vi.spyOn(window, "open").mockReturnValue({
    opener: null,
    location: { replace: h.replaceTab },
    close: h.closeTab,
  } as unknown as Window);
  h.loading.mockReturnValue("handoff-toast");
  h.api.listEvents.mockReset().mockResolvedValue([]);
  h.api.listCalendars.mockReset().mockResolvedValue([work, sam]);
  h.api.getWorkspaceSettings
    .mockReset()
    .mockResolvedValue({ workspace: "calendar", preferences: { weekStartsOn: "sunday" } });
  h.api.getCalendarToday.mockReset().mockResolvedValue(answer());
  h.api.getEvent
    .mockReset()
    .mockImplementation(async () => (await h.api.getCalendarToday()).next?.occurrence.event);
});
afterEach(() => {
  cleanup();
  client?.clear();
  onlineManager.setOnline(true);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("opens on Next with Day one tap away, and reads events only for Day", async () => {
  mount(<BrowserCalendar />);
  expect(await screen.findByText("Weekly 1:1")).toBeVisible();
  expect(h.api.listEvents).not.toHaveBeenCalled();
  press("Day");
  await screen.findByRole("button", { name: "New event Wednesday, December 9 at 9 AM" });
  expect(h.api.listEvents).toHaveBeenCalledTimes(1);
});

it("answers what's next, then the rest of today with free blocks, then later this week", async () => {
  mount(<BrowserCalendar />);
  expect(await screen.findByText("Weekly 1:1")).toBeVisible();
  expect(screen.getAllByRole("heading")[0]?.textContent).toBe("Wednesday, December 9");
  expect(screen.getByRole("button", { name: "Go to today" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  expect(screen.queryByRole("button", { name: "Previous day" })).toBeNull();
  // The occurrence's own time, not the series' first date, with how long until it starts.
  expect(screen.getByRole("button", { name: /Weekly 1:1/ })).toHaveTextContent(
    "10:30 AM · In 30 min · Work",
  );
  const headings = screen.getAllByRole("heading").map((node) => node.textContent);
  expect(headings).toEqual([
    "Wednesday, December 9",
    "Your next commitment",
    "Rest of today",
    "Later this week",
  ]);
  expect(screen.getByText("5 hr free")).toBeVisible();
  const rows = screen.getAllByText(/^(\d hr free|Design review)$/).map((node) => node.textContent);
  expect(rows).toEqual(["5 hr free", "2 hr free", "Design review", "3 hr free"]);
  expect(screen.getByText("11:00 AM")).toBeVisible();
  expect(screen.getByRole("button", { name: /Send the report/ })).toHaveTextContent(
    "Due Thu · 1 hr 30 min",
  );
  press(/Send the report/);
  expect(h.push).toHaveBeenCalledWith({
    pathname: "/task-editor",
    params: { id: "task-1", kind: "task" },
  });
});

it("calls out a personal next event without calling an earlier shared event later", async () => {
  const shared = occurrence(
    "Sam's check-in",
    "2026-12-09T15:20:00.000Z",
    "2026-12-09T15:25:00.000Z",
    { calendarId: "sam" },
  );
  h.api.getCalendarToday.mockResolvedValue(answer({ later: [{ ...shared, countsAsNext: false }] }));
  mount(<BrowserCalendar />);
  expect(await screen.findByText("Your next commitment")).toBeVisible();
  expect(screen.getByText("Weekly 1:1")).toBeVisible();
  expect(screen.getByText("Also on today’s calendar")).toBeVisible();
  expect(screen.getByText("Sam's check-in")).toBeVisible();
});

it("keeps a later read-only event visible when no commitment is next", async () => {
  const later = occurrence(
    "Sam's check-in",
    "2026-12-09T17:00:00.000Z",
    "2026-12-09T17:30:00.000Z",
    { calendarId: "sam" },
  );
  h.api.getCalendarToday.mockResolvedValue(
    answer({ next: null, later: [{ ...later, countsAsNext: false }] }),
  );
  mount(<BrowserCalendar />);
  expect(await screen.findByText("No more personal commitments today.")).toBeVisible();
  expect(screen.getByText("Sam's check-in")).toBeVisible();
  expect(screen.queryByText("No upcoming events on shown calendars.")).toBeNull();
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
  mount(<BrowserCalendar />);
  expect(await screen.findByText("Nothing more today on shown calendars.")).toBeVisible();
  expect(screen.queryByText("No more events on shown calendars.")).toBeNull();
  expect(
    screen.getByText("Sam belongs to someone else and doesn’t reduce free time."),
  ).toBeVisible();
  expect(screen.queryByText(/repeating events couldn’t be read/)).toBeNull();
  expect(screen.queryByRole("heading", { name: "Later this week" })).toBeNull();
  expect(screen.getByText("Deadlines from Tasks aren’t included.")).toBeVisible();
});

it("offers a retry when today's answer cannot be read", async () => {
  h.api.getCalendarToday.mockRejectedValueOnce(new Error("offline"));
  mount(<BrowserCalendar />);
  expect(await screen.findByRole("button", { name: /Retry loading/ })).toBeVisible();
  h.api.getCalendarToday.mockResolvedValue(answer());
  press(/Retry loading/);
  expect(await screen.findByText("Weekly 1:1")).toBeVisible();
});

it("points out a day with no room for a meal or no break, and sets must-dos against free time", async () => {
  const checks = answer().checks;
  h.api.getCalendarToday.mockResolvedValue(
    answer({
      checks: {
        meals: [
          // Breakfast has already passed, so it is not pointed out.
          meal("breakfast", "2026-12-09T12:00:00.000Z", "2026-12-09T15:00:00.000Z", false),
          meal("lunch", "2026-12-09T16:30:00.000Z", "2026-12-09T19:00:00.000Z", false),
          checks.meals[2] as CalendarToday["checks"]["meals"][number],
        ],
        overload: {
          startsAt: "2026-12-09T18:00:00.000Z",
          endsAt: "2026-12-09T21:30:00.000Z",
          minutes: 210,
        },
        mustDos: {
          included: true,
          tasks: [
            {
              id: "task-2",
              title: "Call the bank",
              dueAt: "2026-12-09T20:00:00.000Z",
              estimateMinutes: 45,
            },
            {
              id: "task-3",
              title: "File the report",
              dueAt: "2026-12-09T22:00:00.000Z",
              estimateMinutes: null,
            },
          ],
          estimatedMinutes: 45,
          unestimated: 1,
          freeMinutes: 300,
        },
      },
    }),
  );
  mount(<BrowserCalendar />);
  expect(await screen.findByText("No room for lunch, 11:30 AM – 2:00 PM.")).toBeVisible();
  expect(screen.queryByText(/No room for breakfast/)).toBeNull();
  expect(screen.queryByText(/No room for dinner/)).toBeNull();
  expect(screen.getByText("3 hr 30 min with no break, 1:00 PM – 4:30 PM.")).toBeVisible();
  expect(screen.getByRole("heading", { name: "Must-dos today" })).toBeVisible();
  expect(screen.getByText("45 min of must-dos · 5 hr free")).toBeVisible();
  expect(screen.getByText("One must-do has no estimate, so it may take longer.")).toBeVisible();
  press(/Call the bank/);
  expect(h.push).toHaveBeenCalledWith({
    pathname: "/task-editor",
    params: { id: "task-2", kind: "task" },
  });
  // Nothing is offered to apply: the checks only point things out.
  expect(screen.queryByRole("button", { name: /Accept|Apply|Hold|Add to calendar/ })).toBeNull();
});

it("shows no checks or must-dos section when the day has room and nothing is due", async () => {
  mount(<BrowserCalendar />);
  await screen.findByText("Weekly 1:1");
  expect(screen.queryByText(/No room for/)).toBeNull();
  expect(screen.queryByText(/with no break/)).toBeNull();
  expect(screen.queryByRole("heading", { name: "Must-dos today" })).toBeNull();
});

function occupiedDay(coverage: CalendarToday["freeTime"]["coverage"]) {
  const today = answer();
  return answer({
    next: null,
    later: [],
    nothingLeft: true,
    freeTime: { ...today.freeTime, coverage, blocks: [], totalMinutes: 0 },
    checks: {
      ...today.checks,
      meals: [meal("lunch", "2026-12-09T16:30:00.000Z", "2026-12-09T19:00:00.000Z", false)],
      mustDos: {
        included: true,
        tasks: [
          {
            id: "must-do",
            title: "Prepare report",
            dueAt: "2026-12-09T20:00:00.000Z",
            estimateMinutes: 45,
          },
        ],
        estimatedMinutes: 45,
        unestimated: 0,
        freeMinutes: 0,
      },
    },
  });
}

it.each([
  [
    "stale",
    { complete: false, reasons: ["stale"] },
    "Calendar availability is out of date. Free time is unconfirmed.",
  ],
  [
    "disconnected",
    { complete: false, reasons: ["disconnected"] },
    "Calendar availability is incomplete. Free time is unconfirmed.",
  ],
  ["legacy", undefined, "Free time hasn’t been checked."],
] as const)(
  "keeps %s availability honest without implying a full or clear day",
  async (_name, coverage, caveat) => {
    const today = occupiedDay(
      coverage ? { complete: coverage.complete, reasons: [...coverage.reasons] } : undefined,
    );
    h.api.getCalendarToday.mockResolvedValue(today);
    mount(<BrowserCalendar />);
    expect(await screen.findByText(caveat)).toBeVisible();
    expect(screen.getByText("45 min of must-dos")).toBeVisible();
    expect(screen.queryByText(/No free time left|Nothing left today|No room for lunch/)).toBeNull();
    expect(screen.queryByText(/(hr|min) free$/)).toBeNull();
    expect(screen.getByRole("button", { name: /Prepare report/ })).toBeVisible();
  },
);

it("distinguishes a fully occupied hidden schedule from no visible events", async () => {
  h.api.getCalendarToday.mockResolvedValue(occupiedDay({ complete: true, reasons: [] }));
  mount(<BrowserCalendar />);
  expect(await screen.findByText("Nothing more today on shown calendars.")).toBeVisible();
  expect(screen.queryByText("No more events on shown calendars.")).toBeNull();
  expect(screen.getByText("45 min of must-dos · No free time left")).toBeVisible();
  expect(screen.getByText("No room for lunch, 11:30 AM – 2:00 PM.")).toBeVisible();
  expect(screen.queryByText("Nothing left today.")).toBeNull();
});

it("shows confirmed free windows when only hidden calendars occupy part of the day", async () => {
  const today = answer();
  h.api.getCalendarToday.mockResolvedValue(
    answer({
      next: null,
      later: [],
      nothingLeft: true,
      freeTime: {
        ...today.freeTime,
        countedCalendarIds: [],
        totalMinutes: 120,
        blocks: today.freeTime.blocks.slice(0, 1),
      },
    }),
  );
  mount(<BrowserCalendar />);
  expect(await screen.findByText("Nothing more today on shown calendars.")).toBeVisible();
  // One stretch is said once, in the timeline.
  expect(screen.getByText("2 hr free")).toBeVisible();
  expect(screen.queryByText("Nothing left today.")).toBeNull();
});

it("trusts complete day coverage despite an unresolved display-only recurrence", async () => {
  const today = answer();
  h.api.getCalendarToday.mockResolvedValue(
    answer({ freeTime: { ...today.freeTime, unexpandedRepeatingEvents: 2 } }),
  );
  mount(<BrowserCalendar />);
  expect(await screen.findByText("5 hr free")).toBeVisible();
  expect(screen.getByText("2 hr free")).toBeVisible();
  expect(screen.queryByText(/unconfirmed|repeating events couldn’t be read/)).toBeNull();
});

it("uses one empty answer when no visible events, free windows or checks remain", async () => {
  const today = answer();
  h.api.getCalendarToday.mockResolvedValue(
    answer({
      next: null,
      later: [],
      nothingLeft: true,
      freeTime: { ...today.freeTime, blocks: [], totalMinutes: 0 },
    }),
  );
  mount(<BrowserCalendar />);
  expect(await screen.findByText("Nothing more today on shown calendars.")).toBeVisible();
  expect(screen.queryByRole("heading", { name: "Rest of today" })).toBeNull();
  expect(screen.queryByText("Nothing left today.")).toBeNull();
});

it("keeps visible events but withholds legacy free windows that lack coverage", async () => {
  const today = answer();
  h.api.getCalendarToday.mockResolvedValue(
    answer({ freeTime: { ...today.freeTime, coverage: undefined } }),
  );
  mount(<BrowserCalendar />);
  expect(await screen.findByText("Weekly 1:1")).toBeVisible();
  expect(screen.getByText("Design review")).toBeVisible();
  expect(screen.getByText("Free time hasn’t been checked.")).toBeVisible();
  expect(screen.queryByText("5 hr free")).toBeNull();
  expect(screen.queryByText(/^\d+ hr free$/)).toBeNull();
});

it.each(["failed", "paused"])("withholds cached capacity after a %s refresh", async (state) => {
  const { checks } = occupiedDay({ complete: true, reasons: [] });
  h.api.getCalendarToday.mockResolvedValue(
    answer({ checks: { ...checks, mustDos: { ...checks.mustDos, freeMinutes: 300 } } }),
  );
  mount(<BrowserCalendar />);
  expect(await screen.findByText("2 hr free")).toBeVisible();
  expect(screen.getByText("45 min of must-dos · 5 hr free")).toBeVisible();
  expect(screen.getByText(/No room for lunch/)).toBeVisible();

  if (state === "failed") h.api.getCalendarToday.mockRejectedValueOnce(new Error("offline"));
  else onlineManager.setOnline(false);
  try {
    press("Pull to refresh");
    expect(await screen.findByText(/Free time is unconfirmed/)).toBeVisible();
    expect(screen.getByText("Weekly 1:1")).toBeVisible();
    expect(screen.getByText("Design review")).toBeVisible();
    expect(screen.getByText("45 min of must-dos")).toBeVisible();
    expect(screen.queryByText(/\d hr free|No room for lunch/)).toBeNull();
  } finally {
    onlineManager.setOnline(true);
  }
  if (state === "failed") press("Pull to refresh");
  expect(await screen.findByText("2 hr free")).toBeVisible();
});

it.each(["failed", "paused"])(
  "retires hidden details and capacity when Today for the remaining calendar is %s",
  async (state) => {
    const location = "12 Pine Street";
    h.api.getCalendarToday.mockResolvedValue(
      answer({
        next: {
          occurrence: occurrence(
            "Private appointment",
            "2026-12-09T15:30:00.000Z",
            "2026-12-09T16:00:00.000Z",
            { location, conferenceUrl: "https://meet.example.test/private" },
          ),
          startsInMinutes: 30,
          joinUrl: null,
        },
      }),
    );
    mount(<BrowserCalendar />);
    expect(await screen.findByRole("button", { name: /Directions/ })).toBeVisible();
    expect(screen.getByRole("button", { name: /Join video call/ })).toBeVisible();
    expect(screen.getByRole("button", { name: /Private appointment/ })).toHaveTextContent(location);
    expect(screen.getByText("5 hr free")).toBeVisible();

    // Simulate a confirmed Settings change while Next remains mounted.
    const selection = [{ ...work, isSelected: false }, sam];
    h.api.listCalendars.mockResolvedValue(selection);
    if (state === "failed") h.api.getCalendarToday.mockRejectedValueOnce(new Error("offline"));
    else act(() => onlineManager.setOnline(false));
    act(() => {
      client.setQueryData(["settings", "owner-a", 1, "calendar-sources"], selection);
    });
    if (state === "failed") {
      expect(await screen.findByRole("button", { name: /Retry loading/ })).toBeVisible();
    } else {
      await waitFor(() =>
        expect(
          client.getQueryCache().find({
            queryKey: ["calendar", "owner-a", 1, "today"],
            type: "active",
            exact: false,
          })?.state.fetchStatus,
        ).toBe("paused"),
      );
    }
    expect(screen.queryByText(/Private appointment|12 Pine Street|Design review/)).toBeNull();
    expect(screen.queryByRole("button", { name: /Join video call|Directions/ })).toBeNull();
    expect(screen.queryByText(/Free ·|5 hr free|No free time left/)).toBeNull();
    expect(window.open).not.toHaveBeenCalled();
    expect(h.openURL).not.toHaveBeenCalled();

    h.api.getCalendarToday.mockResolvedValue(answer({ next: null, later: [] }));
    if (state === "failed") press(/Retry loading/);
    else act(() => onlineManager.setOnline(true));
    expect(await screen.findByText("Nothing more today on shown calendars.")).toBeVisible();
    expect(screen.queryByText(/Private appointment|12 Pine Street|Design review/)).toBeNull();
  },
);

it("recovers Next from an unconfirmed Apply without exposing the old answer or writing twice", async () => {
  h.api.applyCalendarSelection.mockRejectedValueOnce(new Error("response lost"));
  mount(<BrowserCalendar />);
  expect(await screen.findByText("Weekly 1:1")).toBeVisible();
  expect(screen.getByText("5 hr free")).toBeVisible();
  press("Choose calendars");
  h.api.listCalendars.mockRejectedValue(new Error("sources unavailable"));
  h.api.getCalendarToday.mockClear();
  fireEvent.click(screen.getByRole("checkbox", { name: "Show Work, work@example.test" }));
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Couldn’t confirm which calendars are shown.",
      expect.anything(),
    ),
  );
  expect(screen.queryByText(/Couldn’t confirm/)).toBeNull();
  press("Close");
  expect(await screen.findByRole("button", { name: /Retry loading/ })).toBeVisible();
  expect(screen.queryByText(/Weekly 1:1|Design review|Free ·|5 hr free/)).toBeNull();

  // A failed read cannot authorize the old display or retry the selection mutation.
  const reads = h.api.listCalendars.mock.calls.length;
  press(/Retry loading/);
  await waitFor(() => {
    expect(h.api.listCalendars.mock.calls.length).toBeGreaterThan(reads);
    expect(client.isFetching({ queryKey: ["settings", "owner-a", 1, "calendar-sources"] })).toBe(0);
  });
  expect(h.api.getCalendarToday).not.toHaveBeenCalled();
  expect(screen.queryByText(/Weekly 1:1|Design review|Free ·|5 hr free/)).toBeNull();

  h.api.listCalendars.mockResolvedValue([{ ...work, isSelected: false }, sam]);
  h.api.getCalendarToday.mockResolvedValue(answer({ next: null, later: [] }));
  press(/Retry loading/);
  expect(await screen.findByText("Nothing more today on shown calendars.")).toBeVisible();
  expect(screen.queryByText(/Weekly 1:1|Design review/)).toBeNull();
  expect(h.api.applyCalendarSelection).toHaveBeenCalledTimes(1);
});

it("keeps free time on the page through a routine check, but not after a change", async () => {
  vi.useRealTimers();
  vi.useFakeTimers({ now: new Date(answer().generatedAt) });
  mount(<BrowserCalendar />);
  await act(() => vi.advanceTimersByTimeAsync(10));
  expect(screen.getByText("2 hr free")).toBeVisible();

  const routine = Promise.withResolvers<CalendarToday>();
  h.api.getCalendarToday.mockReturnValue(routine.promise);
  await act(() => vi.advanceTimersByTimeAsync(5 * 60_000));
  expect(h.api.getCalendarToday).toHaveBeenCalledTimes(2);
  expect(screen.queryByText(/Free time is unconfirmed/)).toBeNull();
  routine.resolve(answer());
  await act(() => vi.advanceTimersByTimeAsync(10));

  h.api.getCalendarToday.mockReturnValue(Promise.withResolvers<CalendarToday>().promise);
  void client.invalidateQueries({ queryKey: ["calendar"] });
  await act(() => vi.advanceTimersByTimeAsync(10));
  expect(screen.getByText(/Free time is unconfirmed/)).toBeVisible();
});

it("keeps cached windows hidden until the reconnect request returns new coverage", async () => {
  vi.useRealTimers();
  vi.useFakeTimers({ now: new Date(answer().generatedAt) });
  mount(<BrowserCalendar />);
  await act(() => vi.advanceTimersByTimeAsync(10));
  expect(screen.getByText("2 hr free")).toBeVisible();

  const fresh = Promise.withResolvers<CalendarToday>();
  h.api.getCalendarToday.mockReturnValue(fresh.promise);
  onlineManager.setOnline(false);
  try {
    press("Pull to refresh");
    await act(() => vi.advanceTimersByTimeAsync(10));
    expect(screen.getByText(/Free time is unconfirmed/)).toBeVisible();
    expect(h.api.getCalendarToday).toHaveBeenCalledTimes(1);
  } finally {
    onlineManager.setOnline(true);
  }
  await act(() => vi.advanceTimersByTimeAsync(10));
  expect(h.api.getCalendarToday).toHaveBeenCalledTimes(2);
  expect(screen.getByText("Design review")).toBeVisible();
  expect(screen.getByText(/Free time is unconfirmed/)).toBeVisible();
  expect(screen.queryByText(/Free ·|5 hr free/)).toBeNull();

  fresh.resolve(occupiedDay({ complete: false, reasons: ["disconnected"] }));
  await act(() => vi.advanceTimersByTimeAsync(10));
  expect(screen.getByText(/Calendar availability is incomplete/)).toBeVisible();
  expect(screen.queryByText(/Free ·|5 hr free|No free time left/)).toBeNull();
});

it("retires yesterday's answer at midnight in the planning zone and retries for today", async () => {
  vi.useRealTimers();
  vi.useFakeTimers({ now: new Date("2026-12-10T04:59:59.000Z") });
  mount(<BrowserCalendar />);
  await act(() => vi.advanceTimersByTimeAsync(999));
  // UTC is already December 10. In New York it's still December 9.
  expect(screen.getByText("Weekly 1:1")).toBeVisible();
  expect(screen.getByText("5 hr free")).toBeVisible();
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(screen.queryByText("Weekly 1:1")).toBeNull();
  expect(screen.queryByText(/Free ·|5 hr free/)).toBeNull();
  h.api.getCalendarToday.mockResolvedValue(
    answer({
      ...occupiedDay({ complete: true, reasons: [] }),
      date: "2026-12-10",
      generatedAt: new Date().toISOString(),
      checks: answer().checks,
    }),
  );
  press(/Retry loading/);
  await act(() => vi.advanceTimersByTimeAsync(10));
  expect(screen.getByText("Nothing more today on shown calendars.")).toBeVisible();
});

it("offers both join and directions for the next hybrid event without replacing event navigation", async () => {
  const today = answer();
  const next = today.next;
  if (!next) throw new Error("Missing fixture next event");
  h.api.getCalendarToday.mockResolvedValue(
    answer({
      next: {
        ...next,
        occurrence: {
          ...next.occurrence,
          event: {
            ...next.occurrence.event,
            conferenceUrl: "https://meet.example.test/room",
            location: "Room 4 & Main Street",
          },
        },
      },
    }),
  );
  mount(<BrowserCalendar />);
  await screen.findByRole("button", { name: /Join video call/ });
  press(/Join video call/);
  await waitFor(() => expect(h.replaceTab).toHaveBeenCalledWith("https://meet.example.test/room"));
  press(/Directions/);
  await waitFor(() =>
    expect(h.replaceTab).toHaveBeenCalledWith(
      "https://www.google.com/maps/dir/?api=1&destination=Room%204%20%26%20Main%20Street",
    ),
  );
  expect(screen.getByRole("button", { name: /Weekly 1:1/ })).toBeVisible();
  // The opened call is its own confirmation.
  expect(h.success).not.toHaveBeenCalled();
  expect(h.loading).not.toHaveBeenCalled();
});

it("preserves the next event when its meeting handoff fails and uses Sonner", async () => {
  const today = answer();
  const next = today.next;
  if (!next) throw new Error("Missing fixture next event");
  h.api.getCalendarToday.mockResolvedValue(
    answer({
      next: {
        ...next,
        occurrence: {
          ...next.occurrence,
          event: { ...next.occurrence.event, location: "https://meet.example.test/location" },
        },
      },
    }),
  );
  h.replaceTab.mockImplementationOnce(() => {
    throw new Error("No handler");
  });
  mount(<BrowserCalendar />);
  await screen.findByRole("button", { name: /Join video call/ });
  press(/Join video call/);
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Couldn’t open the call.", { description: "Try again." }),
  );
  expect(screen.queryByText("Couldn’t open the call.")).toBeNull();
  expect(screen.getByRole("button", { name: /Weekly 1:1/ })).toBeVisible();
  expect(screen.queryByRole("button", { name: /Directions/ })).toBeNull();
});

it.each([
  "javascript:alert(1)",
  "file:///tmp/example",
  "https://user:secret@example.test/meeting",
  "https://example.test/a b",
  "//example.test/meeting",
  "Join Zoom https://example.test/?pwd=secret",
  "Room 4 token=secret",
  "Room 4 access_code=890",
  "12 Main St, lockbox code 4829",
  "Room 4, pass code 890",
  "12 Main St accesscode4829",
  "Room 4 PIN890",
  "Room 4 accessCode890",
  "12 Main St lockboxcode4829",
  "Room 4 password890",
  "Room 4 pass_word 890",
  "Room 4 code 890",
  "Side door code 4321",
  "Gate code 5678",
  "Entry-pin 1234",
  "Room 4, meeting ID 123456, passcode 890",
  "Room 4\nEnter through the gate; access instructions below",
])("refuses unsafe meeting location %s", (location) => {
  expect(
    attendanceLinks({
      location,
      conferenceUrl: location,
      status: "confirmed",
      conferenceStatus: null,
    }),
  ).toEqual({ join: null, directions: null });
});

it("does not offer attendance for a cancelled event or pending conference", () => {
  const event = {
    conferenceUrl: "https://meet.example.test/room",
    location: "Room 4",
    conferenceStatus: null,
  };
  expect(attendanceLinks({ ...event, status: "cancelled" })).toEqual({
    join: null,
    directions: null,
  });
  expect(
    attendanceLinks({ ...event, status: "confirmed", conferenceStatus: "pending" }),
  ).toMatchObject({ join: null });
});

it("shows what is happening now first, with its own way to join", async () => {
  const call = occurrence(
    "Design critique",
    "2026-12-09T14:30:00.000Z",
    "2026-12-09T15:20:00.000Z",
    { conferenceUrl: "https://meet.example.test/critique", location: "Studio 3" },
  );
  const over = occurrence("Breakfast", "2026-12-09T14:00:00.000Z", "2026-12-09T15:00:00.000Z");
  h.api.getCalendarToday.mockResolvedValue(answer({ happeningNow: [over, call] }));
  mount(<BrowserCalendar />);
  expect(await screen.findByRole("button", { name: /Design critique/ })).toHaveTextContent(
    "Until 10:20 AM · 20 min left · Studio 3 · Work",
  );
  expect(screen.getAllByRole("heading").map((node) => node.textContent)).toEqual([
    "Wednesday, December 9",
    "Now",
    "Your next commitment",
    "Rest of today",
    "Later this week",
  ]);
  expect(screen.queryByText("Breakfast")).toBeNull();
  expect(screen.getAllByText("Design critique")).toHaveLength(1);
  h.api.getEvent.mockResolvedValue(call.event);
  press(/Join video call/);
  await waitFor(() =>
    expect(h.replaceTab).toHaveBeenCalledWith("https://meet.example.test/critique"),
  );
});

it("adds an event today from Next, whatever day was picked in Day", async () => {
  mount(<BrowserCalendar />);
  await screen.findByText("Weekly 1:1");
  press("Day");
  press("Next day");
  press("Next");
  press("New event");
  expect(h.push).toHaveBeenCalledWith({
    pathname: "/calendar-event-edit",
    params: { day: "2026-12-09" },
  });
});

it("retires removed links and keeps a guest decline separate from the owner's attendance", async () => {
  const today = answer();
  const next = today.next;
  if (!next) throw new Error("Missing next event fixture");
  const hybrid = answer({
    next: {
      ...next,
      occurrence: {
        ...next.occurrence,
        event: {
          ...next.occurrence.event,
          location: "Room 4",
          conferenceUrl: "https://meet.example.test/old",
          attendees: [
            {
              email: "guest@example.test",
              name: "Guest",
              response: "declined",
              isOrganizer: false,
            },
          ],
        },
      },
    },
  });
  h.api.getCalendarToday.mockResolvedValue(hybrid);
  mount(<BrowserCalendar />);
  await screen.findByRole("button", { name: /Join video call/ });
  h.api.getCalendarToday.mockResolvedValue(today);
  await act(async () => {
    await client.refetchQueries({ queryKey: ["calendar"] });
  });
  await waitFor(() =>
    expect(screen.queryByRole("button", { name: /Join video call|Directions/ })).toBeNull(),
  );
  expect(screen.getByRole("button", { name: /Weekly 1:1/ })).toBeVisible();
});

it.each(["unreachable", "slow", "changed", "removed", "out of date"])(
  "joins with the best link nohmi has when the event is %s",
  async (state) => {
    const today = answer();
    const next = today.next;
    if (!next) throw new Error("Missing fixture");
    const event = { ...next.occurrence.event, conferenceUrl: "https://meet.example.test/old" };
    h.api.getCalendarToday.mockResolvedValue(
      answer({ next: { ...next, occurrence: { ...next.occurrence, event } } }),
    );
    if (state === "out of date")
      h.api.listCalendars.mockResolvedValue([{ ...work, source: undefined }]);
    mount(<BrowserCalendar />);
    await screen.findByRole("button", { name: /Join video call/ });
    if (state === "unreachable") h.api.getEvent.mockRejectedValueOnce(new Error("offline"));
    if (state === "slow") {
      vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
      h.api.getEvent.mockReturnValueOnce(new Promise(() => {}));
    }
    if (state === "changed")
      h.api.getEvent.mockResolvedValueOnce({
        ...event,
        conferenceUrl: "https://meet.example.test/new",
      });
    if (state === "removed")
      h.api.getEvent.mockResolvedValueOnce({ ...event, status: "cancelled" });
    press(/Join video call/);
    if (state === "slow") await act(() => vi.advanceTimersByTimeAsync(2_500));
    if (state === "removed") {
      await waitFor(() => expect(h.closeTab).toHaveBeenCalledOnce());
      expect(h.replaceTab).not.toHaveBeenCalled();
      expect(h.error).toHaveBeenCalledWith("Couldn’t open the call.", expect.anything());
      return;
    }
    if (state !== "slow") await waitFor(() => expect(h.replaceTab).toHaveBeenCalled());
    expect(h.replaceTab).toHaveBeenCalledWith(
      `https://meet.example.test/${state === "changed" ? "new" : "old"}`,
    );
  },
);

it.each([
  "12 Main St, lockbox code 4829",
  "Room 4, pass code 890",
  "12 Main St, passphrase is Bluebird",
  "12 Main St, spare under the doormat",
  "12 Main St, Bluebird",
  "12 Main St, behind the planter",
  "12 Main St, Apt 4, see concierge",
  "12 Main St, Boston, MA 02108, bring the red envelope",
  "12 Main St (ask for Morgan)",
  "12 Main St, use 4832 to enter",
  "12 Main St — punch in 4832#",
  "12 Main St, buzz 7B and ask for Alex",
  "12 Main St, 4832",
  "12 Main St, ４８３２ then the green button",
  "12 Main St, let yourself in with the spare key",
  "12 Main St, side entrance 48-32",
])("keeps private local booking instructions out of outbound actions: %s", async (location) => {
  h.api.listCalendars.mockResolvedValue([
    calendarRecord("work", "Personal", { provider: "local" }),
  ]);
  const next = {
    occurrence: occurrence(
      "Private reservation",
      "2026-12-09T15:30:00.000Z",
      "2026-12-09T16:00:00.000Z",
      { provider: "local", location, conferenceUrl: null, visibility: "private" },
    ),
    startsInMinutes: 30,
    joinUrl: null,
  };
  h.api.getCalendarToday.mockResolvedValue(answer({ next }));
  mount(<BrowserCalendar />);
  expect(await screen.findByRole("button", { name: /Private reservation/ })).toBeVisible();
  expect(screen.queryByRole("button", { name: /Directions|Join video call/ })).toBeNull();
  expect(window.open).not.toHaveBeenCalled();
  expect(h.replaceTab).not.toHaveBeenCalled();
  expect(h.openURL).not.toHaveBeenCalled();
});

it("preserves a valid hybrid address including Pine Street", () => {
  expect(
    attendanceLinks({
      location: "Room 4, 12 Pine Street",
      conferenceUrl: "https://meet.example.test/room",
      status: "confirmed",
      conferenceStatus: null,
    }),
  ).toEqual({
    join: "https://meet.example.test/room",
    directions:
      "https://www.google.com/maps/dir/?api=1&destination=Room%204%2C%2012%20Pine%20Street",
  });
});

it.each([
  "12 Main St",
  "4832 Pine Street, Apt 4B, Boston, MA 02108",
  "123 5th Ave, New York, NY 10001",
  "8 King Street, Sydney NSW 2000",
  "Room 4 & Main Street",
  "Room 4",
  "221B Baker Street, London NW1 6XE",
])("passes complete unambiguous addresses to Directions: %s", (location) => {
  const links = attendanceLinks({
    location,
    conferenceUrl: null,
    status: "confirmed",
    conferenceStatus: null,
  });
  expect(links.directions).toBe(
    `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(location)}`,
  );
});

it("keeps a separate meeting link available when Directions would disclose instructions", () => {
  const conferenceUrl = "https://meet.example.test/room";
  expect(
    attendanceLinks({
      location: "12 Main St, use 4832 to enter",
      conferenceUrl,
      status: "confirmed",
      conferenceStatus: null,
    }),
  ).toEqual({ join: conferenceUrl, directions: null });
});
