import { type Database, todayDashboardDays, users } from "@personal-os/database";
import { localDateAt, localDateToIso } from "@personal-os/domain";
import { and, eq } from "drizzle-orm";
import type { createAgentAccountService } from "./agent-account-service.js";
import type { createCalendarService } from "./calendar-service.js";
import { activeCoordinator } from "./coordinator-grant.js";
import { AppError } from "./errors.js";
import type { createFinanceGlanceService } from "./finance/glance-service.js";
import type { createFinancePaydayService } from "./finance/payday-service.js";
import type { createFinanceService } from "./finance-service.js";
import type { createMailService } from "./mail-service.js";
import type { createReminderService } from "./reminder-service.js";
import type { createTaskService } from "./task-service.js";
import { listTodayChoices } from "./today-choices.js";
import { collectPages, createTodayGlanceService } from "./today-glance-service.js";
import { hasCommitmentRecords } from "./today-morning-briefing.js";
import type { RequestLog } from "./types.js";

export type TodayGlanceWiringDependencies = {
  db: Database;
  now: () => Date;
  log?: ((entry: RequestLog) => void) | undefined;
  agentAccounts: Pick<ReturnType<typeof createAgentAccountService>, "list">;
  calendar: Pick<ReturnType<typeof createCalendarService>, "list" | "listEvents">;
  financeGlance: Pick<ReturnType<typeof createFinanceGlanceService>, "getFinanceGlance">;
  payday?: Pick<ReturnType<typeof createFinancePaydayService>, "read">;
  finances: Pick<ReturnType<typeof createFinanceService>, "listFinanceAccounts">;
  mail: Pick<ReturnType<typeof createMailService>, "glance" | "listSetupContext">;
  reminders: Pick<ReturnType<typeof createReminderService>, "list">;
  tasks: Pick<ReturnType<typeof createTaskService>, "list">;
  /** Replaced in tests; defaults to the pending proposal queue in PostgreSQL. */
  listScheduleDecisions?: Parameters<typeof createTodayGlanceService>[0]["listScheduleDecisions"];
};

/** Mail's contract names only connected providers, but a stored account can also be local. */
const isLocalProvider = (provider: string) => provider === "local";

/**
 * Adapts each workspace's own service to the Today glance. Today owns no records and no policy
 * here: every read goes through the owning workspace, and the glance service decides coverage.
 */
export function createTodayGlanceWiring(dependencies: TodayGlanceWiringDependencies) {
  const { agentAccounts, calendar, db, finances, log, mail, payday, reminders, tasks } =
    dependencies;
  // Put-off choices and the coordinator's order are saved under the account's own day, whatever
  // clock the glance is read on.
  const homeZone = async (userId: string) => {
    const [owner] = await db
      .select({ timeZone: users.planningTimezone })
      .from(users)
      .where(eq(users.id, userId));
    if (!owner) throw new AppError("not_found", "Account unavailable.");
    return owner.timeZone;
  };
  return createTodayGlanceService({
    coordinator: async (principal, at) => {
      const date = localDateToIso(localDateAt(at, await homeZone(principal.userId)));
      const [day] = await db
        .select({ composition: todayDashboardDays.composition })
        .from(todayDashboardDays)
        .where(
          and(eq(todayDashboardDays.userId, principal.userId), eq(todayDashboardDays.date, date)),
        );
      const { ranking, day: written } = day?.composition ?? {};
      if (!(await activeCoordinator(db, principal, at, ranking?.scheduleId))) return null;
      // A sentence outlives neither its writer nor a coordinator that was turned off.
      const current =
        written &&
        (written.scheduleId === ranking?.scheduleId ||
          (await activeCoordinator(db, principal, at, written.scheduleId)));
      return { rows: ranking?.rows ?? [], ...(current ? { day: written } : {}) };
    },
    agentConnected: async (principal) =>
      principal.actorType === "agent" ||
      (await agentAccounts.list(principal)).connections.some((connection) => connection.active),
    financeGlance: (userId) => dependencies.financeGlance.getFinanceGlance(userId),
    ...(payday ? { payday: (userId: string) => payday.read(userId) } : {}),
    hasCommitmentRecords: (userId) => hasCommitmentRecords(db, userId),
    listCalendars: (userId) => calendar.list(userId),
    listEvents: (userId, range) => calendar.listEvents(userId, range),
    // Only accounts in planning: an account excluded from planning is not part of the claim.
    listFinanceAccounts: async (userId) =>
      (await finances.listFinanceAccounts(userId, { includeExcluded: false })).accounts,
    // Mail's own read capability wins over the sync time: a lost read grant needs reconnection
    // and an unavailable read means Mail itself calls the account's history stale.
    listMailAccounts: async (userId) =>
      (await mail.listSetupContext(userId)).accounts.map((account) => ({
        health: account.capabilities?.read === "reconnect" ? "reconnect" : account.health.state,
        lastSyncedAt: account.lastSyncedAt,
        ownerStale: account.capabilities?.read === "unavailable",
        local: isLocalProvider(account.provider),
      })),
    listReminders: async (userId, dueBefore, signal) =>
      (
        await collectPages(
          (cursor) =>
            reminders.list(userId, {
              completed: false,
              dueBefore,
              limit: 100,
              ...(cursor ? { cursor } : {}),
            }),
          signal,
        )
      ).map((reminder) => ({
        dueAt: reminder.dueAt,
        id: reminder.id,
        kind: "reminder" as const,
        scheduledAt: null,
        title: reminder.title,
      })),
    listScheduleDecisions:
      dependencies.listScheduleDecisions ??
      (async (userId, workspace, at) =>
        listTodayChoices(db, userId, workspace, at, await homeZone(userId))),
    listTasks: async (userId, zone, signal) =>
      (
        await collectPages(
          (cursor) =>
            tasks.list(
              userId,
              { limit: 100, view: "today", ...(cursor ? { cursor } : {}) },
              false,
              zone,
            ),
          signal,
        )
      )
        .filter((task) => task.lifecycle === "open" && task.deletedAt === null)
        .map((task) => ({
          dueAt: task.dueAt,
          id: task.id,
          kind: "task" as const,
          scheduledAt: task.scheduledAt,
          title: task.title,
          workDay: task.workDay,
        })),
    // One page is enough: it starts with tomorrow, and Today shows a few rows of it.
    listUpcomingTasks: async (userId, zone) =>
      (await tasks.list(userId, { limit: 100, view: "upcoming" }, false, zone)).items
        .filter((task) => task.lifecycle === "open" && task.deletedAt === null)
        .map((task) => ({
          dueAt: task.dueAt,
          id: task.id,
          kind: "task" as const,
          scheduledAt: task.scheduledAt,
          title: task.title,
        })),
    mailGlance: (userId) => mail.glance(userId, {}, "deadline"),
    now: dependencies.now,
    // The response is still 200: the log records the source's outcome, not an HTTP status.
    observeSourceFailure: (entry) =>
      log?.({
        durationMs: entry.durationMs,
        errorName: entry.error instanceof Error ? entry.error.name : "UnknownError",
        ...(entry.error instanceof AppError ? { errorCode: entry.error.code } : {}),
        // A background briefing read is not a person's request; keep the two apart in logs.
        ...(entry.origin === "morning_briefing"
          ? {
              event: "today_briefing_source_failed" as const,
              method: "SCHEDULER",
              path: "/internal/native-push/today-briefing",
            }
          : {
              event: "today_glance_source_failed" as const,
              method: "GET",
              path: "/v1/today/glance",
            }),
        requestId: entry.requestId,
        source: entry.source,
        sourceOutcome: "failed",
        status: 200,
      }),
  });
}
