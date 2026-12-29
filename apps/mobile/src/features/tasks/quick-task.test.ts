import { describe, expect, it } from "vitest";
import { clockHint, readQuickTask } from "./quick-task";

const timeZone = "America/New_York";
const lists = [{ id: "home", name: "Home", availability: "active" as const, deletedAt: null }];
// Thursday, noon in New York.
const read = (typed: string, ignored: string[] = [], now = "2026-12-24T17:00:00Z") =>
  readQuickTask(typed, { now: new Date(now), timeZone, lists, ignored: new Set(ignored) });

describe("a time in a title", () => {
  it.each([
    ["dentist 2pm", 840],
    ["dentist at 2:30 p.m.", 870],
    ["call at 9 am tomorrow", 540],
    ["standup 14:30", 870],
    ["lunch noon", 720],
    ["reset 12am", 0],
    ["eat 12 PM", 720],
  ])("reads %s", (title, minute) => {
    expect(clockHint(title)?.minute).toBe(minute);
  });
  it.each(["meet at 5", "watch 1917", "flight 25:10", "pick 3 ampules", "afternoon walk", "v2pm"])(
    "leaves %s alone",
    (title) => {
      expect(clockHint(title)).toBeNull();
    },
  );
});

describe("a task typed in one line", () => {
  it("fills the day and the time, and keeps the rest as the title", () => {
    expect(read("dentist friday 2pm")).toMatchObject({
      title: "dentist",
      workDay: "2026-12-25",
      dueAt: "2026-12-25T19:00:00.000Z",
    });
  });
  it("attaches the clock to the deadline without moving the work day", () => {
    const text = "Pay invoice today due tomorrow at 9am";
    const result = read(text);
    expect(result).toMatchObject({
      title: "Pay invoice",
      workDay: "2026-12-24",
      dueAt: "2026-12-25T14:00:00.000Z",
    });
    expect(read(text, [result.keys.deadline as string])).toMatchObject({
      title: "Pay invoice due tomorrow",
      dueAt: "2026-12-24T14:00:00.000Z",
    });
    expect(read(text, [result.keys.day as string]).dueAt).toBe(result.dueAt);
  });
  it("puts a time alone today, or tomorrow once it has passed", () => {
    expect(read("Call home 3pm")).toMatchObject({
      title: "Call home",
      workDay: "2026-12-24",
      dueAt: "2026-12-24T20:00:00.000Z",
    });
    expect(read("Call home at 9am")).toMatchObject({
      title: "Call home",
      workDay: "2026-12-25",
      dueAt: "2026-12-25T14:00:00.000Z",
    });
  });
  it("means the next day even just after midnight on a day of 25 hours", () => {
    // 12:45 AM on November 1, when the clocks go back later that night.
    expect(read("Take out bins 12:30am", [], "2026-11-01T04:45:00Z")).toMatchObject({
      workDay: "2026-11-02",
      dueAt: "2026-11-02T05:30:00.000Z",
    });
  });
  it("moves a time with the day chosen by hand, but never a deadline", () => {
    const on = (typed: string, day: string | null) =>
      readQuickTask(typed, {
        now: new Date("2026-12-24T17:00:00Z"),
        timeZone,
        lists,
        ignored: new Set(),
        day,
      }).dueAt;
    expect(on("dentist 2pm", "2026-12-25")).toBe("2026-12-25T19:00:00.000Z");
    expect(on("dentist friday 2pm", "2026-12-28")).toBe("2026-12-28T19:00:00.000Z");
    expect(on("dentist 2pm", null)).toBe("2026-12-24T19:00:00.000Z");
    expect(on("Send form by friday 2pm", "2026-12-24")).toBe("2026-12-25T19:00:00.000Z");
  });
  it("gives words back to the title when the person says so", () => {
    const { keys } = read("dentist friday 2pm");
    expect(read("dentist friday 2pm", [keys.day as string])).toMatchObject({
      title: "dentist friday",
      workDay: "2026-12-24",
    });
    expect(read("dentist friday 2pm", [keys.time as string])).toMatchObject({
      title: "dentist 2pm",
      workDay: "2026-12-25",
      dueAt: undefined,
    });
  });
  it("leaves a plain title alone, and never saves an empty one", () => {
    expect(read("Renew passport")).toMatchObject({
      title: "Renew passport",
      workDay: undefined,
      dueAt: undefined,
      listId: undefined,
    });
    expect(read(" friday 2pm ").title).toBe("friday 2pm");
  });
  it("sets a deadline's time without planning the day", () => {
    const due = read("Send form by friday 2pm");
    expect(due.title).toBe("Send form");
    expect(due.dueAt).toBe("2026-12-25T19:00:00.000Z");
    expect(due.workDay).toBeUndefined();
  });
});

it("does not invent a deadline for a skipped hour or silently move it into the repeat", () => {
  const readBerlin = (text: string) =>
    readQuickTask(text, {
      now: new Date("2027-03-27T12:00:00Z"),
      timeZone: "Europe/Berlin",
      lists,
      ignored: new Set(),
    });
  expect(readBerlin("Call today due tomorrow at 2:30am")).toMatchObject({
    workDay: "2027-03-27",
    dueAt: undefined,
    skippedTime: true,
  });
  expect(readBerlin("Call today due tomorrow at 3:30am")).toMatchObject({
    workDay: "2027-03-27",
    dueAt: "2027-03-28T01:30:00.000Z",
  });
  expect(readBerlin("Call at 2:30am").skippedTime).toBe(true);
});

it("finds the next real occurrence when the clock repeats", () => {
  expect(read("Call at 1:30am", [], "2027-11-07T05:45:00Z").dueAt).toBe("2027-11-07T06:30:00.000Z");
});

it("flags a missing clock time before the spring jump and uses tomorrow after it", () => {
  // New York skips from 01:59 to 03:00. Before the jump, a bare 02:30 still needs a choice.
  expect(read("Call at 2:30am", [], "2027-03-14T06:59:00Z")).toMatchObject({
    skippedTime: true,
    dueAt: undefined,
    workDay: undefined,
  });
  expect(read("Call at 2:30am", [], "2027-03-14T07:00:00Z")).toMatchObject({
    workDay: "2027-03-15",
    dueAt: "2027-03-15T06:30:00.000Z",
  });
});
