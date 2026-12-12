import { randomUUID } from "node:crypto";
import type { Database } from "@personal-os/database";
import { morningBriefingBody } from "@personal-os/domain";
import { sql } from "drizzle-orm";
import type { createTodayGlanceService } from "./today-glance-service.js";

type TodayGlanceService = ReturnType<typeof createTodayGlanceService>;

/**
 * What the morning briefing read found:
 * - `ready`: the body to send.
 * - `not_set_up`: no workspace is set up yet; the delivery is suppressed.
 * - `setup_unknown`: the set-up check itself failed or ran out of time. Unknown means "not yet",
 *   never "set up", so nothing is sent; the delivery retries within the morning's window.
 *
 * A failed or timed-out glance read rejects instead: the caller then says plainly that nohmi
 * couldn't check the day, because the person is known to be set up.
 */
export type TodayBriefingRead =
  | { status: "ready"; body: string }
  | { status: "not_set_up" }
  | { status: "setup_unknown" };

/** A glance with no connected source has no body: it is treated as not set up. */
export function briefingRead(body: string | null): TodayBriefingRead {
  return body === null ? { status: "not_set_up" } : { status: "ready", body };
}

/** Whether Tasks/Reminders holds any record for the person, open or done, outside the trash. */
export async function hasCommitmentRecords(db: Pick<Database, "execute">, userId: string) {
  const result = await db.execute<{ found: boolean }>(
    sql`SELECT EXISTS(SELECT 1 FROM reminders WHERE user_id=${userId} AND deleted_at IS NULL) AS found`,
  );
  return result.rows[0]?.found === true;
}

/**
 * Rejects once the signal aborts. The service also stops starting new source reads, but a query
 * already in flight keeps its pool connection until it finishes; its result is ignored.
 */
function bounded<T>(read: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return read;
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason ?? new Error("The morning briefing read timed out."));
    if (signal.aborted) return abort();
    signal.addEventListener("abort", abort, { once: true });
    read.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

/**
 * The morning briefing, read as the account owner would see Today. Each read gets its own request
 * id (the caller's, so its own logs match); the user id never goes into it. `signal` bounds both reads so the caller's submission lease
 * cannot run out while it waits, and is passed into them so no new source read starts after it.
 */
export function createTodayBriefingBody(service: TodayGlanceService) {
  return async (
    userId: string,
    timeZone: string,
    signal?: AbortSignal,
    requestId: string = `morning-briefing-${randomUUID()}`,
  ): Promise<TodayBriefingRead> => {
    let setUp: boolean;
    try {
      setUp = await bounded(service.workspaceSetUp(userId, signal), signal);
    } catch {
      return { status: "setup_unknown" };
    }
    if (!setUp) return { status: "not_set_up" };
    const glance = await bounded(
      service.glance(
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
        requestId,
        "morning_briefing",
        signal,
      ),
      signal,
    );
    return briefingRead(morningBriefingBody(glance));
  };
}
