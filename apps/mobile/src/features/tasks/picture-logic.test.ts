import type { Goal, TaskWorkspaceItem, TrackedHabit } from "@personal-os/domain";
import { describe, expect, it } from "vitest";
import {
  archStones,
  climb,
  climbDetail,
  climbingGoal,
  finishedToday,
  goalLabels,
  habitBehind,
  habitPace,
  habitsTitle,
  shortAmount,
  todayPicture,
} from "./picture-logic";

const item = (record: object, kind = "task") =>
  ({
    kind,
    record: { lifecycle: "completed", estimateMinutes: null, ...record },
  }) as TaskWorkspaceItem;

describe("the arch of today's items", () => {
  it("gives each item a stone, fills the finished ones and lights the next", () => {
    const { stones, each } = archStones(5, 8);
    expect(each).toBe(1);
    expect(stones.map((stone) => stone.state)).toEqual([
      ...Array(5).fill("done"),
      "next",
      "open",
      "open",
    ]);
    expect(archStones(3, 3).stones.every((stone) => stone.state === "done")).toBe(true);
    expect(archStones(0, 1).stones).toEqual([expect.objectContaining({ state: "next" })]);
  });
  it("lets a stone stand for several items past twelve, and fills it only when all are done", () => {
    expect(archStones(0, 12)).toMatchObject({ each: 1, stones: { length: 12 } });
    const many = archStones(5, 13);
    expect(many.each).toBe(2);
    expect(many.stones).toHaveLength(7);
    expect(many.stones.filter((stone) => stone.state === "done")).toHaveLength(2);
    expect(archStones(12, 13).stones.at(-1)?.state).toBe("next");
    expect(archStones(13, 13).stones.every((stone) => stone.state === "done")).toBe(true);
  });
  it("keeps every stone apart, on the canvas and above the page", () => {
    for (let total = 1; total <= 40; total++)
      for (const done of [0, total - 1, total]) {
        const { stones } = archStones(done, total);
        for (const [index, { x, y, r }] of stones.entries()) {
          expect(x - r).toBeGreaterThan(8);
          expect(x + r).toBeLessThan(382);
          expect(y - r).toBeGreaterThan(0);
          expect(y + r).toBeLessThan(188);
          const next = stones[index + 1];
          if (next) expect(Math.hypot(next.x - x, next.y - y)).toBeGreaterThan(r + next.r);
        }
      }
  });
});

describe("the words over today", () => {
  const next = item({ title: "Renew passport", estimateMinutes: 20 });
  const facts = { open: 3, done: 5, failed: false, next };
  it("names what is left and what comes first", () => {
    expect(todayPicture(facts)).toEqual({
      title: "3 left today",
      detail: "Next, Renew passport. About 20 minutes.",
      sky: "tasks",
      arch: { done: 5, total: 8 },
    });
    const detail = (record: object, kind?: string) =>
      todayPicture({ ...facts, next: item(record, kind) }).detail;
    expect(detail({ title: "Ready?", estimateMinutes: 90 })).toBe(
      "Next, Ready? About 1 hr 30 min.",
    );
    expect(detail({ title: "Stretch", estimateMinutes: 1 })).toBe("Next, Stretch. About 1 minute.");
    expect(detail({ title: "Pay rent" }, "reminder")).toBe("Next, Pay rent.");
    expect(todayPicture({ ...facts, open: 20, next: undefined }).detail).toBe(
      "Each stone is up to 3 items.",
    );
  });
  it("draws nothing it does not know", () => {
    expect(todayPicture({ ...facts, failed: true })).toEqual({
      title: "Today didn’t load",
      sky: "fog",
    });
    expect(todayPicture({ ...facts, open: null }).arch).toBeUndefined();
    expect(todayPicture({ ...facts, done: undefined }).arch).toBeUndefined();
    expect(todayPicture({ ...facts, done: null })).toMatchObject({
      detail: "Next, Renew passport. About 20 minutes. What you finished couldn’t be counted.",
      arch: { done: null, total: 3 },
    });
    expect(todayPicture({ open: 0, done: 0, failed: false })).toMatchObject({
      title: "Nothing left today",
      sky: "fog",
    });
    expect(todayPicture({ open: 0, done: null, failed: false }).detail).toMatch(/couldn’t/);
    expect(todayPicture({ open: 0, done: 2, failed: false })).toMatchObject({
      title: "All done for today",
      detail: undefined,
    });
  });
  it("counts only what was due by today, finished today and yours", () => {
    const day = { from: "2026-12-24T05:00:00Z", to: "2026-12-25T05:00:00Z", date: "2026-12-24" };
    const finished = { completedAt: "2026-12-24T15:00:00Z", dueAt: "2026-12-23T12:00:00Z" };
    const counts = (record: object, kind?: string) =>
      finishedToday(item({ ...finished, ...record }, kind), day, "me");
    expect(counts({})).toBe(true);
    expect(counts({ assigneeUserId: "me" })).toBe(true);
    expect(counts({ lifecycle: undefined }, "reminder")).toBe(true);
    expect(counts({ assigneeUserId: "other" })).toBe(false);
    expect(counts({ lifecycle: "cancelled" })).toBe(false);
    expect(counts({ dueAt: null })).toBe(false);
    // Planned for today counts without a deadline, and so does reserved time.
    expect(counts({ dueAt: null, workDay: "2026-12-24" })).toBe(true);
    expect(counts({ dueAt: null, workDay: "2026-12-25" })).toBe(false);
    expect(counts({ dueAt: null, scheduledAt: "2026-12-24T14:00:00Z" })).toBe(true);
    expect(counts({ dueAt: "2026-12-26T12:00:00Z" })).toBe(false);
    expect(counts({ completedAt: null })).toBe(false);
    expect(counts({ completedAt: "2026-12-24T04:59:00Z" })).toBe(false);
    expect(counts({ completedAt: "2026-12-25T05:00:00Z" })).toBe(false);
  });
});

describe("the mountain", () => {
  const goal = (overrides: object) =>
    ({
      status: "active",
      progress: 42,
      measure: null,
      targetDate: null,
      createdAt: "2026-06-01T12:00:00Z",
      ...overrides,
    }) as Goal;
  it("puts the person on the trail, from its foot to its top", () => {
    expect(climb(0).you).toEqual({ x: 28, y: 199 });
    expect(climb(-1).you).toEqual(climb(0).you);
    expect(climb(1).you.x).toBeCloseTo(280);
    expect(climb(2).you.y).toBeCloseTo(30);
    const half = climb(0.5);
    expect(half.you.x).toBeGreaterThan(climb(0.4).you.x);
    // What is ahead starts where what is behind ends.
    const at = `${half.you.x.toFixed(1)} ${half.you.y.toFixed(1)}`;
    expect(half.behind.endsWith(`L${at}`)).toBe(true);
    expect(half.ahead.startsWith(`M${at}`)).toBe(true);
  });
  it("shortens long amounts so they fit", () => {
    expect(shortAmount(10, "km")).toBe("10 km");
    expect(shortAmount(4200, null)).toBe("4,200");
    expect(shortAmount(4200, "$")).toBe("$4,200");
    expect(shortAmount(12_500_000, "$")).toBe("$12.5M");
    expect(shortAmount(10_000, "dollars")).toBe("10,000");
    expect(shortAmount(12_500_000, "words")).toBe("12.5M");
  });
  it("names where the person is and the top", () => {
    const measure = { name: null, unit: "km", baseline: 0, current: 4, target: 10 };
    expect(goalLabels({ progress: 40, measure })).toEqual({ top: "10 km", you: "4 km" });
    expect(goalLabels({ progress: 100, measure })).toEqual({ top: "10 km", you: undefined });
    expect(goalLabels({ progress: 30, measure: null })).toEqual({ top: "100%", you: "30%" });
  });
  it("climbs the first active goal that can say how far it is", () => {
    const plain = goal({ id: "plain", progress: 0 });
    const paused = goal({ id: "paused", status: "paused" });
    const measured = goal({ id: "measured" });
    expect(climbingGoal([plain, paused, measured])).toBe(measured);
    expect(climbingGoal([plain, paused])).toBeUndefined();
  });
  it("states the date without scolding", () => {
    const detail = (targetDate: string | null) => climbDetail(goal({ targetDate }), "2026-12-24");
    expect(detail(null)).toBe("42% of the way.");
    expect(detail("2026-12-30")).toBe("42% of the way, with 6 days left until December 30.");
    // A goal set in June with a date a year away is ahead of a straight line.
    expect(detail("2027-12-24")).toBe("42% of the way, and on pace");
    expect(detail("2026-12-24")).toBe("42% of the way. The date is today.");
    expect(detail("2026-12-25")).toBe("42% of the way. The date is tomorrow.");
    expect(detail("2026-12-01")).toBe("42% of the way. The date was December 1.");
  });
});

describe("a week of habits", () => {
  // Thursday: three days of the week have passed.
  const habit = (completed: number, daysPerWeek: number, overrides: object = {}) =>
    ({
      archived: false,
      paused: false,
      daysPerWeek,
      createdAt: "2026-11-01T12:00:00Z",
      week: {
        start: "2026-12-21",
        timeZone: "UTC",
        completed,
        days: [21, 22, 23, 24, 25, 26, 27].map((day) => ({
          date: `2026-12-${day}`,
          state: day > 24 ? "upcoming" : "open",
          entries: [],
        })),
      },
      ...overrides,
    }) as unknown as TrackedHabit;
  it("is behind only by its own pace, never in its first week or on a day still ahead", () => {
    expect(habitBehind(habit(0, 3))).toBe(true);
    expect(habitBehind(habit(1, 3))).toBe(false);
    expect(habitBehind(habit(0, 3, { createdAt: "2026-12-22T12:00:00Z" }))).toBe(false);
    const early = habit(0, 7);
    early.week.days = early.week.days.map((day, index) => ({
      ...day,
      state: index ? "upcoming" : "open",
    }));
    expect(habitBehind(early)).toBe(false);
    early.week.days = early.week.days.map((day) => ({ ...day, state: "upcoming" }));
    expect(habitBehind(early)).toBe(false);
  });
  it("counts habits that are going, not paused or archived ones", () => {
    const habits = [habit(0, 3), habit(2, 3), habit(0, 3, { paused: true })];
    expect(habitPace([...habits, habit(0, 3, { archived: true })])).toEqual({
      going: 2,
      behind: 1,
      onTrack: 1,
      full: 0,
      left: 4,
      days: 4,
    });
  });
  it("says it in one sentence", () => {
    const [behind, fine, full] = [habit(0, 3), habit(2, 3), habit(3, 3)];
    expect(habitsTitle([])).toBe("Habits");
    expect(habitsTitle([fine, full, behind])).toBe("Two on track, one to rescue");
    expect(habitsTitle([behind])).toBe("One to rescue this week");
    expect(habitsTitle([fine])).toBe("On track this week");
    expect(habitsTitle([fine, full])).toBe("All two on track");
    expect(habitsTitle(Array(12).fill(fine))).toBe("All 12 on track");
    // Added this week: not behind, and nothing done yet to praise.
    const fresh = (completed: number) => habit(completed, 3, { createdAt: "2026-12-22T12:00:00Z" });
    expect(habitsTitle([fresh(0)])).toBe("3 left this week, 4 days to go");
    expect(habitsTitle([fresh(1)])).toBe("On track this week");
    expect(habitsTitle([fresh(0), fine])).toBe("4 left this week, 4 days to go");
    expect(habitPace([fresh(0)])).toMatchObject({ onTrack: 0, behind: 0 });
    const sunday = (state: string) => {
      const last = fresh(0);
      last.week.days = last.week.days.map((day) => ({ ...day, state: "open" }));
      last.week.days = last.week.days.map((day, index) =>
        index === 6 ? ({ ...day, state } as typeof day) : day,
      );
      return last;
    };
    expect(habitsTitle([sunday("open")])).toBe("3 left this week, 1 day to go");
    expect(habitsTitle([sunday("logged")])).toBe("3 left this week");
    expect(habitsTitle([full])).toBe("Done for this week");
    expect(habitsTitle([full, full])).toBe("All done for this week");
  });
});
