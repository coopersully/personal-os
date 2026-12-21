import { describe, expect, it } from "vitest";
import {
  orderTodayGlanceItems,
  TODAY_GLANCE_CHECKLIST_LIMIT,
  TODAY_GLANCE_NEEDS_YOU_LIMIT,
  TODAY_GLANCE_VERSION,
  type TodayGlance,
  type TodayGlanceItem,
  type TodayGlanceSource,
  todayGlanceSchema,
  todayGlanceVerdict,
  todayGlanceVerdictLine,
} from "./today-glance.js";

const recordId = "00000000-0000-4000-8000-000000000001";

function item(
  id: string,
  urgency: TodayGlanceItem["urgency"],
  at: string | null,
  overrides: Partial<TodayGlanceItem> = {},
): TodayGlanceItem {
  return {
    action: "complete",
    at,
    context: null,
    id,
    kind: "task",
    path: `/tasks?task=${recordId}`,
    reason: null,
    recordId,
    title: id,
    urgency,
    workspace: "tasks",
    ...overrides,
  };
}

function source(
  workspace: TodayGlanceSource["workspace"],
  coverage: TodayGlanceSource["coverage"],
  checkedAt: string | null = "2026-12-07T11:10:00.000Z",
): TodayGlanceSource {
  return { checkedAt, coverage, workspace };
}

describe("orderTodayGlanceItems", () => {
  it("puts overdue first, then timed today, then due today, then decisions", () => {
    const ordered = orderTodayGlanceItems([
      item("decision", "decision", "2026-12-07T09:00:00.000Z"),
      item("due", "due_today", "2026-12-07T08:00:00.000Z"),
      item("timed", "timed_today", "2026-12-07T15:00:00.000Z"),
      item("overdue", "overdue", "2026-12-06T15:00:00.000Z"),
    ]);
    expect(ordered.map((entry) => entry.id)).toEqual(["overdue", "timed", "due", "decision"]);
  });

  it("orders by time within a group, oldest first, with untimed rows last", () => {
    const ordered = orderTodayGlanceItems([
      item("untimed", "timed_today", null),
      item("late", "timed_today", "2026-12-07T18:00:00.000Z"),
      item("early", "timed_today", "2026-12-07T13:00:00.000Z"),
    ]);
    expect(ordered.map((entry) => entry.id)).toEqual(["early", "late", "untimed"]);
  });

  it("keeps the source order for ties and does not mutate its input", () => {
    const input = [
      item("first", "due_today", "2026-12-07T10:00:00.000Z"),
      item("second", "due_today", "2026-12-07T10:00:00.000Z"),
      item("third", "due_today", null),
      item("fourth", "due_today", null),
    ];
    const snapshot = input.map((entry) => entry.id);
    expect(orderTodayGlanceItems(input).map((entry) => entry.id)).toEqual([
      "first",
      "second",
      "third",
      "fourth",
    ]);
    expect(input.map((entry) => entry.id)).toEqual(snapshot);
  });
});

describe("todayGlanceVerdict", () => {
  it("is not set up only when every workspace is readable and none is connected", () => {
    expect(
      todayGlanceVerdict(
        [source("mail", "not_connected", null), source("finances", "not_connected", null)],
        0,
      ),
    ).toEqual({ count: 0, kind: "not_set_up", lastCheckedAt: null, uncheckedWorkspace: null });
  });

  it("does not ask a scope-limited caller to set up workspaces it cannot see", () => {
    expect(
      todayGlanceVerdict(
        [source("mail", "not_connected", null), source("finances", "no_access", null)],
        0,
      ),
    ).toEqual({ count: 0, kind: "no_access", lastCheckedAt: null, uncheckedWorkspace: null });
    expect(
      todayGlanceVerdict(
        (["tasks", "calendar", "mail", "finances"] as const).map((workspace) =>
          source(workspace, "no_access", null),
        ),
        0,
      ).kind,
    ).toBe("no_access");
  });

  it("is clear only when every connected source is covered and nothing was found", () => {
    expect(
      todayGlanceVerdict([source("tasks", "covered"), source("mail", "not_connected", null)], 0),
    ).toEqual({
      count: 0,
      kind: "clear",
      lastCheckedAt: "2026-12-07T11:10:00.000Z",
      uncheckedWorkspace: null,
    });
  });

  it("needs you with the full uncapped count", () => {
    expect(todayGlanceVerdict([source("tasks", "covered")], 9)).toMatchObject({
      count: 9,
      kind: "needs_you",
    });
  });

  it("lets a stale or failed connected source beat clear", () => {
    for (const coverage of ["stale", "failed"] as const) {
      expect(
        todayGlanceVerdict(
          [source("tasks", "covered"), source("mail", coverage, "2026-12-07T09:00:00.000Z")],
          0,
        ),
      ).toEqual({
        count: 0,
        kind: "stale",
        lastCheckedAt: "2026-12-07T09:00:00.000Z",
        uncheckedWorkspace: null,
      });
    }
  });

  it("keeps the known count when stale and reports the oldest lagging checked time", () => {
    expect(
      todayGlanceVerdict(
        [
          source("tasks", "covered", "2026-12-07T12:00:00.000Z"),
          source("calendar", "stale", "2026-12-07T05:00:00.000Z"),
          source("mail", "failed", "2026-12-07T08:00:00.000Z"),
        ],
        2,
      ),
    ).toEqual({
      count: 2,
      kind: "stale",
      lastCheckedAt: "2026-12-07T05:00:00.000Z",
      uncheckedWorkspace: null,
    });
  });

  it("names a lagging source with no successful check instead of any time", () => {
    expect(
      todayGlanceVerdict(
        [
          source("tasks", "covered", "2026-12-07T12:00:00.000Z"),
          source("calendar", "stale", "2026-12-07T05:00:00.000Z"),
          source("mail", "failed", null),
        ],
        2,
      ),
    ).toEqual({ count: 2, kind: "stale", lastCheckedAt: null, uncheckedWorkspace: "mail" });
  });

  it("names the lagging source's time when a covered source checked longer ago", () => {
    expect(
      todayGlanceVerdict(
        [
          source("finances", "covered", "2026-12-06T23:00:00.000Z"),
          source("mail", "stale", "2026-12-07T09:00:00.000Z"),
        ],
        0,
      ),
    ).toEqual({
      count: 0,
      kind: "stale",
      lastCheckedAt: "2026-12-07T09:00:00.000Z",
      uncheckedWorkspace: null,
    });
    // A covered source's time never stands in for a failed source that has no check.
    expect(
      todayGlanceVerdict(
        [source("finances", "covered", "2026-12-06T23:00:00.000Z"), source("mail", "failed", null)],
        0,
      ),
    ).toEqual({ count: 0, kind: "stale", lastCheckedAt: null, uncheckedWorkspace: "mail" });
  });

  it("leaves unconnected and inaccessible sources out of the claim and the checked time", () => {
    expect(
      todayGlanceVerdict(
        [
          source("tasks", "covered", "2026-12-07T12:00:00.000Z"),
          source("mail", "not_connected", "2026-12-01T00:00:00.000Z"),
          source("finances", "no_access", "2026-12-01T00:00:00.000Z"),
        ],
        0,
      ),
    ).toEqual({
      count: 0,
      kind: "clear",
      lastCheckedAt: "2026-12-07T12:00:00.000Z",
      uncheckedWorkspace: null,
    });
  });
});

describe("todayGlanceVerdictLine", () => {
  it("pluralizes the needs-you count", () => {
    expect(
      todayGlanceVerdictLine(
        { count: 1, kind: "needs_you", lastCheckedAt: null, uncheckedWorkspace: null },
        "UTC",
      ),
    ).toBe("1 thing needs you");
    expect(
      todayGlanceVerdictLine(
        { count: 3, kind: "needs_you", lastCheckedAt: null, uncheckedWorkspace: null },
        "UTC",
      ),
    ).toBe("3 things need you");
  });

  it("says clear and not set up plainly", () => {
    expect(
      todayGlanceVerdictLine(
        { count: 0, kind: "clear", lastCheckedAt: null, uncheckedWorkspace: null },
        "UTC",
      ),
    ).toBe("You're clear");
    expect(
      todayGlanceVerdictLine(
        { count: 0, kind: "not_set_up", lastCheckedAt: null, uncheckedWorkspace: null },
        "UTC",
      ),
    ).toBe("Set up a workspace to start your briefing");
  });

  it("shows the stale time in the person's time zone without AM or PM", () => {
    const now = new Date("2026-12-07T22:00:00.000Z");
    const verdict = {
      count: 0,
      kind: "stale",
      lastCheckedAt: "2026-12-07T11:10:00.000Z",
      uncheckedWorkspace: null,
    } as const;
    expect(todayGlanceVerdictLine(verdict, "America/New_York", now)).toBe("Last checked 6:10");
    expect(todayGlanceVerdictLine(verdict, "UTC", now)).toBe("Last checked 11:10");
    expect(
      todayGlanceVerdictLine({ ...verdict, lastCheckedAt: "2026-12-07T21:05:00.000Z" }, "UTC", now),
    ).toBe("Last checked 9:05");
  });

  it("names the day when the last check was before today in the person's zone", () => {
    const verdict = {
      count: 0,
      kind: "stale",
      lastCheckedAt: "2026-12-07T11:10:00.000Z",
      uncheckedWorkspace: null,
    } as const;
    // 6:10 Dec 7 in New York; at 00:30 Dec 8 local it was yesterday.
    expect(
      todayGlanceVerdictLine(verdict, "America/New_York", new Date("2026-12-08T05:30:00.000Z")),
    ).toBe("Last checked yesterday 6:10");
    // At 23:00 Dec 7 local (04:00Z Dec 8) it is still today there, though not in UTC.
    expect(
      todayGlanceVerdictLine(verdict, "America/New_York", new Date("2026-12-08T04:00:00.000Z")),
    ).toBe("Last checked 6:10");
    expect(
      todayGlanceVerdictLine(verdict, "America/New_York", new Date("2026-12-10T15:00:00.000Z")),
    ).toBe("Last checked Dec 7 6:10");
  });

  it("says which source it couldn't check instead of borrowing another source's time", () => {
    expect(
      todayGlanceVerdictLine(
        { count: 0, kind: "stale", lastCheckedAt: null, uncheckedWorkspace: "mail" },
        "UTC",
      ),
    ).toBe("Couldn't check Mail");
    expect(
      todayGlanceVerdictLine(
        { count: 0, kind: "stale", lastCheckedAt: null, uncheckedWorkspace: "finances" },
        "UTC",
      ),
    ).toBe("Couldn't check Finances");
  });

  it("tells a scope-limited caller it can't see the workspaces", () => {
    expect(
      todayGlanceVerdictLine(
        { count: 0, kind: "no_access", lastCheckedAt: null, uncheckedWorkspace: null },
        "UTC",
      ),
    ).toBe("nohmi can't see your workspaces from here");
  });

  it("admits when nothing has been checked yet", () => {
    expect(
      todayGlanceVerdictLine(
        { count: 0, kind: "stale", lastCheckedAt: null, uncheckedWorkspace: null },
        "UTC",
      ),
    ).toBe("Not checked yet");
  });
});

describe("todayGlanceSchema", () => {
  const glance: TodayGlance = {
    agentConnected: false,
    checklist: [],
    generatedAt: "2026-12-07T12:00:00.000Z",
    handledCount: 0,
    money: null,
    needsYou: [],
    nextEvent: null,
    sources: [source("tasks", "covered")],
    timeZone: "America/New_York",
    verdict: {
      count: 0,
      kind: "clear",
      lastCheckedAt: "2026-12-07T11:10:00.000Z",
      uncheckedWorkspace: null,
    },
    version: TODAY_GLANCE_VERSION,
  };
  const checklistItem = {
    done: false,
    id: "task:1",
    kind: "task" as const,
    path: "/tasks?task=1",
    recordId,
    title: "Water plants",
  };

  it("preserves the supplied decision revision without defaulting legacy rows", () => {
    const legacy = item("schedule", "decision", null, { kind: "decision", action: "yes_no" });
    for (const row of [legacy, { ...legacy, decisionRevision: "3" }]) {
      const payload = { ...glance, agentConnected: true, needsYou: [row], decisions: [row] };
      expect(todayGlanceSchema.parse(payload)).toStrictEqual(payload);
    }
    expect(
      todayGlanceSchema.safeParse({ ...glance, needsYou: [{ ...legacy, decisionRevision: "0" }] })
        .success,
    ).toBe(false);
  });

  it("accepts a full payload at the caps", () => {
    const payload = {
      ...glance,
      checklist: Array.from({ length: TODAY_GLANCE_CHECKLIST_LIMIT }, () => checklistItem),
      needsYou: Array.from({ length: TODAY_GLANCE_NEEDS_YOU_LIMIT }, (_, index) =>
        item(`row-${index}`, "timed_today", null),
      ),
    };
    expect(todayGlanceSchema.parse(payload)).toEqual(payload);
  });

  it("caps needs-you at five rows and the checklist at three items", () => {
    expect(TODAY_GLANCE_NEEDS_YOU_LIMIT).toBe(5);
    expect(TODAY_GLANCE_CHECKLIST_LIMIT).toBe(3);
    expect(() =>
      todayGlanceSchema.parse({
        ...glance,
        needsYou: Array.from({ length: 6 }, (_, index) => item(`row-${index}`, "overdue", null)),
      }),
    ).toThrow();
    expect(() =>
      todayGlanceSchema.parse({
        ...glance,
        checklist: Array.from({ length: 4 }, () => checklistItem),
      }),
    ).toThrow();
  });

  it("rejects an unknown version and relative paths", () => {
    expect(() => todayGlanceSchema.parse({ ...glance, version: 2 })).toThrow();
    expect(() =>
      todayGlanceSchema.parse({
        ...glance,
        needsYou: [item("row", "overdue", null, { path: "tasks" })],
      }),
    ).toThrow();
  });
});
