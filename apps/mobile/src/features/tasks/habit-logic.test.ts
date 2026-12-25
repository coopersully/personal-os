import type { HabitSuggestion, TrackedHabit } from "@personal-os/domain";
import { expect, it } from "vitest";
import {
  canTime,
  dayAmount,
  habitChanges,
  habitDetail,
  habitDraft,
  newHabit,
  parseAmount,
  sessionMinutes,
  suggestionCopy,
  timerDetail,
} from "./habit-logic";

const entry = (value: number) => ({ id: String(value), revision: 1, value });
const day = (...values: number[]) => ({ state: "open", entries: values.map(entry) });
const habit = (change: object = {}) =>
  ({
    name: "Read",
    cue: "Evenings",
    kind: "count",
    unit: "pages",
    daysPerWeek: 3,
    nextDaysPerWeek: null,
    sessionMinutes: 30,
    sensitive: false,
    paused: false,
    archived: false,
    revision: 7,
    week: { completed: 1, days: [day()] },
    ...change,
  }) as unknown as TrackedHabit;

it("says what a day holds, in the habit's own unit", () => {
  const amount = (change: object, ...values: number[]) =>
    dayAmount(habit(change), day(...values) as never);
  expect(amount({})).toBe("Nothing logged");
  expect(amount({ kind: "yes_no" }, 1)).toBe("Done");
  expect(amount({}, 1200, 34.5)).toBe("1,234.5 pages");
  expect(amount({ unit: null }, 4)).toBe("4");
});

it("puts today's amount before the time of day, and a pause before both", () => {
  const logged = { week: { completed: 1, days: [day(12)] } };
  expect(habitDetail(habit(logged))).toBe("12 pages today");
  expect(habitDetail(habit())).toBe("Evenings");
  expect(habitDetail(habit({ cue: null }))).toBeUndefined();
  expect(habitDetail(habit({ ...logged, paused: true }))).toBe("Paused");
});

it("tells a running timer from a paused one and one waiting for an answer", () => {
  const line = (...sessions: object[]) => timerDetail(sessions as never, "read");
  const stopped = { trackerId: "read", status: "stopped", activeMs: 12 * 60_000 };
  expect(line()).toBeUndefined();
  expect(line({ ...stopped, trackerId: "walk" })).toBeUndefined();
  expect(line(stopped)).toBe("Log 12 min?");
  expect(line(stopped, { ...stopped, status: "running" })).toBe("Timer running");
  expect(line({ ...stopped, status: "paused" })).toBe("Timer paused");
  expect(sessionMinutes({ activeMs: 900 })).toBe(1);
  expect(canTime(habit({ kind: "duration", unit: "minutes" }))).toBe(true);
  expect(canTime(habit({ kind: "duration", unit: "minutes", archived: true }))).toBe(false);
});

it("asks for one free time, counting what is done this week", () => {
  const copy = (completed: number, startsAt: string) =>
    suggestionCopy({ name: "Walk", completed, startsAt, timeZone: "UTC" } as HabitSuggestion);
  expect(copy(0, "2026-12-24T18:00:00Z")).toEqual({
    question: "Walk Thursday at 6 PM?",
    detail: "Not yet this week, and that time is free.",
  });
  expect(copy(1, "2026-12-24T18:30:00Z")).toEqual({
    question: "Walk Thursday at 6:30 PM?",
    detail: "Once this week, and that time is free.",
  });
  expect(copy(2, "2026-12-24T18:00:00Z").detail).toMatch(/^2 times/);
});

it("sends only the fields an edit touched, and can clear the time of day", () => {
  const saved = habit({ nextDaysPerWeek: 5 });
  const draft = habitDraft(saved);
  // A target that starts next week is the one being edited.
  expect(draft.daysPerWeek).toBe(5);
  expect(habitChanges(saved, { ...draft, name: " Read " })).toEqual({ expectedRevision: 7 });
  expect(
    habitChanges(saved, { ...draft, name: "Study", cue: " ", daysPerWeek: 2, sessionMinutes: 45 }),
  ).toEqual({ expectedRevision: 7, name: "Study", cue: null, daysPerWeek: 2, sessionMinutes: 45 });
  expect(habitChanges(saved, { ...draft, cue: "Mornings" })).toMatchObject({ cue: "Mornings" });
});

it("keeps a unit only for a count or an amount", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const draft = { ...habitDraft(), name: "Read", unit: " pages " };
  expect(newHabit(id, { ...draft, kind: "count" }).unit).toBe("pages");
  expect(newHabit(id, { ...draft, kind: "yes_no" })).toMatchObject({ unit: null, cue: null });
});

it("reads an amount that can be logged", () => {
  expect(["1,200", " 2.5 ", "", "0", "-3", "ten", "1000001"].map(parseAmount)).toEqual([
    1200,
    2.5,
    null,
    null,
    null,
    null,
    null,
  ]);
});
