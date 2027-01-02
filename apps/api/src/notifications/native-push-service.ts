import { randomUUID } from "node:crypto";
import {
  type Database,
  desktopMailActivity,
  financeAgentActionReviews,
  financeChatMessages,
  financeContextualQuestions,
  financeReviewCases,
  mailMessages,
  mailWorkspaceSettings,
  nativePushCharges,
  nativePushDeliveries,
  nativePushDevices,
  nativePushEvents,
  notificationPreferences,
  reminders,
  sessions,
  todayDashboardSettings,
  users,
  workspaceMaintenanceRuns,
} from "@personal-os/database";
import {
  type ConnectionProblemWorkspace,
  connectionAlertBody,
  decisionAlertBody,
  defaultNotificationPreferences,
  eventAlertBody,
  hasFullAccess,
  morningBriefingDueDate,
  type NativePushDeviceInput,
  type NativePushDeviceRegistration,
  type NativePushEventDestination,
  type NativePushEventDetail,
  type NativePushPhone,
  type NativePushPhoneInput,
  nativePushDeviceInputSchema,
  TODAY_MORNING_DEFAULT_MINUTE,
  type WorkspaceAlerts,
  type WorkspaceAppId,
  waitingDecisionsBody,
  workspaceAppNames,
} from "@personal-os/domain";
import { and, asc, desc, eq, gt, gte, inArray, lte, ne, notInArray, sql } from "drizzle-orm";
import {
  type FoundConnectionProblem,
  findConnectionProblems,
} from "../connectors/connection-problems.js";
import { AppError } from "../errors.js";
import { decryptJson, encryptJson, hashToken } from "../security.js";
import { stillDue } from "../tasks/due-tasks.js";
import type { TodayBriefingRead } from "../today/morning-briefing.js";
import type { Principal, RequestLog } from "../types.js";
import { sealAlertSender } from "./alert-sender.js";
import {
  alertDevices,
  appsOnPhone,
  connectionApp,
  handToNohmi,
  ownAlertsOn,
  type PushDevice,
  pushTopic,
} from "./native-push-apps.js";
import type {
  ApnsConfig,
  NativePushBadgeTransport,
  NativePushFilterCriteria,
  NativePushTransport,
  NativePushWorkspace,
} from "./native-push-transport.js";
import {
  alertChosen,
  DECISION_ALERT_GAP_MS,
  type DecisionSource,
  decisionsWorkspace,
  deviceBadge,
  readWorkspaceAlerts,
  waitingDecisions,
  workspaceOpen,
} from "./workspace-alerts.js";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Store = Pick<Database, "delete" | "insert" | "select" | "execute">;

// `criteria` lets an iPhone Focus hold some Mail pushes back on the device. Keep the values in
// step with MailFocus.swift in the iPhone widgets.
const mailAlerts = {
  mail_chat: {
    column: mailWorkspaceSettings.notifyAgentReply,
    body: "Your Mail agent replied.",
    ownBody: "Your agent replied.",
    criteria: "mail.agent",
  },
  mail_message: {
    column: mailWorkspaceSettings.notifyNewMail,
    body: "You have new mail.",
    ownBody: "You have new mail.",
    criteria: "mail.new",
  },
  mail_reply: {
    column: mailWorkspaceSettings.notifyAgentReply,
    body: "Your Mail reply was sent.",
    ownBody: "Your reply was sent.",
    criteria: "mail.agent",
  },
  mail_summary: {
    column: mailWorkspaceSettings.notifySummary,
    body: "Your inbox summary is ready.",
    ownBody: "Your inbox summary is ready.",
    criteria: "mail.summary",
  },
} as const satisfies Record<
  string,
  {
    column: unknown;
    body: string;
    /** In the workspace's own app, whose name goes without saying. */
    ownBody: string;
    criteria: NativePushFilterCriteria;
  }
>;
function mailAlert(source?: string) {
  return source && Object.hasOwn(mailAlerts, source)
    ? mailAlerts[source as keyof typeof mailAlerts]
    : undefined;
}
/** The daily morning briefing. Its source is the user and its revision is the local date. */
const TODAY_BRIEFING = "today_briefing";
/** A Today choice about to close. Its source is the proposal, so it can alert only once. */
const TODAY_DECISION = "today_decision";
/** A connection that stopped working. Its source is the connection; see connection-problems.ts. */
const CONNECTION = "connection_problem";
const isConnection = (source?: string) => source === CONNECTION;
/**
 * A task or reminder whose time came. Its source is the record and its revision that time. Only the
 * Tasks app gets these; nohmi schedules its own on the iPhone.
 */
const TASK_DUE = "task_due";
const isTaskDue = (source?: string) => source === TASK_DUE;
/**
 * An event about to start. Its source is the event and its revision when this occurrence starts. Only
 * the Calendar app gets these.
 */
const EVENT_SOON = "event_soon";
const isEvent = (source?: string) => source === EVENT_SOON;
/** An alert at a time the person chose, so neither quiet hours nor a busy day holds it back. */
const isTimed = (source?: string) => isTaskDue(source) || isEvent(source);
const isBriefing = (source?: string) => source === TODAY_BRIEFING;
const isToday = (source?: string) => isBriefing(source) || source === TODAY_DECISION;
/** How long after one alert the next of its kind may follow on the same iPhone. */
export const FINANCE_ALERT_GAP_MS = 60 * 60_000;
export const TODAY_ALERT_GAP_MS = 15 * 60_000;
export const CONNECTION_ALERT_GAP_MS = 15 * 60_000;
/** nohmi speaks for every workspace without an app of its own, so its alerts about them gather. */
export const NOHMI_DECISION_ALERT_GAP_MS = 4 * 60 * 60_000;
const decisionSources = [
  "mail_decisions",
  "tasks_decisions",
  "calendar_decisions",
  "notes_decisions",
] as const satisfies readonly DecisionSource[];
function alertGroup(
  event: { kind: string; sourceType: string },
  device: Pick<PushDevice, "app">,
  finances: WorkspaceAlerts,
) {
  if (decisionsWorkspace(event.sourceType))
    return {
      gap: device.app === "nohmi" ? NOHMI_DECISION_ALERT_GAP_MS : DECISION_ALERT_GAP_MS.soon,
      match: inArray(nativePushEvents.sourceType, decisionSources),
    };
  if (isConnection(event.sourceType))
    return {
      gap: CONNECTION_ALERT_GAP_MS,
      match: eq(nativePushEvents.sourceType, CONNECTION),
    };
  if (event.sourceType === TODAY_DECISION)
    return {
      gap: TODAY_ALERT_GAP_MS,
      match: inArray(nativePushEvents.sourceType, [TODAY_DECISION, TODAY_BRIEFING]),
    };
  if (event.kind === "attention" && !mailAlert(event.sourceType) && !isTimed(event.sourceType))
    return {
      gap: finances.decisions === "daily" ? DECISION_ALERT_GAP_MS.daily : FINANCE_ALERT_GAP_MS,
      match: and(
        eq(nativePushEvents.kind, "attention"),
        notInArray(nativePushEvents.sourceType, [
          TODAY_DECISION,
          CONNECTION,
          TASK_DUE,
          EVENT_SOON,
          ...decisionSources,
        ]),
      ),
    };
  return undefined;
}
/**
 * One alert speaks for everything of its kind that was already waiting when it went out, so those
 * are `covered` and never sent. Later news is never dropped for it: it must `wait` out the gap,
 * and the one alert that follows covers whatever gathered meanwhile. The morning briefing only
 * makes a closing choice wait, because its text may not have mentioned that choice.
 */
async function earlierAlert(
  tx: Store,
  event: typeof nativePushEvents.$inferSelect,
  device: PushDevice,
  finances: WorkspaceAlerts,
  at: Date,
): Promise<"covered" | "wait" | null> {
  const group = alertGroup(event, device, finances);
  if (!group) return null;
  const since = new Date(Math.min(event.createdAt.getTime(), at.getTime() - group.gap));
  const sent = await tx
    .select({ at: nativePushDeliveries.updatedAt, sourceType: nativePushEvents.sourceType })
    .from(nativePushDeliveries)
    .innerJoin(nativePushEvents, eq(nativePushEvents.id, nativePushDeliveries.eventId))
    .where(
      and(
        eq(nativePushDeliveries.deviceId, device.id),
        ne(nativePushDeliveries.eventId, event.id),
        // An unknown outcome may have reached the phone, so it counts as sent.
        inArray(nativePushDeliveries.state, ["accepted", "uncertain"]),
        gte(nativePushDeliveries.updatedAt, since),
        group.match,
      ),
    );
  if (sent.some((row) => !isBriefing(row.sourceType) && row.at >= event.createdAt))
    return "covered";
  return sent.some((row) => row.at.getTime() > at.getTime() - group.gap) ? "wait" : null;
}
/**
 * A failed Finance run (`r`) that needs nothing from the person: a newer run took over without
 * failing too, nohmi closed it to start fresh, or the person dismissed its proposal.
 */
export const failedRunHandled = sql`(r.status='failed_terminal' AND (
  EXISTS(SELECT 1 FROM workspace_maintenance_runs newer WHERE newer.user_id=r.user_id AND newer.domain=r.domain AND newer.status<>'failed_terminal' AND (newer.created_at,newer.id)>(r.created_at,r.id))
  OR COALESCE(r.settled_result->>'recovery','') IN ('superseded_by_manual_retry','superseded_blockers_cleared','superseded_by_successor','restart_with_current_evidence','restore_missing_evidence','needs_confirmation','restart_under_current_rulebook')
  OR COALESCE(r.last_safe_error->>'code','')='finance_maintenance_review_dismissed'))`;
/**
 * Whether the person already dealt with what this alert is about while it waited. Only sending
 * asks this: a tap on an alert that did go out still opens its record.
 */
async function handledSince(tx: Store, event: typeof nativePushEvents.$inferSelect) {
  const handled =
    event.sourceType === "maintenance_run"
      ? sql`SELECT 1 FROM workspace_maintenance_runs r WHERE r.id=${event.sourceId}::uuid AND r.user_id=${event.userId}::uuid AND ${failedRunHandled}`
      : event.sourceType === "mail_message"
        ? sql`SELECT 1 FROM mail_threads t WHERE t.id=${event.sourceId}::uuid AND t.user_id=${event.userId}::uuid AND (NOT t.unread OR NOT EXISTS(
            SELECT 1 FROM mailboxes m WHERE m.account_id=t.account_id AND m.role='inbox' AND m.deleted_at IS NULL AND t.remote_mailbox_ids ? m.remote_mailbox_id))`
        : undefined;
  if (!handled) return false;
  const result = await tx.execute<{ handled: boolean }>(sql`SELECT EXISTS(${handled}) AS handled`);
  return result.rows[0]?.handled === true;
}
const workspaceNames: Record<NativePushWorkspace, string> = {
  calendar: "Calendar",
  finances: "Finances",
  mail: "Mail",
  notes: "Notes",
  tasks: "Tasks",
  today: "Today",
};
function alertWorkspace(source: string): NativePushWorkspace {
  if (isToday(source)) return "today";
  return sourceWorkspace(source);
}
/** The workspace of an alert that is not Today's or about a connection, which may touch several. */
function sourceWorkspace(source: string | undefined): WorkspaceAppId {
  if (isTaskDue(source)) return "tasks";
  if (isEvent(source)) return "calendar";
  return decisionsWorkspace(source) ?? (mailAlert(source) ? "mail" : "finances");
}
/**
 * Who wrote the email a new-mail alert is about, or null when the alert should not name anyone:
 * it speaks for other waiting mail too, or the message is gone.
 */
async function alertSender(
  tx: Store,
  event: typeof nativePushEvents.$inferSelect,
  deviceId: string,
) {
  if (event.sourceType !== "mail_message") return null;
  const [other] = await tx
    .select({ id: nativePushEvents.id })
    .from(nativePushDeliveries)
    .innerJoin(nativePushEvents, eq(nativePushEvents.id, nativePushDeliveries.eventId))
    .where(
      and(
        eq(nativePushDeliveries.deviceId, deviceId),
        eq(nativePushDeliveries.state, "pending"),
        ne(nativePushDeliveries.eventId, event.id),
        eq(nativePushEvents.userId, event.userId),
        eq(nativePushEvents.sourceType, "mail_message"),
      ),
    )
    .limit(1);
  if (other) return null;
  const [message] = await tx
    .select({ from: mailMessages.from })
    .from(desktopMailActivity)
    .innerJoin(
      mailMessages,
      and(
        eq(mailMessages.threadId, desktopMailActivity.threadId),
        eq(mailMessages.remoteMessageId, desktopMailActivity.remoteMessageId),
      ),
    )
    .where(
      and(
        eq(desktopMailActivity.userId, event.userId),
        eq(desktopMailActivity.threadId, event.sourceId),
        sql`${desktopMailActivity.sequence} = ${event.sourceRevision}::bigint`,
      ),
    );
  return message?.from ?? null;
}
/** How long a claimed delivery owns its submission before a later pass calls it uncertain. */
const SUBMISSION_LEASE_MS = 60_000;
/**
 * How long the morning briefing may spend reading Today, well inside the submission lease so the
 * send still happens under a live claim. A read that runs out degrades like any failed read.
 */
export const MORNING_BRIEFING_READ_TIMEOUT_MS = 20_000;
const COULD_NOT_CHECK = "nohmi couldn't check your day. Open Today to try again.";
/** Pending Cooper's call: "exempt" sends at the chosen time; "wait" holds it until quiet hours end. */
export const MORNING_BRIEFING_QUIET_HOURS: "exempt" | "wait" = "exempt";
/** Whether the quiet window may hold this notification. Every other kind always waits. */
export function quietHoursHold(
  sourceType: string | undefined,
  morningBriefing: "exempt" | "wait" = MORNING_BRIEFING_QUIET_HOURS,
) {
  // The person chose the time a task is due or an event starts, like the briefing's.
  if (isTimed(sourceType)) return false;
  return !isBriefing(sourceType) || morningBriefing === "wait";
}
/** Any registered device (Finance or Mail opted in) has notifications allowed on that iPhone. */
function deviceAllows(source: string | undefined, device: PushDevice) {
  if (device.app !== "nohmi") return ownAlertsOn(device);
  if (isTimed(source)) return false;
  const workspace = sourceWorkspace(source);
  // Only Mail and Finances have a switch of their own in nohmi; any other needs just iOS's yes.
  if (isToday(source) || isConnection(source) || (workspace !== "mail" && workspace !== "finances"))
    return device.financeEnabled || device.mailEnabled;
  return workspace === "mail" ? device.mailEnabled : device.financeEnabled;
}
/**
 * What a device may show of the alerts already made out to it. A due alert or one for an event
 * reaches nohmi only when noTasks or noCalendar couldn't show it, so any registered nohmi may.
 */
const handedAllows = (source: string | undefined, device: PushDevice) =>
  device.app === "nohmi" && isTimed(source)
    ? device.financeEnabled || device.mailEnabled
    : deviceAllows(source, device);
/**
 * noTasks whose last due alert Apple refused, on an iPhone where nohmi takes no alerts from the server
 * and so couldn't have it instead. nohmi schedules them on the iPhone itself until one gets through.
 */
async function dueAlertsLost(tx: Store, device: PushDevice, phoneId: string) {
  if (device.app !== "tasks" || !ownAlertsOn(device)) return false;
  const [last] = await tx
    .select({ state: nativePushDeliveries.state })
    .from(nativePushDeliveries)
    .where(
      and(
        eq(nativePushDeliveries.deviceId, device.id),
        eq(nativePushDeliveries.deviceRevision, device.revision),
        inArray(nativePushDeliveries.state, ["accepted", "failed"]),
      ),
    )
    .orderBy(desc(nativePushDeliveries.updatedAt))
    .limit(1);
  if (last?.state !== "failed") return false;
  const [nohmi] = await tx
    .select()
    .from(nativePushDevices)
    .where(
      and(
        eq(nativePushDevices.installationId, phoneId),
        eq(nativePushDevices.userId, device.userId),
        eq(nativePushDevices.app, "nohmi"),
      ),
    );
  return !nohmi || !handedAllows("task_due", nohmi);
}
/** Today needs the whole account; Mail and Finance alerts need only their own workspace. */
async function workspaceGranted(tx: Store, userId: string, source: string | undefined) {
  const [owner] = await tx
    .select({ workspaces: users.workspaceGrants })
    .from(users)
    .where(eq(users.id, userId));
  if (!owner) return false;
  // The problems themselves are read only for the workspaces the account can open.
  if (isConnection(source)) return true;
  if (isToday(source)) return hasFullAccess(owner.workspaces);
  return workspaceOpen(owner.workspaces, sourceWorkspace(source));
}
/** The person's morning setting; an account without a settings row has the default (on). */
async function morningEnabled(tx: Store, userId: string) {
  const [settings] = await tx
    .select({ enabled: todayDashboardSettings.morningBriefingEnabled })
    .from(todayDashboardSettings)
    .where(eq(todayDashboardSettings.userId, userId));
  return settings?.enabled ?? true;
}
/** Off unless the person switched it on; there is no default alert for a closing choice. */
async function decisionAlertsEnabled(tx: Store, userId: string) {
  const [settings] = await tx
    .select({ enabled: todayDashboardSettings.decisionAlertsEnabled })
    .from(todayDashboardSettings)
    .where(eq(todayDashboardSettings.userId, userId));
  return settings?.enabled === true;
}
async function optedIn(
  tx: Store,
  userId: string,
  alert: (typeof mailAlerts)[keyof typeof mailAlerts],
) {
  const [prefs] = await tx
    .select({ enabled: alert.column })
    .from(mailWorkspaceSettings)
    .where(eq(mailWorkspaceSettings.userId, userId));
  return prefs?.enabled === true;
}
/** The workspace whose own app shows this alert, or null for one that is nohmi's alone. */
function alertApp(
  source: string | undefined,
  affected: readonly ConnectionProblemWorkspace[],
): WorkspaceAppId | null {
  if (isConnection(source)) return connectionApp(affected);
  if (isToday(source)) return null;
  return sourceWorkspace(source);
}
/**
 * The broken connections this app speaks for: its own, or for nohmi all that no other app does, and
 * `handed`, one that another app could not show.
 */
async function connectionProblemsFor(tx: Store, device: PushDevice, at: Date, handed: string) {
  const problems = await findConnectionProblems(tx, device.userId, at);
  if (device.app !== "nohmi")
    return problems.filter(({ workspaces }) => connectionApp(workspaces) === device.app);
  const own = new Set<string>(
    (await appsOnPhone(tx, device.userId, device.installationId)).map(({ app }) => app),
  );
  return problems.filter(
    ({ id, workspaces }) => id === handed || !own.has(connectionApp(workspaces) ?? ""),
  );
}
/**
 * "A task is due.", or how many are, with the others waiting for this iPhone that are still due:
 * `covers`, which this one alert speaks for.
 */
async function taskDueAlert(
  tx: Store,
  event: typeof nativePushEvents.$inferSelect,
  deviceId: string,
) {
  const waiting = await tx
    .select({ id: nativePushDeliveries.id, event: nativePushEvents })
    .from(nativePushDeliveries)
    .innerJoin(nativePushEvents, eq(nativePushEvents.id, nativePushDeliveries.eventId))
    .where(
      and(
        eq(nativePushDeliveries.deviceId, deviceId),
        eq(nativePushDeliveries.state, "pending"),
        ne(nativePushDeliveries.eventId, event.id),
        eq(nativePushEvents.sourceType, TASK_DUE),
      ),
    );
  const covers: string[] = [];
  for (const { id, event: other } of waiting)
    if (await stillDue(tx, other.userId, other.sourceId, other.sourceRevision)) covers.push(id);
  if (covers.length) return { body: `${covers.length + 1} tasks and reminders are due.`, covers };
  const [record] = await tx
    .select({ kind: reminders.kind })
    .from(reminders)
    .where(eq(reminders.id, event.sourceId));
  return { body: record?.kind === "task" ? "A task is due." : "A reminder is due.", covers };
}
/** The other events that start at the same time and still wait for this iPhone. */
async function eventAlert(
  tx: Store,
  event: typeof nativePushEvents.$inferSelect,
  deviceId: string,
  at: Date,
) {
  const waiting = await tx
    .select({ id: nativePushDeliveries.id })
    .from(nativePushDeliveries)
    .innerJoin(nativePushEvents, eq(nativePushEvents.id, nativePushDeliveries.eventId))
    .where(
      and(
        eq(nativePushDeliveries.deviceId, deviceId),
        eq(nativePushDeliveries.state, "pending"),
        ne(nativePushDeliveries.eventId, event.id),
        eq(nativePushEvents.sourceType, EVENT_SOON),
        eq(nativePushEvents.sourceRevision, event.sourceRevision),
      ),
    );
  return {
    body: eventAlertBody(event.sourceRevision, at, waiting.length + 1),
    covers: waiting.map(({ id }) => id),
  };
}
/**
 * The waiting decisions this app speaks for in an alert about `asks`: its own, or for nohmi those no
 * other app there does. nohmi also gets the alert that `asks`' own app could not show.
 */
async function decisionsFor(tx: Store, device: PushDevice, asks: WorkspaceAppId) {
  const choices = await readWorkspaceAlerts(tx, device.userId);
  const own = new Set<string>(
    device.app === "nohmi"
      ? (await appsOnPhone(tx, device.userId, device.installationId)).map(({ app }) => app)
      : [],
  );
  return waitingDecisions(tx, device.userId, (workspace) =>
    device.app === "nohmi"
      ? workspace === asks ||
        (workspace !== "finances" &&
          choices[workspace].decisions !== "off" &&
          !own.has(workspace) &&
          deviceAllows(`${workspace}_decisions`, device))
      : workspace === device.app,
  );
}
/** What a due alert that spoke for others is recorded under, so its tap opens the whole list. */
const coveredByTask = (eventId: string) => `covered_by_${eventId}`;
/** Caller supplies its transaction: a rolled-back reply cannot leave an orphan notification. */
export async function enqueueNativePushEvent(
  tx: Store,
  input: {
    userId: string;
    sourceId: string;
    kind: "reply" | "attention" | "activity";
    sourceType?:
      | keyof typeof mailAlerts
      | "conversation_message"
      | "maintenance_run"
      | "contextual_question"
      | "review_case"
      | "action_review"
      | typeof TODAY_BRIEFING
      | typeof TODAY_DECISION
      | typeof CONNECTION
      | typeof TASK_DUE
      | typeof EVENT_SOON
      | DecisionSource;
    sourceRevision: string;
    createdAt: Date;
  },
  /** For a broken connection, the workspaces that miss something. */
  affected: readonly ConnectionProblemWorkspace[] = [],
) {
  if (!(await workspaceGranted(tx, input.userId, input.sourceType))) return;
  const alert = mailAlert(input.sourceType);
  if (alert && !(await optedIn(tx, input.userId, alert))) return;
  if (isBriefing(input.sourceType) && !(await morningEnabled(tx, input.userId))) return;
  if (input.sourceType === TODAY_DECISION && !(await decisionAlertsEnabled(tx, input.userId)))
    return;
  const sourceType = input.sourceType ?? "conversation_message";
  if (!alertChosen({ kind: input.kind, sourceType }, await readWorkspaceAlerts(tx, input.userId)))
    return;
  const [inserted] = await tx
    .insert(nativePushEvents)
    .values({ ...input, sourceType })
    .onConflictDoNothing()
    .returning();
  if (!inserted) return;
  const devices = await tx
    .select()
    .from(nativePushDevices)
    .innerJoin(sessions, eq(sessions.id, nativePushDevices.sessionId))
    .where(
      and(
        eq(nativePushDevices.userId, input.userId),
        eq(sessions.userId, input.userId),
        gt(sessions.expiresAt, input.createdAt),
        lte(nativePushDevices.enrolledAt, input.createdAt),
      ),
    );
  const chosen = alertDevices(
    devices.map(({ native_push_devices: device }) => device),
    alertApp(input.sourceType, affected),
    (device) => deviceAllows(input.sourceType, device),
  );
  if (chosen.length)
    await tx
      .insert(nativePushDeliveries)
      .values(
        chosen.map((device) => ({
          eventId: inserted.id,
          deviceId: device.id,
          audience: device.audience,
          deviceRevision: device.revision,
          nextAttemptAt: input.createdAt,
        })),
      )
      .onConflictDoNothing();
}

/**
 * Pushes one person may receive, across every device and source except the morning briefing.
 * Anything past the ceiling is suppressed, never queued for later, so a flood cannot arrive late.
 */
export const NATIVE_PUSH_HOURLY_LIMIT = 4;
export const NATIVE_PUSH_DAILY_LIMIT = 12;

/**
 * A broken connection hides whatever would have been news, so a busy day of alerts never holds it
 * back. It has this ceiling of its own instead.
 */
export const CONNECTION_ALERT_DAILY_LIMIT = 4;
/** Due alerts come at times the person chose, so they have a ceiling of their own as well. */
export const TASK_ALERT_DAILY_LIMIT = 30;
export const EVENT_ALERT_DAILY_LIMIT = 30;
/** How late an event's alert may still be sent after it started. */
export const EVENT_ALERT_GRACE_MS = 5 * 60_000;

async function alertsToday(
  tx: Store,
  source: typeof CONNECTION | typeof TASK_DUE | typeof EVENT_SOON,
  userId: string,
  excludeEventId: string,
  at: Date,
) {
  const rows = await tx
    .select({ id: nativePushCharges.eventId })
    .from(nativePushCharges)
    .innerJoin(nativePushEvents, eq(nativePushEvents.id, nativePushCharges.eventId))
    .where(
      and(
        eq(nativePushCharges.userId, userId),
        ne(nativePushCharges.eventId, excludeEventId),
        eq(nativePushEvents.sourceType, source),
        gte(nativePushCharges.chargedAt, new Date(at.getTime() - 86_400_000)),
      ),
    );
  return rows.length;
}

export function pushBudgetExceeded(sent: { lastHour: number; lastDay: number }) {
  return sent.lastHour >= NATIVE_PUSH_HOURLY_LIMIT || sent.lastDay >= NATIVE_PUSH_DAILY_LIMIT;
}

/** Pushes charged to this person, excluding the one in hand (so its other devices still get it).
 * Charges live per person, not per device, so logging out or re-enrolling never resets them. */
async function recentPushCounts(tx: Store, userId: string, excludeEventId: string, at: Date) {
  const hourAgo = new Date(at.getTime() - 3_600_000).toISOString();
  const dayAgo = new Date(at.getTime() - 86_400_000).toISOString();
  const result = await tx.execute<{ lastHour: number; lastDay: number }>(sql`
    SELECT
      count(*) FILTER (WHERE charged_at >= ${hourAgo}::timestamptz)::int AS "lastHour",
      count(*)::int AS "lastDay"
    FROM native_push_charges c
    WHERE user_id = ${userId} AND event_id <> ${excludeEventId}
      AND charged_at >= ${dayAgo}::timestamptz
      AND NOT EXISTS(SELECT 1 FROM native_push_events e WHERE e.id = c.event_id AND e.source_type IN (${TASK_DUE}, ${EVENT_SOON}))
  `);
  const [row] = result.rows;
  return { lastHour: Number(row?.lastHour ?? 0), lastDay: Number(row?.lastDay ?? 0) };
}

function humanSession(principal: Principal): string {
  if (principal.actorType !== "user" || !principal.sessionId)
    throw new AppError("forbidden", "A current human session is required.");
  return principal.sessionId;
}

export function createNativePushService(options: {
  appBaseUrl: string;
  db: Database;
  encryptionKey: string;
  config: ApnsConfig;
  transport: NativePushTransport;
  /** Sends the number for an app's icon; without it only alerts carry one. */
  badgeTransport?: NativePushBadgeTransport;
  now?: () => Date;
  /**
   * The morning briefing from the person's current Today glance, read at submission so the
   * notification reflects the day as it is when it goes out. It rejects only when the glance
   * itself could not be read; the abort signal fires after `todayBriefingReadTimeoutMs`.
   */
  todayBriefingBody?: (
    userId: string,
    timeZone: string,
    signal?: AbortSignal,
    requestId?: string,
  ) => Promise<TodayBriefingRead>;
  /** IDs of the person's choices that still close soon, read again just before an alert goes out. */
  closingChoices?: (userId: string, zone: string) => Promise<string[]>;
  /** Whether an event still starts then, read again just before its alert goes out. */
  eventStarts?: (userId: string, eventId: string, startsAt: string) => Promise<boolean>;
  /** Records a briefing read that ran out of time. */
  log?: ((entry: RequestLog) => void) | undefined;
  /** Overrides MORNING_BRIEFING_READ_TIMEOUT_MS; tests shorten it. */
  todayBriefingReadTimeoutMs?: number;
  /** Overrides MORNING_BRIEFING_QUIET_HOURS; tests exercise both values. */
  morningBriefingQuietHours?: "exempt" | "wait";
}) {
  const { db } = options;
  const now = options.now ?? (() => new Date());
  async function lockSession(tx: Transaction, principal: Principal) {
    const [session] = await tx
      .select()
      .from(sessions)
      .where(
        and(
          eq(sessions.id, humanSession(principal)),
          eq(sessions.userId, principal.userId),
          gt(sessions.expiresAt, now()),
        ),
      )
      .for("update");
    if (!session) throw new AppError("unauthorized", "The session has expired or been revoked.");
    return session;
  }
  /**
   * The morning briefing for a claimed Today delivery. A glance that fails or runs out of time
   * never falls back to an all-clear: it says plainly that Today could not be checked. Only the
   * glance can produce that body; a failed set-up check stays `setup_unknown` and sends nothing.
   */
  async function readBriefing(userId: string): Promise<TodayBriefingRead> {
    // A failed owner lookup leaves readiness unknown: the delivery retries rather than being
    // stranded mid-claim, and nothing is sent until the workspace check can run.
    const owner = await db
      .select({ zone: users.planningTimezone })
      .from(users)
      .where(eq(users.id, userId))
      .then(([row]) => row ?? null)
      .catch(() => undefined);
    if (owner === undefined) return { status: "setup_unknown" };
    if (!owner || !options.todayBriefingBody) return { status: "not_set_up" };
    // Never derived from the user id; the source-failure logs for this read share it.
    const requestId = `morning-briefing-${randomUUID()}`;
    const signal = AbortSignal.timeout(
      options.todayBriefingReadTimeoutMs ?? MORNING_BRIEFING_READ_TIMEOUT_MS,
    );
    const started = Date.now();
    let read: TodayBriefingRead;
    let failure: unknown = null;
    try {
      read = await options.todayBriefingBody(userId, owner.zone, signal, requestId);
    } catch (error) {
      failure = error;
      read = { status: "ready", body: COULD_NOT_CHECK };
    }
    // A timed-out set-up check (setup_unknown) or glance ("couldn't check") is logged once.
    if (signal.aborted && (failure !== null || read.status === "setup_unknown"))
      options.log?.({
        durationMs: Date.now() - started,
        errorName:
          failure instanceof Error
            ? failure.name
            : signal.reason instanceof Error
              ? signal.reason.name
              : "TimeoutError",
        event: "today_briefing_read_timed_out",
        method: "SCHEDULER",
        path: "/internal/native-push/today-briefing",
        requestId,
        status: 504,
      });
    return read;
  }
  /** The closing choices for an alert, or null when they could not be read. */
  async function readClosing(userId: string): Promise<string[] | null> {
    try {
      const [owner] = await db
        .select({ zone: users.planningTimezone })
        .from(users)
        .where(eq(users.id, userId));
      return owner && options.closingChoices
        ? await options.closingChoices(userId, owner.zone)
        : [];
    } catch {
      return null;
    }
  }
  /** Whether an event's alert still holds, or null when Calendar could not be read. */
  async function readEvent(userId: string, eventId: string): Promise<boolean | null> {
    try {
      const [event] = await db
        .select({ id: nativePushEvents.sourceId, startsAt: nativePushEvents.sourceRevision })
        .from(nativePushEvents)
        .where(eq(nativePushEvents.id, eventId));
      return !!event && !!(await options.eventStarts?.(userId, event.id, event.startsAt));
    } catch {
      return null;
    }
  }
  async function sourceCurrent(tx: Store, event: typeof nativePushEvents.$inferSelect) {
    if (!(await workspaceGranted(tx, event.userId, event.sourceType))) return false;
    if (isConnection(event.sourceType))
      return (await findConnectionProblems(tx, event.userId, now())).some(
        ({ id }) => id === event.sourceId,
      );
    if (event.sourceType === TODAY_DECISION) return decisionAlertsEnabled(tx, event.userId);
    if (isTaskDue(event.sourceType)) {
      return stillDue(tx, event.userId, event.sourceId, event.sourceRevision);
    }
    // Late is worse than never: by then the person is there or has missed it.
    if (isEvent(event.sourceType))
      return now().getTime() - Date.parse(event.sourceRevision) < EVENT_ALERT_GRACE_MS;
    const asks = decisionsWorkspace(event.sourceType);
    if (asks)
      return (
        (await waitingDecisions(tx, event.userId, (workspace) => workspace === asks)).length > 0
      );
    if (isBriefing(event.sourceType)) {
      // Only this morning's briefing, while the person still wants it and inside the same grace
      // window discovery uses: a held or retried briefing never goes out in the afternoon.
      const [owner] = await tx
        .select({
          zone: users.planningTimezone,
          minute: todayDashboardSettings.morningMinute,
          enabled: todayDashboardSettings.morningBriefingEnabled,
        })
        .from(users)
        .leftJoin(todayDashboardSettings, eq(todayDashboardSettings.userId, users.id))
        .where(eq(users.id, event.userId));
      return (
        !!owner &&
        event.sourceId === event.userId &&
        (owner.enabled ?? true) &&
        morningBriefingDueDate(now(), owner.zone, owner.minute ?? TODAY_MORNING_DEFAULT_MINUTE) ===
          event.sourceRevision
      );
    }
    const alert = mailAlert(event.sourceType);
    if (alert) {
      if (!(await optedIn(tx, event.userId, alert))) return false;
      const source =
        event.sourceType === "mail_chat"
          ? sql`SELECT 1 FROM workspace_chat_messages WHERE user_id=${event.userId}::uuid AND id=${event.sourceId}::uuid AND workspace='mail' AND reply_to IS NOT NULL`
          : event.sourceType === "mail_summary"
            ? sql`SELECT 1 FROM managed_mail_statuses WHERE user_id=${event.userId}::uuid AND written_at=${event.sourceRevision}::timestamptz`
            : event.sourceType === "mail_message"
              ? sql`SELECT 1 FROM desktop_mail_activity a JOIN mail_threads t ON t.id=a.thread_id JOIN calendar_accounts c ON c.id=t.account_id
            WHERE a.user_id=${event.userId}::uuid AND t.user_id=a.user_id AND c.user_id=a.user_id AND a.thread_id=${event.sourceId}::uuid AND a.sequence=${event.sourceRevision}::bigint AND a.eligible AND t.deleted_at IS NULL AND c.mail_enabled`
              : sql`SELECT 1 FROM mail_drafts d JOIN mail_threads t ON t.id=d.thread_id JOIN calendar_accounts c ON c.id=t.account_id
            WHERE d.user_id=${event.userId}::uuid AND t.user_id=d.user_id AND c.user_id=d.user_id AND d.id=${event.sourceRevision}::uuid AND t.id=${event.sourceId}::uuid AND d.send_status='sent' AND t.deleted_at IS NULL AND c.mail_enabled`;
      const current = await tx.execute<{ current: boolean }>(
        sql`SELECT EXISTS(${source}) AS current`,
      );
      return current.rows[0]?.current === true;
    }
    if (event.kind === "reply" && event.sourceType === "conversation_message") {
      const [message] = await tx
        .select({ id: financeChatMessages.id })
        .from(financeChatMessages)
        .where(
          and(
            eq(financeChatMessages.id, event.sourceId),
            eq(financeChatMessages.userId, event.userId),
            eq(financeChatMessages.authorKind, "agent"),
          ),
        );
      return !!message;
    }
    const result = await tx.execute<{ current: boolean }>(sql`SELECT EXISTS(
      SELECT 1 FROM workspace_maintenance_runs WHERE ${event.sourceType}='maintenance_run' AND id=${event.sourceId}::uuid AND user_id=${event.userId}::uuid AND domain='finances' AND status=${event.sourceRevision}
      UNION ALL SELECT 1 FROM finance_contextual_questions WHERE ${event.sourceType}='contextual_question' AND id=${event.sourceId}::uuid AND user_id=${event.userId}::uuid AND state='open' AND action_revision::text=${event.sourceRevision}
      UNION ALL SELECT 1 FROM finance_agent_action_reviews WHERE ${event.sourceType}='action_review' AND id=${event.sourceId}::uuid AND user_id=${event.userId}::uuid AND status='pending' AND (${event.sourceRevision}='pending' OR floor(extract(epoch FROM updated_at)*1000)::bigint::text=${event.sourceRevision})
      UNION ALL SELECT 1 FROM finance_review_cases WHERE ${event.sourceType}='review_case' AND id=${event.sourceId}::uuid AND user_id=${event.userId}::uuid AND status='open' AND human_action->>'state'='open' AND human_action->'request'->'work'->>'actionRevision'=${event.sourceRevision}
    ) AS current`);
    return result.rows[0]?.current === true;
  }
  /** Forgets a workspace's own app on an iPhone, and gives nohmi there what still waited for it. */
  async function retire(tx: Transaction, device: PushDevice, also?: string) {
    await handToNohmi(tx, device, now(), handedAllows, { waiting: true, also });
    // Switched off there stays off, also when nohmi hasn't been opened since.
    if (
      device.phoneId &&
      !ownAlertsOn(device) &&
      (device.app === "mail" || device.app === "finances")
    )
      await tx
        .update(nativePushDevices)
        .set({
          ...(device.app === "mail" ? { mailEnabled: false } : { financeEnabled: false }),
          updatedAt: now(),
        })
        .where(
          and(
            eq(nativePushDevices.installationId, device.phoneId),
            eq(nativePushDevices.userId, device.userId),
            eq(nativePushDevices.app, "nohmi"),
          ),
        );
    await tx.delete(nativePushDevices).where(eq(nativePushDevices.id, device.id));
  }
  async function attentionDetail(
    tx: Store,
    event: typeof nativePushEvents.$inferSelect,
  ): Promise<NativePushEventDetail> {
    const words = (value: string) => value.replaceAll("_", " ");
    let title: string, summary: string, status: string, webPath: string;
    if (event.sourceType === "contextual_question") {
      const [question] = await tx
        .select({
          prompt: financeContextualQuestions.prompt,
          state: financeContextualQuestions.state,
        })
        .from(financeContextualQuestions)
        .where(
          and(
            eq(financeContextualQuestions.id, event.sourceId),
            eq(financeContextualQuestions.userId, event.userId),
            eq(financeContextualQuestions.state, "open"),
            sql`${financeContextualQuestions.actionRevision}::text = ${event.sourceRevision}`,
          ),
        );
      if (!question) throw new AppError("not_found", "This notification is no longer available.");
      title = "A Finance question needs your answer";
      summary = question.prompt.slice(0, 1000);
      status = question.state;
      webPath = `/finances/review?contextualQuestion=${event.sourceId}`;
    } else if (event.sourceType === "review_case") {
      const [review] = await tx
        .select({
          rationale: financeReviewCases.rationale,
          reason: financeReviewCases.reason,
          status: financeReviewCases.status,
        })
        .from(financeReviewCases)
        .where(
          and(
            eq(financeReviewCases.id, event.sourceId),
            eq(financeReviewCases.userId, event.userId),
            eq(financeReviewCases.status, "open"),
            sql`${financeReviewCases.humanAction}->>'state' = 'open' AND ${financeReviewCases.humanAction}->'request'->'work'->>'actionRevision' = ${event.sourceRevision}`,
          ),
        );
      if (!review) throw new AppError("not_found", "This notification is no longer available.");
      title = "A Finance decision needs your review";
      summary = (review.rationale || `Review this transaction: ${words(review.reason)}.`).slice(
        0,
        1000,
      );
      status = review.status;
      webPath = `/finances/review?case=${event.sourceId}`;
    } else if (event.sourceType === "action_review") {
      const [review] = await tx
        .select({
          kind: financeAgentActionReviews.actionKind,
          status: financeAgentActionReviews.status,
        })
        .from(financeAgentActionReviews)
        .where(
          and(
            eq(financeAgentActionReviews.id, event.sourceId),
            eq(financeAgentActionReviews.userId, event.userId),
            eq(financeAgentActionReviews.status, "pending"),
            // `pending`, or an unchanged review's timestamp revision from before Dec 19.
            sql`(${event.sourceRevision} = 'pending' OR floor(extract(epoch FROM ${financeAgentActionReviews.updatedAt})*1000)::bigint::text = ${event.sourceRevision})`,
          ),
        );
      if (!review) throw new AppError("not_found", "This notification is no longer available.");
      const question = review.kind === "question";
      title = question
        ? "A Finance question needs your answer"
        : "An agent action needs your approval";
      summary = question
        ? "Answer this question in Finance review."
        : `Review the proposed ${words(review.kind).slice(0, 100)} action before deciding whether to approve it.`;
      status = review.status;
      webPath = `/finances/review?${question ? "question" : "approval"}=${event.sourceId}`;
    } else if (event.sourceType === "maintenance_run") {
      const [run] = await tx
        .select({ status: workspaceMaintenanceRuns.status })
        .from(workspaceMaintenanceRuns)
        .where(
          and(
            eq(workspaceMaintenanceRuns.id, event.sourceId),
            eq(workspaceMaintenanceRuns.userId, event.userId),
            eq(workspaceMaintenanceRuns.domain, "finances"),
            sql`${workspaceMaintenanceRuns.status} = ${event.sourceRevision}`,
          ),
        );
      if (!run) throw new AppError("not_found", "This notification is no longer available.");
      const questions = run.status === "completed_with_questions";
      title = questions ? "Finance has questions for you" : "Finance bookkeeping needs attention";
      summary = questions
        ? "Bookkeeping finished and left questions only you can answer. Answer them in Finance review."
        : run.status === "blocked"
          ? "Bookkeeping is blocked. Open Finance activity for context, or continue in chat to ask what needs attention."
          : run.status === "awaiting_approval"
            ? "Bookkeeping is waiting for approval. Open Finance review to inspect pending decisions."
            : "Bookkeeping encountered a problem. Open Finance activity for context, or continue in chat to discuss recovery.";
      status = run.status;
      webPath =
        questions || run.status === "awaiting_approval" ? "/finances/review" : "/finances/activity";
    } else throw new AppError("not_found", "This notification is no longer available.");
    return { title, summary, status, webPath, webUrl: new URL(webPath, options.appBaseUrl).href };
  }
  return {
    /** Puts the number of waiting decisions on each of a person's app icons where it changed. */
    async badges(userId: string) {
      const send = options.badgeTransport;
      if (!options.config.enabled || !send) return;
      const devices = await db
        .select({ device: nativePushDevices })
        .from(nativePushDevices)
        .innerJoin(sessions, eq(sessions.id, nativePushDevices.sessionId))
        .where(
          and(
            eq(nativePushDevices.userId, userId),
            eq(nativePushDevices.environment, options.config.environment),
            gt(sessions.expiresAt, now()),
          ),
        );
      for (const { device } of devices) {
        // nohmi's row stays when iOS keeps it quiet; with both switches off nothing may reach it.
        if (device.app === "nohmi" && !device.financeEnabled && !device.mailEnabled) continue;
        const badge = await deviceBadge(db, device);
        if (badge === null || badge === device.badge) continue;
        const { token } = decryptJson<{ token: string }>(
          device.encryptedToken,
          options.encryptionKey,
        );
        const result = await send({
          token,
          id: randomUUID(),
          topic: pushTopic(options.config.topic, device.app),
          lifetimeSeconds: 86_400,
          payload: { aps: { badge } },
        });
        // A refusal is kept too, so Apple isn't asked again until the number changes. A dead
        // address is cleaned up by the next alert.
        if (result !== "retryable" && result !== "uncertain")
          await db
            .update(nativePushDevices)
            .set({ badge })
            .where(
              and(
                eq(nativePushDevices.id, device.id),
                eq(nativePushDevices.revision, device.revision),
              ),
            );
      }
    },
    async register(
      principal: Principal,
      raw: NativePushDeviceInput,
    ): Promise<NativePushDeviceRegistration> {
      const input = nativePushDeviceInputSchema.parse(raw);
      humanSession(principal);
      if (!options.config.enabled)
        throw new AppError("service_unavailable", "Native notifications are not available yet.");
      if (input.environment !== options.config.environment)
        throw new AppError("invalid_request", "This build's push environment is unavailable.");
      return db.transaction(async (tx) => {
        await lockSession(tx, principal);
        const fingerprint = hashToken(input.token.toLowerCase());
        for (const key of [input.installationId, fingerprint].sort())
          await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 771))`);
        const [old] = await tx
          .select()
          .from(nativePushDevices)
          .where(eq(nativePushDevices.installationId, input.installationId))
          .for("update");
        await tx
          .delete(nativePushDevices)
          .where(
            and(
              eq(nativePushDevices.tokenFingerprint, fingerprint),
              sql`${nativePushDevices.installationId} <> ${input.installationId}::uuid`,
            ),
          );
        const sameChoice =
          !!old &&
          old.sessionId === principal.sessionId &&
          old.financeEnabled === input.financeEnabled &&
          old.mailEnabled === (input.mailEnabled ?? false) &&
          old.tasksEnabled === (input.tasksEnabled ?? false) &&
          old.app === (input.app ?? "nohmi") &&
          old.phoneId === (input.phoneId ?? null) &&
          old.environment === input.environment;
        const same = sameChoice && old.tokenFingerprint === fingerprint;
        const values = {
          userId: principal.userId,
          sessionId: principal.sessionId as string,
          encryptedToken: encryptJson(
            {
              token: input.token.toLowerCase(),
              ...(input.alertKey ? { alertKey: input.alertKey } : {}),
            },
            options.encryptionKey,
          ),
          tokenFingerprint: fingerprint,
          environment: input.environment,
          financeEnabled: input.financeEnabled,
          mailEnabled: input.mailEnabled ?? false,
          tasksEnabled: input.tasksEnabled ?? false,
          app: input.app ?? ("nohmi" as const),
          phoneId: input.phoneId ?? null,
          // Another account's number says nothing about this one's.
          ...(old && old.userId !== principal.userId ? { badge: null } : {}),
          revision: same ? old.revision : (old?.revision ?? 0) + 1,
          audience: same ? old.audience : randomUUID(),
          // A new address from Apple doesn't change since when a workspace's app has alerted.
          enrolledAt: same || (old && sameChoice && old.app !== "nohmi") ? old.enrolledAt : now(),
          updatedAt: now(),
        };
        const [device] = await tx
          .insert(nativePushDevices)
          .values({ installationId: input.installationId, ...values })
          .onConflictDoUpdate({ target: nativePushDevices.installationId, set: values })
          .returning();
        if (!device) throw new AppError("internal_error", "The device could not be registered.");
        return {
          installationId: device.installationId,
          financeEnabled: device.financeEnabled,
          revision: device.revision,
          audience: device.audience,
          status: (
            device.app === "nohmi"
              ? device.financeEnabled || device.mailEnabled
              : ownAlertsOn(device)
          )
            ? "registered"
            : "disabled",
        };
      });
    },
    async disable(principal: Principal, installationId: string) {
      return db.transaction(async (tx) => {
        await lockSession(tx, principal);
        // An app iOS keeps quiet is out of the way, so nohmi shows its workspace's alerts again.
        const [own] = await tx
          .select()
          .from(nativePushDevices)
          .where(
            and(
              eq(nativePushDevices.installationId, installationId),
              eq(nativePushDevices.userId, principal.userId),
              eq(nativePushDevices.sessionId, humanSession(principal)),
              ne(nativePushDevices.app, "nohmi"),
            ),
          )
          .for("update");
        if (own) {
          await retire(tx, own);
          return { disabled: true as const };
        }
        await tx
          .update(nativePushDevices)
          .set({
            financeEnabled: false,
            mailEnabled: false,
            audience: randomUUID(),
            revision: sql`${nativePushDevices.revision}+1`,
            updatedAt: now(),
          })
          .where(
            and(
              eq(nativePushDevices.installationId, installationId),
              eq(nativePushDevices.userId, principal.userId),
              eq(nativePushDevices.sessionId, humanSession(principal)),
            ),
          );
        return { disabled: true as const };
      });
    },
    /**
     * nohmi says which workspace apps iOS finds on this iPhone. One that was deleted gives its alerts
     * back, and the answer names those that show their own.
     */
    async phone(
      principal: Principal,
      phoneId: string,
      { installed }: NativePushPhoneInput,
    ): Promise<NativePushPhone> {
      return db.transaction(async (tx) => {
        await lockSession(tx, principal);
        const live = new Set(
          (
            await tx
              .select({ id: sessions.id })
              .from(sessions)
              .where(and(eq(sessions.userId, principal.userId), gt(sessions.expiresAt, now())))
          ).map(({ id }) => id),
        );
        const apps: WorkspaceAppId[] = [];
        for (const device of await appsOnPhone(tx, principal.userId, phoneId)) {
          if (device.app === "nohmi") continue;
          if (!installed.includes(device.app) || !live.has(device.sessionId))
            await retire(tx, device);
          else if (!(await dueAlertsLost(tx, device, phoneId))) apps.push(device.app);
        }
        return { apps };
      });
    },
    async resolve(
      principal: Principal,
      eventId: string,
      installationId: string,
    ): Promise<NativePushEventDestination> {
      return db.transaction(async (tx) => {
        await lockSession(tx, principal);
        const [row] = await tx
          .select({
            event: nativePushEvents,
            device: nativePushDevices,
            delivery: nativePushDeliveries,
          })
          .from(nativePushDeliveries)
          .innerJoin(nativePushEvents, eq(nativePushEvents.id, nativePushDeliveries.eventId))
          .innerJoin(nativePushDevices, eq(nativePushDevices.id, nativePushDeliveries.deviceId))
          .where(
            and(
              eq(nativePushEvents.id, eventId),
              eq(nativePushEvents.userId, principal.userId),
              eq(nativePushDevices.userId, principal.userId),
              eq(nativePushDevices.sessionId, humanSession(principal)),
              eq(nativePushDevices.installationId, installationId),
              eq(nativePushDevices.audience, nativePushDeliveries.audience),
              eq(nativePushDevices.revision, nativePushDeliveries.deviceRevision),
              inArray(nativePushDeliveries.state, ["accepted", "uncertain", "submitting"]),
            ),
          );
        if (
          !row ||
          !handedAllows(row.event.sourceType, row.device) ||
          row.event.createdAt.getTime() < now().getTime() - 86_400_000 ||
          // A tap on an earlier morning's briefing still opens Today; it carries no record.
          // One about a connection that works again opens the day it was fixed.
          !(
            isToday(row.event.sourceType) ||
            isConnection(row.event.sourceType) ||
            isTimed(row.event.sourceType) ||
            // Answered elsewhere by now, its workspace still opens.
            decisionsWorkspace(row.event.sourceType) ||
            (await sourceCurrent(tx, row.event))
          )
        )
          throw new AppError("not_found", "This notification is no longer available.");
        if (isToday(row.event.sourceType))
          return { audience: row.device.audience, destination: "today" };
        if (isTaskDue(row.event.sourceType)) {
          // Several at once, or one that is done by now, opens Tasks itself.
          const [other] = await tx
            .select({ id: nativePushDeliveries.id })
            .from(nativePushDeliveries)
            .where(
              and(
                eq(nativePushDeliveries.deviceId, row.device.id),
                eq(nativePushDeliveries.outcomeCode, coveredByTask(row.event.id)),
              ),
            )
            .limit(1);
          const [record] =
            !other && (await sourceCurrent(tx, row.event))
              ? await tx
                  .select({ id: reminders.id, kind: reminders.kind })
                  .from(reminders)
                  .where(eq(reminders.id, row.event.sourceId))
              : [];
          return {
            audience: row.device.audience,
            ...(record ? { destination: "task", task: record } : { destination: "tasks" }),
          };
        }
        if (isEvent(row.event.sourceType))
          return {
            audience: row.device.audience,
            destination: "event",
            event: { id: row.event.sourceId, startsAt: row.event.sourceRevision },
          };
        const asks = decisionsWorkspace(row.event.sourceType);
        if (asks) {
          // Today holds every workspace's; an app from before these alerts knows only that.
          const waiting = await decisionsFor(tx, row.device, asks);
          const only = waiting.length > 1 ? null : (waiting[0]?.workspace ?? asks);
          return {
            audience: row.device.audience,
            destination: "today",
            ...(only ? { decisions: only } : {}),
          };
        }
        if (isConnection(row.event.sourceType)) {
          // Today lists them all, so only a single broken connection opens its own repair. An app
          // from before this alert knows only `destination`.
          const problems = await connectionProblemsFor(tx, row.device, now(), row.event.sourceId);
          const [problem] = problems;
          return {
            audience: row.device.audience,
            destination: "today",
            ...(problem && problems.length === 1
              ? {
                  connection: {
                    provider: problem.provider,
                    accountId: problem.financeAccountId ?? problem.id,
                    reconnect: problem.fix === "reconnect",
                  },
                }
              : {}),
          };
        }
        if (mailAlert(row.event.sourceType))
          return {
            audience: row.device.audience,
            destination:
              row.event.sourceType === "mail_chat"
                ? "mail_chat"
                : row.event.sourceType === "mail_summary"
                  ? "mail_summary"
                  : "mail_inbox",
            ...(["mail_reply", "mail_message"].includes(row.event.sourceType)
              ? { threadId: row.event.sourceId }
              : {}),
          };
        return {
          audience: row.device.audience,
          ...(row.event.kind === "attention"
            ? { detail: await attentionDetail(tx, row.event) }
            : {}),
          destination:
            row.event.kind === "reply"
              ? "finance_chat"
              : row.event.kind === "attention"
                ? "finance_attention"
                : "finance_activity",
        };
      });
    },
    async dispatch(shouldContinue: () => boolean = () => true) {
      if (!options.config.enabled || !shouldContinue()) return;
      // A stale submitting lease can have crossed APNs's acceptance point. Never replay it.
      await db
        .update(nativePushDeliveries)
        .set({ state: "uncertain", outcomeCode: "submission_interrupted", updatedAt: now() })
        .where(
          and(
            eq(nativePushDeliveries.state, "submitting"),
            lte(nativePushDeliveries.leaseUntil, now()),
          ),
        );
      // Give ordinary pushes their own page so a backlog of slow Today reads cannot
      // occupy all delivery slots. Neither queue can starve the other.
      const page = (today: boolean) =>
        db
          .select({
            id: nativePushDeliveries.id,
            eventId: nativePushDeliveries.eventId,
            sourceType: nativePushEvents.sourceType,
            userId: nativePushEvents.userId,
          })
          .from(nativePushDeliveries)
          .innerJoin(nativePushEvents, eq(nativePushEvents.id, nativePushDeliveries.eventId))
          .where(
            and(
              eq(nativePushDeliveries.state, "pending"),
              today
                ? eq(nativePushEvents.sourceType, TODAY_BRIEFING)
                : ne(nativePushEvents.sourceType, TODAY_BRIEFING),
              lte(nativePushDeliveries.nextAttemptAt, now()),
            ),
          )
          .orderBy(asc(nativePushDeliveries.nextAttemptAt), asc(nativePushDeliveries.id))
          .limit(25);
      const due = [...(await page(false)), ...(await page(true))];
      let firstReadAt: number | undefined;
      // One Today read per briefing event in a pass, shared by every device it goes to.
      const briefings = new Map<string, Promise<TodayBriefingRead>>();
      for (const item of due) {
        if (!shouldContinue()) break;
        // Yield to the next pass after a slow read. Unclaimed work remains pending.
        if (isBriefing(item.sourceType) && !briefings.has(item.eventId)) {
          firstReadAt ??= now().getTime();
          if (now().getTime() - firstReadAt >= MORNING_BRIEFING_READ_TIMEOUT_MS) break;
        }
        const [claimed] = await db
          .update(nativePushDeliveries)
          .set({
            state: "submitting",
            leaseUntil: new Date(now().getTime() + SUBMISSION_LEASE_MS),
            attempts: sql`${nativePushDeliveries.attempts}+1`,
            updatedAt: now(),
          })
          .where(
            and(
              eq(nativePushDeliveries.id, item.id),
              eq(nativePushDeliveries.state, "pending"),
              lte(nativePushDeliveries.nextAttemptAt, now()),
            ),
          )
          .returning();
        if (!claimed) continue;
        // The briefing reads the whole Today glance. Do that before the transaction that locks
        // the device and session rows; every eligibility check still runs inside it.
        let briefing: TodayBriefingRead | null = null;
        const closing =
          item.sourceType === TODAY_DECISION ? await readClosing(item.userId) : undefined;
        const starts = isEvent(item.sourceType)
          ? await readEvent(item.userId, item.eventId)
          : undefined;
        if (isBriefing(item.sourceType)) {
          let read = briefings.get(item.eventId);
          if (!read) {
            read = readBriefing(item.userId);
            briefings.set(item.eventId, read);
          }
          briefing = await read;
        }
        await db.transaction(async (tx) => {
          const [snapshot] = await tx
            .select({ sessionId: nativePushDevices.sessionId })
            .from(nativePushDevices)
            .where(eq(nativePushDevices.id, claimed.deviceId));
          if (snapshot)
            await tx
              .select({ id: sessions.id })
              .from(sessions)
              .where(eq(sessions.id, snapshot.sessionId))
              .for("update");
          const [row] = await tx
            .select({
              event: nativePushEvents,
              device: nativePushDevices,
              session: sessions,
              user: users,
            })
            .from(nativePushDevices)
            .innerJoin(nativePushEvents, eq(nativePushEvents.id, claimed.eventId))
            .innerJoin(sessions, eq(sessions.id, nativePushDevices.sessionId))
            .innerJoin(users, eq(users.id, nativePushDevices.userId))
            .where(
              and(
                eq(nativePushDevices.id, claimed.deviceId),
                eq(
                  nativePushDevices.sessionId,
                  snapshot?.sessionId ?? "00000000-0000-0000-0000-000000000000",
                ),
              ),
            )
            .for("update", { of: [nativePushDevices] });
          // Lock order: session, device, then this delivery. The claim is live only if, when this
          // row is locked, it is still submitting and its lease has not run out: a pass that found
          // the lease stale has already called it uncertain, and this one must not send. From
          // then on the lock keeps the outcome exclusive; a stale-lease sweep waits for it
          // instead of overwriting it.
          const [held] = await tx
            .select({ leaseUntil: nativePushDeliveries.leaseUntil })
            .from(nativePushDeliveries)
            .where(
              and(
                eq(nativePushDeliveries.id, claimed.id),
                eq(nativePushDeliveries.state, "submitting"),
              ),
            )
            .for("update");
          if (!held) return;
          const finish = (
            state: "suppressed" | "pending" | "accepted" | "uncertain" | "failed",
            outcomeCode: string,
          ) =>
            tx
              .update(nativePushDeliveries)
              .set({
                state,
                outcomeCode,
                leaseUntil: null,
                nextAttemptAt: new Date(now().getTime() + 60_000),
                updatedAt: now(),
              })
              .where(
                and(
                  eq(nativePushDeliveries.id, claimed.id),
                  eq(nativePushDeliveries.state, "submitting"),
                ),
              );
          if (!held.leaseUntil || held.leaseUntil <= now()) {
            // The lease ran out before the send, and nothing was sent: retry like a provider
            // retry, never send under an expired claim.
            await finish(claimed.attempts < 3 ? "pending" : "failed", "lease_expired");
            return;
          }
          if (
            !row ||
            row.event.createdAt.getTime() < now().getTime() - 86_400_000 ||
            !shouldContinue() ||
            !handedAllows(row.event.sourceType, row.device) ||
            row.device.userId !== row.event.userId ||
            row.session.userId !== row.event.userId ||
            row.session.expiresAt <= now() ||
            row.device.revision !== claimed.deviceRevision ||
            row.device.audience !== claimed.audience ||
            row.device.environment !== options.config.environment ||
            !(await sourceCurrent(tx, row.event))
          ) {
            await finish("suppressed", "authority_or_source_changed");
            return;
          }
          if (await handledSince(tx, row.event)) {
            await finish("suppressed", "already_handled");
            return;
          }
          if (starts === null) {
            await finish(claimed.attempts < 3 ? "pending" : "suppressed", "event_unknown");
            return;
          }
          if (starts === false) {
            await finish("suppressed", "event_changed");
            return;
          }
          const choices = await readWorkspaceAlerts(tx, row.event.userId);
          if (!alertChosen(row.event, choices)) {
            await finish("suppressed", "preferences_disabled");
            return;
          }
          if (closing === null) {
            // Unread is not "still open": try again shortly, then give up quietly.
            await finish(claimed.attempts < 3 ? "pending" : "suppressed", "closing_unknown");
            return;
          }
          if (closing && !closing.includes(row.event.sourceId)) {
            await finish("suppressed", "choice_not_closing");
            return;
          }
          const prefs = await tx
            .select()
            .from(notificationPreferences)
            .where(
              and(
                eq(notificationPreferences.userId, row.event.userId),
                inArray(
                  notificationPreferences.scope,
                  mailAlert(row.event.sourceType) ||
                    isToday(row.event.sourceType) ||
                    isConnection(row.event.sourceType) ||
                    isTimed(row.event.sourceType) ||
                    decisionsWorkspace(row.event.sourceType)
                    ? ["global"]
                    : ["global", "finances"],
                ),
              ),
            );
          const account =
            prefs.find((p) => p.scope === "global")?.preferences ?? defaultNotificationPreferences;
          const preferences = prefs.find((p) => p.scope === "finances")?.preferences ?? account;
          // Off for the account is off for Finances too, exactly as Finance texts treat it.
          if (!account.enabled || !preferences.enabled) {
            await finish("suppressed", "preferences_disabled");
            return;
          }
          let minute: number;
          try {
            const parts = new Intl.DateTimeFormat("en-GB", {
              timeZone: row.user.planningTimezone,
              hour: "2-digit",
              minute: "2-digit",
              hourCycle: "h23",
            }).formatToParts(now());
            minute =
              Number(parts.find((p) => p.type === "hour")?.value) * 60 +
              Number(parts.find((p) => p.type === "minute")?.value);
          } catch {
            await tx
              .update(nativePushDeliveries)
              .set({ attempts: claimed.attempts - 1 })
              .where(eq(nativePushDeliveries.id, claimed.id));
            await finish("pending", "timezone_unavailable");
            return;
          }
          const start = preferences.quietStartMinute,
            end = preferences.quietEndMinute;
          // Switching notifications off (above) always applies; the quiet window follows the rule.
          if (
            quietHoursHold(row.event.sourceType, options.morningBriefingQuietHours) &&
            preferences.quietMode === "window" &&
            (start < end ? minute >= start && minute < end : minute >= start || minute < end)
          ) {
            await tx
              .update(nativePushDeliveries)
              .set({ attempts: claimed.attempts - 1 })
              .where(eq(nativePushDeliveries.id, claimed.id));
            await finish("pending", "quiet_hours");
            return;
          }
          const earlier = await earlierAlert(tx, row.event, row.device, choices.finances, now());
          if (earlier === "covered") {
            await finish("suppressed", "covered_by_earlier_alert");
            return;
          }
          if (earlier === "wait") {
            await tx
              .update(nativePushDeliveries)
              .set({ attempts: claimed.attempts - 1 })
              .where(eq(nativePushDeliveries.id, claimed.id));
            await finish("pending", "recent_alert");
            return;
          }
          // Hard per-person ceiling, checked just before the transport call so a backlog held by
          // quiet hours or a run of source churn can never turn into a burst. The morning
          // briefing is once a day by construction and stays outside the ceiling.
          if (!isBriefing(row.event.sourceType)) {
            // Session and device locks do not cover another installation of this account.
            // Serialize the count and charge until commit. Never wait while holding those
            // locks or spend a provider attempt on contention. Next pass rechecks eligibility.
            const budget = await tx.execute<{ acquired: boolean }>(
              sql`SELECT pg_try_advisory_xact_lock(hashtextextended(${`push-budget:${row.event.userId}`}, 0)) AS acquired`,
            );
            if (budget.rows[0]?.acquired !== true) {
              await tx
                .update(nativePushDeliveries)
                .set({ attempts: claimed.attempts - 1 })
                .where(eq(nativePushDeliveries.id, claimed.id));
              await finish("pending", "push_budget_busy");
              return;
            }
            const connection = isConnection(row.event.sourceType);
            const counted = [row.event.userId, claimed.eventId, now()] as const;
            if (
              connection
                ? (await alertsToday(tx, CONNECTION, ...counted)) >= CONNECTION_ALERT_DAILY_LIMIT
                : isTaskDue(row.event.sourceType)
                  ? (await alertsToday(tx, TASK_DUE, ...counted)) >= TASK_ALERT_DAILY_LIMIT
                  : isEvent(row.event.sourceType)
                    ? (await alertsToday(tx, EVENT_SOON, ...counted)) >= EVENT_ALERT_DAILY_LIMIT
                    : pushBudgetExceeded(await recentPushCounts(tx, ...counted))
            ) {
              await finish("suppressed", "push_budget_exhausted");
              return;
            }
            // Charged before the provider call: an attempt with an unknown outcome still counts.
            await tx
              .insert(nativePushCharges)
              .values({ eventId: row.event.id, userId: row.event.userId, chargedAt: now() })
              .onConflictDoNothing();
          }
          const { app } = row.device;
          const own = app === "nohmi" ? null : app;
          let covers: string[] = [];
          let body = own
            ? (mailAlert(row.event.sourceType)?.ownBody ?? "Something new about your money.")
            : (mailAlert(row.event.sourceType)?.body ?? "You have a Finance update.");
          if (isTaskDue(row.event.sourceType))
            ({ body, covers } = await taskDueAlert(tx, row.event, row.device.id));
          if (isEvent(row.event.sourceType))
            ({ body, covers } = await eventAlert(tx, row.event, row.device.id, now()));
          const asks = decisionsWorkspace(row.event.sourceType);
          const asking = asks ? await decisionsFor(tx, row.device, asks) : [];
          if (asking.length)
            body = waitingDecisionsBody(asking.reduce((sum, { count }) => sum + count, 0));
          if (closing) body = decisionAlertBody(closing.length);
          let broken: FoundConnectionProblem[] = [];
          if (isConnection(row.event.sourceType)) {
            broken = await connectionProblemsFor(tx, row.device, now(), row.event.sourceId);
            if (!broken.length) {
              await finish("suppressed", "already_handled");
              return;
            }
            body = connectionAlertBody(broken);
          }
          if (isBriefing(row.event.sourceType)) {
            if (briefing?.status === "setup_unknown") {
              // Unknown is "not yet", never "set up": retry within the morning's window.
              await finish(claimed.attempts < 3 ? "pending" : "suppressed", "setup_unknown");
              return;
            }
            if (briefing?.status !== "ready") {
              await finish("suppressed", "not_set_up");
              return;
            }
            body = briefing.body;
            // The preferences read above can outlast the morning window: recheck the cutoff
            // after the last database read, just before the transport call.
            if (!(await sourceCurrent(tx, row.event))) {
              await finish("suppressed", "authority_or_source_changed");
              return;
            }
          }
          const badge = await deviceBadge(tx, row.device);
          let result: Awaited<ReturnType<NativePushTransport>>;
          try {
            const { token, alertKey } = decryptJson<{ token: string; alertKey?: string }>(
              row.device.encryptedToken,
              options.encryptionKey,
            );
            const affected = new Set(broken.flatMap((problem) => problem.workspaces));
            const [first] = affected;
            const workspace = first
              ? broken.length === 1 || affected.size === 1
                ? first
                : "today"
              : asking.length > 1
                ? "today"
                : alertWorkspace(row.event.sourceType);
            const sound =
              workspace === "today" || choices[own ?? (workspace satisfies WorkspaceAppId)].sound;
            // In a savepoint, because an alert that can't say who wrote still has to go out.
            const from = alertKey
              ? await tx
                  .transaction((lookup) => alertSender(lookup, row.event, row.device.id))
                  .catch(() => null)
              : null;
            const route = {
              version: 1 as const,
              // The app checks this against what the person allowed; Today's needs either.
              kind: broken.length
                ? ("today" as const)
                : workspace === "finances"
                  ? ("finance" as const)
                  : workspace === "mail"
                    ? workspace
                    : workspace === "tasks"
                      ? ("task" as const)
                      : ("today" as const),
              eventId: row.event.id,
              audience: row.device.audience,
            };
            result = await options.transport({
              token,
              id: claimed.id,
              topic: pushTopic(options.config.topic, app),
              // Still worth knowing when the phone is back on in the morning.
              ...(broken.length || isTaskDue(row.event.sourceType)
                ? { lifetimeSeconds: 86_400 }
                : {}),
              // A phone that is off until later has missed it.
              ...(isEvent(row.event.sourceType) ? { lifetimeSeconds: 900 } : {}),
              payload: {
                aps: {
                  alert: {
                    title: own ? workspaceAppNames[own] : workspaceNames[workspace],
                    body,
                  },
                  ...(sound ? { sound: "default" as const } : {}),
                  ...(badge === null ? {} : { badge }),
                  ...(broken.length ? { "interruption-level": "time-sensitive" as const } : {}),
                  "filter-criteria": mailAlert(row.event.sourceType)?.criteria ?? "finance",
                  "thread-id": `personal-os-${workspace}`,
                  "mutable-content": 1,
                },
                workspace,
                ...(alertKey && from
                  ? { sender: sealAlertSender(from, alertKey, row.event.id) }
                  : {}),
                ...route,
                body: route,
              },
            });
          } catch {
            result = "uncertain";
          }
          // Never lost because the workspace's own app is gone or Apple refused its address.
          const spent = result === "retryable" && claimed.attempts >= 3;
          if (own && (result === "invalid_token" || result === "failed" || spent)) {
            await finish("failed", result);
            if (result === "invalid_token") await retire(tx, row.device, row.event.id);
            else await handToNohmi(tx, row.device, now(), handedAllows, { also: row.event.id });
            return;
          }
          if (result === "accepted" && badge !== null)
            await tx
              .update(nativePushDevices)
              .set({ badge })
              .where(eq(nativePushDevices.id, row.device.id));
          if (result === "invalid_token")
            await tx
              .update(nativePushDevices)
              .set({
                financeEnabled: false,
                mailEnabled: false,
                revision: sql`${nativePushDevices.revision}+1`,
                audience: randomUUID(),
                updatedAt: now(),
              })
              .where(eq(nativePushDevices.id, row.device.id));
          // One Mail alert speaks for every other that reads the same and was already waiting for
          // this iPhone, so a night of new mail is one alert in the morning. An unknown outcome
          // may have reached the phone, so it counts as sent.
          // Due tasks and events that start together do the same.
          const due = isTimed(row.event.sourceType);
          if (
            (due || mailAlert(row.event.sourceType)) &&
            (result === "accepted" || result === "uncertain")
          )
            await tx
              .update(nativePushDeliveries)
              .set({
                state: "suppressed",
                outcomeCode: due ? coveredByTask(row.event.id) : "covered_by_earlier_alert",
                updatedAt: now(),
              })
              .where(
                and(
                  eq(nativePushDeliveries.deviceId, row.device.id),
                  eq(nativePushDeliveries.state, "pending"),
                  due
                    ? inArray(nativePushDeliveries.id, covers)
                    : inArray(
                        nativePushDeliveries.eventId,
                        tx
                          .select({ id: nativePushEvents.id })
                          .from(nativePushEvents)
                          .where(
                            and(
                              eq(nativePushEvents.userId, row.event.userId),
                              eq(nativePushEvents.sourceType, row.event.sourceType),
                            ),
                          ),
                      ),
                ),
              );
          await finish(
            result === "accepted"
              ? "accepted"
              : result === "uncertain"
                ? "uncertain"
                : result === "retryable" && claimed.attempts < 3
                  ? "pending"
                  : "failed",
            result,
          );
        });
      }
    },
  };
}
