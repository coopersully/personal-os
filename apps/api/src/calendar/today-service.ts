import {
  calendarAccounts,
  calendarEvents as calendarEventRows,
  calendars as calendarRows,
  type Database,
  users,
} from "@personal-os/database";
import type {
  AccessScope,
  Calendar,
  CalendarEvent,
  CalendarToday,
  CalendarTodayPrivacy,
  EventListQuery,
  Task,
  TaskListQuery,
} from "@personal-os/domain";
import { addLocalDays, localDateAt, localDateRange } from "@personal-os/domain";
import { and, eq, inArray, sql } from "drizzle-orm";
import { AppError } from "../errors.js";
import { createWorkspaceSettingsService } from "../workspace-settings/service.js";
import { readCalendarAvailability } from "./availability.js";
import { type IcloudOccurrence, icloudSeriesOccurrences } from "./icloud-series.js";
import {
  applyCalendarTodayPrivacy,
  buildCalendarToday,
  calendarTodayEnd,
  commitmentsStarting,
  nextWeekStart,
} from "./today.js";

type CalendarTodayServiceOptions = {
  db: Database;
  listCalendars: (userId: string) => Promise<Calendar[]>;
  listEvents: (
    userId: string,
    query: EventListQuery,
    options: { asSeries?: boolean },
  ) => Promise<CalendarEvent[]>;
  listTasks: (
    userId: string,
    query: TaskListQuery,
  ) => Promise<Task[] | { items: Task[]; nextCursor: string | null }>;
  now: () => Date;
};

const maximumTaskPages = 20;

/**
 * Open tasks due from `dueAfter` (the start of today) to `dueBefore`; deadlines past the week cannot
 * affect it, and overdue tasks are not part of the answer.
 */
async function openTasksDue(
  options: CalendarTodayServiceOptions,
  userId: string,
  dueAfter: string,
  dueBefore: string,
): Promise<Task[]> {
  const items: Task[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < maximumTaskPages; page += 1) {
    const result = await options.listTasks(userId, {
      lifecycle: "open",
      dueAfter,
      dueBefore,
      limit: 100,
      ...(cursor ? { cursor } : {}),
    });
    if (Array.isArray(result)) return [...items, ...result];
    items.push(...result.items);
    if (result.nextCursor === null || result.nextCursor === cursor) return items;
    cursor = result.nextCursor;
  }
  throw new AppError("internal_error", `Task pagination exceeded ${maximumTaskPages} pages.`);
}

/** The occurrences in `range` of each repeating iCloud event, read from its stored document. */
async function icloudSeries(
  db: Database,
  userId: string,
  events: readonly CalendarEvent[],
  range: { from: string; to: string },
  timeZone: string,
): Promise<Map<string, IcloudOccurrence[] | null>> {
  const ids = events
    .filter((event) => event.provider === "icloud" && event.recurrence.length > 0)
    .map((event) => event.id);
  if (!ids.length) return new Map();
  const rows = await db
    .select({ id: calendarEventRows.id, data: sql<unknown>`${calendarEventRows.raw} -> 'data'` })
    .from(calendarEventRows)
    .where(and(eq(calendarEventRows.userId, userId), inArray(calendarEventRows.id, ids)));
  const span = { from: Date.parse(range.from), to: Date.parse(range.to) };
  return new Map(
    rows.map(({ id, data }) => [id, icloudSeriesOccurrences(data, span, timeZone)] as const),
  );
}

/** Calendar's today answer: next commitment, the rest of today, this week's deadlines, free time. */
export function createCalendarTodayService(options: CalendarTodayServiceOptions) {
  const settings = createWorkspaceSettingsService(options.db, options.now);
  const calendarEmailsOf = async (userId: string) => {
    const accounts = await options.db
      .select({ calendarId: calendarRows.id, email: calendarAccounts.email })
      .from(calendarRows)
      .innerJoin(calendarAccounts, eq(calendarAccounts.id, calendarRows.accountId))
      .where(eq(calendarRows.userId, userId));
    return new Map(
      accounts.flatMap(({ calendarId, email }) => (email ? [[calendarId, email] as const] : [])),
    );
  };
  return {
    /** The person's own commitments that start after one instant and by another, for an alert. */
    async starting(userId: string, after: Date, until: Date) {
      const range = { from: after.toISOString(), to: new Date(until.getTime() + 1).toISOString() };
      const events = await options.listEvents(userId, range, { asSeries: true });
      if (!events.length) return [];
      const [[user], calendars, calendarEmails] = await Promise.all([
        options.db
          .select({ timeZone: users.planningTimezone })
          .from(users)
          .where(eq(users.id, userId)),
        options.listCalendars(userId),
        calendarEmailsOf(userId),
      ]);
      if (!user) return [];
      return commitmentsStarting(
        {
          timeZone: user.timeZone,
          calendars: calendars.filter((calendar) => calendar.isSelected),
          events,
          calendarEmails,
          icloudSeries: await icloudSeries(options.db, userId, events, range, user.timeZone),
        },
        after,
        until,
      );
    },
    async timeCheck(
      userId: string,
      input: { startsAt: string; endsAt: string; excludeEventId?: string },
    ): Promise<{ state: "busy" | "free" | "unknown" }> {
      const from = new Date(input.startsAt),
        to = new Date(input.endsAt);
      if (
        !Number.isFinite(from.getTime()) ||
        !Number.isFinite(to.getTime()) ||
        !(from < to) ||
        to.getTime() - from.getTime() > 31 * 86_400_000
      )
        throw new AppError("invalid_request", "Choose a valid time range of at most 31 days.");
      const occupancy = await readCalendarAvailability(options.db, {
        userId,
        from,
        to,
        now: options.now(),
        ...(input.excludeEventId && { excludeEventId: input.excludeEventId }),
      });
      return {
        state: occupancy.conflicts.length
          ? "busy"
          : occupancy.coverage.complete
            ? "free"
            : "unknown",
      };
    },
    async today(
      userId: string,
      scopes?: ReadonlySet<AccessScope>,
      privacy: CalendarTodayPrivacy = "full",
    ): Promise<CalendarToday> {
      const now = options.now();
      const [user] = await options.db
        .select({
          end: users.workdayEndMinute,
          start: users.workdayStartMinute,
          timeZone: users.planningTimezone,
        })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);
      if (!user) throw new AppError("not_found", "Account not found.");
      const { preferences } = await settings.get(userId, "calendar");
      const today = localDateAt(now, user.timeZone);
      const weekEnd = nextWeekStart(today, preferences.weekStartsOn);
      // Today through the last day of the week; `nextWeekStart` is always after today.
      const range = localDateRange(today, weekEnd, user.timeZone);
      const eventRange = {
        from: range.from,
        to: calendarTodayEnd(now, range.to).toISOString(),
      };
      const canReadTasks = scopes?.has("tasks:read") ?? true;
      const day = localDateRange(today, addLocalDays(today, 1), user.timeZone);
      const [calendars, events, tasks, calendarEmails, occupancy] = await Promise.all([
        options.listCalendars(userId),
        options.listEvents(userId, eventRange, { asSeries: true }),
        canReadTasks ? openTasksDue(options, userId, range.from, range.to) : Promise.resolve(null),
        calendarEmailsOf(userId),
        readCalendarAvailability(options.db, {
          userId,
          now,
          from: new Date(day.from),
          to: new Date(day.to),
        }),
      ]);
      const series = await icloudSeries(options.db, userId, events, eventRange, user.timeZone);
      const answer = buildCalendarToday({
        now,
        timeZone: user.timeZone,
        weekStartsOn: preferences.weekStartsOn,
        workday: { start: user.start, end: user.end },
        calendars: calendars.filter((calendar) => calendar.isSelected),
        events,
        tasks,
        calendarEmails,
        occupancy,
        icloudSeries: series,
      });
      return applyCalendarTodayPrivacy(answer, privacy);
    },
  };
}
