// @vitest-environment jsdom
import { parseCalendarDestination } from "@personal-os/client-features/navigation";
import type { Calendar, CalendarEvent } from "@personal-os/domain";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BrowserCalendarGrid } from "./grid.web";
import { CalendarEventNavigation } from "./ui";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});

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
    blocks: [],
    blockSourceEventId: null,
    updatedAt: "2026-11-12T10:00:00.000Z",
    ...change,
  }) as CalendarEvent;

const h = vi.hoisted(() => ({
  events: [] as unknown[],
  calendars: [] as unknown[] | undefined,
  pending: false,
  move: vi.fn(),
  push: vi.fn(),
  refetch: vi.fn(),
  eventsFrom: undefined as unknown,
  eventsDays: 0,
  autoFollowToday: true,
}));

vi.mock("expo-router", () => ({ router: { push: h.push } }));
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
}));
vi.mock("../../components/icons", () => ({ Icon: () => <span /> }));
vi.mock("./calendar-picker", () => ({
  CalendarPicker: () => (
    <div role="dialog" aria-modal="true">
      <p>calendar picker</p>
      <button type="button">Work</button>
    </div>
  ),
}));
vi.mock("./ui", async () => {
  const { createContext } = await import("react");
  return {
    CalendarEventNavigation: createContext((_: unknown) => {}),
    eventColor: () => "#3366ff",
  };
});
vi.mock("./data", () => ({
  useCalendarScope: () => ({ timeZone: "America/Chicago" }),
  useToday: () => ({ year: 2026, month: 11, day: 17 }),
  useWeekStart: () => "sunday",
  useCalendarLayoutPreferences: () => ({
    ready: true,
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
      isPlaceholderData: false,
      dataUpdatedAt: 1,
      refetch: h.refetch,
    };
  },
  useEventWrites: () => ({ move: h.move }),
}));

const open = vi.fn();
const navigate = vi.fn();
function grid(view: "Week" | "Month", search: string, includeWeekends = true) {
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
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init);
    this.pointerId = init.pointerId ?? 0;
  }
}
if (!("PointerEvent" in window)) Object.assign(window, { PointerEvent: TestPointerEvent });

beforeEach(() => {
  h.pending = false;
  h.autoFollowToday = true;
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

  it("caps a five-way overlap and opens the hidden events from its chip", () => {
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
    grid("Week", "view=week&date=2026-11-17");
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
    fireEvent.keyDown(more, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("month grid", () => {
  it("lists six weeks around the month, its first events and how many more each day has", () => {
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
    expect(h.eventsDays).toBe(42);
    const tuesday = screen.getByLabelText("Tuesday, November 17");
    expect(within(tuesday).getAllByRole("button")).toHaveLength(5);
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
    for (const row of [weekdays, cells])
      expect(row.style.gridTemplateColumns).toBe("repeat(7, minmax(0, 1fr))");
  });
});

it("shows loading before the first read arrives", () => {
  h.pending = true;
  grid("Week", "");
  expect(screen.getByLabelText("Loading calendar")).toBeTruthy();
});
