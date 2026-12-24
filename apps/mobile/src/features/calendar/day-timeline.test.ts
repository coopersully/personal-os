import type { CalendarEvent } from "@personal-os/domain";
import { expect, it } from "vitest";
import { freeGaps, hourWord, minuteWord, phoneHours } from "./day-timeline";

const layout = (startMinute: number, endMinute: number, extra = {}) => ({
  event: { status: "confirmed", ...extra } as CalendarEvent,
  startMinute,
  endMinute,
  column: 0,
  columns: 1,
});

it("opens today at now, and any other day at its start", () => {
  const events = [layout(420, 480), layout(630, 690)];
  expect(phoneHours(events, null, false)).toEqual({ startHour: 7, endHour: 20, folded: false });
  expect(phoneHours(events, 580, false)).toEqual({ startHour: 9, endHour: 20, folded: true });
  expect(phoneHours(events, 580, true)).toEqual({ startHour: 7, endHour: 20, folded: false });
  expect(phoneHours(events, 640, false).startHour).toBe(10);
  expect(phoneHours([layout(540, 800)], 700, false).startHour).toBe(9);
  expect(phoneHours([], 300, false)).toEqual({ startHour: 5, endHour: 20, folded: false });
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
