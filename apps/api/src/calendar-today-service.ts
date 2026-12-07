import { type Database, users } from "@personal-os/database";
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
import { localDateAt, localDateRange } from "@personal-os/domain";
import { eq } from "drizzle-orm";
import { applyCalendarTodayPrivacy, buildCalendarToday, nextWeekStart } from "./calendar-today.js";
import { AppError } from "./errors.js";
import { createWorkspaceSettingsService } from "./workspace-settings/service.js";

type CalendarTodayServiceOptions = {
  db: Database;
  listCalendars: (userId: string) => Promise<Calendar[]>;
  listEvents: (
    userId: string,
    query: EventListQuery,
    options: { includeRepeating?: boolean },
  ) => Promise<CalendarEvent[]>;
  listTasks: (
    userId: string,
    query: TaskListQuery,
  ) => Promise<Task[] | { items: Task[]; nextCursor: string | null }>;
  now: () => Date;
};

const maximumTaskPages = 20;

/** Open tasks due before `dueBefore`; deadlines past the week cannot affect it. */
async function openTasksDueBefore(
  options: CalendarTodayServiceOptions,
  userId: string,
  dueBefore: string,
): Promise<Task[]> {
  const items: Task[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < maximumTaskPages; page += 1) {
    const result = await options.listTasks(userId, {
      lifecycle: "open",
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

/** Calendar's today answer: next commitment, the rest of today, this week's deadlines, free time. */
export function createCalendarTodayService(options: CalendarTodayServiceOptions) {
  const settings = createWorkspaceSettingsService(options.db, options.now);
  return {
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
      const canReadTasks = scopes?.has("tasks:read") ?? true;
      const [calendars, events, tasks] = await Promise.all([
        options.listCalendars(userId),
        options.listEvents(userId, range, { includeRepeating: true }),
        canReadTasks ? openTasksDueBefore(options, userId, range.to) : Promise.resolve(null),
      ]);
      const answer = buildCalendarToday({
        now,
        timeZone: user.timeZone,
        weekStartsOn: preferences.weekStartsOn,
        workday: { start: user.start, end: user.end },
        calendars: calendars.filter((calendar) => calendar.isSelected),
        events,
        tasks,
      });
      return applyCalendarTodayPrivacy(answer, privacy);
    },
  };
}
