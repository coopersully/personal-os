import { describe, expect, it } from "vitest";
import type { TodayGlance, TodayGlanceItem, TodayGlanceNextEvent } from "./today-glance.js";
import {
  isLocalToday,
  isTodayEvening,
  shortClock,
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
const afternoon = event("2026-12-22T19:00:00Z");
const headline = (
  parts: Partial<Parameters<typeof todayHeadline>[0]> & Pick<TodayGlance, "verdict">,
  at = now,
) => todayHeadline({ nextEvent: null, agentConnected: false, timeZone: "UTC", ...parts }, at);

describe("todayHeadline", () => {
  it("counts the needs, and fits them before an event that is close", () => {
    expect(headline({ verdict: verdict("needs_you", 1) })).toEqual({
      title: "1 thing needs you",
      detail: null,
    });
    expect(headline({ verdict: verdict("needs_you", 3), nextEvent: soon })).toEqual({
      title: "3 things need you before 4:30",
      detail: "Then the dentist. Leave by 4:05.",
    });
    expect(headline({ verdict: verdict("needs_you", 3), nextEvent: afternoon })).toEqual({
      title: "3 things need you",
      detail: "Next is the dentist at 7:00.",
    });
  });

  it("says when only quick decisions wait", () => {
    const decisions = [{}, {}] as TodayGlanceItem[];
    const base = { verdict: verdict("needs_you", 2), decisions, agentConnected: true };
    expect(headline(base).title).toBe("2 quick decisions");
    expect(headline({ ...base, nextEvent: { ...soon, location: "Main St" } })).toEqual({
      title: "2 quick decisions, then the dentist",
      detail: "4:30 at Main St. Leave by 4:05.",
    });
    expect(
      headline({
        ...base,
        verdict: verdict("needs_you", 1),
        decisions: decisions.slice(1),
        nextEvent: afternoon,
      }),
    ).toEqual({ title: "1 quick decision", detail: "Next is the dentist at 7:00." });
    // Without an agent there is no stack, so they are only things.
    expect(headline({ ...base, agentConnected: false }).title).toBe("2 things need you");
  });

  it("says how long the day is clear, and how tomorrow starts once it is over", () => {
    expect(headline({ verdict: verdict("clear"), nextEvent: soon })).toEqual({
      title: "You’re clear until 4:30",
      detail: "Then the dentist.",
    });
    // A cached event that has started is no longer next.
    expect(
      headline({ verdict: verdict("clear"), nextEvent: event("2026-12-22T13:00:00Z") }),
    ).toEqual({ title: "You’re clear today", detail: null });
    const evening = new Date("2026-12-22T19:30:00Z");
    expect(headline({ verdict: verdict("clear") }, evening)).toEqual({
      title: "That’s everything for today",
      detail: null,
    });
    const tomorrowEvent = event("2026-12-23T09:00:00Z", { title: " " });
    expect(headline({ verdict: verdict("clear"), tomorrowEvent }, evening).detail).toBe(
      "Tomorrow starts at 9:00 with an untitled event.",
    );
  });

  it("never calls the day clear while something is unchecked, and never shows a check time", () => {
    expect(headline({ verdict: verdict("stale") }).title).toBe("Nothing needs you so far");
    expect(headline({ verdict: verdict("stale", 2) }).title).toBe("2 things need you");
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
