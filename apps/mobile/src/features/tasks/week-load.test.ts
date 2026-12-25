import type { CalendarEvent, WeekPlan } from "@personal-os/domain";
import { expect, it } from "vitest";
import { weekLoad, weekTitle, weekTowers, weekWords } from "./week-load";

const event = (startsAt: string, endsAt: string, more: Partial<CalendarEvent> = {}) =>
  ({ startsAt, endsAt, allDay: false, status: "confirmed", ...more }) as CalendarEvent;
const at = (startsAt: string, endsAt: string) => ({
  taskId: "task",
  title: "Passport",
  reason: "Due Friday.",
  startsAt,
  endsAt,
});
const plan = {
  weekOf: "2026-03-02",
  timezone: "UTC",
  skipped: false,
  calendarReady: true,
  cards: [],
  suggestions: [],
} as unknown as WeekPlan;

it("counts shared time once, splits days and leaves out what takes no time", () => {
  const days = weekLoad(plan, [
    event("2026-03-02T09:00:00Z", "2026-03-02T11:00:00Z"),
    event("2026-03-02T09:30:00Z", "2026-03-02T10:00:00Z"),
    event("2026-03-02T10:00:00Z", "2026-03-02T12:00:00Z"),
    event("2026-03-03T23:00:00Z", "2026-03-04T01:00:00Z"),
    event("2026-03-05T00:00:00Z", "2026-03-06T00:00:00Z", { allDay: true }),
    event("2026-03-05T09:00:00Z", "2026-03-05T10:00:00Z", { transparency: "free" }),
    event("2026-03-05T09:00:00Z", "2026-03-05T10:00:00Z", { status: "cancelled" }),
  ]);
  expect(days.map((day) => day.booked)).toEqual([180, 60, 60, 0, 0, 0, 0]);
  expect(weekWords(days.slice(2, 4))).toBe("Wednesday, 1 hour booked. Thursday, nothing booked");
});

it("adds only what is still offered", () => {
  const card = { ...at("2026-03-02T09:00:00Z", "2026-03-02T10:00:00Z"), id: "a" };
  const days = weekLoad(
    {
      ...plan,
      cards: [
        { ...card, status: "accepted" },
        { ...card, status: "declined" },
        { ...card, status: "pending", ...at("2026-03-03T09:00:00Z", "2026-03-03T10:00:00Z") },
      ],
      suggestions: [at("2026-03-04T09:00:00Z", "2026-03-04T09:30:00Z")],
    } as unknown as WeekPlan,
    null,
  );
  expect(days.slice(0, 3).map(({ booked, added }) => [booked, added])).toEqual([
    [60, 0],
    [0, 60],
    [0, 30],
  ]);
});

it("says what the week looks like", () => {
  const suggestions = [at("2026-03-04T09:00:00Z", "2026-03-04T09:30:00Z")];
  expect(weekTitle({ ...plan, suggestions }, "2026-03-03")).toBe("This week has room for 1 thing");
  expect(weekTitle({ ...plan, suggestions: [...suggestions, ...suggestions] }, "2026-03-01")).toBe(
    "Next week has room for 2 things",
  );
  expect(weekTitle(plan, "2026-03-03")).toBe("Nothing needs a time this week");
});

it("fits the fullest day in the room there is, and keeps a short one visible", () => {
  const days = [
    { date: "2026-03-02", booked: 1200, added: 60 },
    { date: "2026-03-03", booked: 5, added: 0 },
    { date: "2026-03-04", booked: 0, added: 60 },
  ];
  const [full, sliver, only] = weekTowers(days, {
    left: 20,
    step: 51,
    base: 196,
    room: 182,
    gap: 4,
    perHour: 17,
  });
  expect(full?.added.y).toBeCloseTo(14);
  expect(sliver).toMatchObject({ x: 71, booked: { y: 190, height: 6 }, added: { height: 0 } });
  // With nothing booked it stands on the ground.
  expect((only?.added.y ?? 0) + (only?.added.height ?? 0)).toBe(196);
});
