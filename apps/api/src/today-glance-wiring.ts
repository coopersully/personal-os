import type { Database } from "@personal-os/database";
import type { createAgentAccountService } from "./agent-account-service.js";
import type { createCalendarService } from "./calendar-service.js";
import { AppError } from "./errors.js";
import type { createFinanceGlanceService } from "./finance/glance-service.js";
import type { createFinanceService } from "./finance-service.js";
import type { createMailService } from "./mail-service.js";
import { listPendingScheduleProposals } from "./routes/schedule-proposals.js";
import type { createTaskWorkspaceService } from "./task-workspace-service.js";
import { createTodayGlanceService } from "./today-glance-service.js";
import type { RequestLog } from "./types.js";

export type TodayGlanceWiringDependencies = {
  db: Database;
  now: () => Date;
  log?: ((entry: RequestLog) => void) | undefined;
  agentAccounts: Pick<ReturnType<typeof createAgentAccountService>, "list">;
  calendar: Pick<ReturnType<typeof createCalendarService>, "list" | "listEvents">;
  financeGlance: Pick<ReturnType<typeof createFinanceGlanceService>, "getFinanceGlance">;
  finances: Pick<ReturnType<typeof createFinanceService>, "listFinanceAccounts">;
  mail: Pick<ReturnType<typeof createMailService>, "glance" | "listSetupContext">;
  taskWorkspace: Pick<ReturnType<typeof createTaskWorkspaceService>, "dailyChecklist">;
  /** Replaced in tests; defaults to the pending proposal queue in PostgreSQL. */
  listScheduleDecisions?: Parameters<typeof createTodayGlanceService>[0]["listScheduleDecisions"];
};

/**
 * Adapts each workspace's own service to the Today glance. Today owns no records and no policy
 * here: every read goes through the owning workspace, and the glance service decides coverage.
 */
export function createTodayGlanceWiring(dependencies: TodayGlanceWiringDependencies) {
  const { agentAccounts, calendar, db, finances, log, mail, taskWorkspace } = dependencies;
  return createTodayGlanceService({
    agentConnected: async (principal) =>
      principal.actorType === "agent" ||
      (await agentAccounts.list(principal)).connections.some((connection) => connection.active),
    financeGlance: (userId) => dependencies.financeGlance.getFinanceGlance(userId),
    listCalendars: (userId) => calendar.list(userId),
    listEvents: (userId, range) => calendar.listEvents(userId, range),
    // Only accounts in planning: an account excluded from planning is not part of the claim.
    listFinanceAccounts: async (userId) =>
      (await finances.listFinanceAccounts(userId, { includeExcluded: false })).accounts,
    listMailAccounts: async (userId) =>
      (await mail.listSetupContext(userId)).accounts.map((account) => ({
        health: account.health.state,
        lastSyncedAt: account.lastSyncedAt,
      })),
    listTasks: taskWorkspace.dailyChecklist,
    listScheduleDecisions:
      dependencies.listScheduleDecisions ??
      ((userId, workspace) =>
        listPendingScheduleProposals(db, userId, workspace, dependencies.now())),
    mailGlance: (userId) => mail.glance(userId),
    now: dependencies.now,
    // The response is still 200: the log records the source's outcome, not an HTTP status.
    observeSourceFailure: (entry) =>
      log?.({
        durationMs: entry.durationMs,
        errorName: entry.error instanceof Error ? entry.error.name : "UnknownError",
        ...(entry.error instanceof AppError ? { errorCode: entry.error.code } : {}),
        event: "today_glance_source_failed",
        method: "GET",
        path: "/v1/today/glance",
        requestId: entry.requestId,
        source: entry.source,
        sourceOutcome: "failed",
        status: 200,
      }),
  });
}
