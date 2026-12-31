import type { CalendarEvent } from "@personal-os/domain";
import { expect, it } from "vitest";
import {
  dayOnPage,
  draggedMinutes,
  drawnTime,
  firstOfPage,
  gridViews,
  pageOf,
  tappedMinute,
  weekSpans,
  zoomedView,
} from "./phone-grid";

const d = (year: number, month: number, day: number) => ({ year, month, day });

it("moves one view closer or wider, stops at both ends, and ignores a small pinch", () => {
  expect(zoomedView("Week", 1.5)).toBe("Day");
  expect(zoomedView("Week", 0.5)).toBe("Month");
  expect(zoomedView("Week", 1.05)).toBe("Week");
  expect(zoomedView("Day", 3)).toBe("Day");
  expect(zoomedView("Month", 0.2)).toBe("Month");
});

it("numbers pages without gaps, whatever day a week starts on", () => {
  const day = d(2027, 1, 1);
  for (const view of gridViews)
    for (const start of ["sunday", "monday"] as const) {
      const page = pageOf(view, day, start);
      expect(pageOf(view, firstOfPage(view, page, start), start)).toBe(page);
      expect(pageOf(view, firstOfPage(view, page + 1, start), start)).toBe(page + 1);
    }
  expect(firstOfPage("Week", pageOf("Week", day, "monday"), "monday")).toEqual(d(2026, 12, 28));
  expect(firstOfPage("Month", pageOf("Month", day, "sunday") - 1, "sunday")).toEqual(
    d(2026, 12, 1),
  );
});

it("keeps the weekday when a week turns, and opens a month at today or its first day", () => {
  const today = d(2026, 12, 9);
  const turn = (view: "Day" | "Week" | "Month", by: number, from = today) =>
    dayOnPage(view, pageOf(view, from, "sunday") + by, from, today, "sunday");
  expect(turn("Day", 1)).toEqual(d(2026, 12, 10));
  expect(turn("Week", -1)).toEqual(d(2026, 12, 2));
  expect(turn("Month", 1)).toEqual(d(2027, 1, 1));
  expect(turn("Month", -1, d(2027, 1, 20))).toEqual(today);
});

it("reads a tap as its half hour and a drag as quarter hours, inside the day", () => {
  expect(tappedMinute(9.6 * 60, 60)).toBe(570);
  expect(tappedMinute(9999, 60)).toBe(1410);
  expect(tappedMinute(-5, 60)).toBe(0);
  // Not moved yet: the usual length.
  expect(drawnTime(600, 603, 60, 45)).toEqual({ start: 600, end: 645 });
  expect(drawnTime(600, 688, 60, 45)).toEqual({ start: 600, end: 690 });
  // Upward, it ends where it began.
  expect(drawnTime(600, 540, 60, 45)).toEqual({ start: 540, end: 615 });
  expect(drawnTime(1430, 1700, 60, 45)).toEqual({ start: 1425, end: 1440 });
  expect(draggedMinutes(62, 600, 60)).toBe(60);
  expect(draggedMinutes(-900, 600, 60)).toBe(-600);
  expect(draggedMinutes(9999, 600, 60)).toBe(825);
});

it("lays all-day events over their days, reusing a lane that is free again", () => {
  const event = (title: string, from: number, to: number, allDay = true) =>
    ({
      title,
      allDay,
      provider: "google",
      startsAt: new Date(Date.UTC(2026, 11, from)).toISOString(),
      endsAt: new Date(Date.UTC(2026, 11, to + 1)).toISOString(),
    }) as CalendarEvent;
  const week = Array.from({ length: 7 }, (_, index) => d(2026, 12, 6 + index));
  const spans = weekSpans(
    [event("Late", 10, 10), event("Trip", 1, 8), event("Fair", 7, 7), event("Call", 7, 7, false)],
    week,
    "UTC",
  );
  expect(spans.map(({ event: { title }, from, to, lane }) => [title, from, to, lane])).toEqual([
    ["Trip", 0, 2, 0],
    ["Fair", 1, 1, 1],
    ["Late", 4, 4, 0],
  ]);
});
