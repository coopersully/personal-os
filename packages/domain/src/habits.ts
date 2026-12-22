import { z } from "zod";
import { idSchema, isoDateTimeSchema } from "./common.js";

/** A habit logs one tracker. Rating and text trackers record answers, not something to repeat. */
export const habitKindSchema = z.enum(["yes_no", "count", "duration", "quantity"]);
export type HabitKind = z.infer<typeof habitKindSchema>;

const name = z.string().trim().min(1).max(200);
const cue = z.string().trim().min(1).max(240).nullable();
const daysPerWeek = z.int().min(1).max(7);
const sessionMinutes = z.int().min(5).max(480);

const habitDaySchema = z.object({
  date: z.iso.date(),
  /** "open" is a day with nothing recorded. It never means the person missed it. */
  state: z.enum(["logged", "open", "upcoming"]),
  entries: z.array(
    z.object({
      id: z.string(),
      revision: z.int().positive(),
      value: z.union([z.boolean(), z.number(), z.string()]),
      source: z.enum(["chart", "direct", "timer"]),
    }),
  ),
});
export type HabitDay = z.infer<typeof habitDaySchema>;

export const trackedHabitSchema = z.object({
  id: idSchema,
  trackerId: idSchema,
  name,
  /** What the habit follows, such as "after lunch". */
  cue,
  kind: habitKindSchema,
  unit: z.string().nullable(),
  /** Hidden from agents. */
  sensitive: z.boolean(),
  paused: z.boolean(),
  archived: z.boolean(),
  sessionMinutes,
  /** The target now in effect; a change starts with the next week. */
  daysPerWeek,
  nextDaysPerWeek: daysPerWeek.nullable(),
  revision: z.int().positive(),
  createdAt: isoDateTimeSchema,
  week: z.object({
    start: z.iso.date(),
    timeZone: z.string(),
    /** Days with at least one entry this week. */
    completed: z.int().nonnegative(),
    days: z.array(habitDaySchema).length(7),
  }),
});
export type TrackedHabit = z.infer<typeof trackedHabitSchema>;

/** At most one per habit and week: a free slot for a habit that is behind its own target. */
export const habitSuggestionSchema = z.object({
  habitId: idSchema,
  weekStart: z.iso.date(),
  /** Names the progress and slot this was based on; an answer sends both back. */
  evidence: z.string(),
  name,
  completed: z.int().nonnegative(),
  daysPerWeek,
  startsAt: isoDateTimeSchema,
  endsAt: isoDateTimeSchema,
  timeZone: z.string(),
});
export type HabitSuggestion = z.infer<typeof habitSuggestionSchema>;

export const habitListSchema = z.object({
  habits: z.array(trackedHabitSchema),
  suggestions: z.array(habitSuggestionSchema),
});
export type HabitList = z.infer<typeof habitListSchema>;

export const createHabitInputSchema = z
  .object({
    /** Chosen by the client so a retry returns the same habit. */
    id: idSchema,
    name,
    cue: cue.default(null),
    /** Use an existing tracker, or describe a new one. */
    trackerId: idSchema.optional(),
    kind: habitKindSchema.default("yes_no"),
    unit: z.string().trim().min(1).max(40).nullable().default(null),
    sensitive: z.boolean().default(false),
    daysPerWeek,
    sessionMinutes: sessionMinutes.default(30),
  })
  .refine(
    (input) =>
      !!input.trackerId ||
      (input.kind === "yes_no"
        ? !input.unit
        : input.kind === "count" || input.kind === "duration" || !!input.unit),
    "A quantity needs a unit, and a check-off has none.",
  );
export type CreateHabitInput = z.input<typeof createHabitInputSchema>;

export const updateHabitInputSchema = z
  .object({
    expectedRevision: z.int().positive(),
    name: name.optional(),
    cue: cue.optional(),
    daysPerWeek: daysPerWeek.optional(),
    sessionMinutes: sessionMinutes.optional(),
    paused: z.boolean().optional(),
    archived: z.boolean().optional(),
  })
  .refine((input) => Object.keys(input).length > 1, "Provide at least one habit change.");
export type UpdateHabitInput = z.infer<typeof updateHabitInputSchema>;

export const habitCheckInInputSchema = z.object({
  /** Chosen by the client so a retry records one entry. */
  entryId: idSchema,
  /** A day of the current week, up to today, in the habit's own week. */
  date: z.iso.date(),
  value: z.union([z.literal(true), z.number().positive().max(1_000_000)]),
});
export type HabitCheckInInput = z.infer<typeof habitCheckInInputSchema>;

export const habitSuggestionAnswerSchema = z.object({
  weekStart: z.iso.date(),
  evidence: z.string().max(200),
  startsAt: isoDateTimeSchema,
  answer: z.enum(["accepted", "dismissed"]),
});
export type HabitSuggestionAnswer = z.infer<typeof habitSuggestionAnswerSchema>;

export const undoHabitSuggestionInputSchema = z.object({ weekStart: z.iso.date() });
