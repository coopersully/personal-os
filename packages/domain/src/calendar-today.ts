import { z } from "zod";
import { type CalendarEvent, calendarEventSchema } from "./calendar.js";
import { idSchema, isoDateTimeSchema } from "./common.js";

/*
 * Calendar's answer to "what's next, what am I doing today, and what later this week affects
 * today" (NOH-187), with the free time between today's commitments (NOH-188). The API computes
 * it so the app and agents read one answer; neither needs an agent to produce it.
 */

const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/**
 * How much of a private event the today answer shows. `full` (the default) shows everything the
 * caller may read; `redacted` is for places others can see, such as a lock screen widget, and
 * shows a private event only as busy time.
 */
export const calendarTodayPrivacySchema = z.enum(["full", "redacted"]);
export type CalendarTodayPrivacy = z.infer<typeof calendarTodayPrivacySchema>;

export const calendarTodayQuerySchema = z.object({
  privacy: calendarTodayPrivacySchema.default("full"),
});
export type CalendarTodayQuery = z.infer<typeof calendarTodayQuerySchema>;

/** Today includes shared calendars. Calendar narrows the same set to personal commitments. */
export function calendarCommitment(
  event: Pick<CalendarEvent, "allDay" | "status" | "transparency">,
  scope: "shown" | { own: boolean },
) {
  return (
    !event.allDay &&
    event.status !== "cancelled" &&
    event.transparency !== "free" &&
    (scope === "shown" || scope.own)
  );
}

/** The title a redacted view shows in place of a private event's. */
export const calendarBusyTitle = "Busy";

/** Free blocks shorter than this are not offered as free time. */
export const calendarFreeBlockMinimumMinutes = 15;

/*
 * Day checks (NOH-189). How meal times are learned is not decided, so these are plain,
 * documented constants rather than anything inferred about the person.
 */

/** Local meal windows, in minutes after midnight, that a day should leave room in. */
export const calendarMealWindows = [
  { meal: "breakfast", start: 7 * 60, end: 10 * 60 },
  { meal: "lunch", start: 11 * 60 + 30, end: 14 * 60 },
  { meal: "dinner", start: 17 * 60 + 30, end: 20 * 60 + 30 },
] as const;
/** The shortest free stretch inside a meal window that counts as room for the meal. */
export const calendarMealMinimumMinutes = 30;
/** A gap between commitments shorter than this is not a break. */
export const calendarBreakMinimumMinutes = 15;
/** A stretch of commitments with no break at least this long makes the day overloaded. */
export const calendarOverloadMinutes = 3 * 60;
/**
 * One event at least this long, such as an offsite or an afternoon with friends, is a part of the
 * day rather than a run of meetings. Its length says nothing about meals or breaks inside it.
 */
export const calendarLongEventMinutes = 4 * 60;

/**
 * One occurrence of an event on the calendar. A repeating event is one record; each of its
 * occurrences carries the record and its own span.
 */
export const calendarOccurrenceSchema = z.object({
  event: calendarEventSchema,
  startsAt: isoDateTimeSchema,
  endsAt: isoDateTimeSchema,
  repeating: z.boolean(),
  /**
   * Whether this occurrence can be the person's next commitment: busy, not cancelled and on a
   * calendar they own. Widgets that move on to a later row without new data pick only these.
   * Absent means true, for answers written before the flag existed.
   */
  countsAsNext: z.boolean().optional(),
});
export type CalendarOccurrence = z.infer<typeof calendarOccurrenceSchema>;

export const calendarFreeBlockSchema = z.object({
  startsAt: isoDateTimeSchema,
  endsAt: isoDateTimeSchema,
  minutes: z.number().int().positive(),
});
export type CalendarFreeBlock = z.infer<typeof calendarFreeBlockSchema>;

/** Something later this week that needs time or attention today. */
export const calendarAheadItemSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("task_due"),
    /** The local day it is due. */
    date: isoDateSchema,
    task: z.object({
      id: idSchema,
      title: z.string(),
      dueAt: isoDateTimeSchema,
      estimateMinutes: z.number().int().nullable(),
    }),
  }),
  z.object({
    kind: z.literal("all_day_event"),
    date: isoDateSchema,
    occurrence: calendarOccurrenceSchema,
  }),
]);
export type CalendarAheadItem = z.infer<typeof calendarAheadItemSchema>;

const calendarSpanSchema = z.object({ startsAt: isoDateTimeSchema, endsAt: isoDateTimeSchema });

export const calendarMealCheckSchema = z.object({
  meal: z.enum(["breakfast", "lunch", "dinner"]),
  window: calendarSpanSchema,
  /**
   * The meal is on the calendar by name at any time today, or a free stretch of at least
   * `calendarMealMinimumMinutes` falls inside the window.
   */
  hasRoom: z.boolean(),
});
export type CalendarMealCheck = z.infer<typeof calendarMealCheckSchema>;

export const calendarDayChecksSchema = z.object({
  /** Each meal window today, whether or not it has passed, measured on the person's own calendars. */
  meals: z.array(calendarMealCheckSchema),
  /**
   * Today's longest stretch of back-to-back commitments with no break, when it is long enough to
   * overload the day. A named meal is a break; work hours and one long event are not commitments here.
   */
  overload: calendarSpanSchema.extend({ minutes: z.number().int().positive() }).nullable(),
  /** Open tasks due today, set against the rest of today's free time. */
  mustDos: z.object({
    /** False when the caller cannot read Tasks. */
    included: z.boolean(),
    tasks: z.array(
      z.object({
        id: idSchema,
        title: z.string(),
        dueAt: isoDateTimeSchema,
        estimateMinutes: z.number().int().nullable(),
      }),
    ),
    estimatedMinutes: z.number().int().nonnegative(),
    /** Must-dos with no estimate, so `estimatedMinutes` understates them. */
    unestimated: z.number().int().nonnegative(),
    /** The same as `freeTime.totalMinutes`. */
    freeMinutes: z.number().int().nonnegative(),
  }),
});
export type CalendarDayChecks = z.infer<typeof calendarDayChecksSchema>;

export const calendarTodaySchema = z.object({
  generatedAt: isoDateTimeSchema,
  timeZone: z.string(),
  /** Today in the account's planning timezone. */
  date: isoDateSchema,
  /**
   * The next commitment on the person's own calendars that has not started yet: today's, or, when
   * today has none left, one that starts within three hours, just past midnight.
   */
  next: z
    .object({
      occurrence: calendarOccurrenceSchema,
      startsInMinutes: z.number().int().nonnegative(),
      /**
       * Where to join the next commitment: its conference link, or its location when that is
       * itself a web address. Null when it has neither, or when a redacted view hides it.
       */
      joinUrl: z.string().nullable(),
    })
    .nullable(),
  /** Timed events in progress now, earliest first. */
  happeningNow: z.array(calendarOccurrenceSchema),
  /** Other timed events still to start today. Shared calendars may precede the next commitment. */
  later: z.array(calendarOccurrenceSchema),
  /** Today's all-day events. */
  allDay: z.array(calendarOccurrenceSchema),
  /** Nothing is in progress and no timed event is left today, whatever `next` holds past midnight. */
  nothingLeft: z.boolean(),
  ahead: z.object({
    /** Tomorrow through the last day of the account's week; empty on the week's last day. */
    from: isoDateSchema,
    through: isoDateSchema,
    items: z.array(calendarAheadItemSchema),
    /** False when the caller cannot read Tasks, so deadlines from Tasks are not included. */
    tasksIncluded: z.boolean(),
  }),
  freeTime: z.object({
    /** Older answers predate occupancy coverage. Never identify hidden calendars. */
    coverage: z
      .object({
        complete: z.boolean(),
        reasons: z.array(z.enum(["no_source", "disconnected", "stale", "recurrence_unresolved"])),
      })
      .optional(),
    /** The rest of today's planning window (workday hours) that free time is measured in. */
    window: z.object({ startsAt: isoDateTimeSchema, endsAt: isoDateTimeSchema }),
    blocks: z.array(calendarFreeBlockSchema),
    totalMinutes: z.number().int().nonnegative(),
    minimumBlockMinutes: z.number().int().positive(),
    /** Shown calendars whose events count as busy time. */
    countedCalendarIds: z.array(idSchema),
    /** Shown calendars that belong to someone else, so they do not reduce free time. */
    othersCalendars: z.array(z.object({ id: idSchema, name: z.string() })),
    /** Repeating events whose rule nohmi could not expand, so their occurrences are missing. */
    unexpandedRepeatingEvents: z.number().int().nonnegative(),
  }),
  checks: calendarDayChecksSchema,
});
export type CalendarToday = z.infer<typeof calendarTodaySchema>;
