import { type Database, workspaceDecisionDeferrals } from "@personal-os/database";
import {
  DAY_CLOSING_WINDOW_MS,
  localDateAt,
  localDateToIso,
  type ScheduleProposal,
  scheduleActBy,
} from "@personal-os/domain";
import { and, eq, sql } from "drizzle-orm";
import { listPendingScheduleProposals } from "./routes/schedule-proposals.js";

/** Today's open schedule choices for one workspace, without those put off until tomorrow. */
export async function listTodayChoices(
  db: Database,
  userId: string,
  workspace: "tasks" | "calendar",
  at: Date,
  /** The account's planning zone, which the put-off day was saved in; never the phone's. */
  homeZone: string,
): Promise<ScheduleProposal[]> {
  const pending = await listPendingScheduleProposals(db, userId, workspace, at);
  if (!pending.length) return pending;
  // Show later applies to this planning day and revision only. Undo reopens
  // the same proposal ID with a new revision.
  const date = localDateToIso(localDateAt(at, homeZone));
  const rows = await db
    .select({
      id: workspaceDecisionDeferrals.id,
      revision: workspaceDecisionDeferrals.revision,
    })
    .from(workspaceDecisionDeferrals)
    .where(
      and(
        eq(workspaceDecisionDeferrals.userId, userId),
        eq(workspaceDecisionDeferrals.workspace, workspace),
        eq(workspaceDecisionDeferrals.planningDate, date),
      ),
    );
  const deferred = new Map(rows.map((row) => [row.id, row.revision]));
  return pending.filter((choice) => deferred.get(choice.id) !== (choice.decisionRevision ?? "1"));
}

/** Choices still open whose last useful moment falls inside the closing window. */
export async function listClosingChoices(
  db: Database,
  userId: string,
  at: Date,
  zone: string,
): Promise<string[]> {
  const queues = await Promise.all(
    (["calendar", "tasks"] as const).map((workspace) =>
      listTodayChoices(db, userId, workspace, at, zone),
    ),
  );
  return queues.flat().flatMap((choice) => {
    const left = Date.parse(scheduleActBy(choice, at)) - at.getTime();
    return left > 0 && left <= DAY_CLOSING_WINDOW_MS ? [choice.id] : [];
  });
}

/**
 * People who asked for the alert, have an iPhone to get it, and hold a pending choice that may
 * close soon and was never alerted. SQL only narrows; `listClosingChoices` decides.
 */
export async function closingAlertCandidates(
  db: Pick<Database, "execute">,
  at: Date,
  after: string | null,
  limit: number,
) {
  const start = at.toISOString();
  const end = new Date(at.getTime() + DAY_CLOSING_WINDOW_MS).toISOString();
  const closes = (field: "scheduledAt" | "previousAt") =>
    sql`((p.proposal->>${field}::text)::timestamptz > ${start}::timestamptz AND (p.proposal->>${field}::text)::timestamptz <= ${end}::timestamptz)`;
  const result = await db.execute<{ userId: string; zone: string }>(sql`
    SELECT u.id::text AS "userId", u.planning_timezone AS zone FROM users u
    JOIN today_dashboard_settings s ON s.user_id=u.id AND s.decision_alerts_enabled
    WHERE ${after ? sql`u.id::text > ${after}` : sql`true`}
      AND EXISTS(SELECT 1 FROM native_push_devices d JOIN sessions se ON se.id=d.session_id
        WHERE d.user_id=u.id AND (d.finance_enabled OR d.mail_enabled)
          AND d.enrolled_at<=${start}::timestamptz AND se.expires_at>${start}::timestamptz)
      AND EXISTS(SELECT 1 FROM workspace_schedule_proposals p
        WHERE p.user_id=u.id AND p.status='pending'
          AND (${closes("scheduledAt")} OR ${closes("previousAt")})
          AND NOT EXISTS(SELECT 1 FROM native_push_events e
            WHERE e.user_id=p.user_id AND e.source_type='today_decision' AND e.source_id=p.id))
    ORDER BY u.id::text LIMIT ${limit}
  `);
  return result.rows;
}
