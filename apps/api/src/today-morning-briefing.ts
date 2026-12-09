import { randomUUID } from "node:crypto";
import type { Database } from "@personal-os/database";
import { morningBriefingBody } from "@personal-os/domain";
import { sql } from "drizzle-orm";
import type { createTodayGlanceService } from "./today-glance-service.js";

type TodayGlanceService = ReturnType<typeof createTodayGlanceService>;

/** Whether Tasks/Reminders holds any record for the person, open or done, outside the trash. */
export async function hasCommitmentRecords(db: Pick<Database, "execute">, userId: string) {
  const result = await db.execute<{ found: boolean }>(
    sql`SELECT EXISTS(SELECT 1 FROM reminders WHERE user_id=${userId} AND deleted_at IS NULL) AS found`,
  );
  return result.rows[0]?.found === true;
}

/**
 * The morning briefing text, read as the account owner would see Today, or null before any
 * workspace is set up. Each read gets its own request id; the user id never goes into it.
 */
export function createTodayBriefingBody(service: TodayGlanceService) {
  return async (userId: string, timeZone: string): Promise<string | null> => {
    if (!(await service.workspaceSetUp(userId))) return null;
    return morningBriefingBody(
      await service.glance(
        {
          actorId: userId,
          actorType: "user",
          scopes: new Set([
            "tasks:read",
            "reminders:read",
            "calendar:read",
            "mail:read",
            "finances:read",
          ]),
          userId,
        },
        timeZone,
        `morning-briefing-${randomUUID()}`,
        "morning_briefing",
      ),
    );
  };
}
