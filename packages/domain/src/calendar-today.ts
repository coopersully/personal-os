import { z } from "zod";
import { calendarEventSchema } from "./calendar.js";
import { idSchema, isoDateTimeSchema } from "./common.js";

/*
 * Calendar's answer to "what's next, what am I doing today, and what later this week affects
 * today" (NOH-187), with the free time between today's commitments (NOH-188). The API computes
 * it so the app and agents read one answer; neither needs an agent to produce it.
 */

const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** Free blocks shorter than this are not offered as free time. */
export const calendarFreeBlockMinimumMinutes = 15;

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

export const calendarTodaySchema = z.object({
  generatedAt: isoDateTimeSchema,
  timeZone: z.string(),
  /** Today in the account's planning timezone. */
  date: isoDateSchema,
  /** The next commitment on the person's own calendars that has not started yet. */
  next: z
    .object({
      occurrence: calendarOccurrenceSchema,
      startsInMinutes: z.number().int().nonnegative(),
    })
    .nullable(),
  /** Timed events in progress now, earliest first. */
  happeningNow: z.array(calendarOccurrenceSchema),
  /** The rest of today's timed events after the next commitment, in time order. */
  later: z.array(calendarOccurrenceSchema),
  /** Today's all-day events. */
  allDay: z.array(calendarOccurrenceSchema),
  /** Nothing is in progress and no timed event is left today. */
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
});
export type CalendarToday = z.infer<typeof calendarTodaySchema>;
