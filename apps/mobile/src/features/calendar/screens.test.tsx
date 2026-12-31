// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import { parseCalendarDestination } from "@personal-os/client-features/navigation";
import type { Calendar, CalendarEvent } from "@personal-os/domain";
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { PropsWithChildren, ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BrowserCalendar } from "../../../test/browser-calendar";
import CalendarEventRoute from "../../app/calendar-event";
import { saveCalendarSet } from "./calendar-set-store";
import { BrowserCalendarGrid } from "./grid.web";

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
    updateEvent: vi.fn(),
    listCalendars: vi.fn(),
    getEvent: vi.fn(),
    getWorkspaceSettings: vi.fn(),
    setCalendarSelected: vi.fn(),
    applyCalendarSelection: vi.fn(),
    searchWorkspace: vi.fn(),
    listTaskWorkspace: vi.fn(),
  },
}));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Linking: { openURL: h.openURL },
  AppState: {
    addEventListener: (_event: string, callback: (state: string) => void) => {
      const earlier = h.foreground;
      h.foreground = (state) => {
        earlier?.(state);
        callback(state);
      };
      return { remove: () => {} };
    },
  },
}));
vi.mock("react-native-svg", () => ({ default: "svg" }));
vi.mock("../../components/workspace-chrome", () => ({
  WorkspaceChrome: ({ children }: PropsWithChildren) => children,
}));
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
function event(id: string, startsAt: string, endsAt: string, extra: Partial<CalendarEvent> = {}) {
  return {
    id,
    title: id,
    startsAt,
    endsAt,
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
  } as CalendarEvent;
}
const standup = event("Standup", "2026-11-13T14:00:00.000Z", "2026-11-13T14:30:00.000Z", {
  location: "Room 4",
  conferenceUrl: "https://meet.example.test/standup",
});
const review = event("Review", "2026-11-13T14:15:00.000Z", "2026-11-13T15:15:00.000Z", {
  status: "tentative",
});
const lunch = event("Lunch", "2026-11-13T17:00:00.000Z", "2026-11-13T18:00:00.000Z", {
  calendarId: "personal",
  provider: "local",
  status: "cancelled",
});
const overnight = event("Night train", "2026-11-14T04:00:00.000Z", "2026-11-14T06:00:00.000Z");
const holiday = event("Founders day", "2026-11-13T00:00:00.000Z", "2026-11-14T00:00:00.000Z", {
  allDay: true,
});
const source = {
  accountLabel: "work@example.test",
  health: { state: "ready", message: null, nextSyncAt: null, recovery: null },
  remoteCalendarId: "primary",
  syncError: null,
  syncStatus: "idle",
};
function calendar(id: string, name: string, extra: Partial<Calendar> = {}) {
  return {
    id,
    name,
    provider: "google",
    color: "#005be6",
    isSelected: true,
    isWritable: true,
    lastSyncedAt: "2026-11-13T14:41:00.000Z",
    source,
    ...extra,
  } as Calendar;
}
const work = calendar("work", "Work");
const personal = calendar("personal", "Personal", {
  provider: "local",
  color: null,
  source: undefined,
});
const holidays = calendar("holidays", "Holidays", { isSelected: false, isWritable: false });

let client: QueryClient;
function mount(node: ReactNode) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}
const heading = () => screen.getAllByRole("heading")[0]?.textContent;
/** The line under the page title that says which day today is. */
const todayLine = () => document.querySelector("[data-calendar-today-line]")?.textContent;
/** The day's own grid, which is drawn whether or not it has events. */
const hours = (day: string) =>
  within(screen.getByRole("region", { name: `${day} timeline` })).getAllByRole("button", {
    name: /^New event/,
  });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const ranges = () =>
  h.api.listEvents.mock.calls.map(
    ([range]) => `${range.from.slice(5, 10)}→${range.to.slice(5, 10)}`,
  );

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-13T15:00:00.000Z"));
  vi.clearAllMocks();
  localStorage.clear();
  h.timezone = zone;
  h.params = {};
  h.api.updateEvent.mockReset();
  h.api.listEvents.mockReset().mockResolvedValue([standup, review, lunch, overnight, holiday]);
  h.api.listCalendars.mockReset().mockResolvedValue([work, personal, holidays]);
  h.api.getEvent.mockReset().mockResolvedValue(standup);
  h.api.getWorkspaceSettings
    .mockReset()
    .mockResolvedValue({ workspace: "calendar", preferences: { weekStartsOn: "sunday" } });
  h.api.setCalendarSelected.mockReset();
  h.api.applyCalendarSelection.mockReset();
  h.api.searchWorkspace.mockReset().mockResolvedValue({ items: [], nextOffset: null });
  h.api.listTaskWorkspace.mockReset().mockResolvedValue({ items: [], nextCursor: null, total: 0 });
  h.openURL.mockReset().mockResolvedValue(undefined);
  h.replaceTab.mockReset();
  h.closeTab.mockReset();
  // A desktop pane; the test page otherwise measures nothing.
  vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(900);
  vi.spyOn(window, "open").mockReturnValue({
    opener: null,
    location: { replace: h.replaceTab },
    close: h.closeTab,
  } as unknown as Window);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  onlineManager.setOnline(true);
  vi.useRealTimers();
});

it("shows today as all-day events above a timeline that marks overlapping events", async () => {
  mount(<BrowserCalendar search="?view=day" />);
  expect(screen.getByRole("progressbar")).toBeVisible();
  expect(await screen.findByRole("button", { name: /^Founders day, All day/ })).toBeVisible();
  expect(heading()).toBe("Friday, November 13");
  expect(ranges()).toEqual(["11-08→11-15"]);
  expect(screen.getByRole("button", { name: "Founders day, All day, Work" })).toBeVisible();
  expect(
    screen.getByRole("button", {
      name: "Standup, 9:00 AM – 9:30 AM, Work, overlaps another event",
    }),
  ).toBeVisible();
  expect(
    screen.getByRole("button", {
      name: "Review, 9:15 AM – 10:15 AM, Work, overlaps another event",
    }),
  ).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Lunch, 12:00 PM – 1:00 PM, Personal" }),
  ).toHaveTextContent("12:00 PM – 1:00 PM");
  expect(screen.getByRole("button", { name: "Night train, From 11:00 PM, Work" })).toBeVisible();
  expect(screen.getByText("11 PM")).toBeVisible();
  expect(hours("Friday, November 13")).toHaveLength(24);
  expect(await screen.findByText("2 of 3 calendars")).toBeVisible();
  expect(todayLine()).toBe("Today");
  // Today answers with where you are instead of moving anywhere.
  expect(screen.getByRole("button", { name: "Go to today" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  press(/^Standup/);
  expect(h.push).toHaveBeenCalledWith({ pathname: "/calendar-event", params: { id: "Standup" } });
});

it("writes dates and view choices to the address", async () => {
  const navigate = vi.fn();
  mount(
    <BrowserCalendarGrid
      view="Day"
      destination={{ family: "calendar", view: "day", date: "2026-11-13" }}
      includeWeekends
      navigate={navigate}
    />,
  );
  await screen.findByRole("button", { name: /^Founders day/ });
  press("Next day");
  expect(navigate).toHaveBeenLastCalledWith("/calendar?view=day&date=2026-11-14");
  for (const view of ["Agenda", "Next", "Week", "Month"]) {
    press(view);
    expect(navigate).toHaveBeenLastCalledWith(
      `/calendar?view=${view.toLowerCase()}&date=2026-11-13`,
    );
  }
});

it("moves between days with the arrows, the week strip and Today", async () => {
  mount(<BrowserCalendar search="?view=day" />);
  await screen.findByRole("button", { name: /^Founders day/ });
  const today = screen.getByRole("button", {
    name: "View Friday, November 13, 2026, has events",
  });
  expect(today).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: "View Wednesday, November 11, 2026" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );

  press("Next day");
  expect(heading()).toBe("Saturday, November 14");
  expect(screen.getByRole("button", { name: "Night train, Until 1:00 AM, Work" })).toBeVisible();
  expect(screen.queryByRole("button", { name: /^Founders day/ })).toBeNull();
  expect(ranges()).toEqual(["11-08→11-15"]);

  press("Next day");
  expect(heading()).toBe("Sunday, November 15");
  await waitFor(() => expect(ranges()).toEqual(["11-08→11-15", "11-15→11-22"]));
  expect(todayLine()).toBe("In 2 days · Today is Friday, Nov 13");
  expect(hours("Sunday, November 15")).toHaveLength(24);

  press("Previous day");
  press("View Wednesday, November 11, 2026");
  expect(heading()).toBe("Wednesday, November 11");
  expect(todayLine()).toBe("2 days ago · Today is Friday, Nov 13");
  expect(hours("Wednesday, November 11")).toHaveLength(24);

  press("Go to today");
  expect(heading()).toBe("Friday, November 13");
  expect(todayLine()).toBe("Today");
});

it("jumps to any date from the title, with a dot on days that have events", async () => {
  mount(<BrowserCalendar search="?view=day" />);
  await screen.findByRole("button", { name: /^Standup/ });
  press("Choose a date");
  const sheet = within(screen.getByRole("dialog"));
  expect(sheet.getByRole("heading", { name: "November 2026" })).toBeVisible();
  expect(
    await sheet.findByRole("button", { name: "Friday, November 13, today, has events" }),
  ).toBeVisible();
  fireEvent.click(sheet.getByRole("button", { name: "Next month" }));
  expect(sheet.getByRole("heading", { name: "December 2026" })).toBeVisible();
  fireEvent.click(sheet.getByRole("button", { name: "Previous month" }));
  fireEvent.click(sheet.getByRole("button", { name: "Next month" }));
  fireEvent.click(sheet.getByRole("button", { name: /^Saturday, December 5/ }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(heading()).toBe("Saturday, December 5");
  press("Choose a date");
  press("Close");
  expect(heading()).toBe("Saturday, December 5");
});

it("marks the current time on today's timeline only", async () => {
  mount(<BrowserCalendar search="?view=day" />);
  await screen.findByRole("button", { name: /^Standup/ });
  expect(document.querySelectorAll("[data-calendar-now]")).toHaveLength(1);
  press("Next day");
  await waitFor(() => expect(document.querySelector("[data-calendar-now]")).toBeNull());
});

it("keeps every crowded event named when five overlap", async () => {
  const names = ["Design review", "Roadmap sync", "Hiring panel", "Budget check", "Vendor call"];
  h.api.listEvents.mockResolvedValue(
    names.map((name) => event(name, "2026-11-13T15:00:00.000Z", "2026-11-13T16:00:00.000Z")),
  );
  mount(<BrowserCalendar search="?view=day" />);
  for (const name of names) {
    const block = await screen.findByRole("button", {
      name: `${name}, 10:00 AM – 11:00 AM, Work, overlaps another event`,
    });
    expect(block).toHaveTextContent(new RegExp(`^${name}`));
  }
});

it("starts the week strip on the account's chosen weekday", async () => {
  h.api.getWorkspaceSettings.mockResolvedValue({
    workspace: "calendar",
    preferences: { weekStartsOn: "monday" },
  });
  mount(<BrowserCalendar search="?view=day" />);
  await screen.findByRole("button", { name: /^Founders day/ });
  expect(h.api.getWorkspaceSettings).toHaveBeenCalledWith("calendar");
  expect(ranges()).toEqual(["11-09→11-16"]);
  const strip = screen
    .getAllByRole("button")
    .map((button) => button.getAttribute("aria-label") ?? "")
    .filter((label) => /^View \w+day, November/.test(label));
  expect(strip[0]).toBe("View Monday, November 9, 2026");
  expect(strip[6]).toBe("View Sunday, November 15, 2026");
  cleanup();

  h.api.listEvents.mockClear();
  h.api.getWorkspaceSettings.mockRejectedValue(new Error("offline"));
  mount(<BrowserCalendar search="?view=day" />);
  await screen.findByRole("button", { name: /^Founders day/ });
  expect(ranges()).toEqual(["11-08→11-15"]);
});

it("keeps the last events on screen while another week or view loads", async () => {
  mount(<BrowserCalendar search="?view=day" />);
  await screen.findByRole("button", { name: /^Founders day/ });
  h.api.listEvents.mockReturnValue(new Promise(() => {}));

  press("Agenda");
  expect(screen.getByRole("button", { name: /^Review/ })).toBeVisible();
  expect(screen.queryByRole("progressbar")).toBeNull();

  press("Day");
  press("Next day");
  press("Next day");
  expect(heading()).toBe("Sunday, November 15");
  await waitFor(() => expect(ranges().at(-1)).toBe("11-15→11-22"));
  // The next week's grid is already drawn; it only waits for its events.
  expect(document.querySelector("[data-workspace-scroll]")).toHaveAttribute("aria-busy", "true");
  expect(hours("Sunday, November 15")).toHaveLength(24);
  expect(screen.queryByRole("button", { name: /has events/ })).toBeNull();
});

it("follows the account's day when the app returns to the foreground", async () => {
  mount(<BrowserCalendar search="?view=day" />);
  await screen.findByRole("button", { name: /^Founders day/ });
  vi.setSystemTime(new Date("2026-11-14T15:00:00.000Z"));
  act(() => h.foreground?.("background"));
  expect(heading()).toBe("Friday, November 13");
  act(() => h.foreground?.("active"));
  expect(heading()).toBe("Saturday, November 14");
});

it("follows the account's day past midnight while Calendar stays open", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  vi.setSystemTime(new Date("2026-11-14T04:58:30.000Z")); // 11:58 PM in New York
  mount(<BrowserCalendar search="?view=day" />);
  await screen.findByRole("button", { name: /^Founders day/ });
  act(() => void vi.advanceTimersByTime(60_000));
  expect(heading()).toBe("Friday, November 13");
  act(() => void vi.advanceTimersByTime(60_000));
  expect(heading()).toBe("Saturday, November 14");
});

it("lists a bounded agenda from the chosen day, grouped by day", async () => {
  mount(<BrowserCalendar search="?view=day" />);
  await screen.findByRole("button", { name: /^Founders day/ });
  press("Agenda");
  expect(await screen.findByRole("heading", { name: "Tomorrow" })).toBeVisible();
  expect(ranges()).toEqual(["11-08→11-15", "11-13→11-27"]);
  expect(screen.getAllByRole("heading", { name: "Today" })).toHaveLength(1);
  expect(screen.queryByRole("button", { name: /Wednesday, November 11/ })).toBeNull();
  expect(todayLine()).toBe("Today is Friday, Nov 13");
  const rows = screen.getAllByRole("button").map((row) => row.textContent);
  // 10:00 AM: Standup is over and folded, Review is on, and the rest follows.
  expect(rows).toEqual(
    expect.arrayContaining([
      "Founders day",
      "Earlier today, 1 event",
      "9:15 AMReviewTentative · Now, 15 min left",
      "12:00 PMLunchCancelled · 1 hr",
      "11:00 PMNight trainUntil 1:00 AM the next day",
      "Night trainUntil 1:00 AM",
    ]),
  );
  expect(screen.getByLabelText("Now, 10:00 AM")).toBeVisible();
  expect(screen.queryByRole("button", { name: /^Standup/ })).toBeNull();
  press("Earlier today, 1 event");
  expect(screen.getByRole("button", { name: /^Standup/ })).toHaveTextContent(
    "9:00 AMStandup30 min · Room 4 · Video call",
  );

  h.api.listEvents.mockResolvedValue([]);
  press("Next two weeks");
  expect(await screen.findByText("Nothing scheduled in these 14 days.")).toBeVisible();
  expect(ranges().at(-1)).toBe("11-27→12-11");
});

it("saves which calendars are shown and re-reads events", async () => {
  h.api.applyCalendarSelection.mockResolvedValue([
    work,
    personal,
    { ...holidays, isSelected: true },
  ]);
  mount(<BrowserCalendar search="?view=day" />);
  await screen.findByText("2 of 3 calendars");
  press("Choose calendars");
  const sheet = within(screen.getByRole("dialog"));
  expect(sheet.getByRole("checkbox", { name: "Show Work, work@example.test" })).toBeChecked();
  expect(
    sheet.getByRole("checkbox", { name: "Show Holidays, work@example.test, Read only" }),
  ).not.toBeChecked();
  // Shared chrome: a sheet that only confirms keeps its X trailing, and its rows share one group.
  const done = sheet.getByRole("button", { name: "Close" });
  expect(sheet.getByTestId("sheet-header-trailing").contains(done)).toBe(true);
  expect(sheet.getByTestId("sheet-header-leading").contains(done)).toBe(false);
  expect(
    sheet
      .getByRole("checkbox", { name: "Show Work, work@example.test" })
      .closest('[data-testid="form-group"]'),
  ).not.toBeNull();
  expect(sheet.getByText("work@example.test · Read only")).toBeVisible();
  // A healthy calendar has nothing to report.
  expect(sheet.queryByText(/^Updated|Stored in nohmi/)).toBeNull();

  fireEvent.click(
    sheet.getByRole("checkbox", { name: "Show Holidays, work@example.test, Read only" }),
  );
  expect(
    sheet.getByRole("checkbox", { name: "Show Holidays, work@example.test, Read only" }),
  ).toBeChecked();
  await waitFor(() => expect(h.api.applyCalendarSelection).toHaveBeenCalledOnce());
  await waitFor(() => expect(h.api.listEvents.mock.calls.length).toBeGreaterThan(1));
  await waitFor(() => expect(screen.queryByText(/of 3 calendars/)).toBeNull());
  expect(h.success).not.toHaveBeenCalled();
  expect(h.error).not.toHaveBeenCalled();

  fireEvent.click(sheet.getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("reports a failed calendar choice through Sonner and keeps the saved choice", async () => {
  h.api.applyCalendarSelection.mockRejectedValue(new Error("lost response"));
  mount(<BrowserCalendar search="?view=day" />);
  await screen.findByText("2 of 3 calendars");
  press("Choose calendars");
  fireEvent.click(screen.getByRole("checkbox", { name: "Show Work, work@example.test" }));
  await waitFor(() => expect(h.error).toHaveBeenCalledTimes(1));
  expect(h.error.mock.calls[0]?.[0]).toBe("Couldn’t confirm which calendars are shown.");
  // The list shows what the account really has again.
  await waitFor(() =>
    expect(screen.getByRole("checkbox", { name: "Show Work, work@example.test" })).toBeChecked(),
  );
  expect(screen.queryByText(/Couldn’t confirm/)).toBeNull();
  expect(h.api.listEvents).toHaveBeenCalledTimes(2);
});

it("explains hidden, missing and unavailable calendars instead of an empty day", async () => {
  h.api.listCalendars.mockResolvedValue([{ ...work, isSelected: false }]);
  const hidden = mount(<BrowserCalendar search="?view=day" />);
  expect(await screen.findByText(/Every calendar is hidden/)).toBeVisible();
  hidden.unmount();

  h.api.listCalendars.mockResolvedValue([]);
  const none = mount(<BrowserCalendar search="?view=day" />);
  expect(await screen.findByText(/No calendars yet/)).toBeVisible();
  press("Choose calendars");
  expect(within(screen.getByRole("dialog")).getByText(/No calendars yet/)).toBeVisible();
  none.unmount();

  h.api.listCalendars
    .mockRejectedValueOnce(new Error("offline"))
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue([work]);
  const failed = mount(<BrowserCalendar search="?view=day" />);
  await screen.findByRole("button", { name: /Retry/ });
  press("Choose calendars");
  const sheet = within(screen.getByRole("dialog"));
  fireEvent.click(await sheet.findByRole("button", { name: "Retry loading" }));
  expect(
    await sheet.findByRole("checkbox", { name: "Show Work, work@example.test" }),
  ).toBeChecked();
  failed.unmount();

  h.api.listCalendars.mockReturnValue(new Promise(() => {}));
  mount(<BrowserCalendar search="?view=day" />);
  fireEvent.click(await screen.findByRole("button", { name: "Choose calendars" }));
  expect(within(screen.getByRole("dialog")).getByRole("progressbar")).toBeVisible();
});

it("flags shown calendars whose events may be out of date", async () => {
  const stale = { ...work, lastSyncedAt: null };
  const broken = calendar("team", "Team", {
    source: { ...source, syncStatus: "error", syncError: "Quota exceeded." } as never,
  });
  h.api.listCalendars.mockResolvedValue([stale, personal]);
  h.api.listEvents.mockResolvedValue([holiday]);
  const one = mount(<BrowserCalendar search="?view=day" />);
  press(await screen.findByText("Work may be out of date").then(() => "Work may be out of date"));
  expect(within(screen.getByRole("dialog")).getByText("Not updated yet")).toBeVisible();
  one.unmount();

  h.api.listCalendars.mockResolvedValue([stale, broken]);
  mount(<BrowserCalendar search="?view=day" />);
  expect(await screen.findByText("2 calendars may be out of date")).toBeVisible();
});

it("offers a retry after a failed read and one notice for a failed pull-to-refresh", async () => {
  h.api.listEvents.mockRejectedValueOnce(new Error("offline"));
  mount(<BrowserCalendar search="?view=day" />);
  press(await screen.findByText("Retry loading").then(() => "Retry loading"));
  expect(await screen.findByRole("button", { name: /^Founders day, All day/ })).toBeVisible();

  press("Agenda");
  await screen.findByRole("button", { name: /^Founders day/ });
  h.api.listEvents.mockClear();
  press("Pull to refresh");
  await waitFor(() => expect(h.api.listEvents).toHaveBeenCalledTimes(1));
  expect(h.refreshFailed).not.toHaveBeenCalled();
  h.api.listEvents.mockRejectedValueOnce(new Error("offline"));
  press("Pull to refresh");
  await waitFor(() => expect(h.refreshFailed).toHaveBeenCalledTimes(1));
  expect(screen.getByRole("button", { name: /^Founders day/ })).toBeVisible();
});

it("rereads today's free time when the agenda is pulled to refresh", async () => {
  const today = vi.fn().mockRejectedValue(new Error("offline"));
  (h.api as Record<string, unknown>).getCalendarToday = today;
  mount(<BrowserCalendar search="?view=agenda" />);
  await waitFor(() => expect(today).toHaveBeenCalledTimes(1));
  await screen.findByRole("button", { name: /^Founders day/ });
  press("Pull to refresh");
  await waitFor(() => expect(today).toHaveBeenCalledTimes(2));
  expect(h.refreshFailed).not.toHaveBeenCalled();
});

it("asks for a timezone before reading any events", () => {
  h.timezone = undefined;
  mount(<BrowserCalendar search="?view=day" leave={h.navigate} />);
  press("Open Settings");
  expect(h.navigate).toHaveBeenCalledWith("/settings");
  expect(h.api.listEvents).not.toHaveBeenCalled();
});

it("shows read-only event details with time zone, source, freshness, place and call", async () => {
  h.params = { id: "Standup" };
  h.api.getEvent.mockResolvedValue({
    ...standup,
    timezone: "Europe/London",
    status: "tentative",
    recurrence: ["RRULE:FREQ=DAILY"],
    url: "https://example.test/agenda",
    notes: "Bring the roadmap.",
    reminders: [{ minutes: 10 }, { minutes: 90 }, { minutes: 0 }],
    attendees: [
      { email: "ada@example.test", name: "Ada", response: "accepted", isOrganizer: true },
      { email: "sam@example.test", name: null, response: "declined", isOrganizer: false },
    ],
  });
  mount(<CalendarEventRoute />);
  expect(screen.getByRole("progressbar")).toBeVisible();
  expect(await screen.findByRole("heading", { name: "Standup" })).toBeVisible();
  expect(h.api.getEvent).toHaveBeenCalledWith("Standup");
  expect(screen.getByText("Friday, November 13 · 9:00 AM – 9:30 AM")).toBeVisible();
  expect(
    screen.getByText(
      "Times shown in Eastern Standard Time · Event set in Greenwich Mean Time · Tentative · Repeats",
    ),
  ).toBeVisible();
  expect(screen.getByText("Room 4")).toBeVisible();
  expect(await screen.findByText("Work")).toBeVisible();
  expect(screen.getByText("work@example.test")).toBeVisible();
  expect(screen.getByText("Updated Fri, Nov 13, 9:41 AM")).toBeVisible();
  expect(screen.getByText("10 minutes before · 1 hour 30 minutes before · At start")).toBeVisible();
  expect(screen.getByText("Organizer · Accepted")).toBeVisible();
  expect(screen.getByText("sam@example.test")).toBeVisible();
  expect(screen.getByText("Bring the roadmap.")).toBeVisible();
  expect(screen.queryByRole("button", { name: /edit|delete|save/i })).toBeNull();

  press(/Join video call/);
  await waitFor(() =>
    expect(h.replaceTab).toHaveBeenCalledWith("https://meet.example.test/standup"),
  );
  h.openURL.mockRejectedValueOnce(new Error("no handler"));
  press(/Open link/);
  await waitFor(() => expect(h.error).toHaveBeenCalledWith("Couldn’t open this link."));
});

it("is honest about all-day, cancelled, unsynced and pending-call events", async () => {
  h.params = { id: "Founders day" };
  h.api.listCalendars.mockResolvedValue([{ ...work, lastSyncedAt: null, isWritable: false }]);
  h.api.getEvent.mockResolvedValue({
    ...holiday,
    status: "cancelled",
    conferenceStatus: "pending",
  });
  const first = mount(<CalendarEventRoute />);
  expect(await screen.findByText("Friday, November 13 · All day")).toBeVisible();
  expect(screen.getByText("Cancelled")).toBeVisible();
  expect(screen.queryByText(/Times shown/)).toBeNull();
  expect(screen.getByText("The video link is still being created.")).toBeVisible();
  expect(await screen.findByText("work@example.test · Read only")).toBeVisible();
  expect(screen.getByText("Not updated yet")).toBeVisible();
  expect(screen.getByText("Source · This event may be out of date")).toBeVisible();
  // A stale source is marked by a warning-coloured glyph, not by its wording alone.
  expect(document.querySelector('[data-icon="attention"]')).toHaveAttribute(
    "data-color",
    "#89501b",
  );
  expect(document.querySelector('[data-icon="refresh"]')).toBeNull();
  first.unmount();

  h.api.listCalendars.mockResolvedValue([]);
  h.api.getEvent.mockResolvedValue({ ...lunch, conferenceStatus: "failure" });
  mount(<CalendarEventRoute />);
  expect(await screen.findByText("The video link couldn’t be created.")).toBeVisible();
  expect(screen.getByText("Calendar unavailable")).toBeVisible();
  expect(screen.getByText("This calendar is no longer connected.")).toBeVisible();
});

it("opens from the list's copy, and recovers from a missing or failed event", async () => {
  h.params = { id: "Review" };
  h.api.getEvent.mockReturnValue(new Promise(() => {}));
  const cached = mount(<CalendarEventRoute />);
  act(() => client.setQueryData(["calendar", "owner-a", 1, "events", "a", "b"], [review]));
  cached.unmount();
  const seeded = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  seeded.setQueryData(["calendar", "owner-a", 1, "events", "a", "b"], [standup, review]);
  const view = render(
    <QueryClientProvider client={seeded}>
      <CalendarEventRoute />
    </QueryClientProvider>,
  );
  expect(screen.getByRole("heading", { name: "Review" })).toBeVisible();
  view.unmount();

  h.api.getEvent.mockReset().mockRejectedValueOnce(new Error("gone")).mockResolvedValue(review);
  mount(<CalendarEventRoute />);
  press(await screen.findByText("Retry loading").then(() => "Retry loading"));
  expect(await screen.findByRole("heading", { name: "Review" })).toBeVisible();
  cleanup();

  h.params = {};
  mount(<CalendarEventRoute />);
  expect(screen.getByText("This event is no longer available.")).toBeVisible();
  expect(h.api.getEvent).toHaveBeenCalledTimes(2);
  cleanup();

  h.params = { id: "Review" };
  h.api.getEvent
    .mockReset()
    .mockRejectedValue(
      new ApiClientError({ code: "not_found", message: "Event not found", status: 404 }),
    );
  const deleted = new QueryClient({ defaultOptions: { queries: { retry: 2, retryDelay: 0 } } });
  render(
    <QueryClientProvider client={deleted}>
      <CalendarEventRoute />
    </QueryClientProvider>,
  );
  expect(await screen.findByText("This event is no longer available.")).toBeVisible();
  expect(screen.queryByText("Retry loading")).toBeNull();
  expect(h.api.getEvent).toHaveBeenCalledTimes(1);
});

it("says an event that was open is gone once it is deleted elsewhere", async () => {
  h.params = { id: "Standup" };
  mount(<CalendarEventRoute />);
  expect(await screen.findByRole("heading", { name: "Standup" })).toBeVisible();
  // Losing the connection says nothing about the event, so it stays.
  h.api.getEvent.mockRejectedValue(new TypeError("Network request failed"));
  await act(() => client.refetchQueries({ queryKey: ["calendar", "owner-a", 1, "event"] }));
  expect(screen.getByRole("heading", { name: "Standup" })).toBeVisible();

  h.api.getEvent.mockRejectedValue(
    new ApiClientError({ code: "not_found", message: "Event not found.", status: 404 }),
  );
  await act(() => client.refetchQueries({ queryKey: ["calendar", "owner-a", 1, "event"] }));
  expect(await screen.findByText("This event is no longer available.")).toBeVisible();
  expect(screen.queryByRole("heading", { name: "Standup" })).toBeNull();
});

it("keeps hybrid event detail available when directions cannot open", async () => {
  h.params = { id: "Standup" };
  h.api.getEvent.mockResolvedValue({
    ...standup,
    conferenceUrl: "https://meet.example.test/standup",
    location: "Room 4",
  });
  vi.mocked(window.open).mockReturnValueOnce(null);
  mount(<CalendarEventRoute />);
  await screen.findByRole("button", { name: /Directions/ });
  expect(screen.getByRole("button", { name: /Join video call/ })).toBeVisible();
  press(/Directions/);
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Allow popups to open this link.", expect.anything()),
  );
  expect(screen.queryByText("Couldn’t open directions.")).toBeNull();
  expect(screen.getByRole("heading", { name: "Standup" })).toBeVisible();
});

it("keeps the place, call and directions one tap away offline", async () => {
  h.params = { id: "Standup" };
  h.api.getEvent.mockResolvedValue({
    ...standup,
    location: "Room 4",
    conferenceUrl: "https://meet.example.test/standup",
  });
  mount(<CalendarEventRoute />);
  await screen.findByRole("button", { name: /Directions/ });
  act(() => onlineManager.setOnline(false));
  expect(screen.getByRole("button", { name: /Join video call/ })).toBeVisible();
  expect(screen.getByRole("button", { name: /Directions/ })).toBeVisible();
  expect(screen.getByText("Room 4")).toBeVisible();
  expect(screen.getByRole("heading", { name: "Standup" })).toBeVisible();
});

it("saves a named set of calendars and shows it again in one tap", async () => {
  h.api.applyCalendarSelection.mockImplementation(async ({ selectedIds }) => {
    const rows = [work, personal, holidays].map((row) => ({
      ...row,
      isSelected: selectedIds.includes(row.id),
    }));
    h.api.listCalendars.mockResolvedValue(rows);
    return rows;
  });
  mount(<BrowserCalendar search="?view=day" />);
  await screen.findByText("2 of 3 calendars");
  press("Choose calendars");
  expect(screen.getByRole("button", { name: "Save these as Everyday" }).parentElement).toBe(
    screen.getByTestId("calendar-set-action"),
  );
  press("Save these as Everyday");
  await waitFor(() => expect(h.success).toHaveBeenCalledWith("Set saved", expect.anything()));
  fireEvent.click(screen.getByRole("checkbox", { name: "Show Work, work@example.test" }));
  await waitFor(() => expect(h.api.applyCalendarSelection).toHaveBeenCalledTimes(1));
  press("Close");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  press("Choose calendars");
  fireEvent.click(await screen.findByRole("button", { name: "Show Everyday" }));
  expect(screen.getByRole("checkbox", { name: "Show Work, work@example.test" })).toBeChecked();
  await waitFor(() =>
    expect(h.api.applyCalendarSelection).toHaveBeenLastCalledWith(
      expect.objectContaining({ selectedIds: ["work", "personal"] }),
    ),
  );
});

it("won’t show a set whose calendar is gone, and says when sets can’t be kept", async () => {
  await saveCalendarSet("owner-a", { name: "Focus", selectedIds: ["work", "gone"] });
  mount(<BrowserCalendar search="?view=day" />);
  await screen.findByText("2 of 3 calendars");
  press("Choose calendars");
  fireEvent.click(await screen.findByRole("button", { name: "Show Focus" }));
  expect(h.error).toHaveBeenCalledWith("This set needs review.", {
    description: "One of its calendars is no longer available.",
  });
  expect(h.api.applyCalendarSelection).not.toHaveBeenCalled();
});

it("leaves unreadable saved sets alone and says so", async () => {
  localStorage.setItem("calendar-sets-v1.owner-a", "broken");
  mount(<BrowserCalendar search="?view=day" />);
  await screen.findByText("2 of 3 calendars");
  press("Choose calendars");
  await waitFor(() =>
    expect(h.error.mock.calls.map(([title]) => title)).toContain("Couldn’t load saved calendars."),
  );
  press("Save these as Everyday");
  press("Save these as Everyday");
  await waitFor(() =>
    expect(h.error.mock.calls.map(([title]) => title)).toContain("Couldn’t save this set."),
  );
  expect(h.success).not.toHaveBeenCalled();
  expect(localStorage.getItem("calendar-sets-v1.owner-a")).toBe("broken");
});

it("drops the saving notice when the sheet closes first", async () => {
  mount(<BrowserCalendar search="?view=day" />);
  await screen.findByText("2 of 3 calendars");
  press("Choose calendars");
  press("Save these as Everyday");
  press("Close");
  await waitFor(() => expect(localStorage.getItem("calendar-sets-v1.owner-a")).not.toBeNull());
  await act(async () => {});
  expect(h.success).not.toHaveBeenCalled();
});

it("sends taps made during a save together, against what the server just confirmed", async () => {
  const pending = Promise.withResolvers<Calendar[]>();
  const rows = (...shown: string[]) =>
    [work, personal, holidays].map((row) => ({ ...row, isSelected: shown.includes(row.id) }));
  h.api.applyCalendarSelection
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValue(rows("holidays"));
  mount(<BrowserCalendar search="?view=day" />);
  await screen.findByText("2 of 3 calendars");
  press("Choose calendars");
  fireEvent.click(screen.getByRole("checkbox", { name: /^Show Work/ }));
  fireEvent.click(screen.getByRole("checkbox", { name: /^Show Personal/ }));
  fireEvent.click(screen.getByRole("checkbox", { name: /^Show Holidays/ }));
  expect(h.api.applyCalendarSelection).toHaveBeenCalledTimes(1);
  await act(async () => pending.resolve(rows("personal")));
  await waitFor(() => expect(h.api.applyCalendarSelection).toHaveBeenCalledTimes(2));
  expect(h.api.applyCalendarSelection).toHaveBeenLastCalledWith({
    expected: [
      { id: "work", isSelected: false },
      { id: "personal", isSelected: true },
      { id: "holidays", isSelected: false },
    ],
    selectedIds: ["holidays"],
  });
});

it.each(["success", "lost acknowledgment"])(
  "finishes saving a tap before Done closes the sheet, through %s",
  async (outcome) => {
    const pending = Promise.withResolvers<Calendar[]>();
    h.api.applyCalendarSelection.mockReturnValue(pending.promise);
    mount(<BrowserCalendar search="?view=day" />);
    await screen.findByText("2 of 3 calendars");
    press("Choose calendars");
    fireEvent.click(screen.getByRole("checkbox", { name: "Show Work, work@example.test" }));
    press("Close");
    expect(screen.getByRole("dialog")).toBeVisible();
    const confirmed = [work, personal, holidays].map((row) => ({
      ...row,
      isSelected: row.id !== "work",
    }));
    h.api.listCalendars.mockResolvedValue(confirmed);
    await act(async () => {
      if (outcome === "success") pending.resolve(confirmed);
      else pending.reject(new Error("lost response"));
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(client.getQueryData(["settings", "owner-a", 1, "calendar-sources"])).toEqual(confirmed);
    if (outcome === "success") expect(h.error).not.toHaveBeenCalled();
    else
      expect(h.error).toHaveBeenCalledWith(
        "Couldn’t confirm which calendars are shown.",
        expect.anything(),
      );
  },
);

it.each(["Day", "Agenda", "Week"])(
  "recovers %s after lost Apply and failed source reconciliation without a repeat write",
  async (view) => {
    if (view === "Week") {
      const parsed = parseCalendarDestination(
        "/calendar",
        new URLSearchParams("view=week&date=2026-11-13"),
      );
      if (parsed?.status !== "valid") throw new Error("Bad fixture route");
      mount(
        <BrowserCalendarGrid
          view="Week"
          destination={parsed.destination}
          includeWeekends
          navigate={vi.fn()}
        />,
      );
    } else {
      mount(<BrowserCalendar search={`?view=${view.toLowerCase()}`} />);
    }
    await screen.findByRole("button", { name: /^Review/ });
    press("Choose calendars");
    h.api.applyCalendarSelection.mockRejectedValue(new Error("lost acknowledgment"));
    h.api.listCalendars.mockRejectedValue(new Error("source offline"));
    fireEvent.click(screen.getByRole("checkbox", { name: "Show Work, work@example.test" }));
    await waitFor(() =>
      expect(h.error).toHaveBeenCalledWith(
        "Couldn’t confirm which calendars are shown.",
        expect.anything(),
      ),
    );
    press("Close");
    expect(screen.queryByRole("button", { name: /^Review/ })).toBeNull();
    expect(screen.queryByText("Room 4")).toBeNull();
    expect(screen.queryByRole("button", { name: /Join|Directions/ })).toBeNull();
    const retry = await screen.findByRole("button", { name: "Retry loading" });
    h.api.listEvents.mockClear();
    fireEvent.click(retry);
    await waitFor(() => expect(h.api.listCalendars).toHaveBeenCalled());
    expect(h.api.listEvents).not.toHaveBeenCalled();
    expect(screen.queryByText(/No free time|Nothing scheduled/)).toBeNull();
    h.api.listCalendars.mockResolvedValue([{ ...work, isSelected: false }, personal, holidays]);
    h.api.listEvents.mockResolvedValue([
      { ...review, id: "personal-check", calendarId: "personal", title: "Personal check" },
    ]);
    fireEvent.click(await screen.findByRole("button", { name: "Retry loading" }));
    await screen.findByRole("button", { name: /^Personal check/ });
    expect(screen.queryByRole("button", { name: /^Review/ })).toBeNull();
    expect(h.api.applyCalendarSelection).toHaveBeenCalledOnce();
  },
);

it("keeps restored duration after deferred real Undo rejects rereads and blocks another shortcut", async () => {
  const original = {
    ...standup,
    id: "standalone-local",
    title: "Local appointment",
    calendarId: "personal",
    provider: "local",
    startsAt: "2026-11-13T14:00:00.000Z",
    endsAt: "2026-11-13T15:00:00.000Z",
    blocks: [],
    attendees: [],
    sourceCalendarIds: ["personal"],
    updatedAt: "2026-11-12T10:00:00.000Z",
  };
  h.api.listEvents.mockResolvedValue([original]);
  const parsed = parseCalendarDestination(
    "/calendar",
    new URLSearchParams("view=week&date=2026-11-13"),
  );
  if (parsed?.status !== "valid") throw new Error("Fixture route");
  mount(
    <BrowserCalendarGrid
      view="Week"
      destination={parsed.destination}
      includeWeekends
      navigate={vi.fn()}
    />,
  );
  const target = await screen.findByRole("button", { name: /^Local appointment,/ });
  const resized = {
    ...original,
    endsAt: "2026-11-13T15:15:00.000Z",
    updatedAt: "2026-11-13T15:00:00.000Z",
  };
  h.api.updateEvent.mockResolvedValueOnce(resized);
  h.api.listEvents.mockResolvedValue([resized]);
  await act(async () => {
    target.focus();
    fireEvent.keyDown(target, { key: "ArrowDown", altKey: true, shiftKey: true });
  });
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Duration changed", expect.anything()),
  );
  await waitFor(() => expect(h.api.listEvents).toHaveBeenCalledTimes(2));
  const undo = h.success.mock.calls.find(([title]) => title === "Duration changed")?.[1].action
    .onClick;
  const pending = Promise.withResolvers<typeof original>();
  h.api.updateEvent.mockReturnValueOnce(pending.promise);
  h.api.listEvents.mockRejectedValue(new Error("actual reread offline"));
  await act(async () => {
    undo();
  });
  expect(h.api.updateEvent).toHaveBeenCalledTimes(2);
  await act(async () =>
    fireEvent.keyDown(target, { key: "ArrowDown", altKey: true, shiftKey: true }),
  );
  expect(h.api.updateEvent).toHaveBeenCalledTimes(2);
  expect(target.getAttribute("aria-label")).toContain("10:15 AM");
  await act(async () => {
    pending.resolve({ ...original, updatedAt: "2026-11-13T16:00:00.000Z" });
  });
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Duration restored", expect.anything()),
  );
  await waitFor(() => expect(h.api.listEvents).toHaveBeenCalledTimes(3));
  await waitFor(() =>
    expect(
      client
        .getQueryCache()
        .findAll({ queryKey: ["calendar", "owner-a", 1, "events"] })
        .some((query) => query.state.status === "error"),
    ).toBe(true),
  );
  expect(target.getAttribute("aria-label")).toContain("9:00 AM – 10:00 AM");
  expect(target.getAttribute("aria-label")).not.toContain("10:15 AM");
  expect(document.activeElement).toBe(target);
  expect(h.api.updateEvent).toHaveBeenCalledTimes(2);
});
