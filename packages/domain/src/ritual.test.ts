import {
  currentRitualWindow,
  type RitualOccurrence,
  type RitualStep,
  ritualAnswerIsValid,
  ritualDefinitionInputSchema,
  ritualIsAnswered,
  ritualStepSchema,
  ritualStreakCount,
  sundayPlanDefaults,
  upcomingRitualWindows,
} from "./ritual.js";

const definition = (kind: "morning" | "night", time = kind === "morning" ? "06:00" : "21:00") => ({
  id: kind,
  owner: "today" as const,
  template: kind === "morning" ? ("morning" as const) : ("evening" as const),
  title: kind,
  enabled: true,
  trigger: "schedule" as const,
  eventKind: null,
  windowEnds: "next_ritual" as const,
  notify: true,
  liveActivity: true,
  time,
  timeZone: "America/New_York",
  revision: 1,
  enabledAt: "2026-01-01T00:00:00Z",
  steps: [{ id: "teeth", label: "Brush teeth", kind: "checkbox" as const }],
});
describe("ritual schedule", () => {
  it("offers the editable Sunday Decide step at six local time only on its day", () => {
    const plan = { ...definition("night"), ...sundayPlanDefaults };
    expect(ritualStepSchema.parse(plan.steps[0]).source).toBe("tasks.weekly_plan");
    expect(currentRitualWindow([plan], "2026-12-06T22:59:00Z")).toBeNull();
    expect(currentRitualWindow([plan], "2026-12-06T23:00:00Z")?.scheduledLocalDate).toBe(
      "2026-12-06",
    );
    expect(currentRitualWindow([plan], "2026-12-07T05:00:00Z")).toBeNull();
    expect(upcomingRitualWindows([plan], "2026-12-07T06:00:00Z")).toHaveLength(1);
  });
  it.each([
    ["2026-09-29T09:59:00Z", "night"],
    ["2026-09-29T10:00:00Z", "morning"],
    ["2026-09-30T00:59:00Z", "morning"],
    ["2026-09-30T01:00:00Z", "night"],
  ])("selects one current boundary at %s", (now, kind) =>
    expect(currentRitualWindow([definition("morning"), definition("night")], now)?.ritualId).toBe(
      kind,
    ));
  it("expires a lone ritual at its next occurrence", () =>
    expect(currentRitualWindow([definition("morning")], "2026-09-29T12:00:00Z")?.expiresAt).toBe(
      "2026-09-30T10:00:00.000Z",
    ));
  it("returns nothing when disabled or not yet enabled", () => {
    expect(
      currentRitualWindow([{ ...definition("morning"), enabled: false }], "2026-09-29T12:00:00Z"),
    ).toBeNull();
    expect(
      currentRitualWindow(
        [{ ...definition("morning"), enabledAt: "2026-09-30T00:00:00Z" }],
        "2026-09-29T12:00:00Z",
      ),
    ).toBeNull();
  });
  it("uses first valid time after the DST gap", () =>
    expect(
      currentRitualWindow([definition("morning", "02:30")], "2026-03-08T08:00:00Z")?.dueAt,
    ).toBe("2026-03-08T07:00:00.000Z"));
  it("uses the earlier repeated wall time", () =>
    expect(
      currentRitualWindow([definition("morning", "01:30")], "2026-11-01T07:00:00Z")?.dueAt,
    ).toBe("2026-11-01T05:30:00.000Z"));
  it("validates settings and thresholds", () => {
    expect(
      ritualDefinitionInputSchema.safeParse({
        ...definition("morning"),
        requestId: crypto.randomUUID(),
        expectedRevision: 0,
        deviceId: "test",
      }).success,
    ).toBe(true);
    expect(
      ritualDefinitionInputSchema.safeParse({ ...definition("morning"), time: "25:00" }).success,
    ).toBe(false);
  });
  it("prepares seven days of stable offline boundaries", () => {
    const windows = upcomingRitualWindows(
      [definition("morning"), definition("night")],
      "2026-09-29T12:00:00Z",
    );
    expect(windows).toHaveLength(14);
    expect(windows[0]?.dueAt).toBe("2026-09-30T01:00:00.000Z");
    expect(windows.every((w) => w.expiresAt > w.dueAt)).toBe(true);
  });
});

describe("ritual answers", () => {
  it.each([
    ["checkbox", true, true],
    ["checkbox", false, false],
    ["checkbox", "true", false],
    ["short_text", "Today was good", true],
    ["short_text", " ", false],
    ["short_text", true, false],
    ["time", "06:30", true],
    ["time", "23:59", true],
    ["time", "24:00", false],
    ["time", "6:30", false],
    ["date", "2024-02-29", true],
    ["date", "2026-02-29", false],
    ["date", "2026-13-01", false],
    ["date", "2026-2-01", false],
    ["number", "0", true],
    ["number", "-1.25", true],
    ["number", ".5", true],
    ["number", "1e3", true],
    ["number", "NaN", false],
    ["number", "Infinity", false],
    ["number", "0xff", false],
    ["number", "1e999", false],
    ["multiple_choice", "Good", true],
    ["multiple_choice", "Unknown", false],
  ] as const)("validates %s answer %s", (kind, value, valid) => {
    expect(
      ritualAnswerIsValid({ id: "one", label: "Answer", kind, options: ["Good", "Okay"] }, value),
    ).toBe(valid);
  });
  it("requires distinct choices and rejects missing or insufficient choices", () => {
    const step = { id: "mood", label: "Mood", kind: "multiple_choice" };
    for (const options of [undefined, [], ["Good"], ["Good", "Good"], ["Good", " Good "]]) {
      expect(ritualStepSchema.safeParse({ ...step, options }).success).toBe(false);
    }
    expect(ritualStepSchema.safeParse({ ...step, options: ["Good", "Okay"] }).success).toBe(true);
    expect(ritualAnswerIsValid(step as RitualStep, "Good")).toBe(false);
  });
  it("requires the latest answer to each step to be valid and submitted", () => {
    const occurrence = {
      definition: definition("morning"),
      responses: [],
    } as unknown as RitualOccurrence;
    expect(ritualIsAnswered(occurrence)).toBe(false);
    const response = {
      id: "r",
      requestId: "r",
      stepId: "teeth",
      value: true,
      submitted: false,
      observedAt: "",
      recordedAt: "",
    };
    occurrence.responses.push(response);
    expect(ritualIsAnswered(occurrence)).toBe(false);
    occurrence.responses.push({ ...response, submitted: true });
    expect(ritualIsAnswered(occurrence)).toBe(true);
    occurrence.responses.push({ ...response, submitted: true, value: false });
    expect(ritualIsAnswered(occurrence)).toBe(false);
  });
});

it("step identifiers support Unicode and spaces without unsafe path characters", () => {
  for (const id of ["wake time", "☀", "mood+today"]) {
    expect(ritualStepSchema.safeParse({ id, label: "Step", kind: "checkbox" }).success).toBe(true);
  }
  for (const id of [".", "..", "one/two", "one\\two", "%2F", "line\nfeed", "null\0byte"]) {
    expect(ritualStepSchema.safeParse({ id, label: "Step", kind: "checkbox" }).success).toBe(false);
  }
});

it("rejects long malformed numbers without overlapping digit matches", () => {
  expect(
    ritualAnswerIsValid({ id: "number", label: "Number", kind: "number" }, `${"0".repeat(5000)}x`),
  ).toBe(false);
});

it("a revised schedule cutoff excludes retroactive boundaries", () => {
  const morning = definition("morning");
  const evening = { ...definition("night", "11:00"), enabledAt: "2026-09-29T16:00:00Z" };
  expect(currentRitualWindow([morning, evening], "2026-09-29T16:00:00Z")?.ritualId).toBe("morning");
  const upcoming = upcomingRitualWindows([morning, evening], "2026-09-29T16:00:00Z");
  expect(upcoming[0]?.dueAt).toBe("2026-09-30T10:00:00.000Z");
  expect(upcoming.find((window) => window.ritualId === "night")?.dueAt).toBe(
    "2026-09-30T15:00:00.000Z",
  );
});

it("optional steps do not block completion, while legacy steps remain required", () => {
  const occurrence = {
    definition: {
      ...definition("morning"),
      steps: [{ id: "journal", label: "Journal", kind: "short_text", optional: true }],
    },
    responses: [],
  } as unknown as RitualOccurrence;
  expect(ritualIsAnswered(occurrence)).toBe(true);
  occurrence.definition.steps.push({ id: "teeth", label: "Teeth", kind: "checkbox" });
  expect(ritualIsAnswered(occurrence)).toBe(false);
});

it("rejects empty, duplicate, and invalid custom weekdays", () => {
  for (const days of [[], [1, 1], [-1], [7], [1.5]]) {
    expect(
      ritualStepSchema.safeParse({ id: "one", label: "One", kind: "checkbox", days }).success,
    ).toBe(false);
  }
});

it("resolves selected days by the ritual's local date and preserves definitions", async () => {
  const { ritualDefinitionForDate } = await import("./ritual.js");
  const original = {
    ...definition("morning"),
    steps: [
      { id: "daily", label: "Daily", kind: "checkbox" as const },
      { id: "weekdays", label: "Weekdays", kind: "checkbox" as const, days: [1, 2, 3, 4, 5] },
      { id: "weekends", label: "Weekends", kind: "checkbox" as const, days: [0, 6] },
      { id: "tuesday", label: "Tuesday", kind: "checkbox" as const, days: [2] },
    ],
  };
  expect(ritualDefinitionForDate(original, "2026-10-17").steps.map((s) => s.id)).toEqual([
    "daily",
    "weekends",
  ]);
  expect(ritualDefinitionForDate(original, "2026-10-20").steps.map((s) => s.id)).toEqual([
    "daily",
    "weekdays",
    "tuesday",
  ]);
  expect(original.steps).toHaveLength(4);
});

it("resolves reminder times across midnight and daylight saving changes", async () => {
  const { nextRitualReminderAt, defaultRitualReminderTime } = await import("./ritual.js");
  expect(defaultRitualReminderTime(definition("morning"))).toBe("12:00");
  expect(defaultRitualReminderTime(definition("night"))).toBe("22:00");
  expect(defaultRitualReminderTime({ ...definition("night"), reminderTime: "23:00" })).toBe(
    "23:00",
  );
  expect(nextRitualReminderAt(definition("night"), "22:00", "2026-10-18T03:00:00Z")).toBe(
    "2026-10-19T02:00:00.000Z",
  );
  expect(nextRitualReminderAt(definition("morning"), "02:30", "2026-03-08T05:00:00Z")).toBe(
    "2026-03-08T07:00:00.000Z",
  );
  expect(nextRitualReminderAt(definition("morning"), "01:30", "2026-11-01T04:00:00Z")).toBe(
    "2026-11-01T05:30:00.000Z",
  );
  expect(nextRitualReminderAt(definition("night"), "25:00", "2026-10-18T03:00:00Z")).toBeNull();
});

describe("ritual streaks", () => {
  const history = (dates: string[], status: RitualOccurrence["status"] = "completed") =>
    dates.map((scheduledLocalDate) => ({ scheduledLocalDate, status, hasSteps: true }));
  it("counts beyond a week and leaves today's pending ritual open", () => {
    const entries = history(
      Array.from({ length: 12 }, (_, i) => `2026-10-${String(i + 1).padStart(2, "0")}`),
    );
    expect(
      ritualStreakCount(
        definition("morning"),
        { scheduledLocalDate: "2026-10-13", status: "pending" },
        entries,
      ),
    ).toBe(12);
  });
  it.each(["skipped", "missed", "cancelled_configuration"] as const)("breaks on %s", (status) => {
    expect(
      ritualStreakCount(
        definition("morning"),
        { scheduledLocalDate: "2026-10-03", status: "pending" },
        [...history(["2026-10-01"]), ...history(["2026-10-02"], status)],
      ),
    ).toBe(0);
  });
  it("breaks at an unrecorded scheduled day", () => {
    expect(
      ritualStreakCount(
        definition("morning"),
        { scheduledLocalDate: "2026-10-03", status: "pending" },
        history(["2026-10-01"]),
      ),
    ).toBe(0);
  });
  it("ignores unscheduled weekend days and empty snapshots", () => {
    const def = definition("morning");
    const weekdays = {
      ...def,
      steps: def.steps.map((step) => ({ ...step, days: [1, 2, 3, 4, 5] })),
    };
    expect(
      ritualStreakCount(weekdays, { scheduledLocalDate: "2026-10-05", status: "completed" }, [
        ...history(["2026-10-02", "2026-10-05"]),
        { scheduledLocalDate: "2026-10-03", status: "completed", hasSteps: false },
      ]),
    ).toBe(2);
    expect(
      ritualStreakCount(def, { scheduledLocalDate: "2026-10-05", status: "pending" }, []),
    ).toBe(0);
  });
});

describe("ritual presentation", () => {
  it("only presents pending, due, unexpired occurrences", async () => {
    const { ritualShouldPresent } = await import("./ritual.js");
    const current = {
      status: "pending" as const,
      dueAt: "2026-10-20T06:00:00Z",
      expiresAt: "2026-10-20T21:00:00Z",
    };
    expect(ritualShouldPresent(null, "2026-10-20T07:00:00Z")).toBe(false);
    expect(ritualShouldPresent(current, "2026-10-20T05:59:59Z")).toBe(false);
    expect(ritualShouldPresent(current, current.dueAt)).toBe(true);
    expect(ritualShouldPresent(current, current.expiresAt)).toBe(false);
    expect(ritualShouldPresent({ ...current, status: "completed" }, "2026-10-20T07:00:00Z")).toBe(
      false,
    );
  });
});

describe("ritual edges", () => {
  it("orders two rituals due at once by id and refuses an unknown time zone", () => {
    const night = { ...definition("night", "06:00"), id: "a-night" };
    const windows = upcomingRitualWindows([definition("morning"), night], "2026-09-29T12:00:00Z");
    expect(windows.slice(0, 2).map((window) => window.ritualId)).toEqual(["a-night", "morning"]);
    expect(
      ritualDefinitionInputSchema.safeParse({ ...definition("morning"), timeZone: "Mars/Olympus" })
        .success,
    ).toBe(false);
  });
});

describe("generalized rituals", () => {
  const input = {
    requestId: crypto.randomUUID(),
    deviceId: "test",
    expectedRevision: 0,
    owner: "finances" as const,
    template: null,
    title: "Payday",
    enabled: true,
    time: "09:00",
    timeZone: "America/New_York",
    steps: [{ id: "one", label: "One", kind: "checkbox" as const }],
  };
  it("defaults trigger, window, notification and Live Activity", async () => {
    const { normalizeRitualDefinitionInput } = await import("./ritual.js");
    const custom = normalizeRitualDefinitionInput(ritualDefinitionInputSchema.parse(input));
    expect(custom).toMatchObject({
      trigger: "schedule",
      eventKind: null,
      windowEnds: "next_ritual",
      notify: true,
      liveActivity: false,
    });
    const payday = normalizeRitualDefinitionInput(
      ritualDefinitionInputSchema.parse({ ...input, template: "payday" }),
    );
    expect(payday.liveActivity).toBe(true);
    expect(
      normalizeRitualDefinitionInput(
        ritualDefinitionInputSchema.parse({ ...input, template: "payday", liveActivity: false }),
      ).liveActivity,
    ).toBe(false);
  });
  it("needs an event only for event rituals and refuses unknown owners", () => {
    expect(ritualDefinitionInputSchema.safeParse({ ...input, trigger: "event" }).success).toBe(
      false,
    );
    expect(
      ritualDefinitionInputSchema.safeParse({
        ...input,
        trigger: "event",
        eventKind: "paycheck_received",
      }).success,
    ).toBe(true);
    expect(
      ritualDefinitionInputSchema.safeParse({ ...input, eventKind: "paycheck_received" }).success,
    ).toBe(false);
    expect(ritualDefinitionInputSchema.safeParse({ ...input, owner: "health" }).success).toBe(
      false,
    );
    expect(ritualDefinitionInputSchema.safeParse({ ...input, kind: "morning" }).success).toBe(true);
  });
  it("allows up to 20 steps", () => {
    const steps = (count: number) =>
      Array.from({ length: count }, (_, index) => ({
        id: `s${index}`,
        label: `Step ${index}`,
        kind: "checkbox" as const,
      }));
    expect(ritualDefinitionInputSchema.safeParse({ ...input, steps: steps(20) }).success).toBe(
      true,
    );
    expect(ritualDefinitionInputSchema.safeParse({ ...input, steps: steps(21) }).success).toBe(
      false,
    );
  });
  it("leaves event rituals off the schedule", () => {
    expect(
      upcomingRitualWindows(
        [{ ...definition("morning"), trigger: "event", eventKind: "paycheck_received" }],
        "2026-09-29T12:00:00Z",
      ),
    ).toEqual([]);
  });
  it("ends a window at the end of its day or a set time", () => {
    const endOfDay = { ...definition("morning"), windowEnds: "end_of_day" as const };
    expect(currentRitualWindow([endOfDay], "2026-09-29T12:00:00Z")?.expiresAt).toBe(
      "2026-09-30T04:00:00.000Z",
    );
    const noon = { ...definition("morning"), windowEnds: "12:00" };
    expect(currentRitualWindow([noon], "2026-09-29T12:00:00Z")?.expiresAt).toBe(
      "2026-09-29T16:00:00.000Z",
    );
    expect(currentRitualWindow([noon], "2026-09-29T17:00:00Z")).toBeNull();
    const late = { ...definition("night"), windowEnds: "01:00" };
    expect(currentRitualWindow([late], "2026-09-30T02:00:00Z")?.expiresAt).toBe(
      "2026-09-30T05:00:00.000Z",
    );
  });
  it("reads morning or evening light from the template or the time", async () => {
    const { ritualPhase } = await import("./ritual.js");
    expect(ritualPhase({ template: "evening", time: "06:00" })).toBe("evening");
    expect(ritualPhase({ template: null, time: "06:00" })).toBe("morning");
    expect(ritualPhase({ template: "sunday_plan", time: "18:00" })).toBe("evening");
    expect(ritualPhase({ template: null, time: "02:00" })).toBe("evening");
  });
  it("finishes by itself only when every step has an answer", async () => {
    const { ritualIsFullyAnswered } = await import("./ritual.js");
    const occurrence = {
      definition: {
        ...definition("morning"),
        steps: [
          { id: "teeth", label: "Teeth", kind: "checkbox" as const },
          { id: "journal", label: "Journal", kind: "short_text" as const, optional: true },
        ],
      },
      responses: [
        {
          id: "r1",
          requestId: "q1",
          stepId: "teeth",
          value: true,
          submitted: true,
          observedAt: "2026-09-29T12:00:00Z",
          recordedAt: "2026-09-29T12:00:00Z",
        },
      ],
    } as unknown as RitualOccurrence;
    expect(ritualIsAnswered(occurrence)).toBe(true);
    expect(ritualIsFullyAnswered(occurrence)).toBe(false);
    occurrence.responses.push({
      id: "r2",
      requestId: "q2",
      stepId: "journal",
      value: "Good",
      submitted: true,
      observedAt: "2026-09-29T12:00:00Z",
      recordedAt: "2026-09-29T12:00:00Z",
    });
    expect(ritualIsFullyAnswered(occurrence)).toBe(true);
  });
});
