import type { TaskWorkspaceItem } from "@personal-os/domain";
import { expect, it, vi } from "vitest";
import { dayAhead, dueWords, itemDay, splitToday, todayRow } from "./today-items";

const day = {
  from: "2026-12-24T05:00:00.000Z",
  to: "2026-12-25T05:00:00.000Z",
  date: "2026-12-24",
  timeZone: "America/New_York",
};
const item = (record: object, kind = "task") =>
  ({ kind, record: { id: JSON.stringify(record), dueAt: null, ...record } }) as TaskWorkspaceItem;

it("puts an item on the day the person chose, then its reserved time, then its deadline", () => {
  const late = "2026-12-20T12:00:00.000Z";
  expect(itemDay(item({ dueAt: late, workDay: "2026-12-24" }), day)).toBe("today");
  expect(itemDay(item({ dueAt: late, workDay: "2026-12-26" }), day)).toBe("later");
  expect(itemDay(item({ workDay: "2026-12-23" }), day)).toBe("older");
  expect(itemDay(item({ dueAt: late, scheduledAt: "2026-12-24T15:00:00.000Z" }), day)).toBe(
    "today",
  );
  expect(itemDay(item({ scheduledAt: "2026-12-26T15:00:00.000Z" }), day)).toBe("later");
  expect(itemDay(item({ dueAt: late, scheduledAt: late }), day)).toBe("older");
  expect(itemDay(item({ dueAt: day.to }, "reminder"), day)).toBe("later");
  expect(itemDay(item({}), day)).toBe("today");
  const { today, older } = splitToday([item({}), item({ dueAt: late })], day);
  expect([today.length, older.length]).toEqual([1, 1]);
});

it("says a row's list, project and one value", () => {
  const names = { list: "Home", project: "Move" };
  expect(todayRow(item({ dueAt: "2026-12-24T19:00:00.000Z" }), day, names)).toEqual({
    detail: "Home · for Move",
    value: "2:00 PM",
  });
  // A deadline saved as a day ends it, so 11:59 PM is not shown as a time.
  expect(
    todayRow(item({ dueAt: "2026-12-25T04:59:00.000Z", estimateMinutes: 20 }), day, names),
  ).toEqual({ detail: "Home · for Move · due today", value: "20 min" });
  expect(todayRow(item({}, "reminder"), day, {})).toEqual({ detail: "Reminder", value: undefined });
  expect(todayRow(item({}), day, {}).detail).toBeUndefined();
  expect(dueWords("2027-01-09T12:00:00Z", day)).toBe("due Jan 9");
  expect(dueWords("2027-01-09T12:00:00Z", day, true)).toBe("Due Jan 9");
  expect(dueWords(null, day)).toBeUndefined();
});

it("hides the last minute of a day where the clock puts a narrow space before PM", () => {
  // iPhone writes "11:59\u202fPM"; Node keeps the plain space.
  const format = vi
    .spyOn(Intl.DateTimeFormat.prototype as { format: unknown }, "format", "get")
    .mockImplementation(function (this: Intl.DateTimeFormat) {
      return (at: Date) =>
        this.formatToParts(at as Date)
          .map((part) => part.value)
          .join("")
          .replace(/ (?=[AP]M$)/, "\u202f");
    });
  try {
    expect(todayRow(item({ dueAt: "2026-12-24T19:00:00.000Z" }), day, {}).value).toBe(
      "2:00\u202fPM",
    );
    expect(todayRow(item({ dueAt: "2026-12-25T04:59:00.000Z" }), day, {})).toEqual({
      detail: "Due today",
      value: undefined,
    });
  } finally {
    format.mockRestore();
  }
});

it("counts days ahead in the person's own zone", () => {
  expect(dayAhead(day, 7)).toEqual({ date: "2026-12-31", at: "2026-12-31T14:00:00.000Z" });
});
