import { randomUUID } from "node:crypto";
import {
  type Database,
  nativePushDevices,
  nativePushEvents,
  sessions,
} from "@personal-os/database";
import {
  financeChallengeExpiredCode,
  morningBriefingDueDate,
  TODAY_MORNING_DEFAULT_MINUTE,
  TODAY_MORNING_GRACE_MINUTES,
  type WorkspaceAppId,
} from "@personal-os/domain";
import { and, eq, gt, gte, like, type SQL, sql } from "drizzle-orm";
import {
  connectionAlertCandidates,
  findConnectionProblems,
} from "../connectors/connection-problems.js";
import { AppError } from "../errors.js";
import { financePersonFactRelatedType } from "../finance/person-fact-questions.js";
import { agentOnlyQuestion } from "../finance/person-question.js";
import { createTextingRecoveryRuntime } from "../texting/recovery-runtime.js";
import { closingAlertCandidates } from "../today/choices.js";
import type { RequestLog } from "../types.js";
import {
  EVENT_ALERT_GRACE_MS,
  enqueueNativePushEvent,
  failedRunHandled,
} from "./native-push-service.js";
import { type DecisionSource, readWorkspaceAlerts } from "./workspace-alerts.js";

/** How late a due alert may still be sent, for example after nohmi was down for a while. */
const TASK_DUE_GRACE_MS = 60 * 60_000;
/** How often each person's waiting decisions are counted while no app of theirs is open. */
export const DECISION_COUNT_EVERY_MS = 10 * 60_000;
/** Users examined per morning discovery pass. */
const MORNING_PAGE = 100;
const discoveryPath = {
  morning: "today-briefing",
  closing: "today-decision",
  tasks: "task-due",
  events: "event-soon",
  decisions: "decision-count",
  connection: "connection-problem",
} as const;

function failureFields(error: unknown) {
  return {
    errorName: error instanceof Error ? error.name : "UnknownError",
    ...(error instanceof AppError ? { errorCode: error.code } : {}),
  };
}

/** Bounded canonical discovery is independent of SMS consent and financial execution. */
export function createNativePushRuntime(options: {
  db: Database;
  enabled: () => boolean;
  dispatch: (continuing: () => boolean) => Promise<void>;
  /** IDs of one person's choices that close soon; without it no closing alert is discovered. */
  closingChoices?: (userId: string, zone: string) => Promise<string[]>;
  /** One person's open tasks and reminders whose time came in between; without it none alert. */
  dueTasks?: (userId: string, after: Date, until: Date) => Promise<{ id: string; dueAt: string }[]>;
  /** One person's own commitments that start in between; without it no event alerts. */
  startingEvents?: (
    userId: string,
    after: Date,
    until: Date,
  ) => Promise<{ id: string; startsAt: string }[]>;
  /** Counts one person's open decisions: what to alert about, then their app icons. */
  decisions?: {
    check: (userId: string, requestId: string) => Promise<DecisionSource[]>;
    badges: (userId: string) => Promise<void>;
  };
  now?: () => Date;
  log?: (entry: RequestLog) => void;
}) {
  const now = options.now ?? (() => new Date());
  let cursor: string | null = null;
  let closingCursor: string | null = null;
  let morningCursor: string | null = null;
  let connectionCursor: string | null = null;
  /** When each person's decisions were last counted. A restart counts everyone once more. */
  const counted = new Map<string, number>();
  const logFailure = (
    error: unknown,
    started: number,
    scope: "pass" | "user",
    source: keyof typeof discoveryPath = "morning",
  ) =>
    options.log?.({
      durationMs: Date.now() - started,
      ...failureFields(error),
      event: `native_push_${source}_discovery_failed`,
      method: "SCHEDULER",
      path: `/internal/native-push/${discoveryPath[source]}/${scope}`,
      requestId: randomUUID(),
      status: 503,
    });
  /**
   * The daily morning briefing. nohmi runs no agent schedule here: it only notices that an
   * account's local morning time has arrived and commits one event per user per local date.
   *
   * The query returns candidates in the wall-clock window or near a clock transition
   * that have no event for that date yet. A zone
   * PostgreSQL does not know is skipped there rather than failing the query for everyone. The
   * unique event key still makes a race or a repeated fall-back hour a no-op.
   */
  async function discoverMorningBriefings(continuing: () => boolean) {
    const instant = now();
    const result = await options.db.execute<{ userId: string; zone: string; minute: number }>(sql`
      WITH candidates AS (
        SELECT u.id,u.planning_timezone AS zone,COALESCE(s.morning_minute,${TODAY_MORNING_DEFAULT_MINUTE}) AS minute,
          CASE WHEN z.name IS NOT NULL THEN (${instant.toISOString()}::timestamptz AT TIME ZONE u.planning_timezone) END AS local_at
        FROM users u
        LEFT JOIN today_dashboard_settings s ON s.user_id=u.id
        LEFT JOIN (SELECT DISTINCT name FROM pg_timezone_names) z ON z.name=u.planning_timezone
        WHERE COALESCE(s.morning_briefing_enabled,true)
          AND EXISTS(SELECT 1 FROM native_push_devices d JOIN sessions se ON se.id=d.session_id WHERE d.user_id=u.id AND d.app='nohmi' AND (d.finance_enabled OR d.mail_enabled) AND d.enrolled_at<=${instant.toISOString()}::timestamptz AND se.expires_at>${instant.toISOString()}::timestamptz)
          AND ${morningCursor ? sql`u.id::text>${morningCursor}` : sql`true`}
      ), clocks AS (
        SELECT c.*,(extract(hour FROM c.local_at)*60+extract(minute FROM c.local_at))::int AS local_minute,c.local_at::date::text AS local_date
        FROM candidates c WHERE c.local_at IS NOT NULL
      )
      SELECT k.id::text AS "userId",k.zone,k.minute FROM clocks k
      WHERE ((k.local_minute>=k.minute AND k.local_minute<k.minute+${TODAY_MORNING_GRACE_MINUTES})
        -- A jump can skip a due minute or put the wall clock back before it.
        OR CASE WHEN k.local_at IS NOT NULL THEN k.local_at - make_interval(mins => ${TODAY_MORNING_GRACE_MINUTES}) <>
          ((${instant.toISOString()}::timestamptz - make_interval(mins => ${TODAY_MORNING_GRACE_MINUTES})) AT TIME ZONE k.zone) END)
        AND NOT EXISTS(SELECT 1 FROM native_push_events e WHERE e.user_id=k.id AND e.source_type='today_briefing' AND e.source_id=k.id AND e.kind='activity' AND e.source_revision=k.local_date)
      ORDER BY k.id::text LIMIT ${MORNING_PAGE}
    `);
    for (const owner of result.rows) {
      if (!continuing()) break;
      const started = Date.now();
      // The domain clock stays authoritative; SQL only narrows the candidates.
      try {
        const date = morningBriefingDueDate(instant, owner.zone, owner.minute);
        if (date)
          await options.db.transaction((tx) =>
            enqueueNativePushEvent(tx, {
              userId: owner.userId,
              sourceId: owner.userId,
              kind: "activity",
              sourceType: "today_briefing",
              sourceRevision: date,
              createdAt: instant,
            }),
          );
      } catch (error) {
        // One account's failure is logged and passed over; it is retried on a later pass.
        logFailure(error, started, "user");
      }
      morningCursor = owner.userId;
    }
    if (result.rows.length < MORNING_PAGE) morningCursor = null;
  }
  async function discoverMorningSafely(continuing: () => boolean) {
    const started = Date.now();
    try {
      await discoverMorningBriefings(continuing);
    } catch (error) {
      // Finance discovery and dispatch run regardless; the next pass starts from the beginning.
      morningCursor = null;
      logFailure(error, started, "pass");
    }
  }
  /** One alert, ever, for a Today choice that is about to close. Its place in the order, a new
   * wording or a later revision never makes another. */
  async function discoverClosingChoices(
    closingChoices: NonNullable<typeof options.closingChoices>,
    continuing: () => boolean,
  ) {
    const started = Date.now();
    try {
      const at = now();
      const owners = await closingAlertCandidates(options.db, at, closingCursor, MORNING_PAGE);
      for (const owner of owners) {
        if (!continuing()) return;
        try {
          const ids = await closingChoices(owner.userId, owner.zone);
          await options.db.transaction(async (tx) => {
            for (const sourceId of ids)
              await enqueueNativePushEvent(tx, {
                userId: owner.userId,
                sourceId,
                kind: "attention",
                sourceType: "today_decision",
                sourceRevision: "closing",
                createdAt: at,
              });
          });
        } catch (error) {
          logFailure(error, started, "user", "closing");
        }
        closingCursor = owner.userId;
      }
      if (owners.length < MORNING_PAGE) closingCursor = null;
    } catch (error) {
      closingCursor = null;
      logFailure(error, started, "pass", "closing");
    }
  }
  /**
   * One alert each time a connection breaks. It is the same incident until everything that was
   * broken has worked again, and a second alert follows only when nohmi can no longer fix it alone.
   */
  async function discoverConnectionProblems(continuing: () => boolean) {
    const started = Date.now();
    try {
      const at = now();
      const owners = await connectionAlertCandidates(
        options.db,
        at,
        connectionCursor,
        MORNING_PAGE,
      );
      for (const userId of owners) {
        if (!continuing()) return;
        try {
          await options.db.transaction(async (tx) => {
            for (const problem of await findConnectionProblems(tx, userId, at)) {
              const [told] = await tx
                .select({ id: nativePushEvents.id })
                .from(nativePushEvents)
                .where(
                  and(
                    eq(nativePushEvents.userId, userId),
                    eq(nativePushEvents.sourceType, "connection_problem"),
                    eq(nativePushEvents.sourceId, problem.id),
                    // Told to reconnect, the person needs no second alert that nohmi is trying.
                    problem.fix === "reconnect"
                      ? like(nativePushEvents.sourceRevision, "reconnect:%")
                      : undefined,
                    problem.workedAt
                      ? gte(nativePushEvents.createdAt, problem.workedAt)
                      : undefined,
                  ),
                )
                .limit(1);
              if (told) continue;
              await enqueueNativePushEvent(
                tx,
                {
                  userId,
                  sourceId: problem.id,
                  kind: "attention",
                  sourceType: "connection_problem",
                  sourceRevision: `${problem.fix}:${problem.workedAt?.toISOString() ?? "never"}`,
                  createdAt: at,
                },
                problem.workspaces,
              );
            }
          });
        } catch (error) {
          logFailure(error, started, "user", "connection");
        }
        connectionCursor = userId;
      }
      if (owners.length < MORNING_PAGE) connectionCursor = null;
    } catch (error) {
      connectionCursor = null;
      logFailure(error, started, "pass", "connection");
    }
  }
  /** People whose workspace is an app of its own on some iPhone, and since when. */
  const appOwners = (at: Date, app: WorkspaceAppId, wanted?: SQL) =>
    options.db
      .select({
        userId: nativePushDevices.userId,
        since: sql<Date>`min(${nativePushDevices.enrolledAt})`.mapWith(
          nativePushDevices.enrolledAt,
        ),
      })
      .from(nativePushDevices)
      .innerJoin(sessions, eq(sessions.id, nativePushDevices.sessionId))
      .where(and(eq(nativePushDevices.app, app), wanted, gt(sessions.expiresAt, at)))
      .groupBy(nativePushDevices.userId);
  /** One alert before each event, as long ahead as the person chose, for noCalendar. */
  async function discoverEvents(
    startingEvents: NonNullable<typeof options.startingEvents>,
    continuing: () => boolean,
  ) {
    const started = Date.now();
    try {
      const at = now();
      for (const { userId, since } of await appOwners(at, "calendar")) {
        if (!continuing()) return;
        try {
          const { eventMinutes } = (await readWorkspaceAlerts(options.db, userId)).calendar;
          if (eventMinutes === null) continue;
          const lead = eventMinutes * 60_000;
          // One whose alert was due before the app could show it is left alone.
          const after = new Date(
            Math.max(at.getTime() - (lead ? 0 : EVENT_ALERT_GRACE_MS), since.getTime() + lead),
          );
          const until = new Date(at.getTime() + lead);
          if (after >= until) continue;
          const events = await startingEvents(userId, after, until);
          await options.db.transaction(async (tx) => {
            for (const { id, startsAt } of events)
              await enqueueNativePushEvent(tx, {
                userId,
                sourceId: id,
                kind: "attention",
                sourceType: "event_soon",
                sourceRevision: startsAt,
                createdAt: at,
              });
          });
        } catch (error) {
          logFailure(error, started, "user", "events");
        }
      }
    } catch (error) {
      logFailure(error, started, "pass", "events");
    }
  }
  /** Counts what waits for everyone with an app that can show it: its icon, and news of more. */
  async function countDecisions(
    decisions: NonNullable<typeof options.decisions>,
    continuing: () => boolean,
  ) {
    const started = Date.now();
    try {
      const at = now();
      const owners = await options.db
        .selectDistinct({ userId: nativePushDevices.userId })
        .from(nativePushDevices)
        .innerJoin(sessions, eq(sessions.id, nativePushDevices.sessionId))
        .where(gt(sessions.expiresAt, at));
      for (const { userId } of owners) {
        if (!continuing()) return;
        if (at.getTime() - (counted.get(userId) ?? 0) < DECISION_COUNT_EVERY_MS) continue;
        // Also after a failure, so a broken read is not repeated every pass.
        counted.set(userId, at.getTime());
        try {
          const news = await decisions.check(userId, `decision-count-${randomUUID()}`);
          await options.db.transaction(async (tx) => {
            for (const sourceType of news)
              await enqueueNativePushEvent(tx, {
                userId,
                sourceId: userId,
                kind: "attention",
                sourceType,
                sourceRevision: at.toISOString(),
                createdAt: at,
              });
          });
          await decisions.badges(userId);
        } catch (error) {
          logFailure(error, started, "user", "decisions");
        }
      }
    } catch (error) {
      logFailure(error, started, "pass", "decisions");
    }
  }
  /** One alert for each due time of a task or reminder, for people whose Tasks is its own app. */
  async function discoverDueTasks(
    dueTasks: NonNullable<typeof options.dueTasks>,
    continuing: () => boolean,
  ) {
    const started = Date.now();
    try {
      const at = now();
      const owners = await appOwners(at, "tasks", eq(nativePushDevices.tasksEnabled, true));
      for (const owner of owners) {
        if (!continuing()) return;
        try {
          // What fell due before the app could tell was nohmi's own to say.
          const after = new Date(Math.max(at.getTime() - TASK_DUE_GRACE_MS, owner.since.getTime()));
          const due = await dueTasks(owner.userId, after, at);
          await options.db.transaction(async (tx) => {
            for (const { id, dueAt } of due)
              await enqueueNativePushEvent(tx, {
                userId: owner.userId,
                sourceId: id,
                kind: "attention",
                sourceType: "task_due",
                sourceRevision: dueAt,
                createdAt: at,
              });
          });
        } catch (error) {
          logFailure(error, started, "user", "tasks");
        }
      }
    } catch (error) {
      logFailure(error, started, "pass", "tasks");
    }
  }
  return createTextingRecoveryRuntime(async (continuing) => {
    if (!options.enabled() || !continuing()) return;
    if (options.dueTasks) await discoverDueTasks(options.dueTasks, continuing);
    if (!continuing()) return;
    if (options.startingEvents) await discoverEvents(options.startingEvents, continuing);
    if (!continuing()) return;
    await discoverConnectionProblems(continuing);
    if (!continuing()) return;
    await discoverMorningSafely(continuing);
    if (options.closingChoices && continuing())
      await discoverClosingChoices(options.closingChoices, continuing);
    if (!continuing()) return;
    const result = await options.db.execute<{
      userId: string;
      sourceId: string;
      kind: "attention" | "activity";
      sourceType: "maintenance_run" | "contextual_question" | "action_review";
      sourceRevision: string;
      createdAt: Date;
      key: string;
    }>(sql`
      -- Upkeep's review questions never push one by one: the run that asked them notifies once and
      -- opens Review. Dispatch then lets one alert cover every other ask already waiting.
      -- A pending action review notifies once. Its revision used to be updated_at, so every touch
      -- of the row (a sweep, a refresh) sent another push for the same unanswered review. A review
      -- already notified under an older revision is not notified again.
      -- A run that only kept questions already waiting asked nothing new, so it stays silent
      -- too, unless it first asked for a fact only the person knows.
      -- A run closed because its evidence check timed out asked nothing, so it never notifies.
      -- A failed run that was replaced or dismissed is already handled, so it stays silent as well.
      -- Neither does one that stopped for a newly approved budget or rule: its replacement is queued.
      -- A run also notifies once per status, whichever kind an earlier release recorded it as.
      WITH sources AS (
        SELECT user_id,id AS source_id,'contextual_question'::text AS source_type,'attention'::text AS kind,action_revision::text AS revision,updated_at AS changed_at FROM finance_contextual_questions WHERE state='open'
        UNION ALL SELECT r.user_id,r.id,'action_review','attention','pending',r.created_at FROM finance_agent_action_reviews r WHERE r.status='pending' AND NOT ${agentOnlyQuestion("r")} AND NOT EXISTS(SELECT 1 FROM native_push_events e WHERE e.user_id=r.user_id AND e.source_type='action_review' AND e.source_id=r.id)
        UNION ALL SELECT r.user_id,r.id,'maintenance_run',CASE WHEN r.status='completed' THEN 'activity' ELSE 'attention' END,r.status,r.updated_at FROM workspace_maintenance_runs r WHERE r.domain='finances' AND r.status IN ('awaiting_approval','blocked','failed_recoverable','failed_terminal','completed','completed_with_questions') AND COALESCE(r.settled_result->>'code','') NOT IN (${financeChallengeExpiredCode},'finance_rulebook_changed') AND NOT ${failedRunHandled} AND NOT (r.status='completed_with_questions' AND COALESCE(r.settled_result->'questions'->>'created','')='0' AND NOT EXISTS(SELECT 1 FROM attention_items a WHERE a.user_id=r.user_id AND a.domain='finances' AND a.related_entity_type=${financePersonFactRelatedType} AND a.status='open' AND a.created_at BETWEEN r.created_at AND r.updated_at)) AND NOT EXISTS(SELECT 1 FROM native_push_events e WHERE e.user_id=r.user_id AND e.source_type='maintenance_run' AND e.source_id=r.id AND e.source_revision=r.status)
      ), eligible AS (
        SELECT s.*,s.user_id::text||':'||s.source_id::text||':'||s.source_type||':'||s.kind AS key FROM sources s
        WHERE s.revision IS NOT NULL
          AND s.changed_at >= now() - interval '24 hours'
          AND EXISTS(SELECT 1 FROM native_push_devices d JOIN sessions se ON se.id=d.session_id WHERE d.user_id=s.user_id AND d.finance_enabled AND se.expires_at>now() AND d.enrolled_at<=s.changed_at)
      ) SELECT user_id::text AS "userId",source_id::text AS "sourceId",source_type AS "sourceType",kind,revision AS "sourceRevision",changed_at AS "createdAt",key FROM eligible
      WHERE ${cursor ? sql`key>${cursor}` : sql`true`} ORDER BY key LIMIT 25
    `);
    for (const source of result.rows) {
      if (!continuing()) break;
      await options.db.transaction((tx) =>
        enqueueNativePushEvent(tx, {
          userId: source.userId,
          sourceId: source.sourceId,
          kind: source.kind,
          sourceType: source.sourceType,
          sourceRevision: source.sourceRevision,
          createdAt: new Date(source.createdAt),
        }),
      );
      cursor = source.key;
    }
    if (result.rows.length < 25) cursor = null;
    if (continuing()) await options.dispatch(continuing);
    // Last, because it reads every workspace: an alert that is due never waits for it.
    if (options.decisions && continuing()) await countDecisions(options.decisions, continuing);
  });
}
