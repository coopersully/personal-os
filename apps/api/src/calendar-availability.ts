import { createHash } from "node:crypto";
import {
  calendarAccounts,
  calendarEvents,
  calendars,
  type Database,
  users,
} from "@personal-os/database";
import { type CalendarToday, localDateTimeToUtc, parseLocalDate } from "@personal-os/domain";
import { and, eq, gt, isNull, lt, ne, or, sql } from "drizzle-orm";
import { repairCalendarAllDayRange } from "./calendar-all-day-repair.js";
import { icloudSeriesOccurrences } from "./calendar-icloud-series.js";
import { CALENDAR_PLAYBOOK } from "./calendar-playbook.js";
import { type CalendarDayTimes, dayTimes, eventOccurrences } from "./calendar-today.js";
import { AppError } from "./errors.js";

type Interval = { from: Date; to: Date };
type AvailabilityRequest = Interval & {
  userId: string;
  now: Date;
  /** The local event being moved. Its own busy mirrors cannot conflict with it. */
  excludeEventId?: string;
};
type Coverage = NonNullable<CalendarToday["freeTime"]["coverage"]>;
export type CalendarAvailability = {
  zone: string;
  revision: string;
  conflicts: Interval[];
  windows: Interval[];
  coverage: Coverage;
  timedConflicts: Interval[];
  allDayConflicts: Interval[];
  /** The timed events one by one, for Today's free time and checks. */
  dayTimes: CalendarDayTimes;
};

function union(intervals: Interval[], range: Interval) {
  const merged: Interval[] = [];
  for (const interval of intervals.sort((a, b) => a.from.getTime() - b.from.getTime())) {
    const from = new Date(Math.max(interval.from.getTime(), range.from.getTime()));
    const to = new Date(Math.min(interval.to.getTime(), range.to.getTime()));
    if (to <= from) continue;
    const previous = merged.at(-1);
    if (!previous || previous.to < from) merged.push({ from, to });
    else if (previous.to < to) previous.to = to;
  }
  return merged;
}

function complement(range: Interval, conflicts: Interval[]) {
  let from = range.from;
  const windows: Interval[] = [];
  for (const conflict of conflicts) {
    if (from < conflict.from) windows.push({ from, to: conflict.from });
    from = conflict.to;
  }
  if (from < range.to) windows.push({ from, to: range.to });
  return windows;
}

/**
 * Read one consistent statement snapshot, including empty calendars and failed first syncs.
 * Display selection is deliberately absent. Match Today ownership (primary or writable).
 * A caller must already have Calendar access for userId. No provider data enters the result: an
 * event's name only decides whether its time is a meal or work hours.
 */
export async function readCalendarAvailability(
  db: Pick<Database, "select">,
  input: AvailabilityRequest,
): Promise<CalendarAvailability> {
  return (await readCalendarAvailabilitySnapshot(db, input)).availability;
}

// Private settlement metadata. Keep sync timing out of public results and revision hashes.
export async function readCalendarAvailabilitySnapshot(
  db: Pick<Database, "select">,
  input: AvailabilityRequest,
): Promise<{ availability: CalendarAvailability; freshThrough: number }> {
  const { userId, from, to, now, excludeEventId } = input;
  if (!(from < to) || !Number.isFinite(now.getTime()))
    throw new AppError("invalid_request", "Choose a valid availability range.");
  // Allow one day each for legacy DATE drift and planning-zone conversion.
  const margin = 2 * 86_400_000;
  // The connector projects only the first VEVENT and only its RRULE. A detached
  // instance may come first, or an RDATE may be the entire recurrence set. Read
  // those from the document, and keep them in scope even if the projected event is outside the range
  // or cancelled. Unfold content lines and ignore VTIMEZONE's own DST rules.
  const unprojectedSeries = sql<boolean>`case when ${calendarEvents.provider} = 'icloud'
    and ${calendarEvents.recurrence} = '[]'::jsonb then
      regexp_replace(
        regexp_replace(coalesce(${calendarEvents.raw} ->> 'data', ''), '\\r?\\n[ \\t]', '', 'g'),
        '(^|[\\r\\n])BEGIN:VTIMEZONE[\\r\\n].*?[\\r\\n]END:VTIMEZONE', '', 'gis'
      ) ~* '(^|[\\r\\n])(RECURRENCE-ID|RRULE|RDATE)[:;]'
    else false end`;
  // These fields describe the first VEVENT only. A detached occurrence can
  // be accepted or busy even when the master is declined, cancelled or free.
  const projectedBusy = sql<boolean>`${and(
    ne(calendarEvents.status, "cancelled"),
    ne(calendarEvents.transparency, "free"),
    or(eq(calendarEvents.allDay, false), eq(calendarEvents.eventType, "out_of_office")),
    sql`not exists (
      select 1 from jsonb_array_elements(${calendarEvents.attendees}) attendee
      where attendee->>'response' = 'declined'
        and lower(trim(attendee->>'email')) = lower(trim(${calendarAccounts.email}))
    )`,
  )}`;
  const rows = await db
    .select({
      zone: users.planningTimezone,
      account: {
        id: calendarAccounts.id,
        email: calendarAccounts.email,
        enabled: calendarAccounts.calendarEnabled,
        status: calendarAccounts.syncStatus,
        recovery: calendarAccounts.syncRecovery,
        capabilities: calendarAccounts.syncCapabilities,
        lastSyncedAt: calendarAccounts.lastSyncedAt,
        provider: calendarAccounts.provider,
      },
      source: {
        id: calendars.id,
        isPrimary: calendars.isPrimary,
        isWritable: calendars.isWritable,
        lastSyncedAt: calendars.lastSyncedAt,
      },
      event: {
        id: calendarEvents.id,
        title: calendarEvents.title,
        startsAt: calendarEvents.startsAt,
        endsAt: calendarEvents.endsAt,
        allDay: calendarEvents.allDay,
        provider: calendarEvents.provider,
        timezone: calendarEvents.timezone,
        recurrence: calendarEvents.recurrence,
        unprojectedSeries,
        // Only retrieve the fields needed for DATE repair and iCloud exceptions.
        raw: sql<Record<string, unknown> | null>`case
          when ${calendarEvents.provider} = 'google' and ${calendarEvents.allDay}
            then jsonb_build_object(
              'start', jsonb_build_object('date', ${calendarEvents.raw} #> '{start,date}'),
              'end', jsonb_build_object('date', ${calendarEvents.raw} #> '{end,date}')
            )
          when ${calendarEvents.provider} = 'icloud' and
            (${calendarEvents.allDay} or ${calendarEvents.recurrence} <> '[]'::jsonb
              or ${unprojectedSeries})
            then jsonb_build_object('data', ${calendarEvents.raw} -> 'data')
          else null end`,
      },
    })
    .from(users)
    .leftJoin(calendarAccounts, eq(calendarAccounts.userId, users.id))
    .leftJoin(
      calendars,
      and(
        eq(calendars.accountId, calendarAccounts.id),
        eq(calendars.userId, users.id),
        isNull(calendars.deletedAt),
      ),
    )
    .leftJoin(
      calendarEvents,
      and(
        eq(calendarAccounts.calendarEnabled, true),
        or(eq(calendars.isWritable, true), eq(calendars.isPrimary, true)),
        eq(calendarEvents.calendarId, calendars.id),
        eq(calendarEvents.userId, users.id),
        isNull(calendarEvents.deletedAt),
        excludeEventId
          ? and(
              ne(calendarEvents.id, excludeEventId),
              or(
                isNull(calendarEvents.blockSourceEventId),
                ne(calendarEvents.blockSourceEventId, excludeEventId),
              ),
            )
          : undefined,
        or(
          unprojectedSeries,
          // Read the original instead of applying the first event's filters.
          and(
            eq(calendarEvents.provider, "icloud"),
            sql`${calendarEvents.recurrence} <> '[]'::jsonb`,
          ),
          and(
            projectedBusy,
            or(
              and(lt(calendarEvents.startsAt, to), gt(calendarEvents.endsAt, from)),
              and(
                eq(calendarEvents.allDay, true),
                lt(calendarEvents.startsAt, new Date(to.getTime() + margin)),
                gt(calendarEvents.endsAt, new Date(from.getTime() - margin)),
              ),
              and(
                lt(calendarEvents.startsAt, to),
                sql`${calendarEvents.recurrence} <> '[]'::jsonb`,
              ),
            ),
          ),
        ),
      ),
    )
    .where(eq(users.id, userId));
  const zone = rows[0]?.zone;
  if (!zone) throw new AppError("not_found", "Account not found.");
  const gaps = new Set<Coverage["reasons"][number]>();
  const sources = new Set<string>();
  let freshThrough = Number.POSITIVE_INFINITY;
  const timed: (Interval & { title: string })[] = [];
  const allDay: Interval[] = [];
  const span = { from: from.getTime(), to: to.getTime() };
  for (const { account, source, event } of rows) {
    if (!account || (source && !source.isPrimary && !source.isWritable)) continue;
    if (!account.enabled) {
      if (source) gaps.add("disconnected");
      continue;
    }
    if (!source) {
      if (account.provider !== "local") gaps.add("no_source");
      continue;
    }
    if (!sources.has(source.id)) {
      sources.add(source.id);
      if (account.provider !== "local") {
        const scoped = account.capabilities?.calendar;
        const recovery = scoped ? scoped.health.recovery : account.recovery;
        const synced = source.lastSyncedAt ?? (scoped ? scoped.lastSyncedAt : account.lastSyncedAt);
        const syncedAt = synced ? new Date(synced).getTime() : Number.NaN;
        const maxAge = CALENDAR_PLAYBOOK.sourceFreshnessMinutes * 60_000;
        const age = now.getTime() - syncedAt;
        freshThrough = Math.min(freshThrough, syncedAt + maxAge);
        if (recovery === "reconnect" || recovery === "operator") gaps.add("disconnected");
        else if (
          account.status === "syncing" ||
          (scoped ? scoped.errorCode : account.status === "error") ||
          recovery ||
          !(age >= 0 && age <= maxAge)
        )
          gaps.add("stale");
      }
    }
    if (!event) continue;
    if (event.unprojectedSeries || (event.provider === "icloud" && event.recurrence.length > 0)) {
      const occurrences = icloudSeriesOccurrences(event.raw?.data, span, zone);
      if (!occurrences) gaps.add("recurrence_unresolved");
      const email = account.email?.trim().toLowerCase();
      for (const occurrence of occurrences ?? [])
        if (
          // An all-day iCloud event has no out-of-office type, so it leaves the day open.
          !occurrence.allDay &&
          occurrence.status !== "cancelled" &&
          occurrence.transparency !== "free" &&
          !(email && occurrence.declinedBy.includes(email))
        )
          timed.push({
            title: occurrence.title,
            from: new Date(occurrence.startsAt),
            to: new Date(occurrence.endsAt),
          });
      continue;
    }
    const add = (from: Date, to: Date) => {
      if (event.allDay) allDay.push({ from, to });
      else timed.push({ title: event.title, from, to });
    };
    if (!event.recurrence.length) {
      const local = (date: Date) =>
        event.allDay && event.provider !== "local"
          ? localDateTimeToUtc(parseLocalDate(date.toISOString().slice(0, 10)), 0, zone)
          : date;
      const repaired = repairCalendarAllDayRange(event);
      add(local(repaired.startsAt), local(repaired.endsAt));
      continue;
    }
    // Google stores expanded instances.
    if (event.provider === "google") continue;
    const occurrences = eventOccurrences(
      { ...event, startsAt: event.startsAt.toISOString(), endsAt: event.endsAt.toISOString() },
      span,
      zone,
    );
    if (!occurrences) gaps.add("recurrence_unresolved");
    for (const occurrence of occurrences ?? [])
      add(new Date(occurrence.startsAt), new Date(occurrence.endsAt));
  }
  if (!sources.size) gaps.add("no_source");
  const coverage = { complete: gaps.size === 0, reasons: [...gaps].sort() };
  const timedConflicts = union(timed, input);
  const allDayConflicts = union(allDay, input);
  const conflicts = union([...timedConflicts, ...allDayConflicts], input);
  // Hash occupancy, not provider sync timestamps, display settings or private details.
  const revision = createHash("sha256")
    .update(
      JSON.stringify([
        userId,
        zone,
        from,
        to,
        [...sources].sort(),
        conflicts,
        timedConflicts,
        coverage,
      ]),
    )
    .digest("hex");
  return {
    freshThrough,
    availability: {
      revision,
      zone,
      conflicts,
      timedConflicts,
      allDayConflicts,
      dayTimes: dayTimes(
        timed.map(({ title, from, to }) => ({ title, from: from.getTime(), to: to.getTime() })),
      ),
      coverage,
      windows: coverage.complete ? complement(input, conflicts) : [],
    },
  };
}
