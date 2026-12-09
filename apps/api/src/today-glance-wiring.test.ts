import type { Database } from "@personal-os/database";
import { accessScopeSchema, type FinanceAccount } from "@personal-os/domain";
import { describe, expect, it, vi } from "vitest";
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
      listSetupContext: vi.fn(async () => ({ accounts: [] })),
      needsReplyThreads: vi.fn(async () => []),
      ruleSummary: vi.fn(async () => ({ handledToday: 0, needReply: 0 })),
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
});
