import { describe, expect, it } from "vitest";
import {
  type RitualOccurrence,
  type RitualStep,
  ritualStepPicksTask,
  ritualStepSchema,
  ritualStepTimer,
} from "./ritual.js";
import { ritualProgress, ritualThenLine } from "./ritual-progress.js";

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
  it("names the current step and what is left, in order", () => {
    const progress = ritualProgress(occurrence([step("a"), step("b"), step("c")], ["b"]));
    expect(progress.doneCount).toBe(1);
    expect(progress.current?.id).toBe("a");
    expect(ids(progress.upcoming)).toEqual(["c"]);
  });

  it("puts off steps to the end, oldest first", () => {
    const progress = ritualProgress(occurrence([step("a"), step("b"), step("c")]), {
      later: ["b", "a", "gone"],
    });
    expect(progress.current?.id).toBe("c");
    expect(ids(progress.upcoming)).toEqual(["b", "a"]);
  });

  it("counts a Show step once it was read, passed or the ritual is over", () => {
    const steps = [read("look"), step("a"), read("last")];
    expect(ritualProgress(occurrence(steps)).current?.id).toBe("look");
    expect(ritualProgress(occurrence(steps), { seen: new Set(["look"]) }).current?.id).toBe("a");
    expect(ritualProgress(occurrence(steps, ["a"])).current?.id).toBe("last");
    expect(ritualProgress(occurrence(steps, ["a"], "completed")).current).toBeNull();
    // Put off, not passed: it still comes back at the end.
    expect(ids(ritualProgress(occurrence(steps, ["a"]), { later: ["look"] }).upcoming)).toEqual([
      "look",
    ]);
  });
});

it("says what comes after in one line", () => {
  expect(ritualThenLine([])).toBe("Last one");
  expect(ritualThenLine([step("Shower")])).toBe("Then Shower");
  expect(ritualThenLine([step("How did you sleep?"), step("Dress")])).toBe(
    "Then How did you sleep and Dress",
  );
  expect(ritualThenLine([step("Shower"), step("Dress")])).toBe("Then Shower and Dress");
  expect(ritualThenLine(["Shower", "Dress", "Eat", "Go"].map((id) => step(id)))).toBe(
    "Then Shower, Dress and 2 more",
  );
});

it("reads a timer and a task pick only from the kinds that run them", () => {
  expect(ritualStepTimer(step("a", { timerMinutes: 5 }))).toBe(5);
  expect(ritualStepTimer(step("a"))).toBeNull();
  expect(ritualStepTimer(step("a", { kind: "number", timerMinutes: 5 }))).toBeNull();
  expect(ritualStepTimer({ ...read("a"), timerMinutes: 5 })).toBeNull();
  expect(ritualStepPicksTask(step("a", { kind: "short_text", suggest: "today.tasks" }))).toBe(true);
  expect(ritualStepPicksTask(step("a", { suggest: "today.tasks" }))).toBe(false);
  expect(ritualStepSchema.safeParse(step("a", { timerMinutes: 0 })).success).toBe(false);
});
