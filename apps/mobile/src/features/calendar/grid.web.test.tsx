// @vitest-environment jsdom
import { parseCalendarDestination } from "@personal-os/client-features/navigation";
import type { Calendar, CalendarEvent } from "@personal-os/domain";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BrowserCalendarLayout } from "./browser-route";
import { BrowserCalendarGrid } from "./grid.web";
import { forgetGesture } from "./grid-gestures.web";
import { LaneLabel } from "./lane-label.web";
import { CalendarEventNavigation } from "./ui";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});

vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  useWindowDimensions: () => ({ width: h.width, height: 844, fontScale: 1, scale: 1 }),
}));

const work = "f1000000-0000-4000-8000-0000000000a1";
const shared = "f1000000-0000-4000-8000-0000000000a2";
const meeting = "f1000000-0000-4000-8000-0000000000c1";
const standup = "f1000000-0000-4000-8000-0000000000c2";
const holiday = "f1000000-0000-4000-8000-0000000000c3";
const readOnly = "f1000000-0000-4000-8000-0000000000c4";

const calendar = (id: string, name: string, isWritable: boolean) =>
  ({ id, name, color: "#3366ff", isSelected: true, isWritable }) as Calendar;
const event = (id: string, change: Partial<CalendarEvent>) =>
  ({
    id,
    calendarId: work,
    provider: "local",
    title: id,
    startsAt: "2026-11-17T15:00:00.000Z",
    endsAt: "2026-11-17T16:00:00.000Z",
    allDay: false,
    status: "confirmed",
    recurrence: [],
    attendees: [],
    sourceCalendarIds: [work],
    blocks: [],
    blockSourceEventId: null,
    updatedAt: "2026-11-12T10:00:00.000Z",
    ...change,
  }) as CalendarEvent;

const h = vi.hoisted(() => ({
  events: [] as unknown[],
  items: [] as unknown[],
  calendars: [] as unknown[] | undefined,
  problems: [] as { id: string }[],
  pending: false,
  readError: false,
  resizeError: vi.fn(),
  move: vi.fn(),
  push: vi.fn(),
  refetch: vi.fn(),
  eventsFrom: undefined as unknown,
  eventsDays: 0,
  autoFollowToday: true,
  timeZone: "America/Chicago" as string | undefined,
  epoch: 0,
  ready: true,
  /** New events are named in place, which waits for the usual length to be read. */
  quick: false,
  width: 390,
}));

vi.mock("../../components/feedback-places", () => ({ PageProblems: () => null }));
vi.mock("../../components/action-toast", () => ({
  actionToast: (title: string) => ({
    error: (description: string) => h.resizeError(title, description),
  }),
}));
vi.mock("expo-router", () => ({ router: { push: h.push } }));
vi.mock("../../components/connection-alert", () => ({ ConnectionAlert: () => null }));
vi.mock("../../components/connection-problems", () => ({
  useConnectionProblems: () => ({ known: true, problems: h.problems }),
}));
vi.mock("../../theme", () => ({
  useTheme: () => ({
    ink: "#111111",
    secondary: "#666666",
    surface: "#eeeeee",
    canvas: "#ffffff",
    line: "#dddddd",
    warning: "#aa6600",
  }),
  workspaceColor: () => "#ff3b30",
  withAlpha: (color: string) => color,
}));
vi.mock("../../components/chevron", () => ({ Chevron: () => <span /> }));
vi.mock("./calendar-picker", () => ({
  CalendarPicker: () => (
    <div role="dialog" aria-modal="true">
      <p>calendar picker</p>
      <button type="button">Work</button>
    </div>
  ),
}));
vi.mock("../../components/screen", () => ({
  Screen: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock("./agenda-days", () => ({ AgendaDays: () => <p>agenda</p> }));
vi.mock("./today-view", () => ({ TodayView: () => <p>next</p> }));
vi.mock("./task-items", () => ({
  DayTaskItems: ({ items }: { items: unknown[] }) => <p>{items.length} listed</p>,
}));
vi.mock("./month-picker", () => ({
  MonthPicker: ({ onPick }: { onPick: (day: object) => void }) => (
    <button type="button" onClick={() => onPick({ year: 2027, month: 2, day: 3 })}>
      February 3
    </button>
  ),
}));
vi.mock("./quick-add.web", () => ({
  QuickAdd: ({
    span,
    onBusy,
    onClose,
  }: {
    span: object;
    onBusy: (busy: boolean) => void;
    onClose: () => void;
  }) => (
    <div role="dialog" aria-label="New event box">
      <output>{JSON.stringify(span)}</output>
      <button type="button" onClick={() => onBusy(true)}>
        Send
      </button>
      <button type="button" onClick={onClose}>
        Put away
      </button>
    </div>
  ),
}));
vi.mock("./day-aside.web", () => ({
  DayAside: ({ onPick }: { onPick: (day: object) => void }) => (
    <aside aria-label="Day beside">
      <button type="button" onClick={() => onPick({ year: 2026, month: 11, day: 20 })}>
        Pick the 20th
      </button>
    </aside>
  ),
}));
vi.mock("./ui", async () => {
  const { createContext } = await import("react");
  return {
    CalendarEventNavigation: createContext((_: unknown) => {}),
    eventColor: () => "#3366ff",
    nowColor: "#d1004b",
  };
});
vi.mock("./data", () => ({
  useCalendarScope: () => ({ timeZone: h.timeZone, owner: "test", epoch: h.epoch }),
  useToday: () => ({ year: 2026, month: 11, day: 17 }),
  useWeekStart: () => "sunday",
  useCalendarLayoutPreferences: () => ({
    ready: h.ready,
    calendarView: "auto",
    showWeekends: true,
    autoFollowToday: h.autoFollowToday,
  }),
  useCalendars: () => ({ data: h.calendars }),
  useCalendarEvents: (from: unknown, days: number) => {
    h.eventsFrom = from;
    h.eventsDays = days;
    return {
      data: h.pending ? undefined : h.events,
      isPending: h.pending,
      isError: h.readError,
      isPlaceholderData: false,
      dataUpdatedAt: 1,
      refetch: h.refetch,
    };
  },
  useCalendarToday: () => ({}),
  useCalendarRefresh: () => async () => {},
  useCalendarTaskItems: () => ({ data: h.items }),
  useTasksInCalendar: () => ({ shown: true, ready: true, toggle: () => {} }),
  useEventDefaults: () => ({ ready: h.quick, durationMinutes: 45 }),
  useEventWrites: () => ({ move: h.move, isBusy: () => false }),
}));

const open = vi.fn();
const navigate = vi.fn();
function grid(view: BrowserCalendarLayout, search: string, includeWeekends = true) {
  const parsed = parseCalendarDestination("/calendar", new URLSearchParams(search));
  if (parsed?.status !== "valid") throw new Error(search);
  return render(
    <CalendarEventNavigation.Provider value={open}>
      <BrowserCalendarGrid
        view={view}
        destination={parsed.destination}
        includeWeekends={includeWeekends}
        navigate={navigate}
      />
    </CalendarEventNavigation.Provider>,
  );
}
// jsdom has no PointerEvent, so pointer events would lose their coordinates and pointer id.
class TestPointerEvent extends MouseEvent {
  pointerId: number;
  pointerType: string;
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init);
    this.pointerId = init.pointerId ?? 0;
    this.pointerType = init.pointerType ?? "mouse";
  }
}
if (!("PointerEvent" in window)) Object.assign(window, { PointerEvent: TestPointerEvent });

beforeEach(() => {
  h.epoch++;
  h.pending = false;
  h.items = [];
  h.readError = false;
  h.autoFollowToday = true;
  h.timeZone = "America/Chicago";
  h.ready = true;
  h.quick = false;
  h.width = 390;
  forgetGesture();
  h.calendars = [calendar(work, "Work", true), calendar(shared, "Shared", false)];
  h.events = [
    event(meeting, { title: "Planning" }),
    event(standup, {
      title: "Standup",
      startsAt: "2026-11-18T14:00:00.000Z",
      endsAt: "2026-11-18T14:15:00.000Z",
      recurrence: ["RRULE:FREQ=DAILY"],
    }),
    event(holiday, {
      title: "Holiday",
      provider: "google",
      allDay: true,
      startsAt: "2026-11-19T00:00:00.000Z",
      endsAt: "2026-11-20T00:00:00.000Z",
    }),
    event(readOnly, {
      title: "Shared review",
      calendarId: shared,
      startsAt: "2026-11-20T18:00:00.000Z",
      endsAt: "2026-11-20T19:00:00.000Z",
    }),
  ];
  h.move.mockReset().mockResolvedValue({ ok: true, value: {} });
  h.push.mockReset();
  open.mockReset();
  navigate.mockReset();
});
afterEach(cleanup);

describe("week grid", () => {
  it("compacts for either pane dimension without losing the comparison, day or scroll position", () => {
    let measure: (() => void) | undefined;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private readonly resize: () => void) {}
        observe(element: Element) {
          if (element.hasAttribute("data-calendar-grid")) measure = this.resize;
        }
        disconnect() {}
      },
    );
    try {
      h.timeZone = "Europe/London";
      const { container } = grid("Week", "view=week&date=2026-11-17");
      const pane = container.querySelector("[data-calendar-grid]") as HTMLElement;
      const scroller = container.querySelector("[data-workspace-scroll]") as HTMLElement;
      const resize = (width: number, height: number) => {
        Object.defineProperties(pane, {
          clientWidth: { value: width, configurable: true },
          clientHeight: { value: height, configurable: true },
        });
        if (!measure) throw Error("The calendar pane was not observed");
        act(measure);
      };
      const picker = screen.getByLabelText("Choose calendars");
      const allDay = screen.getByLabelText("Thursday, November 19 all-day events");
      resize(390, 844);
      expect(picker).toHaveTextContent(/^Calendars$/);
      expect(allDay).toHaveStyle({ maxHeight: "50px" });
      fireEvent.click(screen.getByRole("button", { name: "Add comparison zone" }));
      const zone = screen.getByLabelText("Comparison rail zone");
      expect(zone).toHaveValue("America/New_York");
      expect(screen.queryByText(/Home zone:/)).toBeNull();
      scroller.scrollTop = 240;
      resize(900, 768);
      expect(picker).toHaveTextContent(/^Calendars$/);
      expect(allDay).toHaveStyle({ maxHeight: "95px" });
      expect(screen.getByText(/Home zone: Europe\/London/)).toBeVisible();
      resize(900, 360);
      expect(picker).toHaveTextContent(/^Calendars$/);
      expect(scroller.scrollTop).toBe(240);
      expect(screen.getByLabelText("Comparison rail zone")).toHaveValue("America/New_York");
      expect(screen.getByLabelText("View Tuesday, November 17, 2026")).toHaveAttribute(
        "aria-current",
        "date",
      );
      fireEvent.click(picker);
      expect(screen.getByText("calendar picker")).toBeVisible();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("measures the initial pane and event widths even without resize observation", () => {
    vi.stubGlobal("ResizeObserver", undefined);
    const width = vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(320);
    try {
      grid("Week", "view=week&date=2026-11-17");
      expect(screen.getByLabelText("Choose calendars")).toHaveTextContent(/^Calendars$/);
      const planning = screen.getByLabelText("Planning, 9:00 AM – 10:00 AM, Work");
      // The hit target should fill the measured day column, apart from its small gutter.
      expect(Number.parseFloat(planning.style.width)).toBeGreaterThan(300);
      expect(Number.parseFloat(planning.style.width)).toBeLessThanOrEqual(320);
      fireEvent.click(planning);
      expect(open).toHaveBeenCalledWith(expect.objectContaining({ id: meeting }));
    } finally {
      width.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("rechecks complete time labels against measured glyphs and tolerates unavailable canvas", () => {
    const time = "9:00 AM – 10:00 AM";
    const start = "9:00 AM";
    const label = (width: number) => (
      <LaneLabel
        title="Planning"
        height={48}
        width={width}
        range={time}
        start={start}
        color="red"
      />
    );
    vi.stubGlobal("CanvasRenderingContext2D", class {});
    const context = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    try {
      const { rerender } = render(label(160));
      expect(screen.getByText(time)).toBeVisible();
      context.mockReturnValue({
        measureText: (text: string) => ({ width: text === time ? 128.4 : 55.2 }),
      } as CanvasRenderingContext2D);
      rerender(label(129));
      expect(screen.getByText(time)).toBeVisible();
      rerender(label(128));
      expect(screen.queryByText(time)).toBeNull();
      expect(screen.getByText(start)).toBeVisible();
      rerender(label(55));
      expect(screen.queryByText(start)).toBeNull();
      expect(screen.getByText("Planning")).toBeVisible();
    } finally {
      context.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("reads one bounded week and draws its days, all-day row and timeline", () => {
    grid("Week", "view=week&date=2026-11-17");
    expect(screen.getByRole("heading").textContent).toBe("November 15 – 21, 2026");
    expect(h.eventsFrom).toEqual({ year: 2026, month: 11, day: 15 });
    expect(h.eventsDays).toBe(7);
    expect(
      screen.getByLabelText("View Tuesday, November 17, 2026").getAttribute("aria-current"),
    ).toBe("date");
    const thursday = screen.getByLabelText("Thursday, November 19 all-day events");
    expect(within(thursday).getByText("Holiday")).toBeTruthy();
    const tuesday = screen.getByLabelText("Tuesday, November 17 timeline");
    expect(within(tuesday).getByLabelText("Planning, 9:00 AM – 10:00 AM, Work")).toBeTruthy();
  });

  it("drops weekends from the week and its read when the address says so", () => {
    grid("Week", "view=week&date=2026-11-17&weekends=0", false);
    expect(h.eventsFrom).toEqual({ year: 2026, month: 11, day: 16 });
    expect(h.eventsDays).toBe(5);
    fireEvent.click(screen.getByRole("button", { name: "Show weekends" }));
    expect(navigate).toHaveBeenLastCalledWith("/calendar?view=week&date=2026-11-17&weekends=1");
  });

  it("pages, returns to today and switches views through the address, keeping its options", () => {
    grid("Week", "view=week&date=2026-11-17&follow=0&weekends=1");
    fireEvent.click(screen.getByLabelText("Previous week"));
    expect(navigate).toHaveBeenLastCalledWith(
      "/calendar?view=week&date=2026-11-10&follow=0&weekends=1",
    );
    fireEvent.click(screen.getByLabelText("Next week"));
    expect(navigate).toHaveBeenLastCalledWith(
      "/calendar?view=week&date=2026-11-24&follow=0&weekends=1",
    );
    fireEvent.click(screen.getByLabelText("Go to today"));
    expect(navigate).toHaveBeenLastCalledWith("/calendar?view=week&weekends=1");
    fireEvent.click(screen.getByRole("button", { name: "Month" }));
    expect(navigate).toHaveBeenLastCalledWith(
      "/calendar?view=month&date=2026-11-17&follow=0&weekends=1",
    );
    fireEvent.click(screen.getByLabelText("View Thursday, November 19, 2026"));
    expect(navigate).toHaveBeenLastCalledWith(
      "/calendar?view=day&date=2026-11-19&follow=0&weekends=1",
    );
  });

  it("answers the page keys and leaves modified keys to the browser", () => {
    const view = grid("Week", "view=week&date=2026-11-17");
    const root = view.container.querySelector("[data-calendar-grid]") as HTMLElement;
    fireEvent.keyDown(root, { key: "ArrowRight" });
    expect(navigate).toHaveBeenLastCalledWith("/calendar?view=week&date=2026-11-24");
    fireEvent.keyDown(root, { key: "ArrowLeft" });
    expect(navigate).toHaveBeenLastCalledWith("/calendar?view=week&date=2026-11-10");
    fireEvent.keyDown(root, { key: "m" });
    expect(navigate).toHaveBeenLastCalledWith("/calendar?view=month&date=2026-11-17");
    fireEvent.keyDown(root, { key: "t" });
    expect(navigate).toHaveBeenLastCalledWith("/calendar?view=week");
    navigate.mockReset();
    fireEvent.keyDown(root, { key: "ArrowRight", metaKey: true });
    fireEvent.keyDown(root, { key: "w" });
    expect(navigate).not.toHaveBeenCalled();
  });

  it("keeps the page keys working after paging opens a new screen", () => {
    const first = grid("Week", "view=week&date=2026-11-17");
    fireEvent.keyDown(first.container.querySelector("[data-calendar-grid]") as HTMLElement, {
      key: "ArrowRight",
    });
    first.unmount();
    const next = grid("Week", "view=week&date=2026-11-24");
    expect(next.container.querySelector("[data-calendar-grid]")).toBe(document.activeElement);
    next.unmount();
    // Opening Calendar any other way leaves focus alone.
    grid("Week", "view=week&date=2026-11-24");
    expect(document.activeElement).toBe(document.body);
  });

  it("opens an event in place and a new event at the slot that was picked", () => {
    grid("Week", "view=week&date=2026-11-17");
    fireEvent.click(screen.getByLabelText("Planning, 9:00 AM – 10:00 AM, Work"));
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ id: meeting }));
    fireEvent.click(screen.getByLabelText("New event Wednesday, November 18 at 2 PM"));
    expect(h.push).toHaveBeenCalledWith({
      pathname: "/calendar-event-edit",
      params: { day: "2026-11-18", time: "14:00" },
    });
    fireEvent.click(screen.getByRole("button", { name: "New event" }));
    expect(h.push).toHaveBeenLastCalledWith({
      pathname: "/calendar-event-edit",
      params: { day: "2026-11-17" },
    });
  });

  it("moves a writable timed event with Alt and the arrow keys through the event write", async () => {
    grid("Week", "view=week&date=2026-11-17");
    const planning = screen.getByLabelText("Planning, 9:00 AM – 10:00 AM, Work");
    fireEvent.keyDown(planning, { key: "ArrowDown", altKey: true, repeat: true });
    expect(h.move).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.keyDown(planning, { key: "ArrowDown", altKey: true });
    });
    expect(h.move).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: meeting }),
      {
        startsAt: "2026-11-17T15:15:00.000Z",
        endsAt: "2026-11-17T16:15:00.000Z",
      },
      expect.any(Function),
    );
    await act(async () => {
      fireEvent.keyDown(screen.getByLabelText(/^Planning/), { key: "ArrowRight", altKey: true });
    });
    // While the move is unconfirmed the event is drawn where it was sent.
    expect(h.move).toHaveBeenCalledTimes(2);
    // A plain arrow is the page's, not a move.
    fireEvent.keyDown(screen.getByLabelText(/^Planning/), { key: "ArrowDown" });
    expect(h.move).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["2027-03-14", "07:00", "08:00", 1],
    ["2027-11-07", "07:00", "08:00", 2],
  ] as const)(
    "requires a choice when the New York clock changes on %s",
    async (date, from, to, n) => {
      h.timeZone = "America/New_York";
      h.events = [
        event(meeting, {
          title: "Planning",
          startsAt: `${date}T${from}:00.000Z`,
          endsAt: `${date}T${to}:00.000Z`,
        }),
      ];
      const { container } = grid("Week", `view=week&date=${date}`);
      const step = () =>
        fireEvent.keyDown(screen.getByLabelText(/^Planning/), { key: "ArrowUp", altKey: true });
      step();
      const choices = () => Array.from(container.querySelectorAll("dialog button"));
      expect(choices()).toHaveLength(n + 1);
      fireEvent.keyDown(choices()[0], { key: "ArrowRight" });
      fireEvent.keyDown(choices()[n], { key: "m" });
      expect(navigate).not.toHaveBeenCalled();
      expect(h.move).not.toHaveBeenCalled();
      expect(choices().at(-1)?.textContent).toContain("15 minutes earlier");
      fireEvent.click(choices()[0]);
      expect(h.move).not.toHaveBeenCalled();
      step();
      expect(h.move).not.toHaveBeenCalled();
      await act(async () => {
        fireEvent.click(choices()[n]);
      });
      expect(h.move).toHaveBeenCalledWith(
        expect.objectContaining({ id: meeting }),
        { startsAt: `${date}T06:45:00.000Z`, endsAt: `${date}T07:45:00.000Z` },
        expect.any(Function),
      );
    },
  );

  it("never moves a repeating event or one on a read-only calendar", async () => {
    grid("Week", "view=week&date=2026-11-17");
    await act(async () => {
      fireEvent.keyDown(screen.getByLabelText(/^Standup/), { key: "ArrowDown", altKey: true });
      fireEvent.keyDown(screen.getByLabelText(/^Shared review/), { key: "ArrowUp", altKey: true });
    });
    expect(h.move).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/^Standup/).getAttribute("aria-keyshortcuts")).toBeNull();
  });

  it("moves an event dropped on another day and time, and opens it when it is only clicked", async () => {
    const view = grid("Week", "view=week&date=2026-11-17");
    const columns = Array.from(view.container.querySelectorAll("section[aria-label$='timeline']"));
    columns.forEach((column, index) => {
      column.getBoundingClientRect = () =>
        ({ left: 100 + index * 100, right: 200 + index * 100, top: 0 }) as DOMRect;
    });
    const planning = screen.getByLabelText(/^Planning/);
    // Picked up at 9:30 on Tuesday (column 2), dropped at 1:30 on Thursday (column 4).
    fireEvent.pointerDown(planning, { button: 0, pointerId: 1, clientX: 350, clientY: 456 });
    fireEvent.pointerMove(planning, { pointerId: 1, clientX: 550, clientY: 648 });
    expect(view.container.querySelector("[data-calendar-drop]")).toBeTruthy();
    await act(async () => {
      fireEvent.pointerUp(planning, { pointerId: 1, clientX: 550, clientY: 648 });
    });
    expect(h.move).toHaveBeenCalledWith(
      expect.objectContaining({ id: meeting }),
      {
        startsAt: "2026-11-19T19:00:00.000Z",
        endsAt: "2026-11-19T20:00:00.000Z",
      },
      expect.any(Function),
    );
    // The click that ends a drag does not also open the event.
    fireEvent.click(screen.getByLabelText(/^Planning/));
    expect(open).not.toHaveBeenCalled();
    fireEvent.pointerDown(screen.getByLabelText(/^Planning/), {
      button: 0,
      pointerId: 2,
      clientX: 350,
      clientY: 456,
    });
    fireEvent.pointerUp(screen.getByLabelText(/^Planning/), { pointerId: 2 });
    fireEvent.click(screen.getByLabelText(/^Planning/));
    expect(open).toHaveBeenCalledTimes(1);
    expect(h.move).toHaveBeenCalledTimes(1);
  });

  it("lets a cancelled drag leave the next click to open the event", () => {
    grid("Week", "view=week&date=2026-11-17");
    const planning = screen.getByLabelText(/^Planning/);
    fireEvent.pointerDown(planning, { button: 0, pointerId: 1, clientX: 350, clientY: 456 });
    fireEvent.pointerMove(planning, { pointerId: 1, clientX: 550, clientY: 648 });
    fireEvent.pointerCancel(planning, { pointerId: 1 });
    expect(h.move).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText(/^Planning/));
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ id: meeting }));
  });

  describe("an event that continues past midnight", () => {
    // 11 PM Monday to 1 AM Tuesday in Chicago (UTC-6).
    const lateId = "f1000000-0000-4000-8000-0000000000d1";
    beforeEach(() => {
      h.events = [
        event(lateId, {
          title: "Late",
          startsAt: "2026-11-17T05:00:00.000Z",
          endsAt: "2026-11-17T07:00:00.000Z",
        }),
      ];
    });
    const tuesdayPart = () =>
      within(screen.getByLabelText("Tuesday, November 17 timeline")).getByTestId(
        "calendar-timeline-event",
      );

    it("moves the whole event from its real start when its next-day part is moved by key", async () => {
      grid("Week", "view=week&date=2026-11-17");
      await act(async () => {
        fireEvent.keyDown(tuesdayPart(), { key: "ArrowDown", altKey: true });
      });
      expect(h.move).toHaveBeenLastCalledWith(
        expect.objectContaining({ id: lateId }),
        {
          startsAt: "2026-11-17T05:15:00.000Z",
          endsAt: "2026-11-17T07:15:00.000Z",
        },
        expect.any(Function),
      );
    });

    it("moves the whole event by as much as its next-day part was dragged", async () => {
      const view = grid("Week", "view=week&date=2026-11-17");
      const columns = Array.from(
        view.container.querySelectorAll("section[aria-label$='timeline']"),
      );
      columns.forEach((column, index) => {
        column.getBoundingClientRect = () =>
          ({ left: 100 + index * 100, right: 200 + index * 100, top: 0 }) as DOMRect;
      });
      const part = tuesdayPart();
      // Picked up at 12:30 AM Tuesday, dropped so the part starts at 2 AM Wednesday: a day and
      // two hours later.
      fireEvent.pointerDown(part, { button: 0, pointerId: 1, clientX: 350, clientY: 24 });
      fireEvent.pointerMove(part, { pointerId: 1, clientX: 450, clientY: 120 });
      await act(async () => {
        fireEvent.pointerUp(part, { pointerId: 1, clientX: 450, clientY: 120 });
      });
      expect(h.move).toHaveBeenCalledWith(
        expect.objectContaining({ id: lateId }),
        {
          startsAt: "2026-11-18T07:00:00.000Z",
          endsAt: "2026-11-18T09:00:00.000Z",
        },
        expect.any(Function),
      );
    });
  });

  it("draws a confirmed Undo at the first time even when the calendar cannot be read again", async () => {
    let undone: (result: unknown) => void = () => {};
    h.move.mockImplementation(async (_event, _times, onUndone) => {
      undone = onUndone;
      return { ok: true, value: {} };
    });
    grid("Week", "view=week&date=2026-11-17");
    await act(async () => {
      fireEvent.keyDown(screen.getByLabelText(/^Planning/), { key: "ArrowRight", altKey: true });
    });
    const wednesday = screen.getByLabelText("Wednesday, November 18 timeline");
    expect(within(wednesday).getByLabelText(/^Planning/)).toBeTruthy();
    // The re-reads after the move and its Undo both fail, so the list never changes.
    act(() => undone({ ok: true, value: {} }));
    const tuesday = screen.getByLabelText("Tuesday, November 17 timeline");
    expect(within(tuesday).getByLabelText(/^Planning/)).toBeTruthy();
    expect(within(wednesday).queryByLabelText(/^Planning/)).toBeNull();
  });

  it("leaves keys pressed inside the Calendars picker to the picker", () => {
    grid("Week", "view=week&date=2026-11-17");
    fireEvent.click(screen.getByRole("button", { name: "Choose calendars" }));
    const picker = screen.getByRole("dialog");
    fireEvent.keyDown(within(picker).getByRole("button", { name: "Work" }), { key: "ArrowRight" });
    fireEvent.keyDown(within(picker).getByRole("button", { name: "Work" }), { key: "m" });
    expect(navigate).not.toHaveBeenCalled();
  });

  describe("opening scroll", () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      // 2 PM in Chicago.
      vi.setSystemTime(new Date("2026-11-17T20:00:00.000Z"));
    });
    afterEach(() => vi.useRealTimers());
    const scrollTop = (view: ReturnType<typeof grid>) =>
      (view.container.querySelector("[data-workspace-scroll]") as HTMLElement).scrollTop;

    it("follows today when the address is silent and the account follows today", () => {
      // 90 minutes before now: 12:30 PM.
      expect(scrollTop(grid("Week", "view=week"))).toBe(12.5 * 48);
    });

    it("opens at 8 AM when the address is silent and the account does not follow today", () => {
      h.autoFollowToday = false;
      expect(scrollTop(grid("Week", "view=week"))).toBe(8 * 48);
    });

    it("lets the address override the account either way", () => {
      h.autoFollowToday = false;
      const view = grid("Week", "view=week&follow=1");
      expect(scrollTop(view)).toBe(12.5 * 48);
      view.unmount();
      h.autoFollowToday = true;
      expect(scrollTop(grid("Week", "view=week&follow=0"))).toBe(8 * 48);
    });
  });

  it("measures the current week's first column after paging", () => {
    const observed: Element[] = [];
    const original = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class {
      observe(element: Element) {
        observed.push(element);
      }
      disconnect() {}
      unobserve() {}
    } as unknown as typeof ResizeObserver;
    try {
      const parsed = (search: string) => {
        const result = parseCalendarDestination("/calendar", new URLSearchParams(search));
        if (result?.status !== "valid") throw new Error(search);
        return result.destination;
      };
      const view = grid("Week", "view=week&date=2026-11-17");
      view.rerender(
        <CalendarEventNavigation.Provider value={open}>
          <BrowserCalendarGrid
            view="Week"
            destination={parsed("view=week&date=2026-11-24")}
            includeWeekends
            navigate={navigate}
          />
        </CalendarEventNavigation.Provider>,
      );
      const first = screen.getByLabelText("Sunday, November 22 timeline");
      expect(observed.at(-1)).toBe(first);
    } finally {
      globalThis.ResizeObserver = original;
    }
  });

  it("puts a refused move back where the calendar has it", async () => {
    h.move.mockResolvedValue({ ok: false, reason: "conflict" });
    grid("Week", "view=week&date=2026-11-17");
    await act(async () => {
      fireEvent.keyDown(screen.getByLabelText(/^Planning/), { key: "ArrowRight", altKey: true });
    });
    const tuesday = screen.getByLabelText("Tuesday, November 17 timeline");
    expect(within(tuesday).getByLabelText(/^Planning/)).toBeTruthy();
  });

  it("says when calendars are hidden and retries a failed read", () => {
    h.calendars = [{ ...calendar(work, "Work", true), isSelected: false }];
    const view = grid("Week", "view=week");
    expect(
      screen.getByText("Every calendar is hidden. Choose calendars to see their events."),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Choose calendars" }));
    expect(screen.getByText("calendar picker")).toBeTruthy();
    view.unmount();
    h.events = undefined as never;
    grid("Week", "view=week");
    fireEvent.click(screen.getByRole("button", { name: "Retry loading" }));
    expect(h.refetch).toHaveBeenCalled();
  });

  it("keeps the hour rail sticky even when comparison is off", () => {
    grid("Week", "view=week");
    expect(screen.getByTestId("calendar-home-time-rail").style.position).toBe("sticky");
  });
  it("returns to the exact recurrence and scroll offsets, with a slot fallback after deletion", async () => {
    const sameTitle = event(standup, { title: "Sync", recurrence: ["RRULE:FREQ=DAILY"] });
    h.events = [
      sameTitle,
      { ...sameTitle, startsAt: "2026-11-18T15:00:00Z", endsAt: "2026-11-18T16:00:00Z" },
    ];
    const show = () => grid("Week", "view=week&date=2026-11-17");
    const first = show();
    const pane = first.container.querySelector("[data-workspace-scroll]") as HTMLElement;
    pane.scrollLeft = 370;
    pane.scrollTop = 698;
    fireEvent.click(screen.getAllByLabelText(/^Sync/)[1]);
    first.unmount();
    const second = show();
    await waitFor(() => expect(screen.getAllByLabelText(/^Sync/)[1]).toHaveFocus());
    const restored = second.container.querySelector("[data-workspace-scroll]") as HTMLElement;
    expect([restored.scrollLeft, restored.scrollTop]).toEqual([370, 698]);
    fireEvent.click(screen.getAllByLabelText(/^Sync/)[1]);
    second.unmount();
    h.events = [sameTitle];
    show();
    await waitFor(() =>
      expect(screen.getByLabelText("New event Wednesday, November 18 at 9 AM")).toHaveFocus(),
    );
  });

  it("caps a five-way overlap and opens the hidden events from its chip", async () => {
    h.events = [
      ["critique", 630, 690],
      ["roadmap", 635, 680],
      ["partner", 640, 675],
      ["research", 645, 705],
      ["hiring", 650, 685],
    ].map(([title, start, end], index) =>
      event(`f1000000-0000-4000-8000-00000000020${index}`, {
        title: String(title),
        // Tuesday, November 17 in Chicago (UTC-6).
        startsAt: new Date(Date.UTC(2026, 10, 17, 6, Number(start))).toISOString(),
        endsAt: new Date(Date.UTC(2026, 10, 17, 6, Number(end))).toISOString(),
      }),
    );
    const mounted = grid("Week", "view=week&date=2026-11-17");
    const tuesday = screen.getByLabelText("Tuesday, November 17 timeline");
    // jsdom has no layout, so the column reads as its 96 px minimum: one lane and the chip.
    expect(within(tuesday).getAllByTestId("calendar-timeline-event")).toHaveLength(1);
    const chip = within(tuesday).getByRole("button", { name: "4 more events at 10:30 AM" });
    expect(chip.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(chip);
    const more = screen.getByRole("dialog", { name: "More events at 10:30 AM" });
    expect(within(more).getAllByRole("button")).toHaveLength(4);
    fireEvent.click(within(more).getByText("hiring"));
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ title: "hiring" }));
    mounted.unmount();
    grid("Week", "view=week&date=2026-11-17");
    await waitFor(() => expect(screen.getByRole("button", { name: /^hiring/ })).toHaveFocus());
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("month grid", () => {
  it("lists the weeks that touch the month, its first events and how many more each day has", () => {
    h.events = [
      ...(h.events as CalendarEvent[]),
      ...[1, 2, 3].map((hour) =>
        event(`f1000000-0000-4000-8000-00000000010${hour}`, {
          title: `Extra ${hour}`,
          startsAt: `2026-11-17T${String(16 + hour).padStart(2, "0")}:00:00.000Z`,
          endsAt: `2026-11-17T${String(16 + hour).padStart(2, "0")}:30:00.000Z`,
        }),
      ),
    ];
    grid("Month", "view=month&date=2026-11-17");
    expect(screen.getByRole("heading").textContent).toBe("November 2026");
    expect(h.eventsFrom).toEqual({ year: 2026, month: 11, day: 1 });
    expect(h.eventsDays).toBe(35);
    const tuesday = screen.getByLabelText("Tuesday, November 17");
    expect(within(tuesday).getAllByRole("button")).toHaveLength(6);
    fireEvent.click(within(tuesday).getByLabelText("1 more on Tuesday, November 17, 2026"));
    expect(navigate).toHaveBeenLastCalledWith("/calendar?view=day&date=2026-11-17");
    fireEvent.click(within(screen.getByLabelText("Thursday, November 19")).getByText("Holiday"));
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ id: holiday }));
    fireEvent.click(screen.getByLabelText("Next month"));
    expect(navigate).toHaveBeenLastCalledWith("/calendar?view=month&date=2026-12-01");
    expect(screen.queryByRole("button", { name: /weekends/ })).toBeNull();
  });

  it("shares any width among all seven columns so a phone shows Sunday to Saturday", () => {
    grid("Month", "view=month&date=2026-11-17");
    const cells = screen.getByLabelText("Tuesday, November 17").parentElement as HTMLElement;
    const weekdays = cells.previousElementSibling as HTMLElement;
    expect(weekdays.style.position).toBe("sticky");
    // jsdom 31 serializes the zero length as 0px.
    for (const row of [weekdays, cells])
      expect(row.style.gridTemplateColumns).toMatch(/^repeat\(7, minmax\(0(px)?, 1fr\)\)$/);
  });
});

it.each(["Day", "Week", "Month"] as const)(
  "draws the whole %s grid while its events are read and when every calendar is hidden",
  (view) => {
    const cells = view === "Month" ? 35 : view === "Week" ? 7 * 24 : 24;
    const drawn = () => document.querySelectorAll("[data-grid-slot]").length;
    h.pending = true;
    const loading = grid(view, "date=2026-11-17");
    expect(drawn()).toBe(cells);
    expect(document.querySelector("[data-workspace-scroll]")).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByText(/Loading/)).toBeNull();
    loading.unmount();
    h.pending = false;
    h.events = [];
    h.calendars = [{ ...calendar(work, "Work", true), isSelected: false }];
    grid(view, "date=2026-11-17");
    expect(drawn()).toBe(cells);
    expect(screen.getByText(/Every calendar is hidden/)).toBeVisible();
  },
);

it("keeps one toolbar in one place across all five views", () => {
  const pressed = () =>
    within(screen.getByRole("group", { name: "Calendar view" }))
      .getAllByRole("button")
      .map((button) => `${button.textContent}${button.ariaPressed === "true" ? "*" : ""}`);
  const titles = {
    Day: ["Tuesday, November 17", "Today"],
    Agenda: ["November 17 – 30, 2026", "Today is Tuesday, Nov 17"],
    Next: ["Tuesday, November 17", "Today"],
    Week: ["November 15 – 21, 2026", "Today is Tuesday, Nov 17"],
    Month: ["November 2026", "Today is Tuesday, Nov 17"],
  };
  for (const [view, [title, line]] of Object.entries(titles)) {
    const page = grid(view as BrowserCalendarLayout, "");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(title);
    expect(document.querySelector("[data-calendar-today-line]")?.textContent).toBe(line);
    expect(pressed()).toEqual(
      ["Next", "Agenda", "Day", "Week", "Month"].map((name) => (name === view ? `${name}*` : name)),
    );
    expect(screen.getByRole("button", { name: "New event" })).toBeVisible();
    // Next always answers for today, so it has nowhere to page to.
    expect(screen.queryAllByRole("button", { name: /^(Previous|Next) \w/ })).toHaveLength(
      view === "Next" ? 0 : 2,
    );
    page.unmount();
  }
});

it("marks today and the day on screen differently in every grid", () => {
  const mark = (name: RegExp) => screen.getByLabelText(name).style;
  const other = grid("Day", "view=day&date=2026-11-19");
  // Today keeps its ring while another day is open, and that day is filled.
  expect(mark(/^View Tuesday, November 17, 2026/).boxShadow).toContain("rgb(255, 59, 48)");
  expect(screen.getByLabelText(/^View Tuesday, November 17, 2026/)).toHaveAttribute(
    "aria-current",
    "date",
  );
  expect(mark(/^View Thursday, November 19, 2026, has events/).backgroundColor).toBe(
    "rgb(17, 17, 17)",
  );
  expect(screen.getByText("Tue · Today")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Go to today" }));
  expect(navigate).toHaveBeenLastCalledWith("/calendar?view=day");
  other.unmount();
  navigate.mockReset();
  for (const view of ["Day", "Week", "Month"] as const) {
    const page = grid(view, `view=${view.toLowerCase()}`);
    expect(mark(/^View Tuesday, November 17, 2026/).backgroundColor).toBe("rgb(255, 59, 48)");
    fireEvent.click(screen.getByRole("button", { name: "Go to today" }));
    expect(navigate).not.toHaveBeenCalled();
    page.unmount();
  }
});

it("lists a day's due items on request and jumps to a picked date", () => {
  h.items = [{ kind: "task", record: { id: "t", dueAt: "2026-11-17T20:00:00.000Z" } }];
  grid("Day", "view=day&date=2026-11-17");
  expect(screen.queryByText("1 listed")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "1 due, show" }));
  expect(screen.getByText("1 listed")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "1 due, hide" }));
  expect(screen.queryByText("1 listed")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Choose a date" }));
  fireEvent.click(screen.getByRole("button", { name: "February 3" }));
  expect(navigate).toHaveBeenLastCalledWith("/calendar?view=day&date=2027-02-03");
  expect(screen.queryByRole("button", { name: "February 3" })).toBeNull();
});

it("fills a tall page to midnight and gives a tall month cell more events", () => {
  const height = vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(1440);
  try {
    const week = grid("Week", "view=week&date=2026-11-17");
    expect(screen.getByLabelText("Tuesday, November 17 timeline").style.height).toBe("1440px");
    week.unmount();
    h.events = Array.from({ length: 9 }, (_, index) =>
      event(`many-${index}`, { title: `Many ${index}` }),
    );
    grid("Month", "view=month&date=2026-11-17");
    expect(
      within(screen.getByLabelText("Tuesday, November 17")).getAllByLabelText(/^Many/),
    ).toHaveLength(9);
  } finally {
    height.mockRestore();
  }
});

it("asks for a timezone before drawing a calendar", () => {
  h.timeZone = undefined;
  grid("Week", "view=week");
  expect(screen.getByText("Choose your account timezone to see your calendar.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Open Settings" }));
  expect(navigate).toHaveBeenCalledWith("/settings");
});

it("waits for layout preferences before drawing the grid", () => {
  h.ready = false;
  grid("Week", "view=week");
  expect(screen.getByLabelText("Loading calendar")).toBeTruthy();
  expect(screen.queryByRole("toolbar")).toBeNull();
});

it("names one stale calendar, adds events from a week away from today, and invites a first calendar", () => {
  h.calendars = [
    { ...calendar(work, "Work", true), provider: "local" } as Calendar,
    calendar(shared, "Shared", false),
  ];
  const view = grid("Week", "view=week&date=2026-12-08");
  expect(screen.getByRole("button", { name: "Shared may be out of date" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "New event" }));
  expect(h.push).toHaveBeenLastCalledWith({
    pathname: "/calendar-event-edit",
    params: { day: "2026-12-08" },
  });
  view.unmount();
  h.calendars = [];
  grid("Week", "view=week");
  expect(screen.getByText("No calendars yet. Connect or create one in Settings.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "New event" })).toBeNull();
});

it("can add events before calendars have loaded", () => {
  h.calendars = undefined;
  grid("Week", "view=week");
  expect(screen.getByRole("button", { name: "New event" })).toBeTruthy();
});

it("leaves keys typed in fields or with modifiers to the page", () => {
  const view = grid("Week", "view=week&date=2026-11-17");
  const root = view.container.querySelector("[data-calendar-grid]") as HTMLElement;
  const input = document.createElement("input");
  root.appendChild(input);
  fireEvent.keyDown(input, { key: "ArrowRight" });
  fireEvent.keyDown(root, { key: "ArrowRight", ctrlKey: true });
  fireEvent.keyDown(root, { key: "ArrowRight", altKey: true });
  const handled = new KeyboardEvent("keydown", { key: "m", bubbles: true, cancelable: true });
  handled.preventDefault();
  root.dispatchEvent(handled);
  expect(navigate).not.toHaveBeenCalled();
});

it("keeps a move drawn when its Undo is refused and redraws the calendar when it is unknown", async () => {
  const undos: Array<(result: unknown) => void> = [];
  h.move.mockImplementation(async (_event, _times, onUndone) => {
    undos.push(onUndone);
    return { ok: true, value: {} };
  });
  grid("Week", "view=week&date=2026-11-17");
  await act(async () => {
    fireEvent.keyDown(screen.getByLabelText(/^Planning/), { key: "ArrowRight", altKey: true });
  });
  const tuesday = screen.getByLabelText("Tuesday, November 17 timeline");
  const wednesday = screen.getByLabelText("Wednesday, November 18 timeline");
  act(() => undos[0]?.({ ok: false, reason: "rejected" }));
  expect(within(wednesday).getByLabelText(/^Planning/)).toBeTruthy();
  act(() => undos[0]?.({ ok: false, reason: "unknown" }));
  expect(within(tuesday).getByLabelText(/^Planning/)).toBeTruthy();
  expect(within(wednesday).queryByLabelText(/^Planning/)).toBeNull();
  // An Undo for a move that is no longer the drawn one changes nothing.
  act(() => undos[0]?.({ ok: true, value: {} }));
  expect(within(tuesday).getByLabelText(/^Planning/)).toBeTruthy();
});

it("starts a drag only with the primary button on a movable event, and only past the threshold", async () => {
  const view = grid("Week", "view=week&date=2026-11-17");
  const columns = Array.from(view.container.querySelectorAll("section[aria-label$='timeline']"));
  columns.forEach((column, index) => {
    column.getBoundingClientRect = () =>
      ({ left: 100 + index * 100, right: 200 + index * 100, top: 0 }) as DOMRect;
  });
  const preview = () => view.container.querySelector("[data-calendar-drop]");
  const planning = screen.getByLabelText(/^Planning/);
  // A secondary button never picks an event up.
  fireEvent.pointerDown(planning, { button: 2, pointerId: 1, clientX: 350, clientY: 456 });
  fireEvent.pointerMove(planning, { pointerId: 1, clientX: 550, clientY: 648 });
  expect(preview()).toBeNull();
  // Neither does an event on a read-only calendar.
  const shared = screen.getByLabelText(/^Shared review/);
  fireEvent.pointerDown(shared, { button: 0, pointerId: 3, clientX: 650, clientY: 600 });
  fireEvent.pointerMove(shared, { pointerId: 3, clientX: 350, clientY: 600 });
  expect(preview()).toBeNull();

  fireEvent.pointerDown(planning, { button: 0, pointerId: 4, clientX: 350, clientY: 456 });
  // Another pointer and a small wobble leave the event where it is.
  fireEvent.pointerMove(planning, { pointerId: 9, clientX: 550, clientY: 648 });
  fireEvent.pointerUp(planning, { pointerId: 9, clientX: 550, clientY: 648 });
  fireEvent.pointerMove(planning, { pointerId: 4, clientX: 351, clientY: 457 });
  expect(preview()).toBeNull();
  // Dropped outside every day column: nothing moves.
  fireEvent.pointerMove(planning, { pointerId: 4, clientX: 20, clientY: 648 });
  await act(async () => {
    fireEvent.pointerUp(planning, { pointerId: 4, clientX: 20, clientY: 648 });
  });
  expect(h.move).not.toHaveBeenCalled();

  // Dragged away and back to where it started: no write.
  fireEvent.pointerDown(planning, { button: 0, pointerId: 5, clientX: 350, clientY: 456 });
  fireEvent.pointerMove(planning, { pointerId: 5, clientX: 450, clientY: 456 });
  fireEvent.pointerMove(planning, { pointerId: 5, clientX: 350, clientY: 456 });
  await act(async () => {
    fireEvent.pointerUp(planning, { pointerId: 5, clientX: 350, clientY: 456 });
  });
  expect(h.move).not.toHaveBeenCalled();
});

it("closes a later day's overlap list from its chip with Escape, ignoring other keys", () => {
  h.events = [
    ["critique", 780, 840],
    ["roadmap", 785, 830],
    ["partner", 790, 825],
  ].map(([title, start, end], index) =>
    event(`f1000000-0000-4000-8000-00000000030${index}`, {
      title: String(title),
      // Friday, November 20 in Chicago (UTC-6), 1 PM: past the middle of the week.
      startsAt: new Date(Date.UTC(2026, 10, 20, 6, Number(start))).toISOString(),
      endsAt: new Date(Date.UTC(2026, 10, 20, 6, Number(end))).toISOString(),
      status: index === 1 ? "cancelled" : "confirmed",
    }),
  );
  grid("Week", "view=week&date=2026-11-17");
  const friday = screen.getByLabelText("Friday, November 20 timeline");
  const chip = within(friday).getByRole("button", { name: /more events at 1:00 PM/ });
  // Escape on a closed chip is left to the page.
  fireEvent.keyDown(chip, { key: "Escape" });
  fireEvent.click(chip);
  const more = screen.getByRole("dialog", { name: "More events at 1:00 PM" });
  fireEvent.keyDown(more, { key: "Tab" });
  fireEvent.keyDown(chip, { key: "Enter" });
  expect(screen.getByRole("dialog")).toBe(more);
  fireEvent.keyDown(chip, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(chip);
  expect(chip).toHaveAttribute("aria-expanded", "true");
  fireEvent.click(chip);
  expect(chip).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("creates an event on the half hour when the lower half of an hour is picked", () => {
  grid("Week", "view=week&date=2026-11-17");
  const slot = screen.getByLabelText("New event Wednesday, November 18 at 2 PM");
  const click = new MouseEvent("click", { bubbles: true, cancelable: true });
  // jsdom has no layout, so the pointer's offset within the slot is given directly.
  Object.defineProperty(click, "offsetY", { value: 30 });
  fireEvent(slot, click);
  expect(h.push).toHaveBeenLastCalledWith({
    pathname: "/calendar-event-edit",
    params: { day: "2026-11-18", time: "14:30" },
  });
});

it("adds a named removable companion rail without changing home slots or events", () => {
  h.timeZone = "America/New_York";
  grid("Week", "view=week&date=2026-03-15");
  const slots = screen
    .getAllByRole("button", { name: /^New event / })
    .map((node) => node.getAttribute("aria-label"));
  fireEvent.click(screen.getByRole("button", { name: "Add comparison zone" }));
  fireEvent.change(screen.getByLabelText("Comparison rail zone"), {
    target: { value: "Asia/Tokyo" },
  });
  const rail = screen.getByRole("complementary", {
    name: "Tokyo comparison for home date 2026-03-15",
  });
  expect(
    within(rail).getByRole("note", {
      name: "2026-03-15 23:00 America/New_York. 2026-03-16 12:00 GMT+9 Asia/Tokyo",
    }),
  ).toBeVisible();
  const comparedSlots = screen
    .getAllByRole("button", { name: /^New event / })
    .map((node) => node.getAttribute("aria-label"));
  expect(comparedSlots).toHaveLength(slots.length * 2);
  expect(
    comparedSlots
      .filter((_, index) => index % 2 === 0)
      .every((label, index) => label?.startsWith(`${slots[index]}. `)),
  ).toBe(true);
  expect(
    screen.getByRole("button", {
      name: /^New event Sunday, March 15 at 11 PM\. 2026-03-15 23:00 America\/New_York\. 2026-03-16 12:00 GMT\+9 Asia\/Tokyo$/,
    }),
  ).toBeVisible();
  expect(rail.style.width).toBe("150px");
  expect(screen.getByRole("region", { name: "Sunday, March 15 timeline" }).style.marginLeft).toBe(
    "150px",
  );
  expect(
    screen.getByText("Home zone: America/New_York. Event times stay in the home zone."),
  ).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Remove comparison" }));
  expect(screen.queryByRole("complementary", { name: /comparison for home date/ })).toBeNull();
  expect(
    screen
      .getAllByRole("button", { name: /^New event / })
      .map((node) => node.getAttribute("aria-label")),
  ).toEqual(slots);
  expect(h.move).not.toHaveBeenCalled();
  expect(h.push).not.toHaveBeenCalled();
});
it.each([
  [
    "2026-03-08",
    "2026-03-08 02:00 America/New_York. Skipped home time. No corresponding comparison instant.",
  ],
  [
    "2026-11-01",
    "2026-11-01 01:00 America/New_York. First occurrence: 2026-11-01 05:00 GMT Europe/London. Second occurrence: 2026-11-01 06:00 GMT Europe/London",
  ],
])("exposes accessible home DST context for %s", (day, label) => {
  h.timeZone = "America/New_York";
  grid("Week", `view=week&date=${day}`);
  fireEvent.click(screen.getByRole("button", { name: "Add comparison zone" }));
  expect(screen.getByRole("note", { name: label })).toBeVisible();
});
it("keeps all-day ownership and timed event labels intact when comparing zones", () => {
  grid("Week", "view=week&date=2026-11-17");
  const allDay = screen.getByLabelText("Thursday, November 19 all-day events").textContent;
  const timedLabels = screen
    .getAllByTestId("calendar-timeline-event")
    .map((node) => node.getAttribute("aria-label"));
  fireEvent.click(screen.getByRole("button", { name: "Add comparison zone" }));
  expect(screen.getByLabelText("Thursday, November 19 all-day events").textContent).toBe(allDay);
  expect(
    screen.getAllByTestId("calendar-timeline-event").map((node) => node.getAttribute("aria-label")),
  ).toEqual(timedLabels);
  expect(h.move).not.toHaveBeenCalled();
});

it.each([
  ["2026-10-04", 2, 1],
  ["2026-04-05", 1, 2],
])("exposes each valid Lord Howe half-hour on %s", (date, hour, count) => {
  h.timeZone = "Australia/Lord_Howe";
  grid("Week", `view=week&date=${date}`);
  fireEvent.click(screen.getByRole("button", { name: "Add comparison zone" }));
  const half = screen.getByRole("button", {
    name: new RegExp(
      `^New event .* at ${hour}:30 AM\\. ${date} 0${hour}:30 Australia/Lord_Howe\\.`,
    ),
  });
  expect(half.getAttribute("aria-label")).not.toContain("Skipped");
  expect(half.getAttribute("aria-label")?.includes("Second occurrence")).toBe(count === 2);
  fireEvent.click(half);
  expect(h.push).toHaveBeenCalledWith({
    pathname: "/calendar-event-edit",
    params: { day: date, time: `0${hour}:30` },
  });
});

it("preserves the scrolled home hour when comparison spacing changes", () => {
  const view = grid("Week", "view=week&date=2026-11-17");
  const scroller = view.container.querySelector<HTMLElement>("[data-workspace-scroll]");
  if (!scroller) throw new Error("Missing timed scroller");
  scroller.scrollTop = 600;
  fireEvent.click(screen.getByRole("button", { name: "Add comparison zone" }));
  expect(scroller.scrollTop).toBe(1200);
  expect(
    screen.getByRole("button", { name: /^New event Sunday, November 15 at 1:30 AM/ }).style.height,
  ).toBe("48px");
  scroller.scrollTop = 1440;
  fireEvent.click(screen.getByRole("button", { name: "Remove comparison" }));
  expect(scroller.scrollTop).toBe(720);
});

it("resizes only with explicit duration keys and preserves focus with comparison enabled", async () => {
  grid("Week", "view=week&date=2026-11-17");
  fireEvent.click(screen.getByRole("button", { name: "Add comparison zone" }));
  const event = screen.getByLabelText(/^Planning,/);
  event.focus();
  await act(async () =>
    fireEvent.keyDown(event, { key: "ArrowDown", altKey: true, shiftKey: true }),
  );
  expect(h.move).toHaveBeenCalledWith(
    expect.objectContaining({ id: meeting }),
    { startsAt: "2026-11-17T15:00:00.000Z", endsAt: "2026-11-17T16:15:00.000Z" },
    expect.any(Function),
  );
  expect(document.activeElement).toBe(event);
  const count = h.move.mock.calls.length;
  fireEvent.keyDown(event, { key: "ArrowRight", altKey: true, shiftKey: true });
  fireEvent.keyDown(event, { key: "ArrowUp", shiftKey: true });
  fireEvent.keyDown(event, { key: "ArrowDown", altKey: true, shiftKey: true, repeat: true });
  expect(h.move).toHaveBeenCalledTimes(count);
  expect(event.getAttribute("aria-keyshortcuts")).toContain("Alt+Shift+ArrowDown");
});
it("refuses duration keys on recurring and read-only events with Sonner only", () => {
  grid("Week", "view=week&date=2026-11-17");
  for (const name of [/^Standup,/, /^Shared review,/])
    fireEvent.keyDown(screen.getByLabelText(name), {
      key: "ArrowDown",
      altKey: true,
      shiftKey: true,
    });
  expect(h.move).not.toHaveBeenCalled();
  expect(h.resizeError).toHaveBeenCalledWith(
    "Change the length in the editor.",
    expect.any(String),
  );
  expect(screen.queryByText("Change the length in the editor.")).toBeNull();
});

it("keeps continuation-day focus by requiring duration changes from the start-day segment", () => {
  h.events = [
    event(meeting, {
      title: "Midnight",
      startsAt: "2026-11-18T05:45:00.000Z",
      endsAt: "2026-11-18T06:15:00.000Z",
    }),
  ];
  grid("Week", "view=week&date=2026-11-17");
  const continuation = within(
    screen.getByRole("region", { name: "Wednesday, November 18 timeline" }),
  ).getByLabelText(/^Midnight,/);
  continuation.focus();
  fireEvent.keyDown(continuation, { key: "ArrowUp", altKey: true, shiftKey: true });
  expect(h.move).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(continuation);
  expect(continuation.getAttribute("aria-keyshortcuts")).not.toContain("Alt+Shift");
});

it.each([true, false])(
  "retains focused resized event when three-way overlap exceeds lanes and settles %s",
  async (ok) => {
    const deferred = Promise.withResolvers<{ ok: boolean; reason?: string }>();
    h.move.mockReturnValue(deferred.promise);
    h.events = [
      event(meeting, { title: "Long" }),
      event(standup, {
        title: "Middle",
        startsAt: "2026-11-17T15:15:00.000Z",
        endsAt: "2026-11-17T15:45:00.000Z",
      }),
      event(readOnly, {
        title: "Late",
        startsAt: "2026-11-17T15:45:00.000Z",
        endsAt: "2026-11-17T16:15:00.000Z",
      }),
    ];
    grid("Week", "view=week&date=2026-11-17");
    const middle = screen.getByLabelText(/^Middle,/);
    await act(async () => {
      middle.focus();
    });
    await act(async () =>
      fireEvent.keyDown(middle, { key: "ArrowDown", altKey: true, shiftKey: true }),
    );
    expect(screen.getByLabelText(/^Middle,/)).toBe(middle);
    expect(document.activeElement).toBe(middle);
    expect(screen.getByRole("button", { name: /2 more/ })).toBeVisible();
    await act(async () => {
      deferred.resolve(ok ? { ok: true } : { ok: false, reason: "rejected" });
    });
    expect(screen.getByLabelText(/^Middle,/)).toBe(middle);
    expect(document.activeElement).toBe(middle);
    expect(h.move).toHaveBeenCalledOnce();
  },
);
it("ignores a second resize before replacing the first pending preview", async () => {
  const deferred = Promise.withResolvers<{ ok: true }>();
  h.move.mockReturnValue(deferred.promise);
  const view = grid("Week", "view=week&date=2026-11-17");
  const target = screen.getByLabelText(/^Planning,/);
  await act(async () => {
    target.focus();
    fireEvent.keyDown(target, { key: "ArrowDown", altKey: true, shiftKey: true });
  });
  expect(target.getAttribute("aria-label")).toContain("10:15 AM");
  await act(async () =>
    fireEvent.keyDown(target, { key: "ArrowDown", altKey: true, shiftKey: true }),
  );
  expect(h.move).toHaveBeenCalledOnce();
  expect(target.getAttribute("aria-label")).toContain("10:15 AM");
  await act(async () => {
    deferred.resolve({ ok: true });
  });
  h.readError = true;
  h.refetch.mockRejectedValue(new Error("reread offline"));
  const route = parseCalendarDestination(
    "/calendar",
    new URLSearchParams("view=week&date=2026-11-17"),
  );
  if (route?.status !== "valid") throw new Error("Invalid fixture");
  view.rerender(
    <CalendarEventNavigation.Provider value={open}>
      <BrowserCalendarGrid
        view="Week"
        destination={route.destination}
        includeWeekends
        navigate={navigate}
      />
    </CalendarEventNavigation.Provider>,
  );
  await expect(h.refetch()).rejects.toThrow("reread offline");
  // A failed reread retains the same older source snapshot and its confirmed preview.
  expect(target.getAttribute("aria-label")).toContain("10:15 AM");
  expect(document.activeElement).toBe(target);
});

/** Gives the drawn day columns a place, which jsdom has none of. */
function placeColumns(container: HTMLElement) {
  container.querySelectorAll("section[aria-label$='timeline']").forEach((column, index) => {
    column.getBoundingClientRect = () =>
      ({ left: 100 + index * 100, right: 200 + index * 100, top: 0 }) as DOMRect;
  });
}
const box = () => screen.queryByRole("dialog", { name: "New event box" });
const boxSpan = () => JSON.parse(screen.getByRole("status").textContent ?? "null");

describe("drawing on the grid", () => {
  beforeEach(() => {
    h.quick = true;
  });

  it("draws a new event with a drag, and names it in place", async () => {
    vi.useFakeTimers();
    try {
      const view = grid("Week", "view=week&date=2026-11-17");
      placeColumns(view.container);
      const slot = screen.getByLabelText("New event Wednesday, November 18 at 2 PM");
      // 2 PM is 672 pixels down. A pixel or two is still a click.
      fireEvent.pointerDown(slot, { button: 0, pointerId: 1, clientY: 674 });
      fireEvent.pointerMove(slot, { pointerId: 1, clientY: 676 });
      expect(view.container.querySelector("[data-calendar-drawn]")).toBeNull();
      fireEvent.pointerMove(slot, { pointerId: 1, clientY: 744 });
      expect(view.container.querySelector("[data-calendar-drawn]")?.textContent).toBe(
        "2:00 – 3:30 PM",
      );
      expect(box()).toBeNull();
      fireEvent.pointerUp(slot, { pointerId: 1, clientY: 744 });
      fireEvent.click(slot);
      expect(boxSpan()).toEqual({
        day: { year: 2026, month: 11, day: 18 },
        start: 840,
        end: 930,
      });
      expect(h.push).not.toHaveBeenCalled();
      act(() => void vi.advanceTimersByTime(1));
      // A click draws one of the usual length, and closing it goes back to its slot.
      fireEvent.click(slot);
      expect(boxSpan()).toMatchObject({ start: 840, end: 885 });
      fireEvent.click(screen.getByRole("button", { name: "Put away" }));
      expect(box()).toBeNull();
      expect(slot).toHaveFocus();
    } finally {
      vi.useRealTimers();
    }
  });

  it("leaves scrolling to a finger, other buttons and a pointer that was taken away", () => {
    const view = grid("Week", "view=week&date=2026-11-17");
    placeColumns(view.container);
    const slot = screen.getByLabelText("New event Wednesday, November 18 at 2 PM");
    const drag = (init: object, end: "pointerUp" | "pointerCancel" = "pointerUp") => {
      fireEvent.pointerDown(slot, { pointerId: 3, clientY: 674, ...init });
      fireEvent.pointerMove(slot, { pointerId: 3, clientY: 800 });
      fireEvent[end](slot, { pointerId: 3, clientY: 800 });
    };
    drag({ button: 0, pointerType: "touch" });
    drag({ button: 2 });
    drag({ button: 0 }, "pointerCancel");
    expect(box()).toBeNull();
    // A press on an event is not a press on the hour under it.
    fireEvent.pointerDown(screen.getByLabelText(/^Standup/), { button: 2, pointerId: 4 });
    fireEvent.pointerMove(slot, { pointerId: 4, clientY: 800 });
    expect(view.container.querySelector("[data-calendar-drawn]")).toBeNull();
  });

  it("holds the box where it is while its event is being sent", () => {
    grid("Week", "view=week&date=2026-11-17");
    fireEvent.click(screen.getByLabelText("New event Wednesday, November 18 at 2 PM"));
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    fireEvent.click(screen.getByLabelText("New event Thursday, November 19 at 9 AM"));
    expect(boxSpan()).toMatchObject({ day: { day: 18 } });
  });

  it("changes how long an event lasts by its bottom edge", async () => {
    const view = grid("Week", "view=week&date=2026-11-17");
    placeColumns(view.container);
    const planning = screen.getByLabelText(/^Planning/);
    const edge = planning.querySelector("[data-calendar-edge]") as HTMLElement;
    // Neither a repeating event nor someone else's calendar has an edge to pull.
    for (const name of [/^Standup/, /^Shared review/])
      expect(screen.getByLabelText(name).querySelector("[data-calendar-edge]")).toBeNull();
    // Planning is from 9 to 10, so its edge is 480 pixels down.
    const pull = async (to: number) => {
      fireEvent.pointerDown(edge, { button: 0, pointerId: 5, clientX: 350, clientY: 478 });
      fireEvent.pointerMove(edge, { pointerId: 5, clientX: 350, clientY: to });
      const drawn = view.container.querySelector<HTMLElement>("[data-calendar-drop]");
      await act(async () => {
        fireEvent.pointerUp(edge, { pointerId: 5, clientX: 350, clientY: to });
      });
      fireEvent.click(edge);
      return drawn?.style.height;
    };
    expect(await pull(526)).toBe("96px");
    expect(h.move).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: meeting }),
      { startsAt: "2026-11-17T15:00:00.000Z", endsAt: "2026-11-17T17:00:00.000Z" },
      expect.any(Function),
    );
    expect(open).not.toHaveBeenCalled();
  });

  it("never pulls an event shorter than a quarter hour", async () => {
    const view = grid("Week", "view=week&date=2026-11-17");
    placeColumns(view.container);
    const edge = screen
      .getByLabelText(/^Planning/)
      .querySelector("[data-calendar-edge]") as HTMLElement;
    fireEvent.pointerDown(edge, { button: 0, pointerId: 5, clientX: 350, clientY: 478 });
    fireEvent.pointerMove(edge, { pointerId: 5, clientX: 350, clientY: 100 });
    await act(async () => {
      fireEvent.pointerUp(edge, { pointerId: 5, clientX: 350, clientY: 100 });
    });
    expect(h.move).toHaveBeenLastCalledWith(
      expect.anything(),
      { startsAt: "2026-11-17T15:00:00.000Z", endsAt: "2026-11-17T15:15:00.000Z" },
      expect.any(Function),
    );
  });

  it("adds an event from the room left in a month's cell", () => {
    const month = grid("Month", "view=month&date=2026-11-17");
    fireEvent.click(screen.getByLabelText("New event Friday, November 13"));
    expect(boxSpan()).toEqual({ day: { year: 2026, month: 11, day: 13 } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    fireEvent.click(screen.getByLabelText("New event Monday, November 16"));
    expect(boxSpan()).toMatchObject({ day: { day: 13 } });
    fireEvent.click(screen.getByRole("button", { name: "Put away" }));
    expect(box()).toBeNull();
    month.unmount();
    const again = grid("Month", "view=month&date=2026-11-17");
    fireEvent.click(screen.getByLabelText("New event Monday, November 16"));
    expect(boxSpan()).toEqual({ day: { year: 2026, month: 11, day: 16 } });
    again.unmount();
    // Until the box is ready, the full editor opens instead.
    h.quick = false;
    grid("Month", "view=month&date=2026-11-17");
    fireEvent.click(screen.getByLabelText("New event Friday, November 13"));
    expect(h.push).toHaveBeenLastCalledWith({
      pathname: "/calendar-event-edit",
      params: { day: "2026-11-13" },
    });
  });
});

describe("the edges of drawing and pulling", () => {
  const at = (x: number, y: number) => ({ pointerId: 6, clientX: x, clientY: y });

  it("draws in a single day, and stops at midnight", () => {
    h.quick = true;
    const view = grid("Day", "view=day&date=2026-11-17");
    placeColumns(view.container);
    const slot = screen.getByLabelText("New event Tuesday, November 17 at 11 PM");
    fireEvent.pointerDown(slot, { button: 0, ...at(150, 1106) });
    fireEvent.pointerMove(slot, at(150, 1300));
    fireEvent.pointerUp(slot, at(150, 1300));
    expect(boxSpan()).toMatchObject({ start: 1380, end: 1440 });
  });

  it("follows only the pointer that started, and nothing when it never moved", () => {
    h.quick = true;
    const view = grid("Week", "view=week&date=2026-11-17");
    placeColumns(view.container);
    const slot = screen.getByLabelText("New event Sunday, November 15 at 2 PM");
    fireEvent.pointerDown(slot, { button: 0, ...at(150, 674) });
    fireEvent.pointerMove(slot, { ...at(150, 800), pointerId: 7 });
    fireEvent.pointerUp(slot, { ...at(150, 800), pointerId: 7 });
    fireEvent.pointerUp(slot, at(150, 674));
    expect(box()).toBeNull();
    expect(view.container.querySelector("[data-calendar-drawn]")).toBeNull();
    // The box opens beside its day: Sunday's to the right, Saturday's to the left.
    fireEvent.click(slot);
    expect(boxSpan()).toMatchObject({ day: { day: 15 } });
    fireEvent.click(screen.getByLabelText("New event Saturday, November 21 at 2 PM"));
    expect(boxSpan()).toMatchObject({ day: { day: 21 } });
  });

  it("changes nothing when an edge or an event is let go where it was, or off the days", async () => {
    const view = grid("Week", "view=week&date=2026-11-17");
    placeColumns(view.container);
    const planning = screen.getByLabelText(/^Planning/);
    const edge = planning.querySelector("[data-calendar-edge]") as HTMLElement;
    const pull = async (on: HTMLElement, from: [number, number], ...to: [number, number][]) => {
      fireEvent.pointerDown(on, { button: 0, ...at(...from) });
      for (const [x, y] of to) fireEvent.pointerMove(on, at(x, y));
      await act(async () => {
        fireEvent.pointerUp(on, at(...(to.at(-1) as [number, number])));
      });
    };
    await pull(edge, [350, 478], [350, 540], [350, 479]);
    await pull(planning, [350, 440], [350, 500], [2000, 500]);
    expect(h.move).not.toHaveBeenCalled();
  });

  it("closes the edge of an event that ends at midnight", () => {
    h.events = [
      event("late", { startsAt: "2026-11-18T04:00:00.000Z", endsAt: "2026-11-18T06:00:00.000Z" }),
    ];
    grid("Week", "view=week&date=2026-11-17");
    expect(document.querySelectorAll("[data-calendar-edge]")).toHaveLength(1);
  });
});

it("fits a month's cell to the room it has, and says how many events are left over", () => {
  h.width = 1280;
  h.events = Array.from({ length: 6 }, (_, index) => event(`plan-${index}`, {}));
  const tall = vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(2000);
  try {
    const month = grid("Month", "view=month&date=2026-11-17");
    expect(screen.queryByRole("button", { name: /more on/ })).toBeNull();
    month.unmount();
    tall.mockReturnValue(480);
    grid("Month", "view=month&date=2026-11-17");
    fireEvent.click(screen.getByRole("button", { name: /more on Tuesday, November 17/ }));
    expect(navigate).toHaveBeenLastCalledWith("/calendar?view=day&date=2026-11-17");
  } finally {
    tall.mockRestore();
  }
});

it("puts the month and the agenda beside a wide Day, in place of the strip and the due count", () => {
  const width = vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(1100);
  h.items = [{ kind: "task", record: { id: "t", dueAt: "2026-11-17T20:00:00.000Z" } }];
  try {
    const day = grid("Day", "view=day&date=2026-11-17");
    expect(screen.queryByRole("button", { name: /due, show/ })).toBeNull();
    expect(screen.getAllByRole("button", { name: /^View / })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Pick the 20th" }));
    expect(navigate).toHaveBeenLastCalledWith("/calendar?view=day&date=2026-11-20");
    day.unmount();
    grid("Week", "view=week&date=2026-11-17");
    expect(screen.queryByRole("complementary", { name: "Day beside" })).toBeNull();
  } finally {
    width.mockRestore();
  }
});

describe("the trackpad", () => {
  /** A wheel turn at a time of its own; the next one 10 ms later belongs to the same swipe. */
  const wheel = (target: Element, at: number, init: WheelEventInit) => {
    const event = new WheelEvent("wheel", { bubbles: true, cancelable: true, ...init });
    // jsdom leaves the modifier out of the wheel's own constructor.
    Object.defineProperty(event, "timeStamp", { value: at });
    fireEvent(target, event);
    return event;
  };
  const slot = () => screen.getByLabelText("New event Wednesday, November 18 at 2 PM");

  it("turns one page for one swipe, however long it glides", () => {
    grid("Week", "view=week&date=2026-11-17");
    for (let turn = 0; turn < 20; turn++) wheel(slot(), 1000 + turn * 10, { deltaX: 30 });
    expect(navigate.mock.calls).toEqual([["/calendar?view=week&date=2026-11-24"]]);
    // Up and down still scrolls the hours.
    expect(wheel(slot(), 3000, { deltaX: 5, deltaY: 60 }).defaultPrevented).toBe(false);
    for (let turn = 0; turn < 4; turn++) wheel(slot(), 5000 + turn * 10, { deltaX: -30 });
    expect(navigate).toHaveBeenLastCalledWith("/calendar?view=week&date=2026-11-10");
    expect(navigate).toHaveBeenCalledTimes(2);
  });

  it("scrolls sideways instead where the days don't fit", () => {
    grid("Week", "view=week&date=2026-11-17");
    const scroller = document.querySelector("[data-workspace-scroll]") as HTMLElement;
    Object.defineProperty(scroller, "scrollWidth", { value: 900 });
    for (let turn = 0; turn < 9; turn++) wheel(slot(), 1000 + turn * 10, { deltaX: 30 });
    expect(navigate).not.toHaveBeenCalled();
  });

  it("pinches between Day, Week and Month, closer at the day under the pointer", () => {
    const week = grid("Week", "view=week&date=2026-11-17");
    wheel(slot(), 1000, { deltaY: -20, ctrlKey: true });
    expect(navigate).not.toHaveBeenCalled();
    wheel(slot(), 1010, { deltaY: -20, ctrlKey: true });
    expect(navigate).toHaveBeenLastCalledWith("/calendar?view=day&date=2026-11-18");
    wheel(slot(), 2000, { deltaY: 40, ctrlKey: true });
    expect(navigate).toHaveBeenLastCalledWith("/calendar?view=month&date=2026-11-17");
    week.unmount();
    navigate.mockReset();
    // The widest view has nothing wider, and a list has nothing to zoom.
    grid("Month", "view=month&date=2026-11-17").unmount();
    grid("Agenda", "view=agenda");
    wheel(screen.getByText("agenda"), 9000, { deltaY: 90, ctrlKey: true });
    expect(navigate).not.toHaveBeenCalled();
  });

  it("understands the pinch WebKit names itself", () => {
    grid("Month", "view=month&date=2026-11-17");
    const cell = screen.getByLabelText("Friday, November 13");
    const pinch = (type: string, scale?: number) => {
      const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), { scale });
      fireEvent(cell, event);
      return event;
    };
    expect(pinch("gesturestart").defaultPrevented).toBe(true);
    pinch("gestureend", 0.4);
    expect(navigate).not.toHaveBeenCalled();
    pinch("gestureend", 1.8);
    expect(navigate).toHaveBeenLastCalledWith("/calendar?view=week&date=2026-11-13");
  });
});
