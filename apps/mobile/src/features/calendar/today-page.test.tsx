// @vitest-environment jsdom
import type { Calendar, CalendarEvent, CalendarToday } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { type PropsWithChildren, type ReactNode, useEffect } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import CalendarRoute from "../../app/(workspaces)/calendar";
import { useHeaderPage } from "../../components/header-page";
import { blockColor, type DaySky } from "./day-sky";
import { DaySkyPicture } from "./day-sky-picture";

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
  listeners: new Set<(state: string) => void>(),
  refreshFailed: vi.fn(),
  onFocus: vi.fn(),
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
    applyCalendarSelection: vi.fn(),
    getCalendarToday: vi.fn(),
    listEventCopies: vi.fn(),
    listCalendarAgentEvents: vi.fn(),
    listAppearances: vi.fn(),
  },
}));
vi.mock("react-native-gesture-handler", () => import("../../../test/gestures"));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Platform: { OS: "ios" },
  Linking: { openURL: h.openURL },
  AppState: {
    addEventListener: (_event: string, callback: (state: string) => void) => {
      h.listeners.add(callback);
      return { remove: () => h.listeners.delete(callback) };
    },
  },
}));
vi.mock("react-native-svg", () => ({
  default: "svg",
  Circle: "circle",
  Defs: "defs",
  Ellipse: "ellipse",
  G: "g",
  LinearGradient: "linearGradient",
  Mask: "mask",
  Path: "path",
  RadialGradient: "radialGradient",
  Rect: "rect",
  Stop: "stop",
  Text: "text",
}));
vi.mock("../../components/page-bar-backdrop", () => ({ PageBarBackdrop: () => null }));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock("expo-router", () => ({
  router: { push: h.push, navigate: h.navigate },
  useLocalSearchParams: () => h.params,
  Stack: { Screen: () => null },
  useFocusEffect: h.onFocus,
}));
vi.mock("expo-secure-store", () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1,
  getItemAsync: async () => null,
  setItemAsync: async () => {},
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

/** What the page adds to the header's "…" menu. */
function Menu() {
  return (
    <nav>
      {useHeaderPage()?.menu?.map(({ id, label, onPress }) => (
        <button key={id} type="button" onClick={onPress}>
          {`Menu: ${label}`}
        </button>
      ))}
    </nav>
  );
}
let client: QueryClient;
function mount(node: ReactNode) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <Menu />
      {node}
    </QueryClientProvider>,
  );
}
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-09T15:00:00.000Z"));
  vi.clearAllMocks();
  h.onFocus.mockImplementation((focus: () => () => void) => useEffect(focus, [focus]));
  h.api.listEventCopies.mockResolvedValue([]);
  h.api.listCalendarAgentEvents.mockResolvedValue({ events: [] });
  h.api.listAppearances.mockResolvedValue([]);
  h.openURL.mockReset().mockResolvedValue(undefined);
  h.api.listEvents.mockReset().mockResolvedValue([]);
  h.api.listCalendars.mockReset().mockResolvedValue([work, sam]);
  h.api.getWorkspaceSettings
    .mockReset()
    .mockResolvedValue({ workspace: "calendar", preferences: { weekStartsOn: "sunday" } });
  h.api.getCalendarToday.mockReset().mockResolvedValue(answer());
});
afterEach(() => {
  cleanup();
  client?.clear();
  vi.useRealTimers();
});
const appState = (state: string) =>
  act(() => {
    for (const listener of h.listeners) listener(state);
  });
const heading = (name: string) => screen.findByRole("heading", { name });

it("opens on today's sky, with the next event as the sentence and every control on the sheet", async () => {
  h.api.listEvents.mockResolvedValue([
    {
      ...occurrence("Standup", "", "").event,
      startsAt: "2026-12-09T13:00:00.000Z",
      endsAt: "2026-12-09T13:30:00.000Z",
    },
  ]);
  mount(<CalendarRoute />);
  expect(screen.getByRole("progressbar", { name: "Loading your day" })).toBeVisible();
  expect(await heading("Weekly 1:1 in 30 minutes")).toBeVisible();
  expect(screen.getByText("10:30.")).toBeVisible();
  expect(
    await screen.findByLabelText("Your day as a sky. Events: 1 finished, 2 still to come."),
  ).toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "Next" })).toBeNull();
  expect(screen.getByText("5 hr free")).toBeVisible();
  // The page keeps its name under the summary, which already names the event.
  expect(screen.getByRole("heading", { name: "Wednesday" })).toBeVisible();
  press("Open event");
  expect(h.push).toHaveBeenCalledWith({
    pathname: "/calendar-event",
    params: { id: "id-Weekly 1:1" },
  });
  // The summary already names it, so it isn't a row; the menu opens it.
  expect(screen.queryByRole("button", { name: /^Weekly 1:1/ })).toBeNull();
  press("Menu: Open Weekly 1:1");
  expect(h.push).toHaveBeenCalledWith({
    pathname: "/calendar-event",
    params: { id: "id-Weekly 1:1" },
  });
  press("Menu: New event");
  expect(h.push).toHaveBeenLastCalledWith({
    pathname: "/calendar-event-edit",
    params: { day: "2026-12-09" },
  });
  press("Pull to refresh");
  await waitFor(() => expect(h.api.getCalendarToday).toHaveBeenCalledTimes(2));
  press("Day");
  expect(
    await screen.findByRole("button", { name: "Wednesday, December 9, choose a date" }),
  ).toBeVisible();
  press("Agenda");
  expect(screen.queryByText(/^Weekly 1:1 in/)).toBeNull();
});

it("offers to join the call, or else directions, on the summary", async () => {
  const next = occurrence("Weekly 1:1", "2026-12-09T15:30:00.000Z", "2026-12-09T16:00:00.000Z", {
    location: "12 Example Street",
    conferenceUrl: "https://meet.example.test/weekly",
  });
  h.api.getCalendarToday.mockResolvedValue(
    answer({ next: { occurrence: next, startsInMinutes: 30, joinUrl: null } }),
  );
  h.api.getEvent.mockResolvedValue(next.event);
  mount(<CalendarRoute />);
  await heading("Weekly 1:1 in 30 minutes");
  // One button: the call comes first, and the event has the other link.
  expect(screen.queryByRole("button", { name: "Directions" })).toBeNull();
  press("Join call");
  await waitFor(() => expect(h.openURL).toHaveBeenCalledWith("https://meet.example.test/weekly"));
  cleanup();
  next.event.conferenceUrl = null;
  mount(<CalendarRoute />);
  fireEvent.click(await screen.findByRole("button", { name: "Directions" }));
  await waitFor(() =>
    expect(h.openURL).toHaveBeenLastCalledWith(expect.stringContaining("12%20Example%20Street")),
  );
});

it("moves on by itself, and names the event in progress without repeating its links", async () => {
  const call = occurrence("Call", "2026-12-09T14:30:00.000Z", "2026-12-09T15:20:00.000Z", {
    conferenceUrl: "https://meet.example.test/call",
  });
  h.api.getCalendarToday.mockResolvedValue(answer({ next: null, later: [], happeningNow: [call] }));
  mount(<CalendarRoute />);
  expect(await heading("Call until 10:20 AM")).toBeVisible();
  expect(screen.getByRole("button", { name: "Join call" })).toBeVisible();
  expect(screen.queryByRole("button", { name: /Join video call/ })).toBeNull();
  vi.setSystemTime(new Date("2026-12-09T15:21:00.000Z"));
  appState("background");
  expect(screen.getByRole("heading", { name: "Call until 10:20 AM" })).toBeVisible();
  appState("active");
  expect(await screen.findByText(/^Nothing else today\./)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Join call" })).toBeNull();
});

it("lists an event just past midnight under its own heading, not the rest of today", async () => {
  vi.setSystemTime(new Date("2026-12-10T04:40:00.000Z"));
  const train = occurrence("Late train", "2026-12-10T05:15:00.000Z", "2026-12-10T06:00:00.000Z");
  h.api.getCalendarToday.mockResolvedValue(
    answer({
      next: { occurrence: train, startsInMinutes: 35, joinUrl: null },
      later: [occurrence("Pick up keys", "2026-12-10T06:15:00.000Z", "2026-12-10T06:30:00.000Z")],
      nothingLeft: true,
    }),
  );
  mount(<CalendarRoute />);
  expect(await heading("Late train in 35 minutes")).toBeVisible();
  expect(screen.getByRole("heading", { name: "After midnight" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Pick up keys" })).toHaveTextContent("1:15 to 1:30");
});

it("asks again once the day has changed", async () => {
  mount(<CalendarRoute />);
  await heading("Weekly 1:1 in 30 minutes");
  h.api.getCalendarToday.mockResolvedValue(
    answer({ date: "2026-12-10", next: null, later: [], generatedAt: "2026-12-10T05:01:00.000Z" }),
  );
  vi.setSystemTime(new Date("2026-12-10T05:01:00.000Z"));
  appState("active");
  expect(await screen.findByText(/^Nothing else today\./)).toBeVisible();
});

it.each([
  ["the read fails", () => Promise.reject(new Error("offline"))],
  ["the server is still on yesterday", async () => answer({ generatedAt: String(Math.random()) })],
])("asks once for the new day when %s", async (_name, reply) => {
  mount(<CalendarRoute />);
  await heading("Weekly 1:1 in 30 minutes");
  h.api.getCalendarToday.mockClear().mockImplementation(reply);
  vi.setSystemTime(new Date("2026-12-10T05:01:00.000Z"));
  appState("active");
  expect(await screen.findByText(/^Couldn’t load your day\./)).toBeVisible();
  await act(() => new Promise((resolve) => setTimeout(resolve, 200)));
  expect(h.api.getCalendarToday).toHaveBeenCalledTimes(1);
  h.api.getCalendarToday.mockResolvedValue(answer({ date: "2026-12-10", next: null, later: [] }));
  press("Try again");
  expect(await screen.findByText(/^Nothing else today\./)).toBeVisible();
});

it("draws this morning's time of a repeating event as finished", async () => {
  const series = occurrence("Series", "", "", {
    provider: "icloud",
    startsAt: "2026-12-09T13:00:00.000Z",
    endsAt: "2026-12-09T14:00:00.000Z",
    recurrence: ["RRULE:FREQ=DAILY"],
  }).event;
  h.api.listEvents.mockResolvedValue([series]);
  mount(<CalendarRoute />);
  expect(
    await screen.findByLabelText("Your day as a sky. Events: 1 finished, 2 still to come."),
  ).toBeInTheDocument();
});

it("keeps quiet about a failed refresh while the earlier events are still drawn", async () => {
  mount(<CalendarRoute />);
  await screen.findByLabelText("Your day as a sky. Events: 2 still to come.");
  h.api.listEvents.mockRejectedValue(new Error("offline"));
  press("Pull to refresh");
  await waitFor(() => expect(h.refreshFailed).toHaveBeenCalled());
  expect(screen.queryByText("Events from earlier today couldn’t be loaded.")).toBeNull();
});

it("offers a retry on a plain sky, and says when earlier events are missing", async () => {
  h.api.listEvents.mockRejectedValue(new Error("offline"));
  h.api.getCalendarToday.mockRejectedValueOnce(new Error("offline"));
  mount(<CalendarRoute />);
  expect(await screen.findByText(/^Couldn’t load your day\./)).toBeVisible();
  expect(screen.queryByLabelText(/Your day as a sky/)).toBeNull();
  press("Try again");
  expect(await heading("Weekly 1:1 in 30 minutes")).toBeVisible();
  expect(await screen.findByText("Events from earlier today couldn’t be loaded.")).toBeVisible();
});

it.each([
  ["Every calendar is hidden", [{ ...work, isSelected: false }]],
  ["No calendars yet", []],
])("says plainly: %s", async (title, list) => {
  h.api.listCalendars.mockResolvedValue(list);
  mount(<CalendarRoute />);
  expect(await screen.findByText(new RegExp(`^${title}\\.`))).toBeVisible();
  press("Calendars");
  expect(h.push).toHaveBeenCalledWith("/settings/calendar");
});

const drawing = (sky: DaySky) =>
  render(
    <svg>
      <title>Sky</title>
      <DaySkyPicture sky={sky} />
    </svg>,
  ).container;
const plainSky: DaySky = { from: 420, to: 1380, now: 600, blocks: [], free: [] };

it("draws a sun by day and a moon at night, and keeps every shape on the canvas", () => {
  const day = drawing(plainSky);
  expect(day.querySelector('[fill="#ffb62e"]')).not.toBeNull();
  cleanup();
  const block = {
    start: 1435,
    end: 1440,
    color: "#005be6",
    lane: 5,
    lanes: 6,
    finished: true,
    theirs: false,
  };
  const night = drawing({ ...plainSky, from: 0, to: 1440, now: 2, blocks: [block] });
  expect(night.querySelector('[fill="#ffb62e"]')).toBeNull();
  expect(night.querySelector('[fill="#ffe9b0"]')).not.toBeNull();
  const event = night.querySelector(`[fill="${blockColor(block.color)}"]`);
  expect(Number(event?.getAttribute("x")) + Number(event?.getAttribute("width"))).toBeLessThan(390);
  expect(Number(event?.getAttribute("y")) + Number(event?.getAttribute("height"))).toBe(146);
});

it("writes Free on the widest gap, and only where it fits", () => {
  const free = [
    { start: 660, end: 690 },
    { start: 780, end: 960 },
  ];
  expect(drawing({ ...plainSky, free }).textContent?.match(/Free/g)).toHaveLength(1);
  cleanup();
  expect(drawing({ ...plainSky, free: free.slice(0, 1) }).textContent).not.toContain("Free");
});
