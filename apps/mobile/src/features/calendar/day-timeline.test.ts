import type { CalendarEvent } from "@personal-os/domain";
import { expect, it } from "vitest";
import {
  freeGaps,
  hourWord,
  leastEventMinutes,
  minuteWord,
  phoneHours,
  placeEvents,
} from "./day-timeline";
import { layoutDayEvents } from "./logic";

const layout = (startMinute: number, endMinute: number, extra = {}) => ({
  event: { status: "confirmed", ...extra } as CalendarEvent,
  startMinute,
  endMinute,
  column: 0,
  columns: 1,
});

it("draws every day down to midnight, opening today at now and any other day at its start", () => {
  const events = [layout(420, 480), layout(630, 690)];
  expect(phoneHours(events, null, false)).toEqual({ startHour: 7, endHour: 24, folded: true });
  expect(phoneHours([], null, false)).toEqual({ startHour: 8, endHour: 24, folded: true });
  expect(phoneHours([], null, true)).toEqual({ startHour: 0, endHour: 24, folded: false });
  expect(phoneHours([layout(0, 60)], null, false)).toEqual({
    startHour: 0,
    endHour: 24,
    folded: false,
  });
  expect(phoneHours(events, 580, false)).toEqual({ startHour: 9, endHour: 24, folded: true });
  expect(phoneHours(events, 580, true)).toEqual({ startHour: 0, endHour: 24, folded: false });
  expect(phoneHours(events, 640, false).startHour).toBe(10);
  expect(phoneHours([layout(540, 800)], 700, false).startHour).toBe(9);
  expect(phoneHours([], 20, false)).toEqual({ startHour: 0, endHour: 24, folded: false });
  expect(phoneHours([], 1420, false)).toEqual({ startHour: 23, endHour: 24, folded: true });
});

it("names free time only between two events, from now on", () => {
  const events = [layout(795, 900), layout(630, 690), layout(960, 990)];
  expect(freeGaps(events, null)).toEqual([
    { start: 690, end: 795 },
    { start: 900, end: 960 },
  ]);
  expect(freeGaps(events, 760)).toEqual([{ start: 900, end: 960 }]);
  expect(freeGaps([layout(600, 660), layout(780, 800, { status: "cancelled" })], null)).toEqual([]);
  expect(freeGaps([layout(600, 660), layout(780, 800, { transparency: "free" })], null)).toEqual(
    [],
  );
});

it("writes hours and minutes the way the page does", () => {
  expect([0, 9, 12, 13].map(hourWord)).toEqual(["12", "9", "Noon", "1"]);
  expect([0, 545, 720, 900].map(minuteWord)).toEqual(["12:00", "9:05", "12:00", "3:00"]);
});

it.each([1, 1.4, 3])(
  "never draws one event over another, or over Earlier today, at %s× text",
  (scale) => {
    const at = (clock: string) => `2026-12-09T${clock}:00.000Z`;
    const spans = [
      ["09:30", "10:20"], // Over, though it ran into the first hour on screen.
      ["09:50", "10:05"],
      ["10:15", "11:30"], // Still on.
      ["12:00", "12:05"], // Short ones, back to back.
      ["12:05", "12:20"],
      ["12:20", "12:35"],
      ["13:00", "14:00"],
    ] as const;
    const layouts = layoutDayEvents(
      spans.map(
        ([from, to]) =>
          ({ id: from, title: from, startsAt: at(from), endsAt: at(to) }) as CalendarEvent,
      ),
      { year: 2026, month: 12, day: 9 },
      "UTC",
      leastEventMinutes,
    );
    const { startHour, folded } = phoneHours(layouts, 645, false);
    expect({ startHour, folded }).toEqual({ startHour: 10, folded: true });
    const { placed, earlier } = placeEvents(layouts, startHour, scale);
    expect(earlier).toBe(2);
    expect(placed).toHaveLength(5);
    for (const one of placed) {
      expect(one.top).toBeGreaterThanOrEqual(0);
      for (const other of placed) {
        if (one === other) continue;
        const beside =
          one.column / one.columns >= (other.column + 1) / other.columns ||
          other.column / other.columns >= (one.column + 1) / one.columns;
        const apart = one.top >= other.top + other.height || other.top >= one.top + one.height;
        expect(beside || apart).toBe(true);
      }
    }
  },
);
