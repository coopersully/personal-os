import { describe, expect, it } from "vitest";
import { TODAY_GLANCE_VERSION, type TodayGlance, type TodayGlanceItem } from "./today-glance.js";
import {
  formatMorningMinute,
  localClockAt,
  morningBriefingBody,
  morningBriefingDueDate,
  TODAY_MORNING_DEFAULT_MINUTE,
  todayMorningBriefingUpdateSchema,
} from "./today-setup.js";

const recordId = "00000000-0000-4000-8000-000000000001";
const zone = "America/New_York";

function item(workspace: TodayGlanceItem["workspace"], id: string): TodayGlanceItem {
  return {
    action: "open",
    at: null,
    context: "Secret context",
    id,
    kind: workspace === "mail" ? "mail_thread" : "task",
    path: "/tasks",
    reason: null,
    recordId,
    title: `Private title ${id}`,
    urgency: "due_today",
    workspace,
  };
}

function glance(overrides: Partial<TodayGlance> = {}): TodayGlance {
  return {
    agentConnected: false,
    checklist: [],
    generatedAt: "2026-12-07T12:30:00.000Z",
    handledCount: 0,
    money: null,
    needsYou: [],
    nextEvent: null,
    sources: [{ workspace: "tasks", coverage: "covered", checkedAt: "2026-12-07T12:30:00.000Z" }],
    timeZone: zone,
    verdict: {
      kind: "clear",
      count: 0,
      lastCheckedAt: "2026-12-07T12:30:00.000Z",
      uncheckedWorkspace: null,
    },
    version: TODAY_GLANCE_VERSION,
    ...overrides,
  };
}

describe("morningBriefingDueDate", () => {
  it("is due at the morning time in the planning zone and not before", () => {
    // 7:29 and 7:30 New York time (UTC-5 in December).
    expect(morningBriefingDueDate(new Date("2026-12-07T12:29:00Z"), zone, 450)).toBeNull();
    expect(morningBriefingDueDate(new Date("2026-12-07T12:30:00Z"), zone, 450)).toBe("2026-12-07");
  });

  it("stays due through the grace window, then skips the day", () => {
    expect(morningBriefingDueDate(new Date("2026-12-07T15:29:00Z"), zone, 450)).toBe("2026-12-07");
    expect(morningBriefingDueDate(new Date("2026-12-07T15:30:00Z"), zone, 450)).toBeNull();
  });

  it("uses the local date, not the UTC date", () => {
    // 7:30 in Tokyo on December 8 is still December 7 in UTC.
    expect(morningBriefingDueDate(new Date("2026-12-07T22:30:00Z"), "Asia/Tokyo", 450)).toBe(
      "2026-12-08",
    );
  });

  it("follows the wall clock across daylight saving changes", () => {
    // Before spring forward (EST, UTC-5) and after it (EDT, UTC-4): 7:30 local both days.
    expect(morningBriefingDueDate(new Date("2027-03-13T12:30:00Z"), zone, 450)).toBe("2027-03-13");
    expect(morningBriefingDueDate(new Date("2027-03-14T11:30:00Z"), zone, 450)).toBe("2027-03-14");
    expect(morningBriefingDueDate(new Date("2027-03-14T11:29:00Z"), zone, 450)).toBeNull();
  });

  it("sends a skipped spring-forward time at the first minute after it", () => {
    // 2:30 does not exist on March 14, 2027 in New York; 3:00 EDT is 07:00Z.
    expect(morningBriefingDueDate(new Date("2027-03-14T07:00:00Z"), zone, 150)).toBe("2027-03-14");
  });

  it("gives both passes of a repeated fall-back hour the same local date", () => {
    // 1:30 EDT (05:30Z) and 1:30 EST (06:30Z) on November 7, 2027.
    const first = morningBriefingDueDate(new Date("2027-11-07T05:30:00Z"), zone, 90);
    const second = morningBriefingDueDate(new Date("2027-11-07T06:30:00Z"), zone, 90);
    expect(first).toBe("2027-11-07");
    expect(second).toBe(first);
  });

  it("uses three elapsed hours after the first valid instant, even across clock changes", () => {
    expect(morningBriefingDueDate(new Date("2026-11-01T07:30:00Z"), zone, 0)).toBeNull();
    expect(morningBriefingDueDate(new Date("2026-11-01T06:10:00Z"), zone, 90)).toBe("2026-11-01");
    expect(morningBriefingDueDate(new Date("2026-11-01T08:30:00Z"), zone, 90)).toBeNull();
    expect(morningBriefingDueDate(new Date("2027-03-14T09:59:59Z"), zone, 150)).toBe("2027-03-14");
    expect(morningBriefingDueDate(new Date("2027-03-14T10:00:00Z"), zone, 150)).toBeNull();
  });

  it("skips a missing final hour instead of carrying it into tomorrow", () => {
    // In Nuuk, March 27 ends at 22:59. There is no 23:30 or later minute on that date.
    const due = (instant: string) =>
      morningBriefingDueDate(new Date(instant), "America/Nuuk", 23 * 60 + 30);
    expect(due("2027-03-28T00:59:00Z")).toBeNull();
    expect(due("2027-03-28T01:00:00Z")).toBeNull();
    expect(due("2027-03-29T00:30:00Z")).toBe("2027-03-28");
  });

  it("uses the first real minute and elapsed cutoff when the clock jumps only 30 minutes", () => {
    const due = (instant: string) =>
      morningBriefingDueDate(new Date(instant), "Australia/Lord_Howe", 2 * 60 + 15);
    // 01:59 advances directly to 02:30.
    expect(due("2027-10-02T15:29:00Z")).toBeNull();
    expect(due("2027-10-02T15:30:00Z")).toBe("2027-10-03");
    expect(due("2027-10-02T18:29:59Z")).toBe("2027-10-03");
    expect(due("2027-10-02T18:30:00Z")).toBeNull();
  });

  it("is never due for an unusable time zone", () => {
    expect(localClockAt(new Date(), "Not/AZone")).toBeNull();
    expect(morningBriefingDueDate(new Date(), "Not/AZone", 0)).toBeNull();
  });
});

describe("morningBriefingBody", () => {
  it("says You're clear on a quiet day", () => {
    expect(morningBriefingBody(glance())).toBe("You're clear");
  });

  it("gives counts by workspace and never a title or context", () => {
    const body = morningBriefingBody(
      glance({
        needsYou: [item("tasks", "a"), item("tasks", "b"), item("mail", "c")],
        verdict: { kind: "needs_you", count: 3, lastCheckedAt: null, uncheckedWorkspace: null },
        handledCount: 4,
        checklist: [
          { id: "x", recordId, kind: "task", title: "Hidden", done: false, path: "/tasks" },
        ],
      }),
    );
    expect(body).toBe("3 things need you\nTasks 2 · Mail 1 · 1 on today's list");
    expect(body).not.toMatch(/Private|Secret|Hidden/);
  });

  it("skips the workspace split when the list is capped", () => {
    expect(
      morningBriefingBody(
        glance({
          needsYou: [item("tasks", "a")],
          verdict: { kind: "needs_you", count: 7, lastCheckedAt: null, uncheckedWorkspace: null },
          handledCount: 2,
        }),
      ),
    ).toBe("7 things need you\n2 handled for you");
  });

  it("says when it last checked instead of a verdict when stale", () => {
    const body = morningBriefingBody(
      glance({
        handledCount: 3,
        verdict: {
          kind: "stale",
          count: 0,
          lastCheckedAt: "2026-12-07T11:10:00.000Z",
          uncheckedWorkspace: null,
        },
      }),
    );
    expect(body).toBe("Last checked 6:10");
    expect(body).not.toContain("clear");
  });

  it("sends nothing before any workspace is set up", () => {
    expect(
      morningBriefingBody(
        glance({
          verdict: { kind: "not_set_up", count: 0, lastCheckedAt: null, uncheckedWorkspace: null },
        }),
      ),
    ).toBeNull();
  });
});

describe("morning settings", () => {
  it("defaults to 7:30 and formats minutes", () => {
    expect(formatMorningMinute(TODAY_MORNING_DEFAULT_MINUTE)).toBe("7:30 AM");
    expect(formatMorningMinute(0)).toBe("12:00 AM");
    expect(formatMorningMinute(13 * 60 + 5)).toBe("1:05 PM");
  });

  it("requires a change and bounds the minute", () => {
    expect(todayMorningBriefingUpdateSchema.safeParse({}).success).toBe(false);
    expect(todayMorningBriefingUpdateSchema.safeParse({ minute: 1440 }).success).toBe(false);
    expect(todayMorningBriefingUpdateSchema.safeParse({ enabled: false }).success).toBe(true);
  });
});
