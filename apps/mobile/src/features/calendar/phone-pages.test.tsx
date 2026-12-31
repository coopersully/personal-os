// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import type { Calendar, CalendarEvent, CalendarToday } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type PropsWithChildren, type ReactNode, useEffect } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { gestureOn } from "../../../test/gestures";
import { swipe } from "../../../test/scroll";
import CalendarRoute from "../../app/(workspaces)/calendar";
import CalendarEventRoute from "../../app/calendar-event";
import CalendarEventBlocksRoute from "../../app/calendar-event-blocks";
import CalendarEventEditRoute from "../../app/calendar-event-edit";
import { useHeaderPage } from "../../components/header-page";
import { CalendarCreateScreen } from "../settings/calendar-create";
import { noAnswers, readAnswers } from "./answer-store";
import { CalendarsPage } from "./calendars-page";
import { moveEdge, YourDayScreen } from "./your-day";

/* The iPhone Calendar pages, over one fake calendar. The browser's pages have their own tests. */

vi.mock("../../components/dropdown", () => import("../../../test/dropdown"));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({
  deviceZone: null as string | null,
  timezone: "America/New_York" as string | undefined,
  stored: new Map<string, string>(),
  storageFails: false,
  params: {} as Record<string, string>,
  push: vi.fn(),
  back: vi.fn(),
  replace: vi.fn(),
  history: true,
  navigate: vi.fn(),
  openURL: vi.fn().mockResolvedValue(undefined),
  accept: vi.fn(() => true),
  error: vi.fn(),
  info: vi.fn(),
  success: vi.fn(),
  loading: vi.fn(() => "toast-1"),
  dismiss: vi.fn(),
  api: {} as Record<string, ReturnType<typeof vi.fn>>,
}));
vi.mock("react-native-gesture-handler", () => import("../../../test/gestures"));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  ScrollView: (await import("../../../test/scroll")).ScrollView,
  Platform: { OS: "ios" },
  Linking: { openURL: h.openURL },
  AppState: { addEventListener: () => ({ remove: () => {} }) },
}));
vi.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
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
vi.mock("./away", async (original) => ({
  ...(await original<typeof import("./away")>()),
  deviceTimeZone: () => h.deviceZone,
}));
vi.mock("../../components/page-bar-backdrop", () => ({ PageBarBackdrop: () => null }));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock("../../components/workspace-chrome", () => ({
  WorkspaceChrome: ({
    detail,
    children,
  }: PropsWithChildren<{
    detail: { onBack: () => void; menu?: { id: string; label: string; onPress: () => void }[] };
  }>) => (
    <>
      <button type="button" onClick={detail.onBack}>
        Back
      </button>
      {detail.menu?.map(({ id, label, onPress }) => (
        <button key={id} type="button" onClick={onPress}>
          {`Menu: ${label}`}
        </button>
      ))}
      {children}
    </>
  ),
}));
vi.mock("../../components/keyboard-avoiding-page", () => ({
  KeyboardAvoidingPage: ({ children }: PropsWithChildren) => children,
}));
vi.mock("../../components/forms/planning-picker", () => ({
  PlanningPicker: ({
    label,
    value,
    onChange,
  }: {
    label: string;
    value: string;
    onChange: (value: string) => void;
  }) => <input aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />,
}));
vi.mock("./calendar-picker", () => ({
  CalendarPicker: ({ onClose }: { onClose: () => void }) => (
    <button type="button" onClick={onClose}>
      Close sets
    </button>
  ),
}));
vi.mock("expo-router", () => ({
  router: {
    push: h.push,
    back: h.back,
    navigate: h.navigate,
    replace: h.replace,
    canGoBack: () => h.history,
  },
  useLocalSearchParams: () => h.params,
  usePreventRemove: () => () => {},
  useFocusEffect: (focus: () => undefined | (() => void)) => useEffect(focus, [focus]),
  Stack: {
    Screen: ({
      options,
    }: {
      options: {
        title?: string;
        statusBarStyle?: string;
        headerLeft?: () => ReactNode;
        headerRight?: () => ReactNode;
      };
    }) => (
      <nav aria-label={options.title} data-clock={options.statusBarStyle}>
        {options.headerLeft?.()}
        {options.headerRight?.()}
      </nav>
    ),
  },
}));
vi.mock("../../components/row-actions", () => ({
  RowActions: ({
    actions,
  }: {
    actions: readonly { id: string; label: string; onPress: () => void }[];
  }) =>
    actions.map(({ id, label, onPress }) => (
      <button key={id} type="button" onClick={onPress}>
        {`Menu: ${label}`}
      </button>
    )),
}));
vi.mock("expo-secure-store", () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1,
  getItemAsync: async (key: string) => h.stored.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => {
    if (h.storageFails) throw new Error("full");
    h.stored.set(key, value);
  },
}));
vi.mock("../auth/context", () => {
  const api = () => h.api;
  const session = { api, epoch: () => 1, acceptUserUpdate: h.accept };
  const auth = () => ({
    state: {
      user: {
        id: "owner-a",
        planningTimezone: h.timezone,
        workdayStartMinute: 540,
        workdayEndMinute: 1020,
      },
    },
    session,
  });
  return { useOptionalAuth: auth, useAuth: auth };
});
vi.mock("sonner-native", () => ({
  toast: {
    error: h.error,
    info: h.info,
    success: h.success,
    loading: h.loading,
    dismiss: h.dismiss,
  },
}));
vi.mock("../../components/icons", () => ({
  Icon: ({ name }: { name: string }) => <span data-icon={name} />,
}));
vi.mock("../../components/screen", () => ({
  Screen: ({ children }: PropsWithChildren) => <main>{children}</main>,
}));

const zone = "America/New_York";
const today = (clock: string) => `2026-12-09T${clock}:00.000Z`;
const calendar = (id: string, name: string, extra: Partial<Calendar> = {}) =>
  ({
    id,
    name,
    provider: "google",
    color: "#ffb62e",
    isSelected: true,
    isWritable: true,
    isPrimary: false,
    lastSyncedAt: today("14:41"),
    source: {
      accountLabel: "work@example.test",
      health: { state: "ready", message: null, nextSyncAt: null, recovery: null },
      remoteCalendarId: "primary",
      syncError: null,
      syncStatus: "idle",
    },
    ...extra,
  }) as Calendar;
const personal = calendar("personal", "Personal", { isPrimary: true });
const work = calendar("work", "Work");
const holidays = calendar("holidays", "Holidays", { isWritable: false });
const local = calendar("local", "Only mine", { provider: "local", source: null as never });
/** An event on the test's day, by its hours in UTC: 15:00 is 10 AM in New York. */
const event = (id: string, title: string, from: string, to: string, extra: object = {}) =>
  ({
    id,
    title,
    startsAt: today(from),
    endsAt: today(to),
    allDay: false,
    provider: "google",
    calendarId: "personal",
    timezone: zone,
    status: "confirmed",
    recurrence: [],
    location: null,
    conferenceUrl: null,
    url: null,
    notes: null,
    blocks: [],
    blockSourceEventId: null,
    attendees: [],
    reminders: [],
    updatedAt: today("10:00"),
    ...extra,
  }) as unknown as CalendarEvent;
const occurrence = (one: CalendarEvent, repeating = false) => ({
  event: one,
  startsAt: one.startsAt,
  endsAt: one.endsAt,
  repeating,
});
const dinner = event("dinner", "Dinner with Maya", "23:00", "23:45", { location: "Olmsted" });
const table = event("table", "Dinner reservation", "23:15", "23:50", {
  calendarId: "work",
  location: "Olmsted",
});
const busyCopy = event("busy", "Busy", "23:00", "23:45", {
  calendarId: "work",
  notes: "Event blocked with Notion Calendar",
});

const answer = (later: CalendarEvent[] = [], values: object = {}) =>
  ({
    generatedAt: today("15:00"),
    timeZone: zone,
    date: "2026-12-09",
    next: null,
    happeningNow: [],
    later: later.map((one) => occurrence(one)),
    allDay: [],
    nothingLeft: !later.length,
    ahead: { from: "2026-12-10", through: "2026-12-12", tasksIncluded: true, items: [] },
    freeTime: {
      coverage: { complete: true, reasons: [] },
      window: { startsAt: today("15:00"), endsAt: today("22:00") },
      blocks: [{ startsAt: today("18:00"), endsAt: today("22:00"), minutes: 240 }],
      totalMinutes: 240,
      minimumBlockMinutes: 15,
      countedCalendarIds: ["work"],
      othersCalendars: [],
      unexpandedRepeatingEvents: 0,
    },
    checks: {
      meals: [],
      overload: null,
      mustDos: { included: true, tasks: [], estimatedMinutes: 0, unestimated: 0, freeMinutes: 0 },
    },
    ...values,
  }) as unknown as CalendarToday;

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
const button = (name: string | RegExp) => screen.findByRole("button", { name });
const press = async (name: string | RegExp) => fireEvent.click(await button(name));
const heading = (name: string | RegExp) => screen.findByRole("heading", { name });
const saved = () => readAnswers("owner-a");
/** Presses Undo on the newest toast that offers it. */
const undo = () => {
  const options = h.success.mock.calls.at(-1)?.[1] as { action: { onClick: () => void } };
  options.action.onClick();
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(today("15:00"))); // 10 AM in New York
  vi.clearAllMocks();
  h.stored.clear();
  h.storageFails = false;
  h.history = true;
  h.deviceZone = null;
  h.timezone = zone;
  h.params = {};
  const reply = (value: unknown) => vi.fn().mockResolvedValue(value);
  h.api = {
    listEvents: reply([]),
    listEventCopies: reply([]),
    listCalendars: reply([personal, work, holidays]),
    listCalendarAgentEvents: reply({ events: [] }),
    listAppearances: reply([]),
    listRituals: reply({ rituals: [] }),
    listTaskWorkspace: reply([]),
    getCalendarToday: reply(answer()),
    getWorkspaceSettings: reply({
      workspace: "calendar",
      preferences: { weekStartsOn: "sunday", defaultEventDurationMinutes: 30 },
    }),
    getDomainProfile: reply({ status: "draft", preferences: {} }),
    getEvent: vi.fn(async (id: string) => [dinner, table, busyCopy].find((one) => one.id === id)),
    checkCalendarTime: reply({ state: "free" }),
    createEvent: vi.fn(async (input) => ({ ...dinner, ...input, id: "made" })),
    updateEvent: vi.fn(async (id, input) => ({ ...dinner, ...input, id, updatedAt: "later" })),
    deleteEvent: reply(undefined),
    undoCalendarAgentEvent: reply({}),
    applyCalendarSelection: vi.fn(async ({ selectedIds }: { selectedIds: string[] }) =>
      [personal, work, holidays].map((one) => ({
        ...one,
        isSelected: selectedIds.includes(one.id),
      })),
    ),
    createCalendar: reply({ id: "new" }),
    setAppearance: reply({}),
    updateUser: vi.fn(async (input) => ({ id: "owner-a", ...input })),
  };
});
afterEach(() => {
  cleanup();
  client?.clear();
  vi.useRealTimers();
});

/* Next's questions. */

it("asks whether two alike events are one, keeps the answer, and takes it back", async () => {
  h.api.listEvents = vi.fn().mockResolvedValue([dinner, table]);
  h.api.listEventCopies = vi.fn().mockResolvedValue([{ eventId: "dinner", copies: [busyCopy] }]);
  h.api.getCalendarToday = vi.fn().mockResolvedValue(answer([dinner, table]));
  mount(<CalendarRoute />);
  expect(await screen.findByText(/^Is this one dinner or two\? I merge/)).toBeVisible();
  expect(screen.getByText("They overlap, and both are at Olmsted.")).toBeVisible();
  await press(/ and .*See both events$/);
  await press("Dinner reservation, Wed 6:15 PM, Work");
  expect(h.push).toHaveBeenLastCalledWith({ pathname: "/calendar-event", params: { id: "table" } });
  // What was merged without asking is listed, and opens in place.
  expect(screen.getByText("1 “Busy” copy")).toBeVisible();
  expect(screen.getByText("From Notion Calendar")).toBeVisible();
  await press("Show 1 “Busy” copy");
  expect(await button("Hide 1 “Busy” copy")).toBeVisible();
  await press(/^Same one:/);
  await waitFor(() => expect(h.success).toHaveBeenCalledWith("Shown as one", expect.anything()));
  expect(Object.values((await saved()).pairs)).toEqual(["same"]);
  await waitFor(() => expect(screen.queryByText("Dinner reservation")).toBeNull());
  undo();
  expect(await screen.findByText(/^Is this one dinner or two\? I merge/)).toBeVisible();
  expect((await saved()).pairs).toEqual({});
  await press(/^Keep both:/);
  await waitFor(async () => expect(Object.values((await saved()).pairs)).toEqual(["different"]));
});

it("lets an event about to start keep the headline over a question", async () => {
  const soon = event("soon", "Standup", "15:20", "15:40");
  h.api.listEvents = vi.fn().mockResolvedValue([dinner, table, soon]);
  h.api.getCalendarToday = vi.fn().mockResolvedValue(
    answer([dinner, table], {
      next: { occurrence: occurrence(soon), startsInMinutes: 20, joinUrl: null },
    }),
  );
  mount(<CalendarRoute />);
  expect(await heading("Standup in 20 minutes")).toBeVisible();
  expect(screen.getByText("Same dinner?")).toBeVisible();
});

it("doesn’t cover a question that could change the event about to start", async () => {
  const soon = event("soon", "Dinner with Maya", "15:20", "16:00", { location: "Olmsted" });
  const twin = event("twin", "Dinner reservation", "15:30", "16:10", {
    calendarId: "work",
    location: "Olmsted",
  });
  h.api.listEvents = vi.fn().mockResolvedValue([soon, twin]);
  h.api.getCalendarToday = vi.fn().mockResolvedValue(
    answer([twin], {
      next: { occurrence: occurrence(soon), startsInMinutes: 20, joinUrl: null },
    }),
  );
  mount(<CalendarRoute />);
  expect(await screen.findByText("Same dinner?")).toBeVisible();
  expect(screen.getByText(/^Dinner with Maya in 20 minutes/)).toBeVisible();
  expect(screen.queryByTestId("page-summary")).toBeNull();
});

const deck = { id: "deck", title: "Finish deck", dueAt: today("23:30"), estimateMinutes: 120 };
const withDeck = () =>
  answer([dinner], {
    checks: { ...answer().checks, mustDos: { included: true, tasks: [deck] } },
  });

it("offers the free gap before a clash, adds it on Yes, and takes it off with Undo", async () => {
  h.api.listEvents = vi.fn().mockResolvedValue([dinner]);
  h.api.getCalendarToday = vi.fn().mockResolvedValue(withDeck());
  mount(<CalendarRoute />);
  expect(
    await screen.findByText(
      /^Dinner with Maya runs into “Finish deck”\. It’s due at 6:30\. You have time before\./,
    ),
  ).toBeVisible();
  expect(screen.getByText("You’d be done before Dinner with Maya at 6.")).toBeVisible();
  await press(/^Hold it:/);
  await waitFor(() =>
    expect(h.api.createEvent).toHaveBeenCalledWith({
      calendarId: "personal",
      title: "Finish deck",
      startsAt: today("20:00"),
      endsAt: today("22:00"),
      timezone: zone,
    }),
  );
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Held time for Finish deck", expect.anything()),
  );
  undo();
  await waitFor(() =>
    expect(h.api.deleteEvent).toHaveBeenCalledWith("made", {
      expectedUpdatedAt: dinner.updatedAt,
    }),
  );
});

it("doesn’t offer a declined gap again, and needs a calendar it can write to", async () => {
  h.api.listEvents = vi.fn().mockResolvedValue([dinner]);
  h.api.listCalendars = vi.fn().mockResolvedValue([holidays]);
  h.api.getCalendarToday = vi.fn().mockResolvedValue(withDeck());
  mount(<CalendarRoute />);
  await press(/^Hold it:/);
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Decision access required", expect.anything()),
  );
  await press(/^Don’t hold:/);
  await waitFor(async () => expect((await saved()).declined).toHaveLength(1));
  expect(await heading(/^Dinner with Maya in/)).toBeVisible();
  undo();
  await waitFor(async () => expect((await saved()).declined).toEqual([]));
});

it("moves an event that is only yours, and says when it couldn’t", async () => {
  const review = event("review", "Review", "19:00", "20:00", {
    attendees: [{ email: "sam@example.test" }],
  });
  const gym = event("gym", "Gym", "19:30", "20:30", { provider: "local" });
  h.api.listEvents = vi.fn().mockResolvedValue([review, gym]);
  h.api.getCalendarToday = vi.fn().mockResolvedValue(answer([review, gym]));
  h.api.updateEvent = vi
    .fn()
    .mockRejectedValueOnce(new TypeError("Network request failed"))
    .mockImplementation(async (id, input) => ({ ...gym, ...input, id, updatedAt: "later" }));
  mount(<CalendarRoute />);
  expect(await screen.findByText(/^Gym runs into Review\./)).toBeVisible();
  await press(/^Move it:/);
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Couldn’t confirm this decision. You can retry.",
      expect.anything(),
    ),
  );
  await press(/^Move it:/);
  await waitFor(() => expect(h.success).toHaveBeenCalledWith("Moved Gym", expect.anything()));
  expect(h.api.updateEvent).toHaveBeenLastCalledWith("gym", {
    startsAt: today("18:00"),
    endsAt: today("19:00"),
    expectedUpdatedAt: gym.updatedAt,
  });
  undo();
  await waitFor(() =>
    expect(h.api.updateEvent).toHaveBeenLastCalledWith("gym", {
      startsAt: gym.startsAt,
      endsAt: gym.endsAt,
      expectedUpdatedAt: "later",
    }),
  );
});

it("offers to hide what is at home while the phone keeps another time", async () => {
  h.deviceZone = "America/Chicago";
  const maybe = event("maybe", "Coffee", "23:55", "23:59", { status: "tentative" });
  h.api.listEvents = vi.fn().mockResolvedValue([dinner, maybe]);
  h.api.getCalendarToday = vi.fn().mockResolvedValue(answer([dinner, maybe]));
  mount(<CalendarRoute />);
  expect(
    await screen.findByText(/^You’re on Central time\. Times now show in Central\./),
  ).toBeVisible();
  expect(screen.getByText("Hide New York events while you’re away?")).toBeVisible();
  expect(screen.getByText("Coffee is still tentative")).toBeVisible();
  await press("Waiting to be confirmed");
  expect(h.push).toHaveBeenLastCalledWith({ pathname: "/calendar-event", params: { id: "maybe" } });
  await press(/^Hide 1:/);
  await waitFor(async () =>
    expect((await saved()).away).toEqual({
      zone: "America/Chicago",
      hide: { home: zone, since: today("15:00"), until: null },
    }),
  );
  await waitFor(() => expect(screen.queryByText(/Dinner with Maya/)).toBeNull());
  expect(screen.getByText("Times show in Central, where your phone is.")).toBeVisible();
  // Something added at home later is hidden too.
  h.api.listEvents = vi
    .fn()
    .mockResolvedValue([
      dinner,
      maybe,
      event("late", "Choir", "23:30", "23:40", { location: "Chapel" }),
    ]);
  await client.invalidateQueries({ queryKey: ["calendar"] });
  await press("Agenda");
  expect(await button(/^Coffee/)).toBeVisible();
  expect(screen.queryByText("Choir")).toBeNull();
  await press("Next");
  // Hiding stays reversible after the toast is gone.
  await press("Menu: Show what you hid while away");
  await waitFor(async () => expect((await saved()).away?.hide).toBeNull());
  expect(await heading(/^Dinner with Maya in/)).toBeVisible();
});

it("keeps a nohmi all-day event on its own dates while the phone keeps another time", async () => {
  h.deviceZone = "America/Los_Angeles";
  const trip = event("trip", "Conference", "15:00", "15:00", {
    provider: "local",
    calendarId: "local",
    allDay: true,
    status: "tentative",
    // Thursday, between New York midnights.
    startsAt: "2026-12-10T05:00:00.000Z",
    endsAt: "2026-12-11T05:00:00.000Z",
  });
  h.api.listCalendars = vi.fn().mockResolvedValue([personal, local]);
  h.api.listEvents = vi.fn().mockResolvedValue([trip]);
  mount(<CalendarRoute />);
  await press("Agenda");
  expect(
    await screen.findAllByRole("button", { name: /^Conference, All day, Tentative/ }),
  ).toHaveLength(1);
  cleanup();

  await openEvent(trip);
  expect(screen.getByText(/^Thursday, December 10 · All day/)).toBeVisible();
  cleanup();

  h.params = { id: "trip" };
  mount(<CalendarEventEditRoute />);
  expect(await screen.findByLabelText("Starts")).toHaveValue("2026-12-10");
  const ends = screen.getByLabelText("Ends");
  expect(ends).toHaveValue("2026-12-10");
  fireEvent.change(ends, { target: { value: "2026-12-11" } });
  await press("Save changes");
  await waitFor(() =>
    expect(h.api.updateEvent).toHaveBeenCalledWith(
      "trip",
      expect.objectContaining({
        startsAt: "2026-12-10T05:00:00.000Z",
        endsAt: "2026-12-12T05:00:00.000Z",
        timezone: zone,
      }),
    ),
  );
});

it("counts home events in the headline until the person hides them", async () => {
  h.deviceZone = "America/Chicago";
  vi.setSystemTime(new Date(today("22:30")));
  const plan = event("plan", "Plan tomorrow", "23:50", "23:59", { location: null });
  h.api.listEvents = vi.fn().mockResolvedValue([dinner, plan]);
  h.api.getCalendarToday = vi.fn().mockResolvedValue(answer([dinner, plan]));
  mount(<CalendarRoute />);
  // Hiding it would change the answer, so the words stay on the sky until then.
  expect(await screen.findByText(/^Dinner with Maya in 30 minutes/)).toBeVisible();
  expect(screen.getByLabelText(/^Your day as a sky. Events: 2 still to come/)).toBeInTheDocument();
  await press(/^Hide 1:/);
  expect(await heading(/^Plan tomorrow in/)).toBeVisible();
});

it("hides every event it counted, however many there are", async () => {
  h.deviceZone = "America/Chicago";
  const many = Array.from({ length: 30 }, (_, index) => ({ ...dinner, id: `home-${index}` }));
  h.api.listEvents = vi.fn().mockResolvedValue(many);
  h.api.getCalendarToday = vi.fn().mockResolvedValue(answer(many));
  mount(<CalendarRoute />);
  await press(/^Hide 30:/);
  await waitFor(() => expect(h.success).toHaveBeenCalledWith("Hid 30 events", expect.anything()));
  await waitFor(() => expect(screen.queryByText(/Dinner with Maya/)).toBeNull());
});

it("says when the day leaves no room for a meal or a break", async () => {
  const meal = (name: string, from: string, to: string, hasRoom = false) => ({
    meal: name,
    window: { startsAt: today(from), endsAt: today(to) },
    hasRoom,
  });
  const checks = {
    ...answer().checks,
    meals: [
      meal("breakfast", "12:00", "14:00"),
      meal("lunch", "16:30", "19:00"),
      meal("dinner", "22:30", "23:30", true),
    ],
    overload: { startsAt: today("16:00"), endsAt: today("20:00"), minutes: 240 },
  };
  h.api.getCalendarToday = vi.fn().mockResolvedValue(answer([], { checks }));
  mount(<CalendarRoute />);
  expect(await screen.findByText("No room for lunch")).toBeVisible();
  expect(screen.getByText("11:30 AM to 2:00 PM")).toBeVisible();
  expect(screen.getByText("4 hr with no break")).toBeVisible();
  expect(screen.queryByText(/No room for (breakfast|dinner)/)).toBeNull();
  cleanup();
  const { freeTime } = answer();
  h.api.getCalendarToday = vi.fn().mockResolvedValue(
    answer([], {
      checks,
      freeTime: { ...freeTime, coverage: { complete: false, reasons: ["stale"] } },
    }),
  );
  mount(<CalendarRoute />);
  expect(await screen.findByText(/Free time is unconfirmed/)).toBeVisible();
  expect(screen.queryByText("No room for lunch")).toBeNull();
});

it("folds a routine, and lists what was added from Mail with Undo", async () => {
  const block = (id: string, from: string, to: string) =>
    occurrence(event(id, "Reset", from, to), true);
  h.api.getCalendarToday = vi.fn().mockResolvedValue(
    answer([], {
      next: {
        occurrence: occurrence(event("standup", "Standup", "15:30", "15:45")),
        startsInMinutes: 30,
        joinUrl: null,
      },
      later: [occurrence(dinner), block("one", "16:30", "16:45"), block("two", "19:00", "19:15")],
    }),
  );
  const added = (id: string, title: string, startsAt: string, extra = {}) => ({
    id,
    title,
    startsAt,
    endsAt: "2026-12-12T00:00:00.000Z",
    status: "added",
    createdAt: today("12:00"),
    evidence: { summary: "From your booking email" },
    ...extra,
  });
  h.api.listCalendarAgentEvents = vi.fn().mockResolvedValue({
    events: [
      added("a", "Pottery class", "2026-12-11T23:00:00.000Z"),
      added("b", "Haircut", today("21:00")),
      added("c", "Old one", today("21:00"), { createdAt: "2026-12-01T12:00:00.000Z" }),
      added("d", "Undone", today("21:00"), { status: "undone" }),
    ],
  });
  mount(<CalendarRoute />);
  expect(await screen.findByText("Reset, 2 times")).toBeVisible();
  expect(screen.getByText("Your routine, 11:30 and 2:00")).toBeVisible();
  await press(/^Reset, 2 times/);
  expect(h.push).toHaveBeenLastCalledWith({ pathname: "/calendar-event", params: { id: "one" } });
  expect(await screen.findByText("Pottery class, Fri 6:00")).toBeVisible();
  expect(screen.getByText("Haircut, 4:00")).toBeVisible();
  expect(screen.queryByText(/Old one|Undone/)).toBeNull();
  await press("Undo Pottery class");
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Removed Pottery class", { id: "toast-1" }),
  );
  h.api.undoCalendarAgentEvent = vi.fn().mockRejectedValue(new Error("offline"));
  await press("Undo Haircut");
  await waitFor(() => expect(h.error).toHaveBeenCalledWith("Couldn’t undo", expect.anything()));
});

it("counts a family's event as the next thing on the day, drawn as an outline", async () => {
  const theirs = { ...dinner, calendarId: "holidays" };
  const plan = event("plan", "Plan tomorrow", "23:50", "23:59");
  h.api.listEvents = vi.fn().mockResolvedValue([theirs, plan]);
  h.api.getCalendarToday = vi.fn().mockResolvedValue(
    answer([], {
      next: { occurrence: occurrence(plan), startsInMinutes: 530, joinUrl: null },
      later: [{ ...occurrence(theirs), countsAsNext: false }],
    }),
  );
  mount(<CalendarRoute />);
  expect(await heading(/^Dinner with Maya in/)).toBeVisible();
  expect(screen.getByLabelText(/^Your day as a sky. Events: 2 still to come/)).toBeInTheDocument();
  expect(document.querySelectorAll('rect[stroke-width="1.5"]')).toHaveLength(1);
  expect(screen.getByRole("button", { name: /^Plan tomorrow/ })).toBeVisible();
});

/* Day and Agenda. */

const pan = (element: Element, kind?: "pan" | "pinch") => gestureOn(element, kind);
const place = (x: number, y: number) => ({ absoluteX: 200, absoluteY: 300, x, y });

it("shows a day as 24 hours with all day above them, and adds with one tap", async () => {
  const gone = event("gone", "Early run", "11:00", "12:00");
  const lunch = event("lunch", "Lunch", "18:00", "19:00", { location: "Cafe" });
  const trip = event("trip", "Sam in town", "05:00", "05:00", {
    allDay: true,
    endsAt: "2026-12-10T05:00:00.000Z",
  });
  h.api.listEvents = vi.fn().mockResolvedValue([gone, lunch, trip, dinner, table]);
  h.api.listEventCopies = vi
    .fn()
    .mockResolvedValue([{ eventId: "lunch", copies: [{ ...busyCopy, id: "x" }] }]);
  mount(<CalendarRoute />);
  await press("Day");
  expect(await button("Wednesday, December 9, today, 5 events")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(await button("Lunch, 1:00 PM – 2:00 PM, Personal, also on Work")).toBeVisible();
  expect(screen.getByText("1:00 · Cafe · also on Work")).toBeVisible();
  expect(await button(/^Dinner with Maya,.*overlaps another event$/)).toBeVisible();
  expect(screen.getByRole("button", { name: "Sam in town, All day, Personal" })).toBeVisible();
  expect(screen.getByTestId("calendar-now-line")).toBeInTheDocument();
  await press(/^Early run/);
  expect(h.push).toHaveBeenLastCalledWith({ pathname: "/calendar-event", params: { id: "gone" } });
  await press("Add an event on Wednesday, December 9");
  expect(h.push).toHaveBeenLastCalledWith({
    pathname: "/calendar-event-edit",
    params: { day: "2026-12-09", time: "09:00" },
  });
  await press("New event");
  expect(h.push).toHaveBeenLastCalledWith({
    pathname: "/calendar-event-edit",
    params: { day: "2026-12-09" },
  });
});

it("draws a new event with a hold and a drag, and gives its length to the editor", async () => {
  mount(<CalendarRoute />);
  await press("Day");
  const empty = await button("Add an event on Wednesday, December 9");
  act(() => pan(empty).onActivate?.(place(100, 14 * 60)));
  expect(screen.getByTestId("calendar-drawn-event")).toHaveTextContent("2:00 to 2:30");
  act(() => pan(empty).onUpdate?.(place(100, 15.5 * 60)));
  expect(screen.getByTestId("calendar-drawn-event")).toHaveTextContent("2:00 to 3:30");
  act(() => pan(empty).onDeactivate?.({ ...place(100, 15.5 * 60), canceled: false }));
  expect(h.push).toHaveBeenLastCalledWith({
    pathname: "/calendar-event-edit",
    params: { day: "2026-12-09", time: "14:00", minutes: "90" },
  });
  expect(screen.queryByTestId("calendar-drawn-event")).toBeNull();
  // Letting go is not also a tap on the hour below.
  h.push.mockClear();
  fireEvent.click(empty);
  expect(h.push).not.toHaveBeenCalled();
  // The page took the finger back, so nothing was drawn.
  act(() => pan(empty).onActivate?.(place(100, 60)));
  act(() => pan(empty).onDeactivate?.({ ...place(100, 120), canceled: true }));
  expect(h.push).not.toHaveBeenCalled();
});

it("moves an event that is held and dragged, with Undo, and leaves repeating ones alone", async () => {
  const lunch = event("lunch", "Lunch", "18:00", "19:00");
  const standup = event("standup", "Standup", "15:00", "15:30", {
    recurrence: ["RRULE:FREQ=DAILY"],
  });
  h.api.listEvents = vi.fn().mockResolvedValue([lunch, standup]);
  mount(<CalendarRoute />);
  await press("Week");
  const row = await button(/^Lunch/);
  expect(pan(await button(/^Standup/)).enabled).toBe(false);
  act(() => pan(row).onActivate?.({}));
  act(() => pan(row).onUpdate?.({ translationX: 60, translationY: -60 }));
  expect(row).toHaveTextContent("12:00");
  await act(async () =>
    pan(row).onDeactivate?.({ translationX: 60, translationY: -60, canceled: false }),
  );
  await waitFor(() =>
    expect(h.api.updateEvent).toHaveBeenCalledWith(
      "lunch",
      expect.objectContaining({
        startsAt: "2026-12-10T17:00:00.000Z",
        endsAt: "2026-12-10T18:00:00.000Z",
      }),
    ),
  );
  await waitFor(() => expect(h.success).toHaveBeenCalledWith("Event moved", expect.anything()));
  h.push.mockClear();
  // A finger the page took back moves nothing.
  act(() => pan(row).onActivate?.({}));
  act(() => pan(row).onDeactivate?.({ translationX: 0, translationY: 90, canceled: true }));
  expect(h.api.updateEvent).toHaveBeenCalledTimes(1);
});

it("opens the editor when an event is dragged to a time the clocks skip", async () => {
  vi.setSystemTime(new Date("2026-03-08T15:00:00.000Z"));
  h.api.listEvents = vi.fn().mockResolvedValue([
    event("early", "Early flight", "", "", {
      startsAt: "2026-03-08T06:00:00.000Z",
      endsAt: "2026-03-08T06:30:00.000Z",
    }),
  ]);
  mount(<CalendarRoute />);
  await press("Day");
  const row = await button(/^Early flight/);
  act(() => pan(row).onActivate?.({}));
  act(() => pan(row).onDeactivate?.({ translationX: 0, translationY: 60, canceled: false }));
  expect(h.push).toHaveBeenLastCalledWith({
    pathname: "/calendar-event-edit",
    params: { id: "early" },
  });
  expect(h.api.updateEvent).not.toHaveBeenCalled();
});

it("zooms between Day, Week and Month with a pinch", async () => {
  h.api.listEvents = vi.fn().mockResolvedValue([dinner]);
  mount(<CalendarRoute />);
  await press("Day");
  const pinch = async (scale: number, canceled = false) => {
    const page =
      screen.queryByTestId("calendar-hours") ?? (await screen.findByTestId("calendar-months"));
    act(() => pan(page, "pinch").onDeactivate?.({ scale, canceled }));
  };
  await button(/^Dinner with Maya/);
  await pinch(0.5, true);
  expect(await button("Wednesday, December 9, choose a date")).toBeVisible();
  await pinch(0.5);
  expect(await button("Dec 6 – 12, choose a date")).toBeVisible();
  await pinch(0.5);
  expect(await button("December 2026, choose a date")).toBeVisible();
  await pinch(0.5);
  expect(await button("December 2026, choose a date")).toBeVisible();
  await pinch(1.6);
  expect(await button("Dec 6 – 12, choose a date")).toBeVisible();
});

it("turns days, weeks and months with a swipe", async () => {
  const turn = async (testID: string, by: 1 | -1) => {
    const page = await screen.findByTestId(testID);
    act(() => swipe(page, by * 390));
  };
  mount(<CalendarRoute />);
  await press("Month");
  await button("Wednesday, December 9, today");
  await turn("calendar-months", 1);
  expect(await button("January 2027, choose a date")).toBeVisible();
  // Another month opens at its first day, and today's month at today.
  expect(await button("Open Friday, January 1")).toBeVisible();
  await turn("calendar-months", -1);
  expect(await button("Open Wednesday, December 9")).toBeVisible();
  await press("Day");
  await screen.findByTestId("calendar-hours-pages");
  await turn("calendar-hours-pages", 1);
  expect(await button("Thursday, December 10, choose a date")).toBeVisible();
  await press("Week");
  await screen.findByTestId("calendar-hours-pages");
  await turn("calendar-hours-pages", 1);
  expect(await button("Dec 13 – 19, choose a date")).toBeVisible();
  await press("Day");
  await turn("calendar-week-head", -1);
  expect(await button("Thursday, December 10, choose a date")).toBeVisible();
});

it("keeps a tap, a cancelled hold and an unmoved event from changing anything", async () => {
  h.api.listEvents = vi.fn().mockResolvedValue([dinner]);
  h.api.updateEvent = vi.fn();
  mount(<CalendarRoute />);
  await press("Week");
  const held = await button(/^Dinner with Maya/);
  const at = { absoluteX: 200, absoluteY: 300, translationX: 0 };
  act(() => {
    pan(held).onActivate?.(at);
    pan(held).onUpdate?.({ ...at, translationY: 60 });
    pan(held).onDeactivate?.({ ...at, translationY: 60, canceled: true });
  });
  // Far enough to be a drag, and too short for a quarter of an hour.
  act(() => {
    pan(held).onActivate?.(at);
    pan(held).onDeactivate?.({ ...at, translationY: 7, canceled: false });
  });
  expect(h.api.updateEvent).not.toHaveBeenCalled();
  const empty = await button("Add an event on Wednesday, December 9");
  act(() => {
    pan(empty).onActivate?.(place(20, 600));
    pan(empty).onDeactivate?.({ ...place(20, 660), canceled: true });
  });
  expect(h.push).not.toHaveBeenCalled();
});

it("shows a month with the chosen day below it, which a second tap opens", async () => {
  h.api.listEvents = vi.fn().mockResolvedValue([
    dinner,
    event("next", "Choir", "", "", {
      startsAt: "2026-12-10T23:00:00.000Z",
      endsAt: "2026-12-11T00:00:00.000Z",
    }),
  ]);
  mount(<CalendarRoute />);
  await press("Month");
  expect(await button(/^Dinner with Maya/)).toBeVisible();
  await press("Thursday, December 10, 1 event");
  expect(await button(/^Choir/)).toBeVisible();
  expect(screen.queryByRole("button", { name: /^Dinner with Maya/ })).toBeNull();
  await press("Friday, December 11");
  expect(await screen.findByText("Nothing scheduled.")).toBeVisible();
  await press("Friday, December 11");
  expect(await screen.findByTestId("calendar-hours")).toBeInTheDocument();
  expect(await button("Friday, December 11, choose a date")).toBeVisible();
  await press("Month");
  await press("Open Friday, December 11");
  expect(await screen.findByTestId("calendar-hours")).toBeInTheDocument();
});

it("stacks a week's all-day events and counts the ones that don't fit", async () => {
  const days = (id: string, from: number, to: number) =>
    event(id, id, "", "", {
      allDay: true,
      startsAt: `2026-12-${String(from).padStart(2, "0")}T05:00:00.000Z`,
      endsAt: `2026-12-${String(to + 1).padStart(2, "0")}T05:00:00.000Z`,
    });
  h.api.listEvents = vi
    .fn()
    .mockResolvedValue([
      days("Trip", 7, 9),
      days("Fair", 9, 9),
      days("Visit", 9, 10),
      days("Rent", 9, 9),
    ]);
  mount(<CalendarRoute />);
  await press("Week");
  await press("Trip, All day, Mon, Dec 7 to Wed, Dec 9, Personal");
  expect(h.push).toHaveBeenLastCalledWith({ pathname: "/calendar-event", params: { id: "Trip" } });
  await press("2 more all day on Wednesday, December 9");
  expect(await button("Wednesday, December 9, choose a date")).toBeVisible();
  await press("Week");
  await press("Tuesday, December 8, 1 event");
  expect(await button("Tuesday, December 8, choose a date")).toBeVisible();
});

const due = (kind: "task" | "reminder", id: string, title: string) => ({
  kind,
  view: "upcoming",
  readOnly: false,
  deletedAt: null,
  record: {
    id,
    title,
    dueAt: today("21:00"),
    scheduledAt: null,
    status: "open",
    priority: "none",
    tags: [],
    updatedAt: today("10:00"),
  },
});
it.each([
  [["task"], "1 task due"],
  [["reminder", "reminder"], "2 reminders due"],
  [["task", "reminder"], "2 tasks and reminders due"],
] as const)("opens what is due in place: %s", async (kinds, words) => {
  h.api.listTaskWorkspace = vi.fn().mockResolvedValue({
    items: kinds.map((kind, index) => due(kind, `due-${index}`, `Due ${index}`)),
    nextCursor: null,
  });
  mount(<CalendarRoute />);
  await press("Day");
  expect(await screen.findByText(words)).toBeVisible();
  expect(screen.queryByText("Due 0")).toBeNull();
  await press(`Show ${words}`);
  expect(await screen.findByText("Due 0")).toBeVisible();
  await press(`Hide ${words}`);
  expect(screen.queryByText("Due 0")).toBeNull();
  await press("Agenda");
  expect(await screen.findByText("Due 0")).toBeVisible();
});

it("keeps a crowded hour, a short event and a cancelled one readable and openable", async () => {
  const at = (id: string, title: string, to: string, extra = {}) =>
    event(id, title, "18:00", to, extra);
  h.api.listEvents = vi.fn().mockResolvedValue([
    at("one", "Rehearsal", "19:00"),
    at("two", "Interview", "19:00", { status: "cancelled" }),
    at("three", "Delivery", "18:10", { calendarId: "gone" }),
    event("yesterday", "Night shift", "", "", {
      startsAt: "2026-12-10T03:00:00.000Z",
      endsAt: "2026-12-10T12:00:00.000Z",
    }),
  ]);
  mount(<CalendarRoute />);
  await press("Day");
  await press(/^Delivery, .*overlaps another event$/);
  expect(h.push).toHaveBeenLastCalledWith({ pathname: "/calendar-event", params: { id: "three" } });
  expect(await button(/^Interview/)).toBeVisible();
  // The part of a night shift that is past midnight is on the next day, from its first hour.
  await press(/^Thursday, December 10/);
  expect(await button(/^Night shift/)).toHaveTextContent("Night shift");
  // Today's line is on the page beside this one, which nothing reads aloud.
  const line = screen.getByTestId("calendar-now-line");
  expect(line.parentElement?.closest('[aria-hidden="true"]')).not.toBeNull();
});

it("says a page is loading rather than empty", async () => {
  h.api.listEvents = vi.fn().mockResolvedValue([dinner]);
  mount(<CalendarRoute />);
  await press("Day");
  await button(/^Dinner with Maya/);
  await press("Thursday, December 10");
  h.api.listEvents = vi.fn(() => new Promise(() => {}));
  await press("Agenda");
  await waitFor(() => expect(screen.getByLabelText("Loading calendar")).toBeInTheDocument());
});

it("moves between days and weeks, from the week, the month and the menu", async () => {
  mount(<CalendarRoute />);
  await press("Day");
  // Next's sky may have made the clock white, and this page is paper.
  expect(document.querySelector("[data-clock='dark']")).not.toBeNull();
  expect(screen.queryByRole("button", { name: "Go to today" })).toBeNull();
  await press("Thursday, December 10");
  expect(await button("Thursday, December 10, choose a date")).toHaveTextContent("Tomorrow");
  await press("Menu: Day after");
  expect(await button("Friday, December 11, choose a date")).toBeVisible();
  await press("Menu: Day before");
  await press("Agenda");
  await press("Menu: Two weeks after");
  expect(await button("Thursday, December 24, choose a date")).toBeVisible();
  await press("Day");
  await press("Go to today");
  expect(screen.queryByRole("button", { name: "Go to today" })).toBeNull();
  await press("Wednesday, December 9, choose a date");
  const month = await screen.findByRole("dialog");
  fireEvent.click(within(month).getByRole("button", { name: /December 11/ }));
  expect(await button("Friday, December 11, choose a date")).toBeVisible();
});

it("lists the coming days that have something on them", async () => {
  h.api.listEvents = vi.fn().mockResolvedValue([
    dinner,
    event("next", "Choir", "", "", {
      startsAt: "2026-12-10T23:00:00.000Z",
      endsAt: "2026-12-11T00:00:00.000Z",
    }),
    event("far", "Recital", "", "", {
      startsAt: "2026-12-12T23:00:00.000Z",
      endsAt: "2026-12-13T00:00:00.000Z",
    }),
  ]);
  mount(<CalendarRoute />);
  await press("Agenda");
  expect(await button(/^Choir/)).toHaveTextContent("6:00 PMChoir1 hr");
  expect(await heading("Coming up")).toBeVisible();
  expect(await heading("Today")).toBeVisible();
  expect(await heading("Tomorrow")).toBeVisible();
  expect(await heading("Saturday")).toBeVisible();
  cleanup();
  h.api.listEvents = vi.fn().mockResolvedValue([]);
  mount(<CalendarRoute />);
  await press("Agenda");
  expect(await screen.findByText(/^Nothing scheduled in these/)).toBeVisible();
});

it("never lays the summary over a warning that a calendar is out of date", async () => {
  h.api.listEvents = vi.fn().mockResolvedValue([dinner]);
  h.api.getCalendarToday = vi.fn().mockResolvedValue(answer([dinner]));
  mount(<CalendarRoute />);
  expect(await screen.findByTestId("page-summary")).toBeVisible();
  cleanup();
  h.api.listCalendars = vi
    .fn()
    .mockResolvedValue([calendar("personal", "Personal", { lastSyncedAt: null })]);
  mount(<CalendarRoute />);
  expect(await button(/^Personal may be out of date/)).toBeVisible();
  expect(await screen.findByText(/^Dinner with Maya in/)).toBeVisible();
  expect(screen.queryByTestId("page-summary")).toBeNull();
});

it("lets the alert for a broken connection speak for its calendars", async () => {
  h.api.listEvents = vi.fn().mockResolvedValue([dinner]);
  h.api.getCalendarToday = vi.fn().mockResolvedValue(answer([dinner]));
  const stale = calendar("personal", "Personal", { lastSyncedAt: null });
  h.api.listCalendars = vi.fn().mockResolvedValue([stale]);
  h.api.listConnectionProblems = vi.fn().mockResolvedValue([
    {
      id: stale.accountId,
      provider: "google",
      name: "sam@example.com",
      workspaces: ["calendar"],
      fix: "reconnect",
      lastWorkedAt: null,
      financeAccountId: null,
    },
  ]);
  mount(<CalendarRoute />);
  expect(await screen.findByText("No new events")).toBeVisible();
  expect(screen.queryByText(/may be out of date/)).toBeNull();
  expect(screen.queryByTestId("page-summary")).toBeNull();
});

it("says what to do without calendars, a time zone, a connection or a fresh copy", async () => {
  h.api.listEvents = vi.fn().mockRejectedValue(new Error("offline"));
  const stale = calendar("work", "Work", { lastSyncedAt: null });
  h.api.listCalendars = vi.fn().mockResolvedValue([stale]);
  mount(<CalendarRoute />);
  await press("Day");
  expect(await button(/^Work may be out of date/)).toBeVisible();
  h.api.listEvents = vi.fn().mockResolvedValue([dinner]);
  await press(/^Try again/);
  expect(await button(/^Dinner with Maya/)).toBeVisible();
  cleanup();

  h.api.listCalendars = vi.fn().mockResolvedValue([{ ...holidays, isSelected: false }]);
  mount(<CalendarRoute />);
  await press("Day");
  await press(/^Every calendar is hidden/);
  expect(h.push).toHaveBeenLastCalledWith("/settings/calendar");
  expect(screen.queryByRole("button", { name: "New event" })).toBeNull();
  cleanup();

  h.timezone = undefined;
  mount(<CalendarRoute />);
  await press(/^Set your time zone/);
  expect(h.navigate).toHaveBeenCalledWith("/settings");
});

/* One event. */

async function openEvent(one: CalendarEvent) {
  h.params = { id: one.id };
  h.api.getEvent = vi.fn().mockResolvedValue(one);
  mount(<CalendarEventRoute />);
  await heading(one.title);
}

it("shows every copy of an event, splits them, and joins them again with Undo", async () => {
  h.api.listEvents = vi.fn().mockResolvedValue([dinner]);
  h.api.listEventCopies = vi.fn().mockResolvedValue([{ eventId: "dinner", copies: [busyCopy] }]);
  await openEvent(dinner);
  expect(screen.getByText("Today, 6:00 to 6:45 PM")).toBeVisible();
  expect(await heading("One event, 2 copies")).toBeVisible();
  expect(screen.getByText("Personal · your original")).toBeVisible();
  await press(/^Busy/);
  expect(h.push).toHaveBeenLastCalledWith({ pathname: "/calendar-event", params: { id: "busy" } });
  expect(screen.queryByRole("heading", { name: "Conflicts" })).toBeNull();
  await press("These aren’t the same");
  await waitFor(() => expect(screen.queryByText("One event, 2 copies")).toBeNull());
  expect(Object.values((await saved()).pairs)).toEqual(["different"]);
  undo();
  expect(await heading("One event, 2 copies")).toBeVisible();
  expect(await saved()).toEqual(noAnswers);
  h.storageFails = true;
  await press("These aren’t the same");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Couldn’t save your answer. Try again."),
  );
});

it("opens directions, the call and the link, with the rest under More options", async () => {
  await openEvent({
    ...dinner,
    location: "12 Example Street",
    timezone: "America/Chicago",
    status: "tentative",
    recurrence: ["RRULE:FREQ=DAILY"],
    conferenceUrl: "https://meet.example.test/call",
    url: "https://example.test/booking",
    notes: "Bring the tickets",
    attendees: [{ email: "maya@example.test", name: "Maya" }],
    reminders: [{ minutes: 10 }],
  } as unknown as CalendarEvent);
  expect(screen.getByText("Today, 6:00 to 6:45 PM · Tentative · Repeats")).toBeVisible();
  await press("Directions to 12 Example Street");
  await waitFor(() =>
    expect(h.openURL).toHaveBeenLastCalledWith(expect.stringContaining("Example")),
  );
  await press("Join video call");
  await waitFor(() => expect(h.openURL).toHaveBeenLastCalledWith("https://meet.example.test/call"));
  await press(/^Open link/);
  expect(h.openURL).toHaveBeenLastCalledWith("https://example.test/booking");
  expect(screen.getByText("Bring the tickets")).toBeVisible();
  expect(screen.getByText("Maya")).toBeVisible();
  expect(screen.queryByText("Time zone")).toBeNull();
  await press("More options");
  expect(screen.getByText(/^Shown in Eastern Standard Time, set in Central/)).toBeVisible();
  expect(screen.getByText("Reminders")).toBeVisible();
  await press("Menu: Edit");
  expect(h.push).toHaveBeenLastCalledWith({
    pathname: "/calendar-event-edit",
    params: { id: "dinner" },
  });
});

it("always has a way out, and finds Calendar when it is the first page", async () => {
  h.params = { id: "missing" };
  h.api.getEvent = vi.fn().mockRejectedValue(new Error("offline"));
  mount(<CalendarEventRoute />);
  await press("Back");
  expect(h.back).toHaveBeenCalledOnce();
  expect(await button("Retry loading")).toBeVisible();
  cleanup();
  h.history = false;
  await openEvent(dinner);
  await press("Back");
  expect(h.replace).toHaveBeenCalledWith("/calendar");
});

it("draws a flight as its route, and an all-day event without a block", async () => {
  await openEvent({
    ...dinner,
    title: "Flight 512 LGA to ORD",
    location: null,
    conferenceStatus: "pending",
  } as unknown as CalendarEvent);
  expect(document.querySelector('[stroke-dasharray="1 8"]')).not.toBeNull();
  expect(screen.getByText("The link is still being created")).toBeVisible();
  cleanup();
  h.api.listCalendars = vi.fn().mockResolvedValue([]);
  await openEvent({
    ...dinner,
    allDay: true,
    status: "cancelled",
    startsAt: today("05:00"),
    endsAt: "2026-12-10T05:00:00.000Z",
  } as CalendarEvent);
  expect(screen.getByText(/Cancelled/)).toBeVisible();
  await press("More options");
  expect(screen.getByText("This calendar is no longer connected")).toBeVisible();
});

/* A new event. */

it("adds an event from one short page, naming a clash while it can still be changed", async () => {
  h.params = { day: "2026-12-09", time: "18:00" };
  h.api.listEvents = vi.fn().mockResolvedValue([dinner]);
  mount(<CalendarEventEditRoute />);
  const title = await screen.findByRole("textbox", { name: "Event title" });
  expect(await button("Add event")).toBeDisabled();
  fireEvent.change(title, { target: { value: "Drinks" } });
  expect(screen.getByText("Today, Dec 9")).toBeVisible();
  expect(screen.getByText("6:00 to 6:30 PM")).toBeVisible();
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "You have Dinner with Maya. It’s 6:00 to 6:45.",
  );
  await press("Change the time");
  fireEvent.change(screen.getByLabelText("Start time"), { target: { value: "20:00" } });
  await press("Done changing the time");
  expect(await screen.findByText("8:00 to 8:30 PM")).toBeVisible();
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  await press("Calendar, Personal");
  fireEvent.click(screen.getByRole("radio", { name: "Work" }));
  await press(/^Add place/);
  fireEvent.change(screen.getByRole("textbox", { name: "Place" }), {
    target: { value: "Olmsted" },
  });
  expect(screen.queryByRole("textbox", { name: "Notes" })).toBeNull();
  await press("Add event");
  await waitFor(() =>
    expect(h.api.createEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        calendarId: "work",
        title: "Drinks",
        location: "Olmsted",
        startsAt: "2026-12-10T01:00:00.000Z",
      }),
    ),
  );
});

it("closes, and leaves once the event is added, when the form is the first page", async () => {
  h.history = false;
  h.params = { day: "2026-12-12", time: "18:00" };
  mount(<CalendarEventEditRoute />);
  const title = await screen.findByRole("textbox", { name: "Event title" });
  await press("Close");
  expect(h.replace).toHaveBeenLastCalledWith("/calendar");
  fireEvent.change(title, { target: { value: "Drinks" } });
  await press("Add event");
  await waitFor(() =>
    expect(h.replace).toHaveBeenLastCalledWith({
      pathname: "/calendar",
      params: { date: "2026-12-12" },
    }),
  );
  cleanup();
  h.params = {};
  h.replace.mockClear();
  mount(<CalendarEventBlocksRoute />);
  await press("Close");
  expect(h.replace).toHaveBeenCalledWith("/calendar");
  expect(h.back).not.toHaveBeenCalled();
});

it.each([
  [
    "a flight",
    [{ ...dinner, title: "Flight home" }],
    "free",
    "You’ll be flying. Your flight leaves at 6:00.",
  ],
  ["another calendar", [], "busy", "You’re busy then. Another of your calendars has this time."],
])("names %s that has the time", async (_name, events, state, words) => {
  h.params = { day: "2026-12-09", time: "18:00" };
  h.api.listEvents = vi.fn().mockResolvedValue(events);
  h.api.checkCalendarTime = vi.fn().mockResolvedValue({ state });
  mount(<CalendarEventEditRoute />);
  expect(await screen.findByRole("alert")).toHaveTextContent(words);
});

/* Calendars, a new one, and your day. */

it("lists calendars by account with a switch each, and what few people need below", async () => {
  h.api.listCalendars = vi.fn().mockResolvedValue([local, personal, work, holidays]);
  h.api.listEventCopies = vi.fn().mockResolvedValue([{ eventId: "dinner", copies: [busyCopy] }]);
  mount(<CalendarsPage />);
  await heading("work@example.test");
  expect(screen.getAllByRole("heading").map((title) => title.textContent)).toEqual([
    "work@example.test",
    "nohmi",
  ]);
  expect(screen.getByText("Only here")).toBeVisible();
  expect(screen.getByText("Never blocks time")).toBeVisible();
  expect(await screen.findByText("“Busy” copies are folded")).toBeVisible();
  fireEvent.click(screen.getByRole("switch", { name: "Show Work" }));
  await waitFor(() =>
    expect(h.api.applyCalendarSelection).toHaveBeenCalledWith(
      expect.objectContaining({ selectedIds: ["local", "personal", "holidays"] }),
    ),
  );
  await waitFor(() => expect(screen.getByRole("switch", { name: "Show Work" })).not.toBeChecked());
  await waitFor(() => expect(screen.getByRole("switch", { name: "Show Work" })).toBeEnabled());
  fireEvent.click(screen.getByRole("switch", { name: "Show Work" }));
  await waitFor(() => expect(screen.getByRole("switch", { name: "Show Work" })).toBeChecked());
  await press(/^Work/);
  expect(h.push).toHaveBeenLastCalledWith({
    pathname: "/settings/calendar/source",
    params: { id: "work" },
  });
  await press("New calendar");
  expect(h.push).toHaveBeenLastCalledWith("/settings/calendar/new");
  await press("More options");
  for (const [row, path] of [
    [/^Your day/, "/settings/calendar/your-day"],
    [/^Accounts/, "/settings/connections"],
    [/^Preferences/, "/settings/calendar/preferences"],
  ] as const) {
    await press(row);
    expect(h.push).toHaveBeenLastCalledWith(path);
  }
  await press(/^Saved sets/);
  await press("Close sets");
  expect(screen.queryByRole("button", { name: "Close sets" })).toBeNull();
  await press("Menu: Close");
  // Back to Settings or Calendar, whichever opened it.
  expect(h.back).toHaveBeenCalledOnce();
  h.history = false;
  await press("Menu: Close");
  expect(h.replace).toHaveBeenCalledWith("/calendar");
});

it("says when there are no calendars, and offers another try when they can’t be read", async () => {
  h.api.listCalendars = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue([]);
  mount(<CalendarsPage />);
  await press("Try again");
  expect(await screen.findByText(/^No calendars yet/)).toBeVisible();
});

it("makes a calendar that already looks the way it will", async () => {
  mount(<CalendarCreateScreen />);
  expect(await button("Create calendar")).toBeDisabled();
  fireEvent.change(screen.getByRole("textbox", { name: "Calendar name" }), {
    target: { value: "Pickleball" },
  });
  fireEvent.change(screen.getByRole("textbox", { name: "Description" }), {
    target: { value: "Practices" },
  });
  fireEvent.click(screen.getByRole("radio", { name: "exercise" }));
  fireEvent.click(screen.getByRole("radio", { name: "Green" }));
  expect(screen.getByRole("radio", { name: "Green" })).toBeChecked();
  expect(screen.getByRole("radio", { name: "Blue" })).not.toBeChecked();
  await press("Create calendar");
  await waitFor(() =>
    expect(h.api.createCalendar).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Pickleball", color: "#007f3d" }),
    ),
  );
  await waitFor(() => expect(h.back).toHaveBeenCalled());
});

it("keeps work hours in order, on the quarter hour and inside the day", () => {
  const hours = { start: 540, end: 1020 };
  expect(moveEdge(hours, "start", 557)).toEqual({ start: 555, end: 1020 });
  expect(moveEdge(hours, "start", 1100)).toEqual({ start: 960, end: 1020 });
  expect(moveEdge(hours, "start", -40)).toEqual({ start: 0, end: 1020 });
  expect(moveEdge(hours, "end", 100)).toEqual({ start: 540, end: 600 });
  expect(moveEdge(hours, "end", 2000)).toEqual({ start: 540, end: 1440 });
});

it("saves a normal day, with the check-ins that are on beside it", async () => {
  const ritual = (id: string, template: string, title: string, time: string, enabled = true) => ({
    id,
    template,
    title,
    time,
    enabled,
  });
  h.api.listRituals = vi.fn().mockResolvedValue({
    rituals: [
      ritual("m", "morning", "Morning check-in", "07:00"),
      ritual("e", "evening", "Evening check-in", "21:30"),
      ritual("off", "evening", "Off", "22:00", false),
    ],
  });
  mount(<YourDayScreen />);
  expect(await button(/^Morning check-in/)).toHaveTextContent("7:00 AM");
  expect(await button(/^Evening check-in/)).toHaveTextContent("9:30 PM");
  await press(/^Morning check-in/);
  expect(h.push).toHaveBeenCalledWith("/settings/rituals");
  await press(/^Work/);
  fireEvent.change(screen.getByLabelText("Work starts"), { target: { value: "10:00" } });
  fireEvent.change(screen.getByLabelText("Work ends"), { target: { value: "" } });
  expect(await button(/^Work/)).toHaveTextContent("10:00 to 5:00");
  await press("Continue");
  await waitFor(() =>
    expect(h.api.updateUser).toHaveBeenCalledWith({
      workdayStartMinute: 600,
      workdayEndMinute: 1020,
    }),
  );
  await waitFor(() => expect(h.back).toHaveBeenCalledTimes(1));
  h.api.updateUser = vi.fn().mockRejectedValue(new Error("offline"));
  await press("Continue");
  await waitFor(() => expect(h.error).toHaveBeenCalled());
  expect(h.back).toHaveBeenCalledTimes(1);
  await press("Skip");
  expect(h.back).toHaveBeenCalledTimes(2);
});

it("shows a check-in's new time after it is moved on the Rituals page", async () => {
  const morning = { id: "m", template: "morning", title: "Morning check-in", enabled: true };
  h.api.listRituals = vi
    .fn()
    .mockResolvedValueOnce({ rituals: [{ ...morning, time: "07:00" }] })
    .mockResolvedValue({ rituals: [{ ...morning, time: "06:15" }] });
  mount(<YourDayScreen />);
  expect(await button(/^Morning check-in/)).toHaveTextContent("7:00 AM");
  // What a save on that page refreshes, while this one stays open behind it.
  await act(() => client.invalidateQueries({ queryKey: ["personal-rituals", "owner-a"] }));
  expect(await button(/^Morning check-in/)).toHaveTextContent("6:15 AM");
});

/* What a page says when something is missing, refused or unusual. */

const refusal = (status: number, code = "not_found") =>
  new ApiClientError({ status, code, message: "refused" });

it.each([
  ["changed since", 409, "calendar_event_conflict"],
  ["was deleted since", 404, "calendar_event_not_found"],
])("doesn’t move an event that %s it was read", async (_name, status, code) => {
  const review = event("review", "Review", "19:00", "20:00", {
    attendees: [{ email: "sam@example.test" }],
  });
  const gym = event("gym", "Gym", "19:30", "20:30", { provider: "local" });
  h.api.listEvents = vi.fn().mockResolvedValue([review, gym]);
  h.api.getCalendarToday = vi.fn().mockResolvedValue(answer([review, gym]));
  h.api.updateEvent = vi.fn().mockRejectedValue(refusal(status, code));
  mount(<CalendarRoute />);
  await press(/^Move it:/);
  await waitFor(() =>
    expect(h.info).toHaveBeenCalledWith(
      "The decision changed. Check the latest proposal.",
      expect.anything(),
    ),
  );
  expect(h.success).not.toHaveBeenCalled();
});

it.each([
  ["changed since", refusal(409, "calendar_event_conflict")],
  ["can’t be reached", new TypeError("Network request failed")],
])("says when held time that %s can’t be taken off", async (_name, failure) => {
  h.api.listEvents = vi.fn().mockResolvedValue([dinner]);
  h.api.getCalendarToday = vi.fn().mockResolvedValue(withDeck());
  h.api.deleteEvent = vi.fn().mockRejectedValue(failure);
  mount(<CalendarRoute />);
  await press(/^Hold it:/);
  await waitFor(() => expect(h.success).toHaveBeenCalled());
  undo();
  await waitFor(() => expect(h.api.deleteEvent).toHaveBeenCalled());
  await waitFor(() => expect(h.error).toHaveBeenCalled());
});

it("keeps several home events when asked to, and counts what is still tentative", async () => {
  h.deviceZone = "America/Chicago";
  const choir = event("choir", "Choir", "23:50", "23:59", { location: "Chapel" });
  const maybe = (id: string) =>
    event(id, `Maybe ${id}`, "23:55", "23:59", { status: "tentative", calendarId: "gone" });
  const events = [dinner, choir, maybe("one"), maybe("two")];
  h.api.listEvents = vi.fn().mockResolvedValue(events);
  h.api.getCalendarToday = vi.fn().mockResolvedValue(answer(events));
  mount(<CalendarRoute />);
  expect(await screen.findByText("2 events are still tentative")).toBeVisible();
  await press(/^Hide 2:/);
  await waitFor(() => expect(h.success).toHaveBeenCalledWith("Hid 2 events", expect.anything()));
  undo();
  await waitFor(async () => expect((await saved()).away).toBeNull());
  await press(/^Keep/);
  await waitFor(() => expect(h.success).toHaveBeenCalledWith("Kept them", expect.anything()));
  expect((await saved()).away).toEqual({ zone: "America/Chicago", hide: null });
});

it("asks about an event whose calendar is no longer listed", async () => {
  const lost = { ...table, calendarId: "gone" };
  h.api.listEvents = vi.fn().mockResolvedValue([dinner, lost]);
  h.api.getCalendarToday = vi.fn().mockResolvedValue(answer([dinner, lost]));
  mount(<CalendarRoute />);
  await press(/ and .*See both events$/);
  expect(await button("Dinner reservation, Wed 6:15 PM, Another calendar")).toBeVisible();
});

it.each([400, 404])("shows events when the server can’t list copies (%s)", async (status) => {
  h.api.listEvents = vi.fn().mockResolvedValue([dinner]);
  h.api.listEventCopies = vi.fn().mockRejectedValue(refusal(status));
  mount(<CalendarRoute />);
  await press("Day");
  expect(await button(/^Dinner with Maya/)).toBeVisible();
  expect(h.error).not.toHaveBeenCalled();
});

it("shows events when their copies can’t be read", async () => {
  h.api.listEvents = vi.fn().mockResolvedValue([dinner]);
  h.api.listEventCopies = vi.fn().mockRejectedValue(new Error("offline"));
  mount(<CalendarRoute />);
  await press("Day");
  expect(await button(/^Dinner with Maya/)).toBeVisible();
  expect(h.error).not.toHaveBeenCalled();
});

it("names the other calendars an event is on, but not its own or an unknown one", async () => {
  h.api.listEvents = vi.fn().mockResolvedValue([dinner]);
  h.api.listEventCopies = vi.fn().mockResolvedValue([
    {
      eventId: "dinner",
      copies: [
        busyCopy,
        { ...busyCopy, id: "own", calendarId: "personal" },
        { ...busyCopy, id: "lost", calendarId: "gone" },
      ],
    },
  ]);
  mount(<CalendarRoute />);
  await press("Day");
  expect(await screen.findByText(/also on Work$/)).toBeVisible();
});

it("hides tasks from the day and brings them back, and says when several calendars are stale", async () => {
  h.api.listCalendars = vi
    .fn()
    .mockResolvedValue([personal, work].map((one) => ({ ...one, lastSyncedAt: null })));
  h.api.updateWorkspaceSettings = vi.fn(async (_workspace, { preferences }) => ({
    workspace: "calendar",
    preferences: { weekStartsOn: "sunday", ...preferences },
  }));
  mount(<CalendarRoute />);
  await press("Day");
  await press(/^2 calendars may be out of date/);
  expect(h.push).toHaveBeenLastCalledWith("/settings/calendar");
  await press("Menu: Hide tasks and reminders");
  await press("Menu: Show tasks and reminders");
  expect(await button("Menu: Hide tasks and reminders")).toBeVisible();
});

it("offers to connect a calendar when there are none", async () => {
  h.api.listCalendars = vi.fn().mockResolvedValue([]);
  mount(<CalendarRoute />);
  await press("Day");
  expect(await button(/^No calendars yet/)).toHaveTextContent("Connect or create one");
});

it("shows what a flight, a read-only calendar and a blocked one mean on the event’s page", async () => {
  const flight = {
    ...dinner,
    title: "Flight 512 LGA to ORD",
    calendarId: "holidays",
    blocks: [{ calendarId: "work", eventId: "block", mode: "busy" }],
  } as unknown as CalendarEvent;
  h.api.listEvents = vi.fn().mockResolvedValue([flight]);
  h.api.listEventCopies = vi.fn().mockResolvedValue([{ eventId: "dinner", copies: [busyCopy] }]);
  await openEvent(flight);
  expect(await heading("One flight, 2 copies")).toBeVisible();
  await press("More options");
  expect(screen.getByText(/Read only/)).toBeVisible();
  expect(screen.getByText(/^Work \(/)).toBeVisible();
});

it("finds an event’s copies from the page of one of them", async () => {
  h.api.listEvents = vi.fn().mockResolvedValue([dinner]);
  h.api.listEventCopies = vi.fn().mockResolvedValue([{ eventId: "dinner", copies: [busyCopy] }]);
  await openEvent(busyCopy);
  expect(await heading("One event, 2 copies")).toBeVisible();
});

it("opens an event from a server that lists neither people nor reminders", async () => {
  await openEvent({ ...dinner, attendees: undefined, reminders: undefined } as never);
  await press("More options");
  expect(screen.queryByText("Reminders")).toBeNull();
});

it("says when an event crosses noon", async () => {
  await openEvent(event("lunch", "Long lunch", "16:30", "18:00"));
  expect(screen.getByText("Today, 11:30 AM to 1:00 PM")).toBeVisible();
});

it("takes the day and time from the title, and names a day without its own name", async () => {
  h.params = { day: "2026-12-09", time: "18:00" };
  mount(<CalendarEventEditRoute />);
  const title = await screen.findByRole("textbox", { name: "Event title" });
  fireEvent.change(title, { target: { value: "Dentist Tue 2 pm" } });
  await press(/^Use /);
  expect(title).toHaveValue("Dentist");
  expect(await screen.findByText("Tue, Dec 15")).toBeVisible();
  expect(screen.getByText("2:00 to 2:30 PM")).toBeVisible();
  // An all-day event has no hours to say.
  await press("Change the time");
  fireEvent.click(screen.getByRole("switch", { name: "All day" }));
  expect(screen.queryByText("2:00 to 2:30 PM")).toBeNull();
});

it("offers one calendar without a choice, and no time until there is a real one", async () => {
  h.params = { day: "2026-12-09", time: "18:00" };
  h.api.listCalendars = vi.fn().mockResolvedValue([{ ...personal, color: null }]);
  mount(<CalendarEventEditRoute />);
  await screen.findByRole("textbox", { name: "Event title" });
  fireEvent.click(screen.getByRole("button", { name: "Calendar, Personal" }));
  expect(screen.queryByRole("button", { name: /^Use / })).toBeNull();
  await press("Change the time");
  fireEvent.change(screen.getByLabelText("Start time"), { target: { value: "" } });
  expect(await screen.findByText("Choose a time")).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("keeps the draft still while it is being saved", async () => {
  h.params = { day: "2026-12-09", time: "18:00" };
  const pending = Promise.withResolvers<CalendarEvent>();
  h.api.createEvent = vi.fn().mockReturnValue(pending.promise);
  mount(<CalendarEventEditRoute />);
  fireEvent.change(await screen.findByRole("textbox", { name: "Event title" }), {
    target: { value: "Drinks" },
  });
  await press("Add event");
  await waitFor(() => expect(h.api.createEvent).toHaveBeenCalledOnce());
  expect(screen.getByRole("button", { name: "Change the time" })).toBeDisabled();
  pending.resolve({ ...dinner, id: "made" });
  await waitFor(() => expect(h.back).toHaveBeenCalled());
});

it("says what is wrong with a calendar, and what an unnamed account is", async () => {
  const source = work.source as NonNullable<Calendar["source"]>;
  h.api.listCalendars = vi.fn().mockResolvedValue([
    { ...personal, color: null, source: null },
    {
      ...work,
      source: { ...source, health: { ...source.health, state: "reconnect", message: null } },
    },
  ]);
  h.api.listEventCopies = vi.fn().mockRejectedValue(new Error("offline"));
  mount(<CalendarsPage />);
  expect(await heading("Other calendars")).toBeVisible();
  expect(screen.getByText("Reconnect this account to update")).toBeVisible();
});

/** The words of the menu that holding a row opens, in order. */
function held(row: HTMLElement) {
  fireEvent.contextMenu(row);
  return listed();
}
/** An event that can be dragged is held by the same finger, and let go in place opens its menu. */
function rest(row: HTMLElement) {
  act(() => pan(row).onActivate?.({}));
  act(() => pan(row).onDeactivate?.({ translationX: 2, translationY: -3, canceled: false }));
}
function listed() {
  const menu = screen.getByRole("dialog");
  return within(menu)
    .getAllByRole("button")
    .map((item) => item.textContent)
    .filter(Boolean);
}

it("joins, blocks, edits and deletes an event from its row", async () => {
  const call = event("lunch", "Lunch", "18:00", "19:00", {
    location: "12 Example Street",
    conferenceUrl: "https://meet.example.test/call",
  });
  h.api.listEvents = vi.fn().mockResolvedValue([call]);
  h.api.getEvent = vi.fn().mockResolvedValue(call);
  h.api.deleteEvent = vi.fn().mockResolvedValue(undefined);
  mount(<CalendarRoute />);
  await press("Day");
  const row = await button(/^Lunch, 1:00 PM/);
  rest(row);
  expect(listed()).toEqual(["Join call", "Directions", "Block time", "Edit", "Delete"]);
  await press("Join call");
  await waitFor(() => expect(h.openURL).toHaveBeenLastCalledWith("https://meet.example.test/call"));
  rest(row);
  await press("Block time");
  expect(h.push).toHaveBeenLastCalledWith({
    pathname: "/calendar-event-blocks",
    params: { id: "lunch" },
  });
  rest(row);
  await press("Edit");
  expect(h.push).toHaveBeenLastCalledWith({
    pathname: "/calendar-event-edit",
    params: { id: "lunch" },
  });
});

it("offers nothing to change on an event that is read only", async () => {
  h.api.listEvents = vi
    .fn()
    .mockResolvedValue([
      event("fair", "Street fair", "18:00", "19:00", { calendarId: "holidays" }),
    ]);
  mount(<CalendarRoute />);
  await press("Day");
  expect(held(await button(/^Street fair/))).toEqual(["Block time"]);
});
