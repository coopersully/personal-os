import { z } from "zod";
import { calendarEventSchema } from "./calendar.js";
import { isoDateTimeSchema, timeZoneSchema } from "./common.js";
import { reminderSchema } from "./reminder.js";
import { taskSchema } from "./task.js";

export const dailyBriefSchema = z.object({
  allDay: z.array(calendarEventSchema),
  anytime: z.array(reminderSchema),
  /** Left out when the calendar or tasks are withheld, because free time is then unknown. */
  capacity: z
    .object({
      availableMinutes: z.int().nonnegative(),
      busyMinutes: z.int().nonnegative(),
      flexibleTaskMinutes: z.int().nonnegative(),
      overcommitted: z.boolean(),
      scheduledTaskMinutes: z.int().nonnegative(),
      workdayEndsAt: isoDateTimeSchema,
      workdayStartsAt: isoDateTimeSchema,
    })
    .optional(),
  generatedAt: isoDateTimeSchema,
  laterToday: z.array(calendarEventSchema),
  next: calendarEventSchema.nullable(),
  now: z.array(calendarEventSchema),
  overdue: z.array(reminderSchema),
  recommendedTasks: z
    .array(
      z.object({
        capacity: z.enum(["does_not_fit", "fits_remaining_time", "needs_estimate", "unknown"]),
        task: taskSchema,
        urgency: z.enum(["due_today", "inbox", "next", "overdue"]),
      }),
    )
    .default([]),
  /**
   * How many incomplete reminders the brief read. When truncated, the oldest
   * reminders beyond the page cap are missing; list_reminders reads the rest.
   */
  reminderCoverage: z.object({ read: z.int().nonnegative(), truncated: z.boolean() }).optional(),
  timeZone: timeZoneSchema,
  /** Parts this connection may not read. Their lists are empty because of that, not a free day. */
  withheld: z.array(z.enum(["calendar", "reminders", "tasks"])).optional(),
  tasks: z.array(taskSchema),
  completedTasks: z.array(taskSchema),
  today: z.array(reminderSchema),
  tomorrow: z.array(calendarEventSchema),
});
export type DailyBrief = z.infer<typeof dailyBriefSchema>;
