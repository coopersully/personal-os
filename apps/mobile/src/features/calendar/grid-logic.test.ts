import type { CalendarEvent } from "@personal-os/domain";
import { expect, it } from "vitest";
import {
  clockParam,
  gridTitle,
  localDaysBetween,
  minLaneWidth,
  overflowChipWidth,
  placeTimelineEvents,
  resizedEventTimes,
  shiftedEventTimes,
  todayLine,
  withPendingMove,
} from "./grid-logic";
import type { DayEventLayout } from "./logic";

const d = (year: number, month: number, day: number) => ({ year, month, day });

it("titles a week inside a month, across months and across years, and a month", () => {
  expect(gridTitle("Week", [d(2026, 11, 15), d(2026, 11, 21)], d(2026, 11, 17))).toBe(
    "November 15 – 21, 2026",
  );
  expect(gridTitle("Week", [d(2026, 11, 29), d(2026, 12, 5)], d(2026, 12, 1))).toBe(
    "November 29 – December 5, 2026",
  );
  expect(gridTitle("Week", [d(2026, 12, 27), d(2027, 1, 2)], d(2026, 12, 30))).toBe(
    "Dec 27, 2026 – Jan 2, 2027",
  );
  expect(gridTitle("Month", [], d(2027, 2, 1))).toBe("February 2027");
});

it("leaves the year out of a narrow title only when today already tells it", () => {
  const today = d(2026, 12, 30);
  const week = (from: ReturnType<typeof d>, to: ReturnType<typeof d>) =>
    gridTitle("Week", [from, to], from, today);
  expect(week(d(2026, 12, 27), d(2027, 1, 2))).toBe("Dec 27 – Jan 2");
  expect(week(d(2026, 12, 13), d(2026, 12, 19))).toBe("Dec 13 – 19");
  expect(week(d(2027, 12, 26), d(2028, 1, 1))).toBe("Dec 26, 2027 – Jan 1, 2028");
  expect(week(d(2027, 2, 7), d(2027, 2, 13))).toBe("Feb 7 – 13, 2027");
});

it("always names today, and how far off the day on screen is", () => {
  const today = d(2026, 12, 30);
  expect(todayLine(today, today)).toBe("Today");
  expect(todayLine(null, today)).toBe("Today is Wednesday, Dec 30");
  expect(todayLine(d(2026, 12, 31), today)).toBe("Tomorrow · Today is Wednesday, Dec 30");
  expect(todayLine(d(2026, 12, 29), today)).toBe("Yesterday · Today is Wednesday, Dec 30");
  expect(todayLine(d(2027, 1, 9), today)).toBe("In 10 days · Today is Wednesday, Dec 30");
  expect(todayLine(d(2026, 12, 20), today)).toBe("10 days ago · Today is Wednesday, Dec 30");
});

it("draws a pending move until the calendar is read again after it settles", () => {
  const event = { id: "a", startsAt: "s", endsAt: "e" } as CalendarEvent;
  const pending = { id: "a", startsAt: "S", endsAt: "E" };
  expect(withPendingMove([event], pending, 5)[0]?.startsAt).toBe("S");
  expect(withPendingMove([event], { ...pending, settledAt: 10 }, 5)[0]?.startsAt).toBe("S");
  expect(withPendingMove([event], { ...pending, settledAt: 10 }, 11)[0]?.startsAt).toBe("s");
  expect(withPendingMove([event], null, 11)).toEqual([event]);
});

it("writes the editor's start time", () => {
  expect(clockParam(0)).toBe("00:00");
  expect(clockParam(14 * 60 + 30)).toBe("14:30");
});

const lane = (id: string, column: number, columns: number, start: number, end: number) =>
  ({
    event: { id } as CalendarEvent,
    column,
    columns,
    startMinute: start,
    endMinute: end,
  }) satisfies DayEventLayout;
// The demo account's five-way overlap: 10:30 to 11:45, every event in its own lane.
const five = [
  lane("critique", 0, 5, 630, 690),
  lane("roadmap", 1, 5, 635, 680),
  lane("partner", 2, 5, 640, 675),
  lane("research", 3, 5, 645, 705),
  lane("hiring", 4, 5, 650, 685),
];

it("caps a five-way overlap at the lanes that fit and hides the rest behind one chip", () => {
  const { placed, chips } = placeTimelineEvents(five, 115);
  // 115 px leaves room for one readable lane beside the chip.
  expect(placed.map((layout) => layout.event.id)).toEqual(["critique"]);
  expect(placed[0]).toMatchObject({ left: 0, width: 115 - overflowChipWidth });
  expect(chips).toEqual([
    {
      startMinute: 630,
      left: 115 - overflowChipWidth,
      width: overflowChipWidth,
      events: ["roadmap", "partner", "research", "hiring"].map((id) => ({ id })),
    },
  ]);
});

it("overlaps the lanes it shows with an offset and never draws one under the minimum", () => {
  const { placed, chips } = placeTimelineEvents(five, 200);
  expect(placed.map((layout) => layout.event.id)).toEqual(["critique", "roadmap", "partner"]);
  for (const layout of placed) expect(layout.width).toBeGreaterThanOrEqual(minLaneWidth);
  const [first, second] = placed;
  // Each lane but the last reaches under the next.
  expect((first?.left ?? 0) + (first?.width ?? 0)).toBeGreaterThan(second?.left ?? 0);
  expect(first?.labelWidth).toBe(second?.left);
  expect(chips[0]?.events).toHaveLength(2);
});

it("keeps equal side-by-side lanes when every lane fits, as on the web grid and iPhone", () => {
  const { placed, chips } = placeTimelineEvents(five, 400);
  expect(chips).toEqual([]);
  expect(placed.map((layout) => [layout.left, layout.width])).toEqual([
    [0, 80],
    [80, 80],
    [160, 80],
    [240, 80],
    [320, 80],
  ]);
  // Separate groups are placed independently.
  const apart = placeTimelineEvents([lane("a", 0, 1, 60, 120), ...five], 115);
  expect(apart.placed[0]).toMatchObject({ left: 0, width: 115 });
  expect(apart.chips).toHaveLength(1);
});

it("moves an event from 11 PM Monday to 1 AM Tuesday from its real start, across midnight", () => {
  // Monday, November 16, 11 PM to Tuesday 1 AM in Chicago (UTC-6).
  const late = { startsAt: "2026-11-17T05:00:00.000Z", endsAt: "2026-11-17T07:00:00.000Z" };
  const zone = "America/Chicago";
  expect(shiftedEventTimes(late, zone, 0, 15)).toEqual({
    startsAt: "2026-11-17T05:15:00.000Z",
    endsAt: "2026-11-17T07:15:00.000Z",
  });
  expect(shiftedEventTimes(late, zone, 1, 0)).toEqual({
    startsAt: "2026-11-18T05:00:00.000Z",
    endsAt: "2026-11-18T07:00:00.000Z",
  });
  // An hour and a quarter later starts it after midnight, on Tuesday.
  expect(shiftedEventTimes(late, zone, 0, 75)).toEqual({
    startsAt: "2026-11-17T06:15:00.000Z",
    endsAt: "2026-11-17T08:15:00.000Z",
  });
  expect(shiftedEventTimes(late, zone, 0, -15 * 93)).toEqual({
    startsAt: "2026-11-16T05:45:00.000Z",
    endsAt: "2026-11-16T07:45:00.000Z",
  });
  expect(localDaysBetween(d(2026, 11, 30), d(2026, 12, 2))).toBe(2);
  expect(localDaysBetween(d(2026, 11, 17), d(2026, 11, 16))).toBe(-1);
});

it("moves an event whose start has seconds without asking about a clock change", () => {
  const synced = { startsAt: "2026-11-17T05:00:03.850Z", endsAt: "2026-11-17T05:30:03.850Z" };
  expect(shiftedEventTimes(synced, "America/Chicago", 0, -15)).toEqual({
    startsAt: "2026-11-17T04:45:03.850Z",
    endsAt: "2026-11-17T05:15:03.850Z",
  });
});

it("bounds duration resize and refuses clock-gap or repeated ends", () => {
  const calendar = { isWritable: true } as import("@personal-os/domain").Calendar;
  const base = {
    id: "local",
    blocks: [],
    attendees: [],
    sourceCalendarIds: ["local"],
    provider: "local",
    calendarId: "local",
    status: "confirmed",
    recurrence: [],
    updatedAt: "2026-01-01T00:00:00Z",
    allDay: false,
    blockSourceEventId: null,
    startsAt: "2026-03-08T06:00:00Z",
    endsAt: "2026-03-08T06:45:00Z",
  } as unknown as CalendarEvent;
  expect(resizedEventTimes(base, calendar, "America/New_York", 15)).toBeNull();
  expect(
    resizedEventTimes(
      { ...base, startsAt: "2026-11-01T04:00:00Z", endsAt: "2026-11-01T04:45:00Z" },
      calendar,
      "America/New_York",
      15,
    ),
  ).toBeNull();
  // A connected calendar's own event is only an end time too. One with guests is not.
  expect(resizedEventTimes({ ...base, provider: "google" }, calendar, "UTC", 75)).toEqual({
    startsAt: base.startsAt,
    endsAt: "2026-03-08T08:00:00.000Z",
  });
  const guests = [{ email: "guest@example.test" }] as unknown as CalendarEvent["attendees"];
  expect(resizedEventTimes({ ...base, attendees: guests }, calendar, "UTC", 15)).toBeNull();
  expect(resizedEventTimes(base, calendar, "UTC", 0)).toBeNull();
  expect(resizedEventTimes({ ...base, endsAt: base.startsAt }, calendar, "UTC", -15)).toBeNull();
  expect(
    resizedEventTimes({ ...base, endsAt: "2026-03-09T06:00:00Z" }, calendar, "UTC", 15),
  ).toBeNull();
  expect(resizedEventTimes(base, calendar, "Europe/London", 15)).toEqual({
    startsAt: base.startsAt,
    endsAt: "2026-03-08T07:00:00.000Z",
  });
});
