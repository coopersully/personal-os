import { describe, expect, it } from "vitest";
import {
  type RitualOccurrence,
  type RitualStep,
  ritualAnswerIsValid,
  ritualAnswerLine,
  ritualCanFinish,
  ritualStepSchema,
  ritualStepTimer,
  ritualStepWay,
} from "./ritual.js";
import { ritualProgress } from "./ritual-progress.js";

const step = (id: string, extra: Partial<RitualStep> = {}): RitualStep => ({
  id,
  label: id,
  kind: "checkbox",
  ...extra,
});
const read = (id: string) => step(id, { type: "show", source: "today.needs_you" });
const occurrence = (
  steps: RitualStep[],
  done: string[] = [],
  status: RitualOccurrence["status"] = "pending",
) =>
  ({
    scheduledLocalDate: "2026-12-22",
    definition: { steps },
    status,
    responses: done.map((stepId) => ({ id: stepId, stepId, value: true, submitted: true })),
  }) as unknown as RitualOccurrence;
const ids = (steps: RitualStep[]) => steps.map(({ id }) => id);

describe("ritualProgress", () => {
  it("counts what is done in any order and lists what is left", () => {
    const progress = ritualProgress(occurrence([step("a"), step("b"), step("c")], ["b"]));
    expect(progress.doneCount).toBe(1);
    expect(progress.current?.id).toBe("a");
    expect(ids(progress.upcoming)).toEqual(["c"]);
  });

  it("counts a Show step only once it was read, whatever was done after it", () => {
    const steps = [read("look"), step("a")];
    expect(ritualProgress(occurrence(steps, ["a"])).current?.id).toBe("look");
    expect(ritualProgress(occurrence(steps, ["look"])).current?.id).toBe("a");
  });

  it("leaves nothing open once the ritual is over, and never claims a skipped step", () => {
    const progress = ritualProgress(occurrence([step("a"), step("b")], ["a"], "completed"));
    expect(progress.current).toBeNull();
    expect(progress.doneCount).toBe(1);
  });
});

it("can finish early once anything is done", () => {
  const steps = [step("a"), step("b"), read("look")];
  expect(ritualCanFinish(occurrence(steps))).toBe(false);
  expect(ritualCanFinish(occurrence(steps, ["b"]))).toBe(true);
  expect(ritualCanFinish(occurrence(steps, ["look"]))).toBe(true);
  expect(ritualCanFinish(occurrence([step("a", { optional: true })]))).toBe(true);
});

it("reads one way to answer from each step, ignoring settings that don't fit its kind", () => {
  const way = (extra: Partial<RitualStep>) => ritualStepWay(step("a", extra));
  expect(way({})).toBe("check");
  expect(way({ timerMinutes: 5 })).toBe("time");
  expect(way({ suggest: "tomorrow" })).toBe("look_ahead");
  expect(way({ suggest: "today.tasks" })).toBe("check");
  expect(way({ kind: "short_text" })).toBe("write");
  expect(way({ kind: "short_text", suggest: "today.tasks" })).toBe("pick");
  expect(way({ kind: "short_text", suggest: "today.sort" })).toBe("sort");
  expect(way({ kind: "number", suggest: "rating" })).toBe("rate");
  expect(way({ kind: "number" })).toBe("enter");
  expect(way({ kind: "multiple_choice" })).toBe("choose");
  expect(ritualStepWay(read("a"))).toBe("show");
  expect(ritualStepTimer(step("a", { timerMinutes: 5 }))).toBe(5);
  expect(ritualStepTimer({ ...read("a"), timerMinutes: 5 })).toBeNull();
  expect(ritualStepSchema.safeParse(step("a", { timerMinutes: 0 })).success).toBe(false);
});

it("takes a rating from 1 to 5 and says every answer in a few words", () => {
  const rate = step("a", { kind: "number", suggest: "rating" });
  const valid = (value: string) => ritualAnswerIsValid(rate, value);
  expect(["1", "5", "0", "6", "2.5"].map(valid)).toEqual([true, true, false, false, false]);
  expect(ritualAnswerLine(rate, "4")).toBe("Good");
  expect(ritualAnswerLine(rate, "9")).toBe("9");
  expect(ritualAnswerLine(step("a"), true)).toBeNull();
  expect(ritualAnswerLine(step("a", { timerMinutes: 5 }), true)).toBe("5 min");
  expect(ritualAnswerLine(step("a", { kind: "short_text" }), "Rain")).toBe("Rain");
  const pick = step("a", { kind: "short_text", suggest: "today.tasks" });
  expect(ritualAnswerLine(pick, "Lease")).toBe("Lease");
  expect(ritualAnswerLine(pick, "Lease, signed\nPassport\nPack")).toBe("Lease, signed and 2 more");
});
