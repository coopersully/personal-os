import { z } from "zod";
import { idSchema, isoDateTimeSchema, timeZoneSchema } from "./common.js";
import { addLocalDays, type LocalDate, localDateToIso } from "./time.js";
import { decisionRevisionSchema } from "./workspace-decision.js";

/**
 * The Sunday plan (docs/specs/workspace-agents.md, "The Sunday plan"): one plan per person and
 * week. Tasks says what needs time, Calendar says when there is room, and each suggested time is
 * one yes/no card on the shared decision stack. Nothing is scheduled until the person says yes.
 *
 * It works by hand with no agent. Once the coordinator is connected it prepares the same cards on
 * Sunday, so they are waiting on Today.
 */

/** Most cards one week's plan ever asks, counting the ones already answered. */
export const WEEK_PLAN_CARD_LIMIT = 7;
/** Local hour on Sunday from which the coordinator may prepare the week ahead. */
export const WEEK_PLAN_SUNDAY_HOUR = 12;

const weekday = (day: LocalDate) =>
  new Date(Date.UTC(day.year, day.month - 1, day.day)).getUTCDay();

/**
 * The Monday of the week being planned: this week until Thursday, so a missed Sunday can still be
 * planned, and the week ahead from Friday on.
 */
export function weekPlanMonday(today: LocalDate): string {
  const day = weekday(today);
  const sinceMonday = (day + 6) % 7;
  return localDateToIso(addLocalDays(today, sinceMonday >= 4 ? 7 - sinceMonday : -sinceMonday));
}

/** Sunday afternoon is when the plan is due. Monday and Tuesday recover a missed Sunday. */
export function weekPlanIsDue(today: LocalDate, hour: number): boolean {
  const day = weekday(today);
  return day === 0 ? hour >= WEEK_PLAN_SUNDAY_HOUR : day === 1 || day === 2;
}

export const weekPlanCardSchema = z.object({
  /** The schedule decision on Today. Answer it with its own revision. */
  id: idSchema,
  decisionRevision: decisionRevisionSchema,
  status: z.enum(["pending", "accepted", "declined"]),
  taskId: idSchema,
  title: z.string(),
  reason: z.string(),
  startsAt: isoDateTimeSchema,
  endsAt: isoDateTimeSchema,
});
export type WeekPlanCard = z.infer<typeof weekPlanCardSchema>;

/** A time the plan would suggest next. It becomes a card only when the plan is prepared. */
export const weekPlanSuggestionSchema = z.object({
  taskId: idSchema,
  title: z.string(),
  reason: z.string(),
  startsAt: isoDateTimeSchema,
  endsAt: isoDateTimeSchema,
});
export type WeekPlanSuggestion = z.infer<typeof weekPlanSuggestionSchema>;

/**
 * Why a task that wants time this week has no suggested time.
 * - `needs_estimate`: nobody has said how long it takes. nohmi never guesses.
 * - `week_full`: the card limit or half of the week's free time is used.
 * - `no_opening`: no free stretch is long enough before it is due.
 * - `calendar_unavailable`: the calendars could not be read completely, so no time is offered.
 */
export const weekPlanLeftOutSchema = z.object({
  taskId: idSchema,
  taskRevision: z.int().positive(),
  title: z.string(),
  why: z.enum(["needs_estimate", "week_full", "no_opening", "calendar_unavailable"]),
  estimateMinutes: z.int().positive().nullable(),
  dueAt: isoDateTimeSchema.nullable(),
});
export type WeekPlanLeftOut = z.infer<typeof weekPlanLeftOutSchema>;

export const weekPlanSchema = z.object({
  /** The Monday of the week, in the person's planning time zone. */
  weekOf: z.iso.date(),
  timezone: timeZoneSchema,
  /** Changes whenever the plan is prepared, skipped or resumed. 0 before any of those. */
  revision: z.int().nonnegative(),
  skipped: z.boolean(),
  /** Whether the coordinator may prepare plans at all. By hand always works. */
  automatic: z.boolean(),
  /** True when the coordinator should prepare this week's plan on its current run. */
  due: z.boolean(),
  prepared: z.object({ at: isoDateTimeSchema, by: z.enum(["person", "agent"]) }).nullable(),
  /** Who chose the tasks: the Tasks agent's picks for this week, or nohmi's fixed order. */
  pickedBy: z.enum(["tasks_agent", "due_and_priority"]),
  /** False when a calendar is stale or disconnected, so free time cannot be known. */
  calendarReady: z.boolean(),
  cards: z.array(weekPlanCardSchema),
  suggestions: z.array(weekPlanSuggestionSchema).max(WEEK_PLAN_CARD_LIMIT),
  leftOut: z.array(weekPlanLeftOutSchema),
});
export type WeekPlan = z.infer<typeof weekPlanSchema>;

export const prepareWeekPlanSchema = z
  .object({
    weekOf: z.iso.date(),
    /** The plan revision read just before; a changed plan is never prepared over. */
    expectedRevision: z.int().nonnegative(),
    /** The registered coordinator's schedule. Required from the coordinator, refused otherwise. */
    scheduleId: idSchema.optional(),
    /**
     * The coordinator's refinement: the suggested tasks to ask about, most important first, each
     * with an optional clearer reason. Times are worked out again in this order. Leave it out to
     * ask about every suggestion as it stands.
     */
    picks: z
      .array(
        z
          .object({
            taskId: idSchema,
            reason: z.string().trim().min(1).max(200).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(WEEK_PLAN_CARD_LIMIT)
      .refine((picks) => new Set(picks.map((pick) => pick.taskId)).size === picks.length, {
        message: "List each task once.",
      })
      .optional(),
  })
  .strict();
export type PrepareWeekPlanInput = z.infer<typeof prepareWeekPlanSchema>;

export const skipWeekPlanSchema = z
  .object({
    weekOf: z.iso.date(),
    expectedRevision: z.int().nonnegative(),
    /** False brings a skipped week back, with any unanswered cards that still fit. */
    skipped: z.boolean(),
  })
  .strict();
export type SkipWeekPlanInput = z.infer<typeof skipWeekPlanSchema>;

export const weekPlanAutomaticSchema = z.object({ automatic: z.boolean() }).strict();
export type WeekPlanAutomaticInput = z.infer<typeof weekPlanAutomaticSchema>;
