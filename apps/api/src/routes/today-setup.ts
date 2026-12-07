import { type Database, todayDashboardSettings } from "@personal-os/database";
import {
  TODAY_MORNING_DEFAULT_MINUTE,
  type TodaySetup,
  todayMorningBriefingUpdateSchema,
  todaySetupStepSchema,
} from "@personal-os/domain";
import { eq, sql } from "drizzle-orm";
import type { Hono } from "hono";
import type { AppEnv } from "../types.js";
import { parseBody, requireHuman, requireScope } from "./support.js";

type Store = Pick<Database, "select">;

async function readSetup(db: Store, userId: string): Promise<TodaySetup> {
  const [row] = await db
    .select()
    .from(todayDashboardSettings)
    .where(eq(todayDashboardSettings.userId, userId));
  return {
    morningBriefing: {
      enabled: row?.morningBriefingEnabled ?? true,
      minute: row?.morningMinute ?? TODAY_MORNING_DEFAULT_MINUTE,
    },
    status: row?.setupCompletedAt ? "completed" : row?.setupSeenAt ? "seen" : "not_started",
    agentOrderAskedAt: row?.agentOrderAskedAt?.toISOString() ?? null,
  };
}

/**
 * Today setup progress and the morning briefing setting. Both live on the account's Today settings
 * row so they hold across devices. Writes are the person's own; agents can read.
 */
export function registerTodaySetup(app: Hono<AppEnv>, db: Database, now: () => Date) {
  app.get("/v1/today/setup", requireScope("today:read"), async (c) =>
    c.json(await readSetup(db, c.get("principal").userId)),
  );

  app.patch("/v1/today/morning-briefing", requireHuman, async (c) => {
    const { userId } = c.get("principal");
    const change = await parseBody(c, todayMorningBriefingUpdateSchema);
    const set = {
      ...(change.enabled === undefined ? {} : { morningBriefingEnabled: change.enabled }),
      // The hour column keeps older readers (the Mail digest time) on the same morning.
      ...(change.minute === undefined
        ? {}
        : { morningMinute: change.minute, morningHour: Math.floor(change.minute / 60) }),
    };
    await db
      .insert(todayDashboardSettings)
      .values({
        userId,
        morningMinute: TODAY_MORNING_DEFAULT_MINUTE,
        morningHour: Math.floor(TODAY_MORNING_DEFAULT_MINUTE / 60),
        ...set,
      })
      .onConflictDoUpdate({ target: todayDashboardSettings.userId, set });
    return c.json(await readSetup(db, userId));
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
      .values({
        userId,
        morningMinute: TODAY_MORNING_DEFAULT_MINUTE,
        morningHour: Math.floor(TODAY_MORNING_DEFAULT_MINUTE / 60),
        ...values,
      })
      .onConflictDoUpdate({ target: todayDashboardSettings.userId, set });
    return c.json(await readSetup(db, userId));
  });
}
