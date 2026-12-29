import { describe, expect, it } from "vitest";

import {
  calendarTaskOccurrences,
  completionTaskOccurrences,
  describeTaskRecurrence,
  nextTaskDeadline,
  nextTaskOccurrence,
  previewTaskRecurrence,
  skipTaskDate,
  type TaskRecurrenceRuleInput,
  taskRecurrenceRuleSchema,
  unskipTaskDate,
} from "./task-recurrence.js";
import { localDateAt, localDateToIso } from "./time.js";

const NY = "America/New_York";

function rule(overrides: Partial<TaskRecurrenceRuleInput> = {}): TaskRecurrenceRuleInput {
  return {
    basis: "calendar",
    frequency: "weekly",
    interval: 1,
    startsOn: "2026-12-21",
    timeZone: NY,
    ...overrides,
  };
}

const dates = (items: { date: string }[]) => items.map((item) => item.date);

describe("task recurrence rules", () => {
  it("rejects rules that cannot be shown or stored honestly", () => {
    expect(taskRecurrenceRuleSchema.safeParse(rule({ startsOn: "2026-02-30" })).success).toBe(
      false,
    );
    expect(taskRecurrenceRuleSchema.safeParse(rule({ timeZone: "Mars/Olympus" })).success).toBe(
      false,
    );
    expect(taskRecurrenceRuleSchema.safeParse(rule({ interval: 0 })).success).toBe(false);
    expect(
      taskRecurrenceRuleSchema.safeParse(rule({ endsOn: "2026-12-20", startsOn: "2026-12-21" }))
        .success,
    ).toBe(false);
    expect(
      taskRecurrenceRuleSchema.safeParse(rule({ frequency: "daily", weekdays: [1] })).success,
    ).toBe(false);
    expect(
      taskRecurrenceRuleSchema.safeParse(rule({ basis: "completion", weekdays: [1] })).success,
    ).toBe(false);
    expect(taskRecurrenceRuleSchema.safeParse({ ...rule(), extra: true }).success).toBe(false);
  });

  it("repeats weekly on chosen weekdays every other week", () => {
    // 2026-12-21 is a Monday.
    const occurrences = calendarTaskOccurrences(
      rule({ interval: 2, weekdays: [1, 4] }),
      "2026-12-21",
      5,
    );
    expect(dates(occurrences)).toEqual([
      "2026-12-21",
      "2026-12-24",
      "2027-01-04",
      "2027-01-07",
      "2027-01-18",
    ]);
    expect(occurrences.every((item) => item.occurrenceKey === item.date)).toBe(true);
    expect(occurrences[0]?.startsAt).toBeNull();
  });

  it("keeps a monthly repeat on the 31st at each month's last day without drifting", () => {
    expect(
      dates(
        calendarTaskOccurrences(
          rule({ frequency: "monthly", startsOn: "2027-01-31" }),
          "2027-01-01",
          4,
        ),
      ),
    ).toEqual(["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
    expect(
      dates(
        calendarTaskOccurrences(
          rule({ frequency: "yearly", startsOn: "2028-02-29" }),
          "2028-01-01",
          3,
        ),
      ),
    ).toEqual(["2028-02-29", "2029-02-28", "2030-02-28"]);
  });

  it("leaves out skipped dates and stops at the end date", () => {
    expect(
      dates(
        calendarTaskOccurrences(
          rule({
            endsOn: "2026-12-26",
            frequency: "daily",
            skippedDates: ["2026-12-25"],
          }),
          "2026-12-21",
          10,
        ),
      ),
    ).toEqual(["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-26"]);
  });

  it("ends when every remaining date is skipped", () => {
    expect(
      calendarTaskOccurrences(
        rule({
          endsOn: "2026-12-22",
          frequency: "daily",
          skippedDates: ["2026-12-21", "2026-12-22"],
        }),
        "2026-12-21",
        3,
      ),
    ).toEqual([]);
  });

  it("keeps one occurrence a day across the spring gap and the repeated fall hour", () => {
    const spring = calendarTaskOccurrences(
      rule({ frequency: "daily", minuteOfDay: 150, startsOn: "2027-03-13" }),
      "2027-03-13",
      3,
    );
    expect(dates(spring)).toEqual(["2027-03-13", "2027-03-14", "2027-03-15"]);
    for (const item of spring) {
      expect(localDateToIso(localDateAt(new Date(item.startsAt as string), NY))).toBe(item.date);
    }
    expect(spring[0]?.startsAt).toBe("2027-03-13T07:30:00.000Z");
    expect(spring[2]?.startsAt).toBe("2027-03-15T06:30:00.000Z");

    const fall = calendarTaskOccurrences(
      rule({ frequency: "daily", minuteOfDay: 90, startsOn: "2027-11-06" }),
      "2027-11-06",
      3,
    );
    expect(dates(fall)).toEqual(["2027-11-06", "2027-11-07", "2027-11-08"]);
    expect(new Set(fall.map((item) => item.startsAt)).size).toBe(3);
    expect(fall[0]?.startsAt).toBe("2027-11-06T05:30:00.000Z");
    expect(fall[2]?.startsAt).toBe("2027-11-08T06:30:00.000Z");
  });

  it("applies the actual gap once in zones east of UTC, including a half-hour jump", () => {
    const [berlin] = calendarTaskOccurrences(
      rule({
        frequency: "daily",
        minuteOfDay: 150,
        startsOn: "2027-03-28",
        timeZone: "Europe/Berlin",
      }),
      "2027-03-28",
      1,
    );
    expect(berlin?.startsAt).toBe("2027-03-28T01:30:00.000Z");
    const [shifted, restored] = calendarTaskOccurrences(
      rule({
        frequency: "daily",
        minuteOfDay: 135,
        startsOn: "2027-10-03",
        timeZone: "Australia/Lord_Howe",
      }),
      "2027-10-03",
      2,
    );
    expect(shifted?.startsAt).toBe("2027-10-02T15:45:00.000Z");
    expect(restored?.startsAt).toBe("2027-10-03T15:15:00.000Z");
  });

  it("keeps a time inside a midnight spring gap on its planned day", () => {
    // Beirut skips from midnight to 1 AM on March 28th, 2027.
    const [gap] = calendarTaskOccurrences(
      rule({
        frequency: "daily",
        minuteOfDay: 30,
        startsOn: "2027-03-28",
        timeZone: "Asia/Beirut",
      }),
      "2027-03-28",
      1,
    );
    expect(localDateToIso(localDateAt(new Date(gap?.startsAt as string), "Asia/Beirut"))).toBe(
      "2027-03-28",
    );
  });

  it("keeps the local day when the person travels", () => {
    const occurrences = calendarTaskOccurrences(
      rule({ frequency: "daily", minuteOfDay: 9 * 60, timeZone: "Asia/Tokyo" }),
      "2026-12-21",
      1,
    );
    expect(occurrences[0]).toEqual({
      date: "2026-12-21",
      occurrenceKey: "2026-12-21",
      startsAt: "2026-12-21T00:00:00.000Z",
    });
  });

  it("counts a completion-relative repeat from the day it was done", () => {
    const base = rule({ basis: "completion", frequency: "daily", interval: 3 });
    expect(dates(completionTaskOccurrences(base, "2026-12-23", 3))).toEqual([
      "2026-12-26",
      "2026-12-29",
      "2027-01-01",
    ]);
    expect(
      dates(
        completionTaskOccurrences(
          { ...base, endsOn: "2026-12-30", skippedDates: ["2026-12-26"] },
          "2026-12-23",
          3,
        ),
      ),
    ).toEqual(["2026-12-29"]);
    expect(() => calendarTaskOccurrences(base, "2026-12-21", 1)).toThrow();
    expect(() => completionTaskOccurrences(rule(), "2026-12-21", 1)).toThrow();
  });

  it("previews the next three occurrences from today in the rule's time zone", () => {
    // 03:30 UTC on the 22nd is still the 21st in New York.
    const now = new Date("2026-12-22T03:30:00Z");
    expect(dates(previewTaskRecurrence(rule({ startsOn: "2026-12-01" }), now))).toEqual([
      "2026-12-22",
      "2026-12-29",
      "2027-01-05",
    ]);
    expect(dates(previewTaskRecurrence(rule({ startsOn: "2027-01-04" }), now))).toEqual([
      "2027-01-04",
      "2027-01-11",
      "2027-01-18",
    ]);
    expect(
      dates(previewTaskRecurrence(rule({ basis: "completion", frequency: "monthly" }), now)),
    ).toEqual(["2027-01-21", "2027-02-21", "2027-03-21"]);
  });

  it("describes a rule in a short label", () => {
    expect(describeTaskRecurrence(rule())).toBe("Every week");
    expect(describeTaskRecurrence(rule({ interval: 2, weekdays: [4, 1, 4] }))).toBe(
      "Every 2 weeks on Mon, Thu",
    );
    expect(describeTaskRecurrence(rule({ frequency: "daily" }))).toBe("Every day");
    expect(
      describeTaskRecurrence(rule({ basis: "completion", frequency: "daily", interval: 3 })),
    ).toBe("3 days after done");
    expect(describeTaskRecurrence(rule({ basis: "completion", frequency: "monthly" }))).toBe(
      "1 month after done",
    );
  });

  it("finds the one occurrence after a completion", () => {
    const weekly = rule();
    // Done early, on Wednesday the 16th, for Monday the 21st: the next is the 28th.
    expect(nextTaskOccurrence(weekly, "2026-12-21", new Date("2026-12-16T15:00:00Z"))?.date).toBe(
      "2026-12-28",
    );
    // Done late, on Wednesday the 30th: the next is Monday January 4th, not the 28th.
    expect(nextTaskOccurrence(weekly, "2026-12-21", new Date("2026-12-30T15:00:00Z"))?.date).toBe(
      "2027-01-04",
    );
    // Done on the day: the next one is still a week out.
    expect(nextTaskOccurrence(weekly, null, new Date("2026-12-21T15:00:00Z"))?.date).toBe(
      "2026-12-28",
    );
    expect(
      nextTaskOccurrence(
        rule({ basis: "completion", frequency: "daily", interval: 2 }),
        "2026-12-21",
        new Date("2026-12-25T03:00:00Z"),
      )?.date,
    ).toBe("2026-12-26");
    expect(
      nextTaskOccurrence(
        rule({ endsOn: "2026-12-27" }),
        "2026-12-21",
        new Date("2026-12-21T15:00:00Z"),
      ),
    ).toBeNull();
  });

  it("moves a completion repeat past the date just done, even when it was done early", () => {
    const daily = rule({ basis: "completion", frequency: "daily" });
    const monday = new Date("2026-12-21T23:00:00Z");
    // Tuesday's, done on Monday evening: Monday plus a day is Tuesday again, so Wednesday follows.
    expect(nextTaskOccurrence(daily, "2026-12-22", monday)?.date).toBe("2026-12-23");
    // A first one planned for Friday and done on Monday.
    expect(
      nextTaskOccurrence({ ...daily, startsOn: "2026-12-25" }, "2026-12-25", monday)?.date,
    ).toBe("2026-12-26");
    expect(nextTaskOccurrence({ ...daily, endsOn: "2026-12-22" }, "2026-12-22", monday)).toBeNull();
  });

  it("moves a deadline by the same number of local days, keeping its time across DST", () => {
    const due = new Date("2027-03-08T22:00:00Z"); // 5 PM EST on Monday March 8th
    expect(nextTaskDeadline(due, "2027-03-08", "2027-03-15", rule())?.toISOString()).toBe(
      "2027-03-15T21:00:00.000Z", // 5 PM EDT
    );
    // A deadline two days after its occurrence date stays two days after.
    expect(nextTaskDeadline(due, "2027-03-06", "2027-03-13", rule())?.toISOString()).toBe(
      "2027-03-15T21:00:00.000Z",
    );
    expect(nextTaskDeadline(due, null, "2027-03-15", rule())?.toISOString()).toBe(
      "2027-03-15T21:00:00.000Z",
    );
    expect(nextTaskDeadline(null, "2027-03-08", "2027-03-15", rule())).toBeNull();
  });

  it("finds upcoming dates of a repeat that started long ago or repeats rarely", () => {
    expect(
      dates(
        calendarTaskOccurrences(
          rule({ frequency: "daily", startsOn: "2015-01-01" }),
          "2026-12-21",
          2,
        ),
      ),
    ).toEqual(["2026-12-21", "2026-12-22"]);
    expect(
      dates(
        calendarTaskOccurrences(
          rule({ frequency: "monthly", interval: 5, startsOn: "2016-01-31" }),
          "2026-12-21",
          2,
        ),
      ),
    ).toEqual(["2027-04-30", "2027-09-30"]);
    expect(
      dates(
        calendarTaskOccurrences(
          rule({ frequency: "yearly", startsOn: "2004-02-29" }),
          "2026-12-21",
          2,
        ),
      ),
    ).toEqual(["2027-02-28", "2028-02-29"]);
    expect(dates(calendarTaskOccurrences(rule({ interval: 366 }), "2026-12-21", 3))).toEqual([
      "2026-12-21",
      "2033-12-26",
      "2040-12-31",
    ]);
    expect(
      dates(
        calendarTaskOccurrences(
          rule({ interval: 3, startsOn: "2020-01-06", weekdays: [1, 5] }),
          "2026-12-21",
          3,
        ),
      ),
    ).toEqual(["2026-12-21", "2026-12-25", "2027-01-11"]);
  });
});

it("skips and restores a planned date, keeping the most recent skips", () => {
  const rule = taskRecurrenceRuleSchema.parse({
    basis: "calendar",
    frequency: "daily",
    interval: 1,
    startsOn: "2027-01-01",
    timeZone: "UTC",
  });
  const skipped = skipTaskDate(skipTaskDate(rule, "2027-01-03"), "2027-01-02");
  expect(skipped.skippedDates).toEqual(["2027-01-02", "2027-01-03"]);
  expect(skipTaskDate(skipped, "2027-01-02")).toEqual(skipped);
  expect(unskipTaskDate(skipped, "2027-01-02").skippedDates).toEqual(["2027-01-03"]);
  const full = {
    ...rule,
    skippedDates: Array.from({ length: 366 }, (_, day) =>
      new Date(Date.UTC(2025, 0, day + 1)).toISOString().slice(0, 10),
    ),
  };
  const trimmed = skipTaskDate(full, "2027-01-02");
  expect(trimmed.skippedDates).toHaveLength(366);
  expect(trimmed.skippedDates.at(-1)).toBe("2027-01-02");
  expect(taskRecurrenceRuleSchema.safeParse(trimmed).success).toBe(true);
});
