import { describe, expect, it } from "vitest";
import type { TodayGlance, TodayGlanceItem, TodayGlanceNextEvent } from "./today-glance.js";
import {
  isLocalToday,
  isTodayEvening,
  shortClock,
  todayGreeting,
  todayHeadline,
  todaySourceAlerts,
} from "./today-headline.js";

const now = new Date("2026-12-22T14:00:00Z");
const verdict = (kind: TodayGlance["verdict"]["kind"], count = 0) => ({
  kind,
  count,
  lastCheckedAt: "2026-12-22T11:15:00Z",
  uncheckedWorkspace: null,
});
const event = (startsAt: string, overrides: Partial<TodayGlanceNextEvent> = {}) => ({
  recordId: "event",
  title: "the dentist",
  startsAt,
  endsAt: startsAt,
  location: null,
  leaveBy: null,
  path: "/calendar",
  ...overrides,
});
const soon = event("2026-12-22T16:30:00Z", { leaveBy: "2026-12-22T16:05:00Z" });
const headline = (
  parts: Partial<Parameters<typeof todayHeadline>[0]> & Pick<TodayGlance, "verdict">,
  at = now,
  also: string | null = null,
) =>
  todayHeadline(
    { nextEvent: null, needsYou: [], agentConnected: false, timeZone: "UTC", ...parts },
    at,
    also,
  );

const need = (parts: Partial<TodayGlanceItem>) =>
  ({
    id: "row",
    workspace: "tasks",
    kind: "task",
    title: "Renew passport",
    ...parts,
  }) as TodayGlanceItem;
const from = (person: string) => need({ workspace: "mail", kind: "mail_thread", person });

describe("todayHeadline", () => {
  it("shows the coordinator's line, with what is next under it", () => {
    const day = { sentence: "Three meetings, then a free evening." };
    expect(headline({ verdict: verdict("needs_you", 9), day, nextEvent: soon })).toEqual({
      title: day.sentence,
      detail: "The dentist at 4:30. Leave by 4:05.",
    });
    expect(headline({ verdict: verdict("clear"), day }).detail).toBeNull();
  });

  it("describes what the calendar still holds", () => {
    const title = (eventsLeft: number | undefined, nextEvent: TodayGlanceNextEvent | null = soon) =>
      headline({ verdict: verdict("clear"), eventsLeft, nextEvent }).title;
    expect(title(3)).toBe("The dentist at 4:30, then two more.");
    expect(title(12)).toBe("The dentist at 4:30, then 11 more.");
    expect(title(1)).toBe("The dentist at 4:30, then you’re free.");
    expect(title(undefined)).toBe("The dentist at 4:30.");
    const long = { ...soon, title: "Quarterly planning with the whole design team" };
    expect(title(3, long)).toBe("Three things left today, starting at 4:30.");
    expect(title(1, long)).toBe("One thing left today, at 4:30.");
    expect(title(undefined, long)).toBe("Next up at 4:30.");
    expect(
      headline({ verdict: verdict("clear"), nextEvent: { ...soon, location: "Main St" } }).detail,
    ).toBe("At Main St. Leave by 4:05.");
  });

  it("names the one need worth naming, never a count of everything", () => {
    const title = (needsYou: TodayGlanceItem[], parts = {}) =>
      headline({ verdict: verdict("needs_you", 9), needsYou, ...parts }).title;
    expect(title([need({}), from("Dana Kim")])).toBe("Dana Kim is waiting on you.");
    expect(title([from("Dana Kim"), from("Dana Kim")])).toBe("Dana Kim is waiting on you.");
    expect(title([from("Dana"), from("Rosa")])).toBe("Dana and Rosa are waiting on you.");
    expect(title([from("Dana")], { more: [{ workspace: "mail", count: 6 }] })).toBe(
      "Seven emails need a reply.",
    );
    expect(title([need({})])).toBe("“Renew passport” is due.");
    expect(title([need({ title: "Renew the passport before the trip in March" })])).toBe(
      "One task is due.",
    );
    expect(title([need({})], { more: [{ workspace: "tasks", count: 2 }] })).toBe(
      "Three tasks are due.",
    );
    expect(
      title([need({ workspace: "finances", kind: "finance_review", title: "Paycheck arrived" })]),
    ).toBe("Paycheck arrived.");
    expect(title([], { more: [{ workspace: "finances", count: 1 }] })).toBe(
      "A few things are waiting in your workspaces.",
    );
  });

  it("mentions decisions only when an agent asks them", () => {
    const decisions = [{}, {}] as TodayGlanceItem[];
    const base = { verdict: verdict("needs_you", 2), decisions, agentConnected: true };
    expect(headline(base).title).toBe("Two quick decisions are waiting.");
    expect(headline({ ...base, decisions: decisions.slice(1) }).title).toBe(
      "One quick decision is waiting.",
    );
    expect(headline({ ...base, agentConnected: false }).title).not.toContain("decision");
  });

  it("joins the calendar and the need", () => {
    expect(
      headline({
        verdict: verdict("needs_you", 1),
        nextEvent: soon,
        eventsLeft: 1,
        needsYou: [from("Dana Kim")],
      }).title,
    ).toBe("The dentist at 4:30, then you’re free. Dana Kim is waiting on you.");
  });

  it("says when the day is empty, and how tomorrow starts once it is over", () => {
    expect(headline({ verdict: verdict("clear"), eventsLeft: 0 }).title).toBe(
      "Nothing left on your calendar, and nothing needs you.",
    );
    // A cached event that has started is no longer next.
    expect(
      headline({ verdict: verdict("clear"), nextEvent: event("2026-12-22T13:00:00Z") }),
    ).toEqual({ title: "Nothing needs you today.", detail: null });
    const evening = new Date("2026-12-22T19:30:00Z");
    expect(headline({ verdict: verdict("clear") }, evening)).toEqual({
      title: "Nothing left for today.",
      detail: null,
    });
    const tomorrowEvent = event("2026-12-23T09:00:00Z", { title: " " });
    expect(headline({ verdict: verdict("clear"), tomorrowEvent }, evening).detail).toBe(
      "Tomorrow starts at 9:00 with an untitled event.",
    );
  });

  it("never calls the day clear while something is unchecked, and never shows a check time", () => {
    expect(headline({ verdict: verdict("stale") }).title).toBe("Nothing needs you so far.");
    expect(
      headline({ verdict: verdict("stale") }, now, "One question, about the Mac Mini.").title,
    ).toBe("One question, about the Mac Mini. Not everything is checked yet.");
    expect(headline({ verdict: verdict("not_set_up") }).title).toMatch(/^Set up a workspace/);
    expect(headline({ verdict: verdict("no_access") }).title).toMatch(/can't see/);
  });
});

it("turns evening at six, local time", () => {
  expect(isTodayEvening(new Date("2026-12-22T17:59:00Z"), "UTC")).toBe(false);
  expect(isTodayEvening(new Date("2026-12-22T18:00:00Z"), "UTC")).toBe(true);
  expect(isTodayEvening(new Date("2026-12-22T23:00:00Z"), "America/Chicago")).toBe(false);
});

it("reads the clock and the day in the person's zone", () => {
  expect(shortClock("2026-12-22T16:30:00Z", "America/Chicago")).toBe("10:30");
  expect(isLocalToday("2026-12-23T03:00:00Z", now, "America/Chicago")).toBe(true);
  expect(isLocalToday("2026-12-23T03:00:00Z", now, "UTC")).toBe(false);
});

it("raises an alert only for a connected source that fell behind", () => {
  const alerts = todaySourceAlerts(
    [
      { workspace: "tasks", coverage: "covered", checkedAt: "2026-12-22T11:15:00Z" },
      { workspace: "finances", coverage: "not_connected", checkedAt: null },
      { workspace: "mail", coverage: "stale", checkedAt: "2026-12-22T11:15:00Z" },
      { workspace: "calendar", coverage: "failed", checkedAt: null },
    ],
    "UTC",
    now,
  );
  expect(alerts).toEqual([
    {
      key: "mail:2026-12-22T11:15:00Z",
      workspace: "mail",
      title: "Mail stopped updating at 11:15",
      detail: "New messages may be missing from today.",
    },
    {
      key: "calendar:never",
      workspace: "calendar",
      title: "Couldn’t check Calendar",
      detail: "New events may be missing from today.",
    },
  ]);
  const title = (checkedAt: string) =>
    todaySourceAlerts([{ workspace: "mail", coverage: "stale", checkedAt }], "UTC", now)[0]?.title;
  expect(title("2026-12-21T11:15:00Z")).toBe("Mail stopped updating yesterday");
  expect(title("2026-12-05T11:15:00Z")).toBe("Mail stopped updating on Dec 5");
});

it("greets the person by first name for the part of the day it is", () => {
  const at = (hour: string) => new Date(`2026-12-07T${hour}:00Z`);
  expect(todayGreeting("Cooper Lee", at("08:00"), "UTC")).toBe("Good morning, Cooper");
  expect(todayGreeting(" ", at("12:00"), "UTC")).toBe("Good afternoon");
  expect(todayGreeting(undefined, at("18:00"), "UTC")).toBe("Good evening");
  // 2 AM is still the night before, and the hour is the person's own.
  expect(todayGreeting("Cooper", at("02:00"), "UTC")).toBe("Good evening, Cooper");
  expect(todayGreeting("Cooper", at("02:00"), "Asia/Tokyo")).toBe("Good morning, Cooper");
});
