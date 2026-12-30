import type {
  AccessScope,
  Calendar,
  CalendarEvent,
  ConnectionHealthState,
  FinanceAccount,
  FinanceGlance,
  MailGlanceNeedsReply,
  ScheduleProposal,
} from "@personal-os/domain";
import { accessScopeSchema, morningBriefingBody } from "@personal-os/domain";
import { describe, expect, it, vi } from "vitest";
import type { Principal } from "../types.js";
import {
  collectPages,
  createTodayGlanceService,
  providerCoverage,
  TODAY_GLANCE_STALE_AFTER_MS,
  type TodayGlanceCommitment,
  type TodayGlanceServiceOptions,
  todayChecklistSeam,
} from "./glance-service.js";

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

function mailThread(n: number, waitingSince: string, reason: string | null = null) {
  return {
    accountId: uuid(900),
    draftReady: false,
    from: { address: `person${n}@example.com`, name: n % 2 ? `Person ${n}` : null },
    reason,
    replyTo: null,
    subject: `Subject ${n}`,
    threadId: uuid(n),
    waitingSince,
  } satisfies MailGlanceNeedsReply;
}

/** Mail's own glance, as Today reads it: rows plus the plain-rule counts. */
function mailGlance(
  needsReply: MailGlanceNeedsReply[],
  counts: { handledToday: number; needReply: number },
) {
  return async () => ({ counts: { ...counts, newSenders: 0, waiting: 0 }, needsReply });
}

function financeAccount(
  status: FinanceAccount["status"],
  lastSuccessAt: string | null,
  state: FinanceAccount["synchronization"]["state"] = "current",
  failureCode: string | null = null,
) {
  return {
    lastSyncedAt: lastSuccessAt,
    status,
    synchronization: {
      failureCode,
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

function financeGlance(overrides: Partial<FinanceGlance> = {}): FinanceGlance {
  return {
    categories: [],
    computedAt: current.toISOString(),
    currencyCode: "USD",
    goal: null,
    headline: "You’re okay",
    lastVerdictChange: null,
    leftToSpend: { amountCents: 42_000, untilDate: "2026-12-11" },
    nextBill: null,
    openQuestions: 0,
    reason: "$420 left until Friday",
    reasonCode: "okay",
    state: "okay",
    ...overrides,
  };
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
    financeGlance: vi.fn(async () => financeGlance()),
    hasCommitmentRecords: vi.fn(async () => false),
    listCalendars: vi.fn(async () => [calendarRecord()]),
    listEvents: vi.fn(async () => []),
    listFinanceAccounts: vi.fn(async () => []),
    listMailAccounts: vi.fn(async () => []),
    listReminders: vi.fn(async () => []),
    listScheduleDecisions: vi.fn(async () => []),
    listTasks: vi.fn(async () => []),
    mailGlance: vi.fn(mailGlance([], { handledToday: 0, needReply: 0 })),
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
      mailGlance: mailGlance(
        [mailThread(20, "2026-12-05T12:00:00.000Z"), mailThread(21, "2026-12-06T12:00:00.000Z")],
        { handledToday: 12, needReply: 4 },
      ),
      listReminders: async () => [reminder(10, "2026-12-07T14:00:00.000Z")],
      listTasks: async () => [
        task(1, "2026-12-07T20:00:00.000Z"),
        task(2, "2026-12-06T13:00:00.000Z"),
        task(3, "2026-12-07T17:00:00.000Z"),
        task(4, "2026-12-09T17:00:00.000Z"),
        task(5, null, "2026-12-07T18:00:00.000Z"),
      ],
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
    // The three rows past the cap are all Mail: one returned and two only counted.
    expect(result.more).toEqual([{ workspace: "mail", count: 3 }]);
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
    expect(todayChecklistSeam(commitments, today, "2026-12-07").map((item) => item.id)).toEqual([
      `task:${uuid(2)}`,
      `reminder:${uuid(4)}`,
      `task:${uuid(1)}`,
    ]);
    const result = await glance({ listTasks: async () => commitments.slice(0, 3) });
    // Task 1 is due later today and Task 3 is overdue, so both are already in "needs you".
    expect(result.checklist).toEqual([
      {
        done: false,
        id: `task:${uuid(2)}`,
        kind: "task",
        path: `/tasks?task=${uuid(2)}`,
        recordId: uuid(2),
        title: "Task 2",
      },
    ]);
  });

  it("keeps tasks planned for today without a time or deadline, after the timed ones", async () => {
    const planned = (n: number, workDay: string, dueAt: string | null = null) => ({
      ...task(n, dueAt),
      workDay,
    });
    const result = await glance({
      listTasks: async () => [
        planned(1, "2026-12-05"),
        planned(2, "2026-12-07", "2026-12-20T13:00:00.000Z"),
        planned(3, "2026-12-08"),
        task(4, null, "2026-12-07T17:00:00.000Z"),
      ],
    });
    expect(result.needsYou).toEqual([]);
    expect(result.checklist.map((item) => item.id)).toEqual([
      `task:${uuid(4)}`,
      `task:${uuid(2)}`,
      `task:${uuid(1)}`,
    ]);
  });

  it("never repeats a needs-you record in the checklist", async () => {
    const result = await glance({
      listReminders: async () => [reminder(10, "2026-12-07T20:00:00.000Z")],
      listTasks: async () => [
        task(1, "2026-12-07T18:00:00.000Z", "2026-12-07T16:00:00.000Z"),
        task(2, null, "2026-12-07T17:00:00.000Z"),
      ],
    });
    expect(result.needsYou.map((row) => row.id)).toEqual([
      `task:${uuid(1)}`,
      `reminder:${uuid(10)}`,
    ]);
    expect(result.checklist.map((item) => item.id)).toEqual([`task:${uuid(2)}`]);
  });

  it("excludes the entire needs set from the checklist before clipping either list", async () => {
    const overdue = [1, 2, 3, 4, 5].map((n) => task(n, `2026-12-06T1${n}:00:00.000Z`));
    const result = await glance({
      listTasks: async () => [...overdue, task(6, "2026-12-07T20:00:00.000Z")],
    });
    expect(result.needsYou).toHaveLength(5);
    expect(result.checklist).toEqual([]);
  });

  it("includes the first shared commitment on Today, skipping transparent events", async () => {
    const result = await glance({
      listEvents: async () => [
        event(44, "2026-12-07T16:00:00.000Z", { transparency: "free" }),
        event(45, "2026-12-07T16:30:00.000Z", { calendarId: uuid(98) }),
        event(46, "2026-12-07T17:00:00.000Z"),
      ],
    });
    expect(result.nextEvent?.recordId).toBe(uuid(45));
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

  it("adds how tomorrow starts once the day winds down, and only then", async () => {
    const listEvents = vi.fn(async (_user: string, range: { from: string; to: string }) =>
      range.from === today.from
        ? [event(40, "2026-12-07T18:00:00.000Z")]
        : [
            event(41, "2026-12-08T16:00:00.000Z"),
            event(42, "2026-12-08T14:00:00.000Z"),
            // Already running at midnight: it belongs to today.
            event(43, "2026-12-08T04:30:00.000Z"),
          ],
    );
    const daytime = await glance({ listEvents });
    expect(daytime).not.toHaveProperty("tomorrowEvent");
    expect(listEvents).toHaveBeenCalledOnce();
    const evening = await glance({ listEvents, now: () => new Date("2026-12-07T23:30:00.000Z") });
    expect(evening.nextEvent).toBeNull();
    expect(evening.tomorrowEvent?.recordId).toBe(uuid(42));
    expect(listEvents).toHaveBeenLastCalledWith(expect.any(String), {
      from: "2026-12-08T05:00:00.000Z",
      to: "2026-12-09T05:00:00.000Z",
    });
    const free = await glance({ now: () => new Date("2026-12-07T23:30:00.000Z") });
    expect(free).not.toHaveProperty("tomorrowEvent");
  });

  it("lists tomorrow's first events and tasks in time order, in the evening only", async () => {
    const listUpcomingTasks = vi.fn(async () => [
      task(1, "2026-12-08T22:00:00.000Z"),
      task(2, "2026-12-20T17:00:00.000Z", "2026-12-08T16:00:00.000Z"),
      task(3, "2026-12-09T17:00:00.000Z"),
      task(4, "2026-12-08T23:00:00.000Z"),
    ]);
    const listEvents = async (_user: string, range: { from: string }) =>
      range.from === today.from
        ? []
        : [
            event(41, "2026-12-08T19:40:00.000Z", { location: "Airport" }),
            event(42, "2026-12-08T14:30:00.000Z"),
            event(43, "2026-12-08T05:00:00.000Z", { allDay: true }),
          ];
    expect(await glance({ listEvents, listUpcomingTasks })).not.toHaveProperty("tomorrow");
    expect(listUpcomingTasks).not.toHaveBeenCalled();
    const evening = { listEvents, listUpcomingTasks, now: () => new Date("2026-12-07T23:30:00Z") };
    const { tomorrow } = await glance(evening);
    expect(tomorrow?.map((row) => [row.recordId, row.kind, row.location])).toEqual([
      [uuid(42), "event", null],
      [uuid(2), "planned", null],
      [uuid(41), "event", "Airport"],
      [uuid(1), "due", null],
    ]);
  });

  it("keeps today's event when tomorrow cannot be read", async () => {
    const observeSourceFailure = vi.fn();
    const result = await glance({
      now: () => new Date("2026-12-07T23:30:00.000Z"),
      observeSourceFailure,
      listEvents: async (_user: string, range: { from: string }) => {
        if (range.from !== today.from) throw new Error("tomorrow failed");
        return [event(40, "2026-12-08T01:00:00.000Z")];
      },
    });
    expect(result.nextEvent?.recordId).toBe(uuid(40));
    expect(result).not.toHaveProperty("tomorrowEvent");
    expect(observeSourceFailure).toHaveBeenCalledWith(
      expect.objectContaining({ source: "calendar" }),
    );
  });

  it("calls stale provider data stale, failed connectors failed, and never clear", async () => {
    const old = new Date(current.getTime() - TODAY_GLANCE_STALE_AFTER_MS.mail - 1).toISOString();
    const result = await glance({
      listCalendars: async () => [
        calendarRecord(),
        providerCalendar("2026-12-07T14:00:00.000Z", "reconnect"),
      ],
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
    expect(result.verdict).toEqual({
      count: 0,
      kind: "stale",
      lastCheckedAt: old,
      uncheckedWorkspace: null,
    });
  });

  it("maps finance reconnection, blocked sync, retries and old bank data to honest coverage", async () => {
    const recent = "2026-12-07T06:00:00.000Z";
    // Finance's own limit: a day without a successful sync.
    const dayOld = new Date(current.getTime() - 24 * 60 * 60_000 - 1).toISOString();
    const cases = [
      [[financeAccount("needs_reauth", recent)], "failed"],
      [[financeAccount("connected", recent, "blocked")], "failed"],
      // A brief retry keeps a fresh last result; only an old one stops the verdict.
      [[financeAccount("connected", recent, "retrying")], "covered"],
      [[financeAccount("connected", "2026-12-05T00:00:00.000Z", "retrying")], "stale"],
      [[financeAccount("connected", "2026-12-05T00:00:00.000Z")], "stale"],
      [[financeAccount("connected", dayOld)], "stale"],
      [[financeAccount("connected", null)], "stale"],
      [[financeAccount("manual", null)], "covered"],
      // Finance itself calls this account stale, so Today does too, however recent the sync.
      [[financeAccount("connected", recent, "stale")], "stale"],
    ] as const;
    for (const [accounts, expected] of cases) {
      const result = await glance({ listFinanceAccounts: async () => [...accounts] });
      expect(coverage(result).finances).toBe(expected);
    }
  });

  it("holds the shared freshness limits exactly at their boundary", async () => {
    const hour = 60 * 60_000;
    expect(TODAY_GLANCE_STALE_AFTER_MS).toEqual({
      calendar: 6 * hour,
      finances: 24 * hour,
      mail: 2 * hour,
    });
    const at = (age: number) => new Date(current.getTime() - age).toISOString();
    const sourced = {
      calendar: (synced: string) => ({
        listCalendars: async () => [calendarRecord(), providerCalendar(synced)],
      }),
      finances: (synced: string) => ({
        listFinanceAccounts: async () => [financeAccount("connected", synced)],
      }),
      mail: (synced: string) => ({
        listMailAccounts: async () => [{ health: "ready" as const, lastSyncedAt: synced }],
      }),
    };
    for (const workspace of ["mail", "calendar", "finances"] as const) {
      const limit = TODAY_GLANCE_STALE_AFTER_MS[workspace];
      const fresh = await glance(sourced[workspace](at(limit)));
      expect(coverage(fresh)[workspace], workspace).toBe("covered");
      expect(fresh.verdict.kind, workspace).toBe("clear");
      expect(morningBriefingBody(fresh), workspace).toBe("You're clear");
      const past = at(limit + 1);
      const stale = await glance(sourced[workspace](past));
      expect(coverage(stale)[workspace], workspace).toBe("stale");
      // One millisecond past the limit can no longer support "you're clear".
      expect(stale.verdict, workspace).toMatchObject({ kind: "stale", lastCheckedAt: past });
      expect(morningBriefingBody(stale), workspace).not.toMatch(/clear/i);
    }
  });

  it("stays covered while an investment the bank stopped sharing waits for an answer", async () => {
    const dropped = {
      ...financeAccount(
        "needs_reauth",
        "2026-12-01T00:00:00.000Z",
        "blocked",
        "plaid_account_missing_from_item",
      ),
      kind: "investment" as const,
    };
    const result = await glance({
      listFinanceAccounts: async () => [
        dropped,
        financeAccount("connected", "2026-12-07T14:00:00.000Z"),
      ],
    });
    expect(coverage(result).finances).toBe("covered");
    // A checking account or card feeds what Today shows, so Today can't call this clear.
    const spending = await glance({
      listFinanceAccounts: async () => [
        { ...dropped, kind: "cash" },
        financeAccount("connected", "2026-12-07T14:00:00.000Z"),
      ],
    });
    expect(coverage(spending).finances).toBe("failed");
    expect(spending.verdict.kind).not.toBe("clear");
    // With no other bank account there is nothing current to vouch for.
    const only = await glance({ listFinanceAccounts: async () => [dropped] });
    expect(coverage(only).finances).toBe("failed");
  });

  it("ignores bank accounts the person disconnected on purpose", async () => {
    const disconnected = financeAccount(
      "needs_reauth",
      "2026-12-01T00:00:00.000Z",
      "blocked",
      "finance_account_disconnected",
    );
    const glanceRead = vi.fn(async () => financeGlance());
    const result = await glance({
      financeGlance: glanceRead,
      listFinanceAccounts: async () => [
        disconnected,
        financeAccount("connected", "2026-12-07T14:00:00.000Z"),
      ],
    });
    expect(coverage(result).finances).toBe("covered");
    expect(result.verdict.kind).toBe("clear");

    const onlyDisconnected = await glance({
      financeGlance: glanceRead,
      listFinanceAccounts: async () => [disconnected],
    });
    expect(coverage(onlyDisconnected).finances).toBe("not_connected");
    expect(onlyDisconnected.money).toBeNull();
    expect(glanceRead).toHaveBeenCalledTimes(1);
  });

  it("does not wait on a bank account still being linked", async () => {
    const linking = financeAccount("needs_reauth", null);
    const onlyLinking = await glance({ listFinanceAccounts: async () => [linking] });
    expect(coverage(onlyLinking).finances).toBe("not_connected");
    expect(onlyLinking.verdict.kind).toBe("clear");
    const withBank = await glance({
      listFinanceAccounts: async () => [
        linking,
        financeAccount("connected", "2026-12-07T14:00:00.000Z"),
      ],
    });
    expect(coverage(withBank).finances).toBe("covered");
    // A linked account that synced before and now needs sign-in still fails Finances.
    const reauth = await glance({
      listFinanceAccounts: async () => [financeAccount("needs_reauth", "2026-12-07T14:00:00.000Z")],
    });
    expect(coverage(reauth).finances).toBe("failed");
  });

  it("keeps Finance coverage and drops only the money line when Finance's glance fails", async () => {
    const observeSourceFailure = vi.fn();
    const result = await glance({
      financeGlance: async () => {
        throw new Error("unavailable");
      },
      listFinanceAccounts: async () => [financeAccount("connected", "2026-12-07T14:00:00.000Z")],
      observeSourceFailure,
    });
    expect(coverage(result).finances).toBe("covered");
    expect(result.money).toBeNull();
    expect(result.verdict.kind).toBe("clear");
    expect(observeSourceFailure).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ source: "finances" }),
    );
  });

  it("shows an arrived paycheck for three days, with or without an agent, and never its amount", async () => {
    const payday = (receivedDate: string, goals: string[]) => async () =>
      ({
        asOf: "2026-12-07",
        paycheck: {
          transactionId: uuid(900),
          incomeStreamId: uuid(901),
          name: "Harbor  payroll",
          accountName: "Checking",
          amountCents: 200_000,
          receivedDate,
        },
        decisions: goals.map((goalName, index) => ({
          id: uuid(910 + index),
          revision: 0,
          goalId: uuid(920 + index),
          goalName,
          amountCents: 20_000,
          plannedCents: 20_000,
          basis: "budget" as const,
          reason: "Bills are covered.",
        })),
      }) satisfies Awaited<ReturnType<NonNullable<TodayGlanceServiceOptions["payday"]>>>;
    const accounts = {
      listFinanceAccounts: async () => [financeAccount("connected", "2026-12-07T14:00:00.000Z")],
    };
    for (const connected of [false, true]) {
      const result = await glance({
        ...accounts,
        agentConnected: async () => connected,
        payday: payday("2026-12-05", ["Emergency fund", "Trip"]),
      });
      expect(result.needsYou).toEqual([
        expect.objectContaining({
          action: "open",
          context: "2 goals could use some of it",
          id: `finance_review:payday:${uuid(900)}`,
          path: "/finances/payday",
          title: "Harbor payroll arrived",
          workspace: "finances",
        }),
      ]);
      expect(result.verdict).toMatchObject({ kind: "needs_you", count: 1 });
      expect(JSON.stringify(result.needsYou)).not.toContain("2,000");
    }
    const one = await glance({ ...accounts, payday: payday("2026-12-07", ["Trip"]) });
    expect(one.needsYou[0]?.context).toBe("Trip could use some of it");
    for (const quiet of [payday("2026-12-04", ["Trip"]), payday("2026-12-07", [])])
      expect((await glance({ ...accounts, payday: quiet })).verdict.kind).toBe("clear");
  });

  it("never calls Finances clear when payday can't be read, and skips it without accounts", async () => {
    const payday = vi.fn(async () => {
      throw new Error("unavailable");
    });
    const result = await glance({
      listFinanceAccounts: async () => [financeAccount("connected", "2026-12-07T14:00:00.000Z")],
      payday,
    });
    expect(coverage(result).finances).toBe("failed");
    expect(result.verdict.kind).toBe("stale");
    payday.mockClear();
    await glance({ payday });
    expect(payday).not.toHaveBeenCalled();
  });

  it("decides Calendar failure from the source's health alone", async () => {
    const recent = "2026-12-07T14:00:00.000Z";
    const healthy = providerCalendar(recent);
    const erroredButHealthy = {
      ...healthy,
      ...(healthy.source ? { source: { ...healthy.source, syncStatus: "error" as const } } : {}),
    };
    const cases = [
      [providerCalendar(recent, "retrying"), "covered"],
      [providerCalendar("2026-12-07T08:00:00.000Z", "retrying"), "stale"],
      [erroredButHealthy, "covered"],
      [providerCalendar(recent, "service_attention"), "failed"],
      [providerCalendar(recent, "reconnect"), "failed"],
    ] as const;
    for (const [record, expected] of cases) {
      const result = await glance({ listCalendars: async () => [record] });
      expect(coverage(result).calendar).toBe(expected);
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

  it("takes the money line from Finance's own glance, never its own sum", async () => {
    const financeRead = vi.fn(async () => financeGlance());
    const result = await glance({
      financeGlance: financeRead,
      listFinanceAccounts: async () => [financeAccount("manual", null)],
    });
    expect(financeRead).toHaveBeenCalledWith(uuid(901));
    expect(result.money).toEqual({
      // Four days from Monday to Friday's payday.
      daily: "$105 a day until payday",
      path: "/finances",
      text: "$420 left until Friday",
      verdict: "You’re okay",
    });
    const short = await glance({
      financeGlance: async () =>
        financeGlance({
          currencyCode: "EUR",
          headline: "Heads up",
          leftToSpend: { amountCents: -8_000, untilDate: "2026-12-11" },
          reason: "You’re €80 short until Friday",
          reasonCode: "short_before_payday",
          state: "heads_up",
        }),
      listFinanceAccounts: async () => [financeAccount("manual", null)],
    });
    expect(short.money?.text).toBe("You’re €80 short until Friday");
    // There is nothing to spread over the days when the money runs short.
    expect(short.money).not.toHaveProperty("daily");
    // When Finance can't tell, Today has no money line rather than a figure of its own.
    const cantTell = await glance({
      financeGlance: async () =>
        financeGlance({
          headline: "Can’t tell yet",
          leftToSpend: null,
          reason: "nohmi is still syncing your accounts",
          reasonCode: "syncing",
          state: "cant_tell",
        }),
      listFinanceAccounts: async () => [financeAccount("manual", null)],
    });
    expect(cantTell.money).toBeNull();
  });

  it("hides reasons and decisions until an agent is connected", async () => {
    const shared = {
      listMailAccounts: async () => [
        { health: "ready" as const, lastSyncedAt: "2026-12-07T14:30:00.000Z" },
      ],
      mailGlance: mailGlance(
        [mailThread(21, "2026-12-06T12:00:00.000Z", "Dana is waiting on the contract")],
        { handledToday: 0, needReply: 1 },
      ),
      listScheduleDecisions: vi.fn(async (_userId: string, workspace: "tasks" | "calendar") =>
        workspace === "tasks" ? [proposal(40, "tasks")] : [proposal(42, "calendar")],
      ),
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
      ["decision", "Your afternoon is open and this is due Friday."],
      ["decision", "Your afternoon is open and this is due Friday."],
      ["mail_thread", "Dana is waiting on the contract"],
    ]);
    expect(withAgent.needsYou[0]).toMatchObject({
      action: "yes_no",
      context: "Schedule to Dec 7, 2:00 PM?",
      id: `decision:tasks:${uuid(40)}`,
      path: "/reviews",
      recordId: uuid(40),
      urgency: "decision",
      workspace: "tasks",
    });
    expect(withAgent.needsYou[1]?.context).toBe("Move to Dec 7, 2:00 PM?");
  });

  it("shows the coordinator's line only while everything it rests on holds", async () => {
    const meeting = event(30, "2026-12-07T18:00:00.000Z", { title: "Critique" });
    const shared = {
      agentConnected: async () => true,
      listTasks: async () => [task(1, "2026-12-07T14:00:00.000Z")],
      listCalendars: async () => [calendarRecord()],
      listEvents: async () => [
        meeting,
        // The same meeting from a second calendar, and one that holds no time.
        event(31, meeting.startsAt, { title: "critique " }),
        event(32, meeting.startsAt, { title: "Birthday", transparency: "free" }),
      ],
    };
    const written = {
      scheduleId: uuid(90),
      sentence: "One critique, then a free evening.",
      about: [`task:${uuid(1)}`, `event:${meeting.id}`],
      until: "2026-12-07T18:00:00.000Z",
    };
    const read = async (change = {}, more = {}) =>
      glance({
        ...shared,
        coordinator: async () => ({ rows: [], day: { ...written, ...change } }),
        ...more,
      });
    const shown = await read();
    expect(shown.day).toEqual({ sentence: written.sentence });
    expect(shown.eventsLeft).toBe(1);
    // Its time has passed.
    expect((await read({ until: "2026-12-07T10:00:00.000Z" })).day).toBeUndefined();
    // Something it names is done or gone.
    expect((await read({}, { listTasks: async () => [] })).day).toBeUndefined();
    expect((await read({ about: ["event:gone"] })).day).toBeUndefined();
    // A task set for later today is only in the checklist, or below its three rows.
    const later = [2, 3, 4, 5].map((n) => task(n, null, `2026-12-07T2${n - 2}:00:00.000Z`));
    const planned = await read({ about: [`task:${uuid(5)}`] }, { listTasks: async () => later });
    expect(planned.checklist.map((item) => item.recordId)).not.toContain(uuid(5));
    expect(planned.day).toEqual({ sentence: written.sentence });
    // A workspace could not be read, so a line about the whole day may be wrong.
    expect(
      (await read({ about: [] }, { listCalendars: async () => Promise.reject(new Error("down")) }))
        .day,
    ).toBeUndefined();
    expect((await glance(shared)).day).toBeUndefined();
    // A line that names nothing is kept from a reader who can't see every workspace.
    const unnamed = {
      ...shared,
      coordinator: async () => ({ rows: [], day: { ...written, about: [] } }),
    };
    expect((await glance(unnamed)).day).toEqual({ sentence: written.sentence });
    const tasksOnly = principal(["today:read", "tasks:read"], "agent");
    expect((await glance(unnamed, tasksOnly)).day).toBeUndefined();
  });

  it("keeps a daytime line that names something tomorrow, and reads tomorrow only for it", async () => {
    const listEvents = vi.fn(async (_user: string, range: { from: string }) =>
      range.from === today.from
        ? [event(30, "2026-12-07T18:00:00.000Z"), event(31, "2026-12-07T10:00:00.000Z")]
        : [
            // The same repeating event, which already ended today.
            event(31, "2026-12-08T10:00:00.000Z"),
            event(41, "2026-12-08T14:30:00.000Z"),
            event(42, "2026-12-08T15:30:00.000Z", { status: "cancelled" }),
          ],
    );
    const listUpcomingTasks = vi.fn(async () => [
      task(6, "2026-12-08T22:00:00.000Z"),
      task(7, "2026-12-15T22:00:00.000Z"),
      { ...task(8, null), workDay: "2026-12-08" },
    ]);
    const day = {
      scheduleId: uuid(90),
      sentence: "Jake’s form is due before 9:30 tomorrow.",
      about: [`event:${uuid(30)}`],
      until: "2026-12-07T22:30:00.000Z",
    };
    const read = (about: string[]) =>
      glance({
        agentConnected: async () => true,
        coordinator: async () => ({ rows: [], day: { ...day, about } }),
        listEvents,
        listUpcomingTasks,
      });
    expect((await read(day.about)).day).toEqual({ sentence: day.sentence });
    expect(listEvents).toHaveBeenCalledOnce();
    expect(listUpcomingTasks).not.toHaveBeenCalled();
    const named = await read([`event:${uuid(41)}`, `task:${uuid(6)}`]);
    expect(named.day).toEqual({ sentence: day.sentence });
    expect((await read([`task:${uuid(8)}`])).day).toEqual({ sentence: day.sentence });
    // The page itself still says nothing about tomorrow before the evening.
    expect(named).not.toHaveProperty("tomorrow");
    expect((await read([`event:${uuid(31)}`])).day).toBeUndefined();
    // Cancelled, or moved further out than tomorrow.
    expect((await read([`event:${uuid(42)}`])).day).toBeUndefined();
    expect((await read([`task:${uuid(7)}`])).day).toBeUndefined();
  });

  it("keeps every live decision in one stack and drops stale ordering on a new row", async () => {
    const shared = {
      agentConnected: async () => true,
      listTasks: async () =>
        Array.from({ length: 5 }, (_, i) => task(i + 1, "2026-12-07T14:00:00.000Z")),
      listScheduleDecisions: async (_user: string, workspace: "tasks" | "calendar") => [
        proposal(workspace === "tasks" ? 40 : 42, workspace),
      ],
    };
    const fixed = await glance(shared);
    const rows = fixed.needsYou.map((item) => ({ id: item.id, reason: "A deadline" })).reverse();
    const ranked = await glance({ ...shared, coordinator: async () => ({ rows }) });
    expect(ranked.needsYou.map(({ id, reason }) => ({ id, reason }))).toEqual(rows);
    expect(ranked.decisions?.map((item) => item.workspace)).toEqual(["tasks", "calendar"]);
    const stale = await glance({
      ...shared,
      coordinator: async () => ({ rows: [...rows.slice(1), { id: "removed", reason: "Old" }] }),
    });
    expect(stale.needsYou).toEqual(fixed.needsYou);
    expect(fixed.decisions).toEqual(ranked.decisions);
    const duplicate = await glance({
      ...shared,
      coordinator: async () => ({
        rows: rows.map(() => ({ id: `task:${uuid(1)}`, reason: "Duplicate" })),
      }),
    });
    expect(duplicate.needsYou).toEqual(fixed.needsYou);
    expect(duplicate.decisions).toEqual(fixed.decisions);

    const limited = await glance(
      { ...shared, coordinator: async () => null },
      principal(["today:read", "tasks:read", "reminders:read"], "agent"),
    );
    expect(limited.decisions).toBeUndefined();
    expect(limited.verdict.count).toBe(5);
    expect(limited.reviewCoverage).toBe("incomplete");
    expect(fixed.verdict.count).toBe(7);
    expect(limited.needsYou).toEqual(fixed.needsYou);
    expect(coverage(limited).calendar).toBe("no_access");
    expect(JSON.stringify(limited)).not.toContain(uuid(42));
  });

  it("leaves a legacy schedule read unversioned in the preview and full stack", async () => {
    const result = await glance({
      agentConnected: async () => true,
      listScheduleDecisions: async (_, workspace) =>
        workspace === "tasks" ? [proposal(40, "tasks")] : [],
    });
    expect(result.needsYou).toHaveLength(1);
    expect(result.needsYou[0]).not.toHaveProperty("decisionRevision");
    expect(result.decisions).toEqual(result.needsYou);
  });

  it("carries the revision of the reopened proposal through the preview and full stack", async () => {
    const reopened = { ...proposal(40, "tasks"), decisionRevision: "3" };
    const result = await glance({
      agentConnected: async () => true,
      listScheduleDecisions: async (_, workspace) => (workspace === "tasks" ? [reopened] : []),
    });
    expect(result.needsYou[0]).toMatchObject({ recordId: reopened.id, decisionRevision: "3" });
    expect(result.decisions).toEqual(result.needsYou);
  });

  it("limits a connected agent to five of seven needs without a live coordinator grant", async () => {
    const shared = {
      agentConnected: async () => true,
      listTasks: async () =>
        Array.from({ length: 5 }, (_, i) => task(i + 1, "2026-12-07T14:00:00.000Z")),
      listScheduleDecisions: async (_user: string, workspace: "tasks" | "calendar") => [
        proposal(workspace === "tasks" ? 40 : 42, workspace),
      ],
    };
    const human = await glance({ ...shared, coordinator: async () => null });
    expect(human.verdict.count).toBe(7);
    expect(human.decisions?.map((item) => item.recordId)).toEqual([uuid(40), uuid(42)]);
    expect(human.reviewCoverage).toBeUndefined();

    const agent = principal(allScopes, "agent");
    // The wiring returns an empty ranking for a live grant with no saved order.
    const coordinator = await glance({ ...shared, coordinator: async () => ({ rows: [] }) }, agent);
    expect(coordinator.decisions).toEqual(human.decisions);
    expect(coordinator.verdict.count).toBe(7);
    expect(coordinator.reviewCoverage).toBeUndefined();

    for (const authorization of [
      {},
      { coordinator: async () => null },
      {
        coordinator: async () => {
          throw new Error("Grant unavailable");
        },
      },
    ]) {
      const limited = await glance({ ...shared, ...authorization }, agent);
      expect(limited.decisions).toBeUndefined();
      expect(limited.verdict.count).toBe(5);
      expect(limited.reviewCoverage).toBe("incomplete");
      expect(limited.needsYou).toEqual(human.needsYou);
      expect(JSON.stringify(limited)).not.toContain(uuid(40));
      expect(JSON.stringify(limited)).not.toContain(uuid(42));
    }
    const scoped = await glance(
      { ...shared, coordinator: async () => null },
      principal(["today:read", "tasks:read", "reminders:read"], "agent"),
    );
    expect(coverage(scoped).calendar).toBe("no_access");
    expect(scoped.decisions).toBeUndefined();
    expect(scoped.verdict.count).toBe(5);
    expect(scoped.reviewCoverage).toBe("incomplete");
  });

  it("puts the last fetched closing choice first, before the cut", async () => {
    const shared = {
      agentConnected: async () => true,
      // At 10:00: a flight-time clash, five overdue tasks, one reply needed at 11 and one undated.
      listTasks: async () => [
        ...[1, 2, 3, 4, 5].map((n) => task(n, "2026-12-07T14:00:00.000Z")),
        task(41, "2026-12-07T22:00:00.000Z"),
      ],
      listMailAccounts: async () => [
        { health: "ready" as const, lastSyncedAt: "2026-12-07T14:30:00.000Z" },
      ],
      mailGlance: mailGlance(
        [
          mailThread(21, "2026-12-01T12:00:00.000Z"),
          { ...mailThread(22, "2026-12-07T12:00:00.000Z"), deadlineAt: "2026-12-07T16:00:00.000Z" },
        ],
        { handledToday: 0, needReply: 2 },
      ),
      listScheduleDecisions: async (_user: string, workspace: "tasks" | "calendar") =>
        workspace === "tasks"
          ? [
              // Tomorrow's slot loses nothing by waiting.
              { ...proposal(44, workspace), scheduledAt: "2026-12-08T19:00:00.000Z" },
              proposal(40, workspace),
            ]
          : [{ ...proposal(42, workspace), previousAt: "2026-12-07T15:30:00.000Z" }],
    };
    const result = await glance(shared);
    expect(result.needsYou.map((row) => row.recordId)).toEqual(
      [42, 22, 1, 2, 3].map((n) => uuid(n)),
    );
    expect(result.needsYou[0]).toMatchObject({
      actBy: "2026-12-07T15:30:00.000Z",
      context: "Move to Dec 7, 2:00 PM? · Decide by Dec 7, 10:30 AM",
    });
    expect(result.verdict.count).toBe(11);
    expect(result.decisions?.map((row) => row.recordId)).toEqual([42, 40, 44].map((n) => uuid(n)));
    // The linked task's own deadline is context on the choice, not a second decision.
    expect(result.decisions?.[1]?.context).toBe("Schedule to Dec 7, 2:00 PM? · Due Dec 7, 5:00 PM");
    // Without an agent the fixed order stands and deadlines read from a card are not used.
    const fixed = await glance({ ...shared, agentConnected: async () => false });
    expect(fixed.needsYou.map((row) => row.recordId)).toEqual([1, 2, 3, 4, 5].map((n) => uuid(n)));
    expect(JSON.stringify(fixed)).not.toContain("actBy");
  });

  it("rejects a partial or repeated ranking or an invalid reason, and never swaps live cutoffs", async () => {
    const shared = {
      agentConnected: async () => true,
      listTasks: async () => [task(1, "2026-12-07T16:00:00Z"), task(2, "2026-12-07T17:00:00Z")],
    };
    const fixed = await glance(shared);
    const first = { id: `task:${uuid(1)}`, reason: "Sooner" };
    const second = { id: `task:${uuid(2)}`, reason: "Later" };
    for (const rows of [[first], [first, first], [first, { ...second, reason: " " }]]) {
      const result = await glance({ ...shared, coordinator: async () => ({ rows }) });
      expect(result.needsYou).toEqual(fixed.needsYou);
    }
    const swapped = await glance({
      ...shared,
      coordinator: async () => ({ rows: [second, first] }),
    });
    expect(swapped.needsYou).toEqual([
      { ...fixed.needsYou[0], reason: first.reason },
      { ...fixed.needsYou[1], reason: second.reason },
    ]);
  });

  it("keeps the coordinator's order inside a kind when it moves a row past a more urgent one", async () => {
    const result = await glance({
      agentConnected: async () => true,
      listTasks: async () => [
        task(1, "2026-12-01T16:00:00Z"),
        task(2, "2026-12-02T16:00:00Z"),
        task(3, "2026-12-07T17:00:00Z"),
      ],
      coordinator: async () => ({
        rows: [2, 3, 1].map((n) => ({ id: `task:${uuid(n)}`, reason: `Why ${n}` })),
      }),
    });
    const order = result.needsYou.map((row) => row.reason);
    expect(order.indexOf("Why 2")).toBeLessThan(order.indexOf("Why 1"));
    expect([...order].sort()).toEqual(["Why 1", "Why 2", "Why 3"]);
    expect(result.needsYou.map((row) => [row.reason, row.context])).toEqual([
      ["Why 3", "Due 12:00 PM"],
      ["Why 2", "Was due Dec 2"],
      ["Why 1", "Was due Dec 1"],
    ]);
  });

  it("counts repeated rows once and excludes reservations only for matching pending choices", async () => {
    const at = "2026-12-07T20:00:00.000Z";
    const result = await glance({
      agentConnected: async () => true,
      listTasks: async () => [task(41, null, at), task(43, null, at), task(45, null, at)],
      listScheduleDecisions: async (_, w) =>
        w === "tasks"
          ? [
              proposal(40, w),
              proposal(40, w),
              { ...proposal(42, w), status: "declined" as const },
              proposal(44, "calendar"),
            ]
          : [],
      listMailAccounts: async () => [{ health: "ready", lastSyncedAt: current.toISOString() }],
      mailGlance: mailGlance([mailThread(1, at), mailThread(1, at)], {
        handledToday: 0,
        needReply: 4,
      }),
    });
    expect(result.verdict.count).toBe(5);
    expect(result.needsYou.map((row) => row.recordId)).toEqual([uuid(40), uuid(1)]);
    expect(result.decisions).toHaveLength(1);
    expect(result.checklist.map((i) => i.recordId)).toEqual([uuid(43), uuid(45)]);
  });

  it("orders every returned Mail thread before the cut, even without an agent", async () => {
    const threads = [1, 2, 3, 4, 5, 6].map((n) =>
      mailThread(n, n === 6 ? "2026-12-01T09:00:00Z" : "2026-12-06T09:00:00Z"),
    );
    const result = await glance({
      listMailAccounts: async () => [{ health: "ready", lastSyncedAt: current.toISOString() }],
      mailGlance: mailGlance(threads, { handledToday: 0, needReply: 6 }),
    });
    expect(result.needsYou[0]?.recordId).toBe(uuid(6));
    expect(result.verdict.count).toBe(6);
    expect(result.decisions).toBeUndefined();
  });

  it("keeps all six choices and omits the linked reservation if ranking times out", async () => {
    const at = "2026-12-07T20:00:00.000Z";
    const result = await glance({
      agentConnected: async () => true,
      listTasks: async () => [
        task(1, at),
        task(41, null, at),
        task(7, null, at),
        task(8, null, at),
      ],
      listScheduleDecisions: async (_, w) =>
        w === "tasks"
          ? [{ ...proposal(40, w), scheduledAt: at }]
          : [42, 44, 46, 48, 50].map((n) => proposal(n, w)),
      coordinator: async () => {
        throw new Error("ranking timeout");
      },
    });
    expect(result.verdict.count).toBe(7);
    expect(result.needsYou).toHaveLength(5);
    expect(result.decisions).toHaveLength(6);
    expect(result.decisions?.at(-1)?.recordId).toBe(uuid(40));
    expect(result.checklist.map((i) => i.recordId)).toEqual([uuid(7), uuid(8)]);
  });

  it("reports no_access for unreadable workspaces and reads nothing from them", async () => {
    const fakes = options({ agentConnected: async () => true });
    const result = await createTodayGlanceService(fakes).glance(
      principal(["today:read", "reminders:read", "finances:read"]),
      zone,
      "request-1",
    );
    // Reminders alone cannot speak for Tasks, so Tasks is outside the clear claim.
    expect(coverage(result)).toEqual({
      calendar: "no_access",
      finances: "not_connected",
      mail: "no_access",
      tasks: "no_access",
    });
    expect(fakes.listTasks).not.toHaveBeenCalled();
    expect(fakes.listReminders).not.toHaveBeenCalled();
    expect(fakes.listCalendars).not.toHaveBeenCalled();
    expect(fakes.listEvents).not.toHaveBeenCalled();
    expect(fakes.listMailAccounts).not.toHaveBeenCalled();
    expect(fakes.mailGlance).not.toHaveBeenCalled();
    expect(fakes.listScheduleDecisions).not.toHaveBeenCalled();

    const none = await createTodayGlanceService(options()).glance(
      principal(["today:read"]),
      zone,
      "request-1",
    );
    expect(none.sources.every((source) => source.coverage === "no_access")).toBe(true);
    expect(none.verdict.kind).toBe("no_access");
  });

  it("covers Tasks only with both task and reminder grants, still showing what it can read", async () => {
    const fakes = options({
      listReminders: async () => [reminder(10, "2026-12-07T14:00:00.000Z")],
      listTasks: async () => [task(1, "2026-12-07T13:00:00.000Z")],
    });
    const service = createTodayGlanceService(fakes);
    const remindersOnly = await service.glance(
      principal(["today:read", "reminders:read", "calendar:read"]),
      zone,
      "request-1",
    );
    // `no_access` contributes no rows and no count, so the verdict never sits above a row.
    expect(coverage(remindersOnly).tasks).toBe("no_access");
    expect(remindersOnly.needsYou).toEqual([]);
    expect(remindersOnly.checklist).toEqual([]);
    expect(remindersOnly.verdict).toMatchObject({ count: 0, kind: "clear" });

    const tasksOnly = await service.glance(
      principal(["today:read", "tasks:read"]),
      zone,
      "request-1",
    );
    expect(coverage(tasksOnly).tasks).toBe("no_access");
    expect(tasksOnly.needsYou).toEqual([]);
    expect(tasksOnly.verdict).toMatchObject({ count: 0, kind: "no_access" });

    const both = await service.glance(
      principal(["today:read", "tasks:read", "reminders:read"]),
      zone,
      "request-1",
    );
    expect(coverage(both).tasks).toBe("covered");
    expect(both.needsYou.map((row) => row.id)).toEqual([`task:${uuid(1)}`, `reminder:${uuid(10)}`]);
    expect(both.verdict).toMatchObject({ count: 2, kind: "needs_you" });
  });

  it("asks no decisions of a Tasks grant it cannot fully read", async () => {
    const listScheduleDecisions = vi.fn(async () => []);
    await createTodayGlanceService(
      options({ agentConnected: async () => true, listScheduleDecisions }),
    ).glance(principal(["today:read", "tasks:read", "calendar:read"]), zone, "request-1");
    expect(listScheduleDecisions).toHaveBeenCalledExactlyOnceWith(uuid(901), "calendar", current);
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
    // Tasks' fresh time never stands in for Mail, which was not checked at all.
    expect(result.verdict).toEqual({
      count: 1,
      kind: "stale",
      lastCheckedAt: null,
      uncheckedWorkspace: "mail",
    });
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

  it("starts no source read after the caller's deadline, and logs no failure for it", async () => {
    const controller = new AbortController();
    const observeSourceFailure = vi.fn();
    const fakes = options({
      listMailAccounts: vi.fn(async () => {
        // The deadline passes while the first Mail query runs.
        controller.abort();
        return [{ health: "ready" as const, lastSyncedAt: current.toISOString() }];
      }),
      observeSourceFailure,
    });
    await createTodayGlanceService(fakes).glance(
      principal(),
      zone,
      "briefing-1",
      "morning_briefing",
      controller.signal,
    );
    // Mail's second query and every read after the deadline never start.
    expect(fakes.mailGlance).not.toHaveBeenCalled();
    expect(fakes.listScheduleDecisions).not.toHaveBeenCalled();
    expect(observeSourceFailure).not.toHaveBeenCalled();

    const aborted = AbortSignal.abort();
    const before = options();
    await createTodayGlanceService(before).glance(
      principal(),
      zone,
      "briefing-2",
      "morning_briefing",
      aborted,
    );
    expect(before.listTasks).not.toHaveBeenCalled();
    expect(before.listMailAccounts).not.toHaveBeenCalled();
    await expect(
      createTodayGlanceService(before).workspaceSetUp(uuid(901), aborted),
    ).rejects.toThrow();
    expect(before.hasCommitmentRecords).not.toHaveBeenCalled();
  });

  it("hides agent features and refuses clear when the agent directory cannot be read", async () => {
    const observeSourceFailure = vi.fn();
    const listScheduleDecisions = vi.fn(async () => []);
    const result = await glance({
      agentConnected: async () => {
        throw new Error("unavailable");
      },
      listScheduleDecisions,
      observeSourceFailure,
    });
    expect(result.agentConnected).toBe(false);
    // A yes/no may be waiting unseen, so the decision workspaces cannot be called clear.
    expect(coverage(result)).toMatchObject({ calendar: "failed", tasks: "failed" });
    expect(result.verdict).toMatchObject({ kind: "stale", uncheckedWorkspace: "tasks" });
    expect(listScheduleDecisions).not.toHaveBeenCalled();
    expect(observeSourceFailure).toHaveBeenCalledWith(expect.objectContaining({ source: "agent" }));
  });

  it("fails only the workspace whose decision read failed, reading both together", async () => {
    let inFlight = 0;
    let overlapped = false;
    const result = await glance({
      agentConnected: async () => true,
      listScheduleDecisions: async (_userId, workspace) => {
        inFlight += 1;
        await new Promise((resolve) => setTimeout(resolve, 5));
        overlapped ||= inFlight === 2;
        inFlight -= 1;
        if (workspace === "calendar") throw new Error("unavailable");
        return [proposal(40, "tasks")];
      },
    });
    expect(overlapped).toBe(true);
    expect(coverage(result)).toMatchObject({ calendar: "failed", tasks: "covered" });
    expect(result.needsYou.map((row) => row.id)).toEqual([`decision:tasks:${uuid(40)}`]);
    expect(result.verdict).toMatchObject({ kind: "stale", uncheckedWorkspace: "calendar" });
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

  it("does not activate setup or alerts for disconnected or unfinished accounts", async () => {
    expect(
      await setUp({
        listFinanceAccounts: async () => [
          financeAccount("needs_reauth", null),
          financeAccount(
            "needs_reauth",
            "2026-12-01T00:00:00.000Z",
            "blocked",
            "finance_account_disconnected",
          ),
        ],
      }),
    ).toBe(false);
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
  it("starts no page query after the signal aborts", async () => {
    const controller = new AbortController();
    const page = vi.fn(async (cursor: string | null) => {
      // The deadline passes while the first page is read.
      controller.abort();
      return { items: [cursor], nextCursor: "next" };
    });
    await expect(collectPages(page, controller.signal)).rejects.toThrow();
    expect(page).toHaveBeenCalledTimes(1);
    const never = vi.fn(async () => ({ items: [], nextCursor: null }));
    await expect(collectPages(never, AbortSignal.abort())).rejects.toThrow();
    expect(never).not.toHaveBeenCalled();
  });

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

describe("today glance edge details", () => {
  it("titles a blank-subject thread plainly and drops a blank agent reason", async () => {
    const thread = { ...mailThread(31, "2026-12-06T12:00:00.000Z", "   \n "), subject: "  " };
    const result = await glance({
      agentConnected: async () => true,
      listMailAccounts: async () => [
        { health: "ready" as const, lastSyncedAt: "2026-12-07T14:30:00.000Z" },
      ],
      mailGlance: mailGlance([thread], { handledToday: 0, needReply: 1 }),
    });
    expect(result.needsYou).toEqual([
      expect.objectContaining({ kind: "mail_thread", reason: null, title: "(No subject)" }),
    ]);
  });

  it("treats a provider calendar without source health as ready and judges it by its sync", async () => {
    const { source: _source, ...calendar } = providerCalendar("2026-12-07T14:50:00.000Z");
    const result = await glance({ listCalendars: async () => [calendar] });
    expect(result.sources.find((source) => source.workspace === "calendar")).toEqual({
      checkedAt: "2026-12-07T14:50:00.000Z",
      coverage: "covered",
      workspace: "calendar",
    });
  });
});
