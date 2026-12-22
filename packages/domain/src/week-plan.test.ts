import {
  addLocalDays,
  parseLocalDate,
  prepareWeekPlanSchema,
  weekPlanIsDue,
  weekPlanMonday,
} from "./index.js";

const monday = parseLocalDate("2026-03-02");
const day = (offset: number) => addLocalDays(monday, offset);

describe("the week being planned", () => {
  it("is this week until Thursday and the week ahead from Friday", () => {
    expect([0, 1, 2, 3, 4, 5, 6].map((offset) => weekPlanMonday(day(offset)))).toEqual([
      ...Array(4).fill("2026-03-02"),
      ...Array(3).fill("2026-03-09"),
    ]);
  });

  it("is due from noon on Sunday, then through Tuesday", () => {
    expect(weekPlanIsDue(day(-1), 11)).toBe(false);
    expect(weekPlanIsDue(day(-1), 12)).toBe(true);
    expect([0, 1, 2, 5].map((offset) => weekPlanIsDue(day(offset), 0))).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });

  it("accepts at most seven different refined tasks", () => {
    const picks = Array.from({ length: 8 }, () => ({ taskId: crypto.randomUUID() }));
    const input = { weekOf: "2026-03-02", expectedRevision: 0 };
    const valid = (rows: typeof picks) =>
      prepareWeekPlanSchema.safeParse({ ...input, picks: rows }).success;
    expect(valid(picks.slice(1))).toBe(true);
    expect(valid(picks)).toBe(false);
    expect(valid([...picks.slice(0, 1), ...picks.slice(0, 1)])).toBe(false);
  });
});
