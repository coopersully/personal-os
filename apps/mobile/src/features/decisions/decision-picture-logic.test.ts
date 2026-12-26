import type { HabitSuggestion, TrackedHabit } from "@personal-os/domain";
import { expect, it } from "vitest";
import { dayParts, offeredWeek, rulerFor } from "./decision-picture-logic";

const timeZone = "America/New_York";

it("says an instant in the parts a picture has room for, in the person's own timezone", () => {
  expect(dayParts("2026-12-19T01:30:00.000Z", timeZone)).toEqual({
    weekday: "Fri",
    day: "18",
    time: "8:30 PM",
  });
  expect(dayParts("2026-12-18T17:00:00.000Z", timeZone).time).toBe("12 PM");
});

it("lays both times on one stretch of the day, in order and without overlap", () => {
  const ruler = rulerFor({
    from: "2026-12-18T19:00:00.000Z",
    to: "2026-12-18T21:30:00.000Z",
    endsAt: "2026-12-18T22:00:00.000Z",
    timeZone,
  });
  expect(ruler?.from.label).toBe("2");
  expect(ruler?.to.label).toBe("4:30");
  if (!ruler) throw new Error("Expected a ruler");
  expect(ruler.from.at + ruler.from.width).toBeLessThan(ruler.to.at);
  expect(ruler.to.at + ruler.to.width).toBeLessThan(1);
  expect(ruler.hours.map((hour) => hour.label)).toEqual(["2 PM", "3 PM", "4 PM", "5 PM"]);
});

it("names whole hours where the clock is half an hour off, and every second hour on a long day", () => {
  const kolkata = rulerFor({
    from: "2026-12-18T04:30:00.000Z",
    to: "2026-12-18T07:00:00.000Z",
    timeZone: "Asia/Kolkata",
  });
  expect(kolkata?.hours.every((hour) => /^\d+ [AP]M$/.test(hour.label))).toBe(true);
  const long = rulerFor({
    from: "2026-12-18T21:00:00.000Z",
    to: "2026-12-18T15:00:00.000Z",
    timeZone,
  });
  expect(long?.hours.map((hour) => hour.label)).toEqual(["10 AM", "12 PM", "2 PM", "4 PM"]);
});

it.each([
  ["another day", "2026-12-19T19:00:00.000Z"],
  ["times that would overlap", "2026-12-18T19:30:00.000Z"],
  ["times too far apart", "2026-12-19T03:00:00.000Z"],
])("draws no stretch for %s", (_, to) => {
  expect(rulerFor({ from: "2026-12-18T19:00:00.000Z", to, timeZone })).toBeNull();
});

it("marks the offered day in the habit's own week, unless it is done already", () => {
  const suggestion = {
    weekStart: "2026-12-14",
    startsAt: "2026-12-17T01:00:00.000Z",
    timeZone,
  } as HabitSuggestion;
  const habit = (state: string, start = "2026-12-14") =>
    ({
      week: {
        start,
        days: [
          { date: "2026-12-15", state: "logged" },
          { date: "2026-12-16", state },
        ],
      },
    }) as unknown as TrackedHabit;
  expect(offeredWeek(suggestion, habit("open"))).toEqual([
    { key: "2026-12-15", letter: "T", done: true, offered: false },
    { key: "2026-12-16", letter: "W", done: false, offered: true },
  ]);
  expect(offeredWeek(suggestion, habit("logged"))?.[1]).toMatchObject({
    done: true,
    offered: false,
  });
  expect(offeredWeek(suggestion, habit("open", "2026-12-21"))).toBeNull();
  expect(offeredWeek(suggestion, undefined)).toBeNull();
});
