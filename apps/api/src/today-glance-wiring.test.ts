import type { Database } from "@personal-os/database";
import { accessScopeSchema, type FinanceAccount } from "@personal-os/domain";
import { describe, expect, it, vi } from "vitest";
import { AppError } from "./errors.js";
import {
  createTodayGlanceWiring,
  type TodayGlanceWiringDependencies,
} from "./today-glance-wiring.js";
import type { Principal } from "./types.js";

const current = new Date("2026-12-07T15:00:00.000Z");
const userId = "00000000-0000-4000-8000-000000000901";
const caller: Principal = {
  actorId: userId,
  actorType: "user",
  scopes: new Set(accessScopeSchema.options),
  userId,
};

function bankAccount(lastSuccessAt: string) {
  return {
    lastSyncedAt: lastSuccessAt,
    status: "connected",
    synchronization: {
      failureCode: null,
      failureCount: 0,
      lastAttemptAt: lastSuccessAt,
      lastSuccessAt,
      message: null,
      nextRetryAt: null,
      recovery: null,
      state: "current",
    },
  } as FinanceAccount;
}

function dependencies(
  overrides: Partial<TodayGlanceWiringDependencies> = {},
): TodayGlanceWiringDependencies {
  const planning = bankAccount("2026-12-07T14:00:00.000Z");
  // Excluded from planning and long out of date: it must not reach the coverage claim.
  const excluded = bankAccount("2026-11-01T00:00:00.000Z");
  return {
    agentAccounts: { list: vi.fn(async () => ({ connections: [] })) } as never,
    calendar: { list: vi.fn(async () => []), listEvents: vi.fn(async () => []) } as never,
    db: {} as Database,
    financeGlance: {
      getFinanceGlance: vi.fn(async () => ({ leftToSpend: null, reason: null })),
    } as never,
    finances: {
      listFinanceAccounts: vi.fn(
        async (_userId: string, query?: { includeExcluded?: boolean }) => ({
          accounts: query?.includeExcluded ? [planning, excluded] : [planning],
        }),
      ),
    } as never,
    listScheduleDecisions: vi.fn(async () => []),
    mail: {
      glance: vi.fn(async () => ({
        counts: { handledToday: 0, needReply: 0, newSenders: 0, waiting: 0 },
        needsReply: [],
      })),
      listSetupContext: vi.fn(async () => ({ accounts: [] })),
    } as never,
    now: () => current,
    reminders: { list: vi.fn(async () => ({ items: [], nextCursor: null })) } as never,
    tasks: { list: vi.fn(async () => ({ items: [], nextCursor: null })) } as never,
    ...overrides,
  };
}

describe("createTodayGlanceWiring", () => {
  it("reads only finance accounts in planning, so an excluded account cannot make Finances stale", async () => {
    const deps = dependencies();
    const result = await createTodayGlanceWiring(deps).glance(caller, "UTC", "request-1");
    expect(deps.finances.listFinanceAccounts).toHaveBeenCalledWith(userId, {
      includeExcluded: false,
    });
    expect(result.sources.find((source) => source.workspace === "finances")).toEqual({
      checkedAt: "2026-12-07T14:00:00.000Z",
      coverage: "covered",
      workspace: "finances",
    });
  });

  it.each([
    ["covers an inbox kept only in nohmi", ["local"], "covered", current.toISOString()],
    ["still calls a connected inbox stale", ["google"], "stale", "2026-11-01T00:00:00.000Z"],
    ["judges only the connected inbox", ["local", "google"], "stale", "2026-11-01T00:00:00.000Z"],
  ])("%s when Mail cannot read from a provider", async (_name, providers, coverage, checkedAt) => {
    const mail = {
      ...dependencies().mail,
      listSetupContext: vi.fn(async () => ({
        accounts: providers.map((provider) => ({
          capabilities: { read: "unavailable" },
          health: { state: "ready" },
          lastSyncedAt: "2026-11-01T00:00:00.000Z",
          provider,
        })),
      })),
    };
    const result = await createTodayGlanceWiring(dependencies({ mail } as never)).glance(
      caller,
      "UTC",
      "request-local-mail",
    );
    expect(result.sources.find((source) => source.workspace === "mail")).toEqual({
      checkedAt,
      coverage,
      workspace: "mail",
    });
  });

  it("reads Mail's rows and counts through Mail's own glance", async () => {
    const threadId = "00000000-0000-4000-8000-000000000950";
    const mail = {
      glance: vi.fn(async () => ({
        counts: { handledToday: 7, needReply: 3, newSenders: 0, waiting: 1 },
        needsReply: [
          {
            accountId: "00000000-0000-4000-8000-000000000951",
            draftReady: false,
            from: { address: "dana@example.com", name: "Dana" },
            reason: null,
            replyTo: null,
            subject: "Contract",
            threadId,
            waitingSince: "2026-12-06T12:00:00.000Z",
          },
        ],
      })),
      listSetupContext: vi.fn(async () => ({
        accounts: [{ health: { state: "ready" }, lastSyncedAt: "2026-12-07T14:30:00.000Z" }],
      })),
    };
    const result = await createTodayGlanceWiring(dependencies({ mail } as never)).glance(
      caller,
      "UTC",
      "request-3",
    );
    expect(mail.glance).toHaveBeenCalledExactlyOnceWith(userId, {}, "deadline");
    expect(result.needsYou).toEqual([
      expect.objectContaining({
        at: "2026-12-06T12:00:00.000Z",
        context: "From Dana",
        id: `mail_thread:${threadId}`,
        title: "Contract",
      }),
    ]);
    // Mail's full total, not only the rows returned, and Mail's own handled count.
    expect(result.verdict).toMatchObject({ count: 3, kind: "needs_you" });
    expect(result.handledCount).toBe(7);
    expect(result.sources.find((source) => source.workspace === "mail")).toEqual({
      checkedAt: "2026-12-07T14:30:00.000Z",
      coverage: "covered",
      workspace: "mail",
    });
  });

  it("follows Mail's own read capability before its last sync time", async () => {
    const synced = "2026-12-07T14:30:00.000Z";
    const coverageFor = async (read: "available" | "reconnect" | "unavailable") => {
      const mail = {
        glance: vi.fn(async () => ({
          counts: { handledToday: 0, needReply: 0 },
          needsReply: [],
        })),
        listSetupContext: vi.fn(async () => ({
          accounts: [{ capabilities: { read }, health: { state: "ready" }, lastSyncedAt: synced }],
        })),
      };
      const result = await createTodayGlanceWiring(dependencies({ mail } as never)).glance(
        caller,
        "UTC",
        "request-4",
      );
      return {
        coverage: result.sources.find((source) => source.workspace === "mail")?.coverage,
        verdict: result.verdict.kind,
      };
    };
    expect(await coverageFor("available")).toEqual({ coverage: "covered", verdict: "clear" });
    // A recent sync cannot support "you're clear" once Mail can no longer read the account.
    expect(await coverageFor("unavailable")).toEqual({ coverage: "stale", verdict: "stale" });
    expect(await coverageFor("reconnect")).toEqual({ coverage: "failed", verdict: "stale" });
  });

  it("logs a failed source as a source outcome on a successful response", async () => {
    const log = vi.fn();
    const financeGlance = {
      getFinanceGlance: vi.fn(async () => {
        throw new Error("unavailable");
      }),
    };
    const result = await createTodayGlanceWiring(dependencies({ financeGlance, log })).glance(
      caller,
      "UTC",
      "request-2",
    );
    // Coverage still comes from the accounts; only the money line is missing.
    expect(result.sources.find((source) => source.workspace === "finances")?.coverage).toBe(
      "covered",
    );
    expect(result.money).toBeNull();
    expect(log).toHaveBeenCalledExactlyOnceWith({
      durationMs: expect.any(Number),
      errorName: "Error",
      event: "today_glance_source_failed",
      method: "GET",
      path: "/v1/today/glance",
      requestId: "request-2",
      source: "finances",
      sourceOutcome: "failed",
      status: 200,
    });
  });
  it("reads open reminders due today through Reminders, as checklist commitments", async () => {
    const reminderId = "00000000-0000-4000-8000-000000000960";
    const reminders = {
      list: vi.fn(async () => ({
        items: [{ dueAt: "2026-12-07T18:00:00.000Z", id: reminderId, title: "Call the bank" }],
        nextCursor: null,
      })),
    };
    const result = await createTodayGlanceWiring(dependencies({ reminders } as never)).glance(
      caller,
      "UTC",
      "request-4",
    );
    expect(reminders.list).toHaveBeenCalledWith(
      userId,
      expect.objectContaining({ completed: false, limit: 100 }),
    );
    expect(JSON.stringify(result)).toContain("Call the bank");
  });

  it("reads tomorrow's open tasks in the evening", async () => {
    const task = (id: string, title: string, lifecycle = "open") => ({
      deletedAt: null,
      dueAt: "2026-12-08T18:00:00.000Z",
      id,
      lifecycle,
      scheduledAt: null,
      title,
    });
    const list = vi.fn(async (_userId: string, query: { view: string }) => ({
      items:
        query.view === "upcoming"
          ? [
              task("00000000-0000-4000-8000-000000000961", "Pick up the frames"),
              task("00000000-0000-4000-8000-000000000962", "Already done", "completed"),
            ]
          : [],
      nextCursor: null,
    }));
    const result = await createTodayGlanceWiring(
      dependencies({
        now: () => new Date("2026-12-07T23:30:00.000Z"),
        tasks: { list },
      } as never),
    ).glance(caller, "UTC", "request-5");
    expect(JSON.stringify(result.tomorrow)).toContain("Pick up the frames");
    expect(JSON.stringify(result.tomorrow)).not.toContain("Already done");
  });

  it("logs a morning briefing source failure as a scheduler read with its error code", async () => {
    const log = vi.fn();
    const financeGlance = {
      getFinanceGlance: vi.fn(async () => {
        throw new AppError("service_unavailable", "Finances are unavailable.");
      }),
    };
    await createTodayGlanceWiring(dependencies({ financeGlance, log })).glance(
      caller,
      "UTC",
      "morning-briefing-1",
      "morning_briefing",
    );
    expect(log).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        errorCode: "service_unavailable",
        errorName: "AppError",
        event: "today_briefing_source_failed",
        method: "SCHEDULER",
        path: "/internal/native-push/today-briefing",
        requestId: "morning-briefing-1",
        source: "finances",
      }),
    );
  });

  it("names a thrown non-error as an unknown error", async () => {
    const log = vi.fn();
    const financeGlance = {
      getFinanceGlance: vi.fn(async () => {
        throw "unavailable";
      }),
    };
    await createTodayGlanceWiring(dependencies({ financeGlance, log })).glance(
      caller,
      "UTC",
      "request-5",
    );
    expect(log).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ errorName: "UnknownError", source: "finances" }),
    );
    expect(log.mock.calls[0]?.[0]).not.toHaveProperty("errorCode");
  });
});

describe("createTodayGlanceWiring pagination", () => {
  it("follows Tasks and Reminders cursors through every page", async () => {
    const openTask = (id: string) => ({
      deletedAt: null,
      dueAt: "2026-12-07T13:00:00.000Z",
      id,
      lifecycle: "open",
      scheduledAt: null,
      title: `Task ${id.slice(-1)}`,
    });
    const openReminder = (id: string) => ({
      dueAt: "2026-12-07T13:30:00.000Z",
      id,
      title: `Reminder ${id.slice(-1)}`,
    });
    const taskIds = [
      "00000000-0000-4000-8000-000000000961",
      "00000000-0000-4000-8000-000000000962",
    ];
    const reminderIds = [
      "00000000-0000-4000-8000-000000000971",
      "00000000-0000-4000-8000-000000000972",
    ];
    const tasks = {
      list: vi.fn(async (_userId: string, query: { cursor?: string }) =>
        query.cursor === "tasks-2"
          ? { items: [openTask(taskIds[1] as string)], nextCursor: null }
          : { items: [openTask(taskIds[0] as string)], nextCursor: "tasks-2" },
      ),
    };
    const reminders = {
      list: vi.fn(async (_userId: string, query: { cursor?: string }) =>
        query.cursor === "reminders-2"
          ? { items: [openReminder(reminderIds[1] as string)], nextCursor: null }
          : { items: [openReminder(reminderIds[0] as string)], nextCursor: "reminders-2" },
      ),
    };
    const result = await createTodayGlanceWiring(
      dependencies({ reminders, tasks } as never),
    ).glance(caller, "UTC", "request-pages");
    expect(tasks.list).toHaveBeenLastCalledWith(
      userId,
      expect.objectContaining({ cursor: "tasks-2" }),
      false,
      "UTC",
    );
    expect(reminders.list).toHaveBeenLastCalledWith(
      userId,
      expect.objectContaining({ cursor: "reminders-2" }),
    );
    expect(result.needsYou.map((item) => item.recordId).sort()).toEqual(
      [...taskIds, ...reminderIds].sort(),
    );
  });
});
