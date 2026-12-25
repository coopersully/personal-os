import {
  auditEvents,
  automationHostSchedules,
  type Database,
  todayDashboardSettings,
} from "@personal-os/database";
import {
  automationHostOwner,
  TODAY_MORNING_DEFAULT_MINUTE,
  type TodaySetup,
  type TodaySetupAgents,
  todayDecisionAlertsSchema,
  todayMorningBriefingUpdateSchema,
  todaySetupStepSchema,
  workspaceAgentKeys,
} from "@personal-os/domain";
import { and, eq, sql } from "drizzle-orm";
import type { Context, Hono } from "hono";
import { auditValues } from "../audit.js";
import { AppError } from "../errors.js";
import type { AppEnv, RequestLog } from "../types.js";
import { parseBody, personOrDirectedAgent, requireHuman, requireScope } from "./support.js";

type Store = Pick<Database, "select">;

/** Whether any workspace is set up, or null when that could not be checked. */
export type WorkspaceSetUp = (
  userId: string,
  requestId: string,
  request?: { method: string; path: string },
) => Promise<boolean | null>;

/**
 * Adapts the glance's set-up check to the route. A failed check is logged and reported as null,
 * which the app treats as "not yet", never as set up.
 */
export function workspaceSetUpSignal(
  check: (userId: string) => Promise<boolean>,
  log?: (entry: RequestLog) => void,
  clock: () => number = Date.now,
): WorkspaceSetUp {
  return async (userId, requestId, request = { method: "GET", path: "/v1/today/setup" }) => {
    const started = clock();
    try {
      return await check(userId);
    } catch (error) {
      log?.({
        durationMs: clock() - started,
        errorName: error instanceof Error ? error.name : "UnknownError",
        ...(error instanceof AppError ? { errorCode: error.code } : {}),
        event: "today_setup_signal_failed",
        method: request.method,
        path: request.path,
        requestId,
        status: 503,
      });
      return null;
    }
  };
}

/** Which registry agents have an active hourly automation for this account. */
export async function addedAgents(db: Store, userId: string): Promise<TodaySetupAgents> {
  const rows = await db
    .select({ schedule: automationHostSchedules.schedule })
    .from(automationHostSchedules)
    .where(
      and(
        eq(automationHostSchedules.userId, userId),
        sql`${automationHostSchedules.schedule}->>'state' = 'active'`,
      ),
    );
  const added = Object.fromEntries(
    workspaceAgentKeys.map((key) => [key, false]),
  ) as TodaySetupAgents;
  for (const { schedule } of rows) {
    const owner = automationHostOwner(schedule);
    if (owner && owner !== "texting") added[owner] = true;
  }
  return added;
}

async function readSetup(
  db: Store,
  userId: string,
  workspaceSetUp: Promise<boolean | null>,
): Promise<TodaySetup> {
  const [[row], setUp, agents] = await Promise.all([
    db.select().from(todayDashboardSettings).where(eq(todayDashboardSettings.userId, userId)),
    workspaceSetUp,
    addedAgents(db, userId),
  ]);
  return {
    morningBriefing: {
      enabled: row?.morningBriefingEnabled ?? true,
      minute: row?.morningMinute ?? TODAY_MORNING_DEFAULT_MINUTE,
    },
    decisionAlerts: { enabled: row?.decisionAlertsEnabled ?? false },
    status: row?.setupCompletedAt ? "completed" : row?.setupSeenAt ? "seen" : "not_started",
    agentOrderAskedAt: row?.agentOrderAskedAt?.toISOString() ?? null,
    workspaceSetUp: setUp,
    agents,
  };
}

/**
 * Today setup progress and the morning briefing setting. Both live on the account's Today settings
 * row so they hold across devices. An agent the person directs can change the settings; the setup
 * steps are the person's own.
 */
export function registerTodaySetup(
  app: Hono<AppEnv>,
  db: Database,
  now: () => Date,
  workspaceSetUp: WorkspaceSetUp,
) {
  const read = (c: Context<AppEnv>, userId: string) =>
    readSetup(
      db,
      userId,
      // The writes reread after saving, so log the request that actually ran the check.
      workspaceSetUp(userId, c.get("requestId"), { method: c.req.method, path: c.req.path }),
    );
  app.get("/v1/today/setup", requireScope("today:read"), async (c) =>
    c.json(await read(c, c.get("principal").userId)),
  );

  const saveSettings = (
    c: Context<AppEnv>,
    set: Partial<typeof todayDashboardSettings.$inferInsert>,
  ) =>
    db.transaction(async (tx) => {
      const principal = c.get("principal");
      const { userId } = principal;
      await tx
        .insert(todayDashboardSettings)
        .values({ userId, morningMinute: TODAY_MORNING_DEFAULT_MINUTE, ...set })
        .onConflictDoUpdate({ target: todayDashboardSettings.userId, set });
      await tx.insert(auditEvents).values(
        auditValues({
          action: "today.settings_updated",
          after: set,
          before: null,
          entityId: userId,
          entityType: "today_settings",
          principal,
          requestId: c.get("requestId"),
        }),
      );
    });
  const settingsAccess = personOrDirectedAgent("today:read", "today:publish");
  app.patch("/v1/today/morning-briefing", settingsAccess, async (c) => {
    const { userId } = c.get("principal");
    const change = await parseBody(c, todayMorningBriefingUpdateSchema);
    const set = {
      ...(change.enabled === undefined ? {} : { morningBriefingEnabled: change.enabled }),
      // Only the briefing's own minute changes; `morning_hour` (the dashboard and Mail digest
      // hour) is a separate setting and is never written here.
      ...(change.minute === undefined ? {} : { morningMinute: change.minute }),
    };
    await saveSettings(c, set);
    return c.json(await read(c, userId));
  });

  app.patch("/v1/today/decision-alerts", settingsAccess, async (c) => {
    const { userId } = c.get("principal");
    const { enabled } = await parseBody(c, todayDecisionAlertsSchema);
    const set = { decisionAlertsEnabled: enabled };
    await saveSettings(c, set);
    return c.json(await read(c, userId));
  });

  app.post("/v1/today/setup", requireHuman, async (c) => {
    const { userId } = c.get("principal");
    const { step } = await parseBody(c, todaySetupStepSchema);
    const at = now();
    // Each step records its first time only, so a replay or a second device changes nothing.
    const values =
      step === "seen"
        ? { setupSeenAt: at }
        : step === "completed"
          ? { setupSeenAt: at, setupCompletedAt: at }
          : { agentOrderAskedAt: at };
    const set =
      step === "seen"
        ? { setupSeenAt: sql`COALESCE(${todayDashboardSettings.setupSeenAt}, ${at})` }
        : step === "completed"
          ? {
              setupSeenAt: sql`COALESCE(${todayDashboardSettings.setupSeenAt}, ${at})`,
              setupCompletedAt: sql`COALESCE(${todayDashboardSettings.setupCompletedAt}, ${at})`,
            }
          : {
              agentOrderAskedAt: sql`COALESCE(${todayDashboardSettings.agentOrderAskedAt}, ${at})`,
            };
    await db
      .insert(todayDashboardSettings)
      .values({ userId, morningMinute: TODAY_MORNING_DEFAULT_MINUTE, ...values })
      .onConflictDoUpdate({ target: todayDashboardSettings.userId, set });
    return c.json(await read(c, userId));
  });
}
