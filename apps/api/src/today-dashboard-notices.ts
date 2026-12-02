import {
  type Database,
  notificationPreferences,
  todayDashboardNotices,
  users,
} from "@personal-os/database";
import {
  defaultNotificationPreferences,
  isNotificationQuietAt,
  localDateAt,
  localDateToIso,
  notificationPreferencesSchema,
} from "@personal-os/domain";
import { and, asc, eq, lte } from "drizzle-orm";
import { AppError } from "./errors.js";
import { textingAgentAuthority } from "./texting-agent-authority.js";
import type { createTextingService } from "./texting-service.js";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Notice = typeof todayDashboardNotices.$inferSelect;
export type DashboardNotifier = (
  tx: Tx,
  userId: string,
  kind: Notice["kind"],
  date: string,
  revision: number,
) => Promise<void>;
export const dashboardNoticeBodies = {
  morning: "Good morning. Your dashboard is ready.",
  weekly: "Good morning. Your Sunday check-in and today's dashboard are ready.",
  plans_changed: "Your plans changed. Open Today to review the update.",
} as const;

export function createDashboardNotices(options: {
  db: Database;
  now: () => Date;
  enabled: () => boolean;
  texting: Pick<ReturnType<typeof createTextingService>, "sendNotification">;
}) {
  const { db, now, enabled } = options;
  async function preferences(tx: Tx, userId: string) {
    const row = await tx.query.notificationPreferences.findFirst({
      where: and(
        eq(notificationPreferences.userId, userId),
        eq(notificationPreferences.scope, "global"),
      ),
    });
    if (!row) return defaultNotificationPreferences;
    return notificationPreferencesSchema.safeParse(row.preferences).data;
  }
  const enqueue: DashboardNotifier = async (tx, userId, kind, date, revision) => {
    if (!enabled()) return;
    const authority = await textingAgentAuthority(tx, userId, now());
    if (
      authority.connection?.state !== "active" ||
      authority.readiness !== "ready" ||
      !(await preferences(tx, userId))?.enabled
    )
      return;
    await tx
      .insert(todayDashboardNotices)
      .values({
        userId,
        kind,
        date,
        revision,
        connectionId: authority.connection.id,
        consentEpoch: authority.connection.consentEpoch,
        nextAttemptAt: now(),
      })
      .onConflictDoNothing();
  };

  async function dispatch(continuing: () => boolean) {
    if (!enabled() || !continuing()) return;
    const due = await db
      .select()
      .from(todayDashboardNotices)
      .where(
        and(
          eq(todayDashboardNotices.state, "pending"),
          lte(todayDashboardNotices.nextAttemptAt, now()),
        ),
      )
      .orderBy(asc(todayDashboardNotices.nextAttemptAt), asc(todayDashboardNotices.id))
      .limit(25);
    for (const notice of due) {
      if (!enabled() || !continuing()) break;
      const pending = and(
        eq(todayDashboardNotices.id, notice.id),
        eq(todayDashboardNotices.state, "pending"),
        lte(todayDashboardNotices.nextAttemptAt, now()),
      );
      try {
        await options.texting.sendNotification(notice.userId, async (tx, connection) => {
          if (!enabled() || !continuing()) return null;
          // sendNotification already holds the owner and consent locks. Recheck the due row
          // here so concurrent workers share exactly one durable SMS submission identity.
          const [current] = await tx
            .select()
            .from(todayDashboardNotices)
            .where(pending)
            .for("update");
          if (!current) return null;
          const owner = await tx.query.users.findFirst({
            columns: { planningTimezone: true },
            where: eq(users.id, notice.userId),
          });
          const authority = await textingAgentAuthority(tx, notice.userId, now());
          const pref = await preferences(tx, notice.userId);
          const zone = owner?.planningTimezone;
          const instant = now();
          if (
            !zone ||
            authority.readiness !== "ready" ||
            !pref?.enabled ||
            connection.id !== notice.connectionId ||
            connection.consentEpoch !== notice.consentEpoch ||
            notice.date !== localDateToIso(localDateAt(instant, zone))
          ) {
            await tx
              .update(todayDashboardNotices)
              .set({ state: "suppressed", nextAttemptAt: null })
              .where(pending);
            return null;
          }
          if (isNotificationQuietAt(pref, instant, zone)) {
            await tx
              .update(todayDashboardNotices)
              .set({ nextAttemptAt: new Date(instant.getTime() + 60_000) })
              .where(pending);
            return null;
          }
          return {
            body: dashboardNoticeBodies[notice.kind],
            queued: async (messageId) => {
              await tx
                .update(todayDashboardNotices)
                .set({ state: "submitted", messageId, nextAttemptAt: null })
                .where(pending);
            },
          };
        });
      } catch (error) {
        // A provider failure after commit leaves state=submitted and its message receipt owns
        // the outcome. Only a failure before that commit can schedule another submission.
        const revoked = error instanceof AppError && error.code === "forbidden";
        const failures = notice.failures + 1;
        const exhausted = failures >= 3;
        await db
          .update(todayDashboardNotices)
          .set({
            failures,
            state: revoked ? "suppressed" : exhausted ? "failed" : "pending",
            nextAttemptAt:
              revoked || exhausted ? null : new Date(now().getTime() + failures * 60_000),
          })
          .where(pending);
      }
    }
  }
  return { enqueue, dispatch };
}
