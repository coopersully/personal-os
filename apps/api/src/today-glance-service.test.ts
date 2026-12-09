import type {
  AccessScope,
  Calendar,
  CalendarEvent,
  ConnectionHealthState,
  FinanceAccount,
  FinanceBudgetStatus,
  ScheduleProposal,
} from "@personal-os/domain";
import { accessScopeSchema } from "@personal-os/domain";
import { describe, expect, it, vi } from "vitest";
import {
  collectPages,
  createTodayGlanceService,
  providerCoverage,
  TODAY_GLANCE_STALE_AFTER_MS,
  type TodayGlanceCommitment,
  type TodayGlanceMailThread,
  type TodayGlanceServiceOptions,
  todayChecklistSeam,
} from "./today-glance-service.js";
import type { Principal } from "./types.js";

const zone = "America/New_York";
// 10:00 in New York; the local day runs 05:00Z December 7 to 05:00Z December 8.
const current = new Date("2026-12-07T15:00:00.000Z");
const today = { from: "2026-12-07T05:00:00.000Z", to: "2026-12-08T05:00:00.000Z" };
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const allScopes = new Set(accessScopeSchema.options);

function principal(
  scopes: Iterable<AccessScope> = allScopes,
  actorType: Principal["actorType"] = "user",
): Principal {
  return { actorId: uuid(900), actorType, scopes: new Set(scopes), userId: uuid(901) };
}

function task(n: number, dueAt: string | null, scheduledAt: string | null = null) {
  return {
    dueAt,
    id: uuid(n),
    kind: "task",
    scheduledAt,
    title: `Task ${n}`,
  } satisfies TodayGlanceCommitment;
}

function reminder(n: number, dueAt: string | null) {
  return {
    dueAt,
    id: uuid(n),
    kind: "reminder",
    scheduledAt: null,
    title: `Reminder ${n}`,
  } satisfies TodayGlanceCommitment;
}

function calendarRecord(overrides: Partial<Calendar> = {}): Calendar {
  return {
    accountId: uuid(500),
    color: null,
    id: uuid(501),
    isPrimary: true,
    isSelected: true,
    isWritable: true,
    lastSyncedAt: null,
    name: "Personal",
    provider: "local",
    timezone: zone,
    ...overrides,
  };
}

function providerCalendar(
  lastSyncedAt: string | null,
  state: ConnectionHealthState = "ready",
): Calendar {
  return calendarRecord({
    id: uuid(502),
    lastSyncedAt,
    provider: "google",
    source: {
      accountLabel: "Work",
      health: { message: null, nextSyncAt: null, recovery: null, state },
      remoteCalendarId: "primary",
      syncError: null,
      syncStatus: "idle",
    },
  });
}

function event(n: number, startsAt: string, overrides: Partial<CalendarEvent> = {}) {
  return {
    allDay: false,
    calendarId: uuid(501),
    endsAt: new Date(Date.parse(startsAt) + 30 * 60_000).toISOString(),
    id: uuid(n),
    location: null,
    startsAt,
    status: "confirmed",
    title: `Event ${n}`,
    ...overrides,
  } as CalendarEvent;
}

function mailThread(n: number, receivedAt: string, title: string | null = null) {
  return {
    from: { address: `person${n}@example.com`, name: n % 2 ? `Person ${n}` : null },
    id: uuid(n),
    openDecisionTitle: title,
    receivedAt,
    subject: `Subject ${n}`,
  } satisfies TodayGlanceMailThread;
}

function financeAccount(
  status: FinanceAccount["status"],
  lastSuccessAt: string | null,
  state: FinanceAccount["synchronization"]["state"] = "current",
) {
  return {
    lastSyncedAt: lastSuccessAt,
    status,
    synchronization: {
      failureCode: null,
      failureCount: 0,
      lastAttemptAt: lastSuccessAt,
      lastSuccessAt,
      message: null,
      nextRetryAt: null,
      recovery: null,
      state,
    },
  } as FinanceAccount;
}

function budget(limit: number, spent: number) {
  return { budget: { limit }, remaining: limit - spent, spent } as FinanceBudgetStatus;
}

function proposal(n: number, workspace: "tasks" | "calendar"): ScheduleProposal {
  return {
    endsAt: null,
    expectedSourceRevision: "1",
    id: uuid(n),
    previousAt: null,
    reason: "  Your afternoon is open\nand this is due Friday.  ",
    scheduledAt: "2026-12-07T19:00:00.000Z",
    sourceId: uuid(n + 1),
    status: "pending",
    timezone: zone,
    title: `Proposal ${n}`,
    workspace,
  };
}

function options(overrides: Partial<TodayGlanceServiceOptions> = {}): TodayGlanceServiceOptions {
  return {
    agentConnected: vi.fn(async () => false),
    hasCommitmentRecords: vi.fn(async () => false),
    listBudgetStatus: vi.fn(async () => []),
    listCalendars: vi.fn(async () => [calendarRecord()]),
    listEvents: vi.fn(async () => []),
    listFinanceAccounts: vi.fn(async () => []),
    listMailAccounts: vi.fn(async () => []),
    listMailNeedingReply: vi.fn(async () => []),
    listReminders: vi.fn(async () => []),
    listScheduleDecisions: vi.fn(async () => []),
    listTasks: vi.fn(async () => []),
    mailSummary: vi.fn(async () => ({ handledToday: 0, needReply: 0 })),
    now: () => current,
    ...overrides,
  };
}

async function glance(overrides: Partial<TodayGlanceServiceOptions> = {}, caller = principal()) {
  return createTodayGlanceService(options(overrides)).glance(caller, zone, "request-1");
}

const coverage = (result: Awaited<ReturnType<typeof glance>>) =>
  Object.fromEntries(result.sources.map((source) => [source.workspace, source.coverage]));

describe("createTodayGlanceService", () => {
  it("is clear on local data alone and lists unconnected workspaces outside the claim", async () => {
    const result = await glance();
    expect(result).toMatchObject({
      agentConnected: false,
      checklist: [],
      generatedAt: current.toISOString(),
      handledCount: 0,
      money: null,
      needsYou: [],
      nextEvent: null,
      timeZone: zone,
      verdict: { count: 0, kind: "clear" },
      version: 1,
    });
    expect(coverage(result)).toEqual({
      calendar: "covered",
      finances: "not_connected",
      mail: "not_connected",
      tasks: "covered",
    });
    expect(result.sources.find((source) => source.workspace === "tasks")?.checkedAt).toBe(
      current.toISOString(),
    );
  });

  it("orders overdue, timed today and mail rows, and caps needs-you at five with the full count", async () => {
    const result = await glance({
      listMailAccounts: async () => [{ health: "ready", lastSyncedAt: "2026-12-07T14:30:00.000Z" }],
      listMailNeedingReply: async () => [
        mailThread(20, "2026-12-05T12:00:00.000Z"),
        mailThread(21, "2026-12-06T12:00:00.000Z"),
      ],
      listReminders: async () => [reminder(10, "2026-12-07T14:00:00.000Z")],
      listTasks: async () => [
        task(1, "2026-12-07T20:00:00.000Z"),
        task(2, "2026-12-06T13:00:00.000Z"),
        task(3, "2026-12-07T17:00:00.000Z"),
        task(4, "2026-12-09T17:00:00.000Z"),
        task(5, null, "2026-12-07T18:00:00.000Z"),
      ],
      mailSummary: async () => ({ handledToday: 12, needReply: 4 }),
    });
    expect(result.needsYou.map((row) => [row.id, row.urgency])).toEqual([
      [`task:${uuid(2)}`, "overdue"],
      [`reminder:${uuid(10)}`, "overdue"],
      [`task:${uuid(3)}`, "timed_today"],
      [`task:${uuid(1)}`, "timed_today"],
      [`mail_thread:${uuid(20)}`, "due_today"],
    ]);
    // Four task rows plus Mail's full total of four, not only the two rows returned.
    expect(result.verdict).toMatchObject({ count: 8, kind: "needs_you" });
    expect(result.handledCount).toBe(12);
    expect(result.needsYou[0]).toMatchObject({
      action: "complete",
      context: "Was due Dec 6",
      path: `/tasks?task=${uuid(2)}`,
      reason: null,
      workspace: "tasks",
    });
    expect(result.needsYou[1]).toMatchObject({
      context: "Was due 9:00 AM",
      kind: "reminder",
      path: `/tasks?reminder=${uuid(10)}`,
    });
    expect(result.needsYou[2]?.context).toBe("Due 12:00 PM");
    expect(result.needsYou[4]).toMatchObject({
      action: "open",
      at: "2026-12-05T12:00:00.000Z",
      context: "From person20@example.com",
      kind: "mail_thread",
      path: `/mail?thread=${uuid(20)}`,
      title: "Subject 20",
    });
  });

  it("derives up to three checklist items due or reserved today, in time order", async () => {
    const commitments = [
      task(1, "2026-12-07T22:00:00.000Z"),
      task(2, null, "2026-12-07T16:00:00.000Z"),
      task(3, "2026-12-06T13:00:00.000Z"),
      reminder(4, "2026-12-07T18:00:00.000Z"),
      task(5, "2026-12-07T23:00:00.000Z"),
      task(6, "2026-12-08T13:00:00.000Z"),
    ];
    expect(todayChecklistSeam(commitments, today).map((item) => item.id)).toEqual([
      `task:${uuid(2)}`,
      `reminder:${uuid(4)}`,
      `task:${uuid(1)}`,
    ]);
    const result = await glance({ listTasks: async () => commitments.slice(0, 3) });
    expect(result.checklist).toEqual([
      {
        done: false,
        id: `task:${uuid(2)}`,
        kind: "task",
        path: `/tasks?task=${uuid(2)}`,
        recordId: uuid(2),
        title: "Task 2",
      },
      expect.objectContaining({ id: `task:${uuid(1)}` }),
    ]);
  });

  it("shows the next timed event later today without inventing a leave-by time", async () => {
    const result = await glance({
      listEvents: async () => [
        event(30, "2026-12-07T05:00:00.000Z", { allDay: true }),
        event(31, "2026-12-07T14:00:00.000Z"),
        event(32, "2026-12-07T18:00:00.000Z", { location: "Studio" }),
        event(33, "2026-12-07T16:00:00.000Z", { status: "cancelled" }),
        event(34, "2026-12-07T17:00:00.000Z"),
      ],
    });
    expect(result.nextEvent).toEqual({
      endsAt: "2026-12-07T17:30:00.000Z",
      leaveBy: null,
      location: null,
      path: `/calendar?event=${uuid(34)}`,
      recordId: uuid(34),
      startsAt: "2026-12-07T17:00:00.000Z",
      title: "Event 34",
    });
  });

  it("calls stale provider data stale, failed connectors failed, and never clear", async () => {
    const old = new Date(current.getTime() - TODAY_GLANCE_STALE_AFTER_MS.mail - 1).toISOString();
    const result = await glance({
      listCalendars: async () => [calendarRecord(), providerCalendar(null, "reconnect")],
      listFinanceAccounts: async () => [
        financeAccount("connected", "2026-12-07T06:00:00.000Z"),
        financeAccount("manual", null),
      ],
      listMailAccounts: async () => [
        { health: "ready", lastSyncedAt: "2026-12-07T14:59:00.000Z" },
        { health: "ready", lastSyncedAt: old },
      ],
    });
    expect(coverage(result)).toEqual({
      calendar: "failed",
      finances: "covered",
      mail: "stale",
      tasks: "covered",
    });
    expect(result.sources.find((source) => source.workspace === "mail")?.checkedAt).toBe(old);
    expect(result.verdict).toEqual({ count: 0, kind: "stale", lastCheckedAt: old });
  });

  it("maps finance reconnection, blocked sync, retries and old bank data to honest coverage", async () => {
    const recent = "2026-12-07T06:00:00.000Z";
    const cases = [
      [[financeAccount("needs_reauth", recent)], "failed"],
      [[financeAccount("connected", recent, "blocked")], "failed"],
      // A brief retry keeps a fresh last result; only an old one stops the verdict.
      [[financeAccount("connected", recent, "retrying")], "covered"],
      [[financeAccount("connected", "2026-12-05T00:00:00.000Z", "retrying")], "stale"],
      [[financeAccount("connected", "2026-12-05T00:00:00.000Z")], "stale"],
      [[financeAccount("connected", null)], "stale"],
      [[financeAccount("manual", null)], "covered"],
    ] as const;
    for (const [accounts, expected] of cases) {
      const result = await glance({ listFinanceAccounts: async () => [...accounts] });
      expect(coverage(result).finances).toBe(expected);
    }
  });

  it("uses fresh provider calendars and the oldest sync among them", async () => {
    const result = await glance({
      listCalendars: async () => [
        providerCalendar("2026-12-07T12:00:00.000Z"),
        { ...providerCalendar("2026-12-07T14:00:00.000Z"), id: uuid(503) },
        { ...providerCalendar(null), id: uuid(504), isSelected: false },
      ],
    });
    expect(result.sources.find((source) => source.workspace === "calendar")).toEqual({
      checkedAt: "2026-12-07T12:00:00.000Z",
      coverage: "covered",
      workspace: "calendar",
    });
    expect(coverage(await glance({ listCalendars: async () => [] })).calendar).toBe(
      "not_connected",
    );
  });

  it("writes the money line from the month's budgets in the person's month", async () => {
    const listBudgetStatus = vi.fn(async () => [budget(500, 80.4), budget(300, 300)]);
    const result = await glance({
      listBudgetStatus,
      listFinanceAccounts: async () => [financeAccount("manual", null)],
    });
    expect(listBudgetStatus).toHaveBeenCalledWith(uuid(901), "2026-12");
    expect(result.money).toEqual({ path: "/finances", text: "$420 left to spend this month" });
    const over = await glance({
      listBudgetStatus: async () => [budget(100, 160)],
      listFinanceAccounts: async () => [financeAccount("manual", null)],
    });
    expect(over.money?.text).toBe("$60 over plan this month");
  });

  it("hides reasons and decisions until an agent is connected", async () => {
    const shared = {
      listMailAccounts: async () => [
        { health: "ready" as const, lastSyncedAt: "2026-12-07T14:30:00.000Z" },
      ],
      listMailNeedingReply: async () => [
        mailThread(21, "2026-12-06T12:00:00.000Z", "Dana is waiting on the contract"),
      ],
      listScheduleDecisions: vi.fn(async (_userId: string, workspace: "tasks" | "calendar") =>
        workspace === "tasks" ? [proposal(40, "tasks")] : [proposal(42, "calendar")],
      ),
      mailSummary: async () => ({ handledToday: 0, needReply: 1 }),
    };
    const without = await glance(shared);
    expect(without.agentConnected).toBe(false);
    expect(without.needsYou.map((row) => row.reason)).toEqual([null]);
    expect(without.needsYou.some((row) => row.urgency === "decision")).toBe(false);
    expect(shared.listScheduleDecisions).not.toHaveBeenCalled();

    const withAgent = await glance({ ...shared, agentConnected: async () => true });
    expect(withAgent.agentConnected).toBe(true);
    expect(withAgent.verdict.count).toBe(3);
    expect(withAgent.needsYou.map((row) => [row.kind, row.reason])).toEqual([
      ["mail_thread", "Dana is waiting on the contract"],
      ["decision", "Your afternoon is open and this is due Friday."],
      ["decision", "Your afternoon is open and this is due Friday."],
    ]);
    expect(withAgent.needsYou[1]).toMatchObject({
      action: "yes_no",
      context: "Schedule to Dec 7, 2:00 PM?",
      id: `decision:tasks:${uuid(40)}`,
      path: "/reviews",
      recordId: uuid(40),
      urgency: "decision",
      workspace: "tasks",
    });
    expect(withAgent.needsYou[2]?.context).toBe("Move to Dec 7, 2:00 PM?");
  });

  it("reports no_access for unreadable workspaces and reads nothing from them", async () => {
    const fakes = options({ agentConnected: async () => true });
    const result = await createTodayGlanceService(fakes).glance(
      principal(["today:read", "reminders:read", "finances:read"]),
      zone,
      "request-1",
    );
    expect(coverage(result)).toEqual({
      calendar: "no_access",
      finances: "not_connected",
      mail: "no_access",
      tasks: "covered",
    });
    expect(fakes.listTasks).not.toHaveBeenCalled();
    expect(fakes.listReminders).toHaveBeenCalledWith(uuid(901), today.to);
    expect(fakes.listCalendars).not.toHaveBeenCalled();
    expect(fakes.listEvents).not.toHaveBeenCalled();
    expect(fakes.listMailAccounts).not.toHaveBeenCalled();
    expect(fakes.mailSummary).not.toHaveBeenCalled();
    expect(fakes.listScheduleDecisions).not.toHaveBeenCalled();

    const none = await createTodayGlanceService(options()).glance(
      principal(["today:read"]),
      zone,
      "request-1",
    );
    expect(none.sources.every((source) => source.coverage === "no_access")).toBe(true);
    expect(none.verdict.kind).toBe("not_set_up");
  });

  it("treats an agent caller as a connected agent without reading the agent directory", async () => {
    const agentConnected = vi.fn(async (caller: Principal) => caller.actorType === "agent");
    const result = await glance({ agentConnected }, principal(allScopes, "agent"));
    expect(result.agentConnected).toBe(true);
  });

  it("marks one failing source failed, logs it, and still answers for the rest", async () => {
    const observeSourceFailure = vi.fn();
    const result = await glance({
      listMailAccounts: async () => {
        throw new Error("database timeout");
      },
      listTasks: async () => [task(1, "2026-12-07T20:00:00.000Z")],
      observeSourceFailure,
    });
    expect(coverage(result)).toMatchObject({ mail: "failed", tasks: "covered" });
    expect(result.needsYou).toHaveLength(1);
    expect(result.verdict).toMatchObject({ count: 1, kind: "stale" });
    expect(observeSourceFailure).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: "request-1", source: "mail" }),
    );
  });

  it("reports a background briefing read under its own origin", async () => {
    const observeSourceFailure = vi.fn();
    await createTodayGlanceService(
      options({
        listMailAccounts: async () => {
          throw new Error("database timeout");
        },
        observeSourceFailure,
      }),
    ).glance(principal(), zone, "briefing-1", "morning_briefing");
    expect(observeSourceFailure).toHaveBeenCalledWith(
      expect.objectContaining({ origin: "morning_briefing", requestId: "briefing-1" }),
    );
  });

  it("hides agent features when the agent directory cannot be read", async () => {
    const observeSourceFailure = vi.fn();
    const result = await glance({
      agentConnected: async () => {
        throw new Error("unavailable");
      },
      observeSourceFailure,
    });
    expect(result.agentConnected).toBe(false);
    expect(result.verdict.kind).toBe("clear");
    expect(observeSourceFailure).toHaveBeenCalledWith(expect.objectContaining({ source: "agent" }));
  });

  it("skips a failed decision read without failing its workspace", async () => {
    const result = await glance({
      agentConnected: async () => true,
      listScheduleDecisions: async () => {
        throw new Error("unavailable");
      },
    });
    expect(coverage(result)).toMatchObject({ calendar: "covered", tasks: "covered" });
    expect(result.needsYou).toEqual([]);
  });
});

describe("workspaceSetUp", () => {
  const setUp = (overrides: Partial<TodayGlanceServiceOptions> = {}) =>
    createTodayGlanceService(options(overrides)).workspaceSetUp(uuid(901));

  it("is false for a new account with only the nohmi calendar, even though Tasks is covered", async () => {
    expect(await setUp()).toBe(false);
    // The glance itself still covers Tasks, which is why the verdict cannot be the signal.
    expect((await glance()).verdict.kind).not.toBe("not_set_up");
  });

  it("is true once any one workspace is set up", async () => {
    expect(await setUp({ hasCommitmentRecords: async () => true })).toBe(true);
    expect(
      await setUp({
        listMailAccounts: async () => [{ health: "ready", lastSyncedAt: null }],
      }),
    ).toBe(true);
    expect(
      await setUp({ listCalendars: async () => [calendarRecord(), providerCalendar(null)] }),
    ).toBe(true);
    expect(await setUp({ listFinanceAccounts: async () => [financeAccount("manual", null)] })).toBe(
      true,
    );
  });

  it("answers from a working source and fails only when nothing was found set up", async () => {
    const failing = async () => {
      throw new Error("unavailable");
    };
    expect(await setUp({ listMailAccounts: failing, hasCommitmentRecords: async () => true })).toBe(
      true,
    );
    await expect(setUp({ listMailAccounts: failing })).rejects.toThrow("unavailable");
  });
});

describe("providerCoverage", () => {
  it("is unconnected with no accounts and stale until every account has synced", () => {
    const stale = TODAY_GLANCE_STALE_AFTER_MS.calendar;
    expect(providerCoverage("calendar", [], current, stale)).toEqual({
      checkedAt: null,
      coverage: "not_connected",
      workspace: "calendar",
    });
    expect(
      providerCoverage(
        "calendar",
        [
          { health: "ready", lastSyncedAt: "2026-12-07T14:00:00.000Z" },
          { health: "syncing", lastSyncedAt: null },
        ],
        current,
        stale,
      ),
    ).toEqual({ checkedAt: null, coverage: "stale", workspace: "calendar" });
  });
});

describe("collectPages", () => {
  it("follows cursors and rejects a repeated cursor or a runaway list", async () => {
    const pages = [
      { items: [1, 2], nextCursor: "a" },
      { items: [3], nextCursor: null },
    ];
    expect(
      await collectPages(async (cursor) => pages[cursor ? 1 : 0] as (typeof pages)[0]),
    ).toEqual([1, 2, 3]);
    await expect(collectPages(async () => ({ items: [1], nextCursor: "same" }))).rejects.toThrow(
      "repeated cursor",
    );
    let page = 0;
    await expect(
      collectPages(async () => {
        page += 1;
        return { items: [], nextCursor: `page-${page}` };
      }),
    ).rejects.toThrow("exceeded 20 pages");
  });
});
