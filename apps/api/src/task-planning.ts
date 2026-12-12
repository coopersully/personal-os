import {
  auditEvents,
  calendarAccounts,
  calendarEvents,
  calendars,
  type Database,
  workspaceScheduleProposals as proposals,
  reminders,
  users,
} from "@personal-os/database";
import { addLocalDays, localDateAt, localDateTimeToUtc } from "@personal-os/domain";
import { and, eq, gt, isNull, lt, ne, sql } from "drizzle-orm";
import { auditValues } from "./audit.js";
import { AppError } from "./errors.js";
import type { Principal } from "./types.js";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Reader = Database | Tx;

/** All admission, confirmation and reopening paths serialize on the same owner. */
export async function lockPlan(tx: Tx, owner: string) {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`tasks-plan:${owner}`}, 0))`,
  );
}

/** Use the same eligibility for the visible queue and its capacity. */
export function currentTaskProposal(at: Date) {
  return sql<boolean>`(${proposals.proposal}->>'scheduledAt')::timestamptz > ${at.toISOString()}::timestamptz
 AND EXISTS (SELECT 1 FROM ${reminders} r WHERE r.id=${proposals}.source_id AND r.user_id=${proposals}.user_id
 AND r.kind='task' AND r.deleted_at IS NULL AND r.task_lifecycle='open'
 AND r.task_revision::text = ${proposals}.proposal->>'expectedSourceRevision')`;
}

/** A Task with no estimate is offered a half-hour slot. */
export const DEFAULT_TASK_SLOT_MINUTES = 30;
/** About a week's worth of cards: the agent may hold at most this many pending Tasks proposals. */
export const PLANNING_CARD_CAP = 7;
/** The waking hours whose free time a week's plan may use at most half of. */
export const PLANNING_DAY_START_MINUTE = 8 * 60;
export const PLANNING_DAY_END_MINUTE = 20 * 60;
/** The local calendar that holds accepted Tasks slots. It is the person's to hide or show. */
export const TASKS_CALENDAR_NAME = "nohmi tasks";

/** Marks a calendar event as the hold for one Task, so the Task's own hold never blocks it. */
const holdOf = (taskId: string) =>
  sql`${calendarEvents.raw}->'nohmiTaskHold'->>'taskId' = ${taskId}`;

function busyEvents(userId: string, from: Date, to: Date, exceptTaskId?: string) {
  return and(
    eq(calendarEvents.userId, userId),
    isNull(calendarEvents.deletedAt),
    ne(calendarEvents.status, "cancelled"),
    eq(calendarEvents.transparency, "busy"),
    eq(calendarEvents.allDay, false),
    lt(calendarEvents.startsAt, to),
    gt(calendarEvents.endsAt, from),
    exceptTaskId ? sql`NOT COALESCE(${holdOf(exceptTaskId)}, false)` : undefined,
  );
}

/**
 * Whether [from, to) is free on every one of the person's calendars, hidden ones included: no
 * busy, timed, uncancelled event overlaps it. All-day events and events marked free do not block.
 */
export async function freeOnCalendars(
  db: Reader,
  userId: string,
  from: Date,
  to: Date,
  exceptTaskId?: string,
) {
  const [busy] = await db
    .select({ id: calendarEvents.id })
    .from(calendarEvents)
    .innerJoin(
      calendars,
      and(
        eq(calendars.id, calendarEvents.calendarId),
        eq(calendars.userId, calendarEvents.userId),
        isNull(calendars.deletedAt),
      ),
    )
    .where(busyEvents(userId, from, to, exceptTaskId))
    .limit(1);
  return !busy;
}

/** The next seven days of waking hours in the person's planning timezone. */
export async function planningWeek(db: Reader, userId: string, at: Date) {
  const [user] = await db
    .select({ timezone: users.planningTimezone })
    .from(users)
    .where(eq(users.id, userId));
  const timezone = user?.timezone ?? "UTC";
  const today = localDateAt(at, timezone);
  const windows = Array.from({ length: 7 }, (_, day) => {
    const date = addLocalDays(today, day);
    const from = localDateTimeToUtc(date, PLANNING_DAY_START_MINUTE, timezone);
    const to = localDateTimeToUtc(date, PLANNING_DAY_END_MINUTE, timezone);
    return { from: new Date(Math.max(from.getTime(), at.getTime())), to };
  }).filter((window) => window.to > window.from);
  return { timezone, windows, from: at, to: windows.at(-1)?.to ?? at };
}

/** Minutes of waking time left free on the calendars over the next seven days. */
export async function freeMinutesThisWeek(db: Reader, userId: string, at: Date) {
  return (await weeklyAvailability(db, userId, at)).free;
}
// Count accepted reservations against the original waking-time budget. Otherwise
// accepting each card would keep creating room for another half of the remainder.
async function weeklyAvailability(db: Reader, userId: string, at: Date) {
  const week = await planningWeek(db, userId, at);
  if (!week.windows.length) return { free: 0, held: 0 };
  const busy = await db
    .select({
      startsAt: calendarEvents.startsAt,
      endsAt: calendarEvents.endsAt,
      managed: sql<boolean>`${calendarEvents.provider}='local' AND ${calendarEvents.raw}->'nohmiTaskHold' IS NOT NULL`,
    })
    .from(calendarEvents)
    .innerJoin(
      calendars,
      and(
        eq(calendars.id, calendarEvents.calendarId),
        eq(calendars.userId, calendarEvents.userId),
        isNull(calendars.deletedAt),
      ),
    )
    .where(busyEvents(userId, week.from, week.to));
  let free = 0,
    held = 0;
  for (const window of week.windows) {
    const overlaps = busy
      .map((event) => ({
        managed: event.managed,
        from: Math.max(event.startsAt.getTime(), window.from.getTime()),
        to: Math.min(event.endsAt.getTime(), window.to.getTime()),
      }))
      .filter((span) => span.to > span.from)
      .sort((a, b) => a.from - b.from);
    for (const span of overlaps) if (span.managed) held += span.to - span.from;
    let taken = 0,
      end = window.from.getTime();
    for (const span of overlaps) {
      const from = Math.max(span.from, end);
      if (span.to > from) taken += span.to - from;
      end = Math.max(end, span.to);
    }
    free += window.to.getTime() - window.from.getTime() - taken;
  }
  return { free: Math.floor(free / 60_000), held: Math.ceil(held / 60000) };
}

/**
 * The agent's plan stays small: at most about seven pending Tasks cards, and the time they ask
 * for this week at most half of this week's free waking time.
 */
export async function planningRoom(db: Reader, userId: string, at: Date) {
  const pending = await db
    .select({ proposal: proposals.proposal })
    .from(proposals)
    .where(
      and(
        eq(proposals.userId, userId),
        eq(proposals.workspace, "tasks"),
        eq(proposals.status, "pending"),
        currentTaskProposal(at),
      ),
    );
  const week = await planningWeek(db, userId, at);
  const minutes = pending.reduce((sum, { proposal }) => {
    const start = Date.parse(proposal.scheduledAt);
    if (start < week.from.getTime() || start >= week.to.getTime() || !proposal.endsAt) return sum;
    return sum + (Date.parse(proposal.endsAt) - start) / 60_000;
  }, 0);
  const availability = await weeklyAvailability(db, userId, at);
  return {
    cards: pending.length,
    plannedMinutes: Math.round(minutes) + availability.held,
    freeMinutes: availability.free + availability.held,
    inWeek: (scheduledAt: Date) =>
      scheduledAt.getTime() >= week.from.getTime() && scheduledAt.getTime() < week.to.getTime(),
  };
}

/**
 * The person's local "nohmi tasks" calendar, created on first use. It lives on the local
 * account only, so nothing is written to Google or iCloud; hiding it is the calendar's own
 * visibility toggle. Returns null when the person has no local calendar account.
 */
export async function tasksCalendar(
  tx: Tx,
  principal: Principal,
  requestId: string,
  timezone: string,
) {
  const [existing] = await tx
    .select({ id: calendars.id })
    .from(calendars)
    .where(
      and(
        eq(calendars.userId, principal.userId),
        eq(calendars.provider, "local"),
        eq(calendars.name, TASKS_CALENDAR_NAME),
        isNull(calendars.deletedAt),
      ),
    )
    .limit(1);
  if (existing) return existing.id;
  const [account] = await tx
    .select({ id: calendarAccounts.id })
    .from(calendarAccounts)
    .where(
      and(eq(calendarAccounts.userId, principal.userId), eq(calendarAccounts.provider, "local")),
    )
    .limit(1);
  if (!account) return null;
  const [created] = await tx
    .insert(calendars)
    .values({
      accountId: account.id,
      userId: principal.userId,
      provider: "local",
      name: TASKS_CALENDAR_NAME,
      timezone,
      isSelected: true,
      isWritable: true,
    })
    .returning();
  if (!created) return null;
  await tx.insert(auditEvents).values(
    auditValues({
      principal,
      requestId,
      action: "calendar.created",
      entityType: "calendar",
      entityId: created.id,
      before: null,
      after: { name: created.name, provider: created.provider },
    }),
  );
  return created.id;
}

/** Puts an accepted slot on the nohmi tasks calendar; returns the hold's event id. */
export async function placeTaskHold(
  tx: Tx,
  principal: Principal,
  requestId: string,
  hold: {
    taskId: string;
    proposalId: string;
    title: string;
    startsAt: string;
    endsAt: string;
    timezone: string;
    at: Date;
  },
) {
  const calendarId = await tasksCalendar(tx, principal, requestId, hold.timezone);
  if (!calendarId)
    throw new AppError("conflict", "Set up a local calendar before scheduling a task.");
  const previous = await retireTaskHolds(tx, principal.userId, hold.taskId, hold.at);
  const [event] = await tx
    .insert(calendarEvents)
    .values({
      userId: principal.userId,
      calendarId,
      provider: "local",
      title: hold.title,
      startsAt: new Date(hold.startsAt),
      endsAt: new Date(hold.endsAt),
      timezone: hold.timezone,
      transparency: "busy",
      visibility: "private",
      raw: {
        nohmiTaskHold: {
          taskId: hold.taskId,
          proposalId: hold.proposalId,
          previousEventId: previous[0]?.id,
        },
      },
    })
    .returning({ id: calendarEvents.id });
  if (!event) throw new AppError("conflict", "Could not reserve this time.");
  return event.id;
}

/** A manual time change supersedes the old managed hold as well. */
export async function retireTaskHolds(tx: Tx, userId: string, taskId: string, at: Date) {
  return tx
    .update(calendarEvents)
    .set({ deletedAt: at, updatedAt: at })
    .where(
      and(
        eq(calendarEvents.userId, userId),
        eq(calendarEvents.provider, "local"),
        holdOf(taskId),
        isNull(calendarEvents.deletedAt),
      ),
    )
    .returning({ id: calendarEvents.id });
}

/** Restore only the hold replaced by this decision, never an unrelated deleted event. */
export async function removeTaskHold(
  tx: Tx,
  userId: string,
  taskId: string,
  eventId: string,
  at: Date,
) {
  const [removed] = await tx
    .update(calendarEvents)
    .set({ deletedAt: at, updatedAt: at })
    .where(
      and(
        eq(calendarEvents.id, eventId),
        eq(calendarEvents.userId, userId),
        eq(calendarEvents.provider, "local"),
        holdOf(taskId),
        isNull(calendarEvents.deletedAt),
      ),
    )
    .returning({
      previous: sql<string | null>`${calendarEvents.raw}->'nohmiTaskHold'->>'previousEventId'`,
    });
  if (!removed) throw new AppError("conflict", "The reservation changed.");
  if (removed.previous)
    await tx
      .update(calendarEvents)
      .set({ deletedAt: null, updatedAt: at })
      .where(
        and(
          eq(calendarEvents.id, removed.previous),
          eq(calendarEvents.userId, userId),
          eq(calendarEvents.provider, "local"),
          holdOf(taskId),
        ),
      );
}
