import { z } from "zod";
import { idSchema, isoDateTimeSchema } from "./common.js";

const title = z
  .string()
  .trim()
  .min(1, "Enter a title.")
  .max(240, "Use 240 characters or fewer for the title.");
const progressRule = "Progress is a whole number from 0 to 100.";
const progress = z.int(progressRule).min(0, progressRule).max(100, progressRule);
const nullableDescription = z.string().trim().min(1).max(10_000).nullable();
const nullableTargetDate = z.iso.date().nullable();
const description = nullableDescription.default(null);
const targetDate = nullableTargetDate.default(null);

export const goalStatusSchema = z.enum(["active", "paused", "completed"]);
export type GoalStatus = z.infer<typeof goalStatusSchema>;
export const goalHorizonSchema = z.enum(["month", "quarter", "year", "longer"]);
export type GoalHorizon = z.infer<typeof goalHorizonSchema>;
export const goalPrioritySchema = z.enum(["low", "medium", "high"]);
export type GoalPriority = z.infer<typeof goalPrioritySchema>;
export const goalReviewCadenceSchema = z.enum(["weekly", "monthly", "quarterly"]);
export type GoalReviewCadence = z.infer<typeof goalReviewCadenceSchema>;

const amount = z.number().finite().min(-1_000_000_000).max(1_000_000_000);
/** How the person would know: from a starting amount to a target one, up or down. */
export const goalMeasureSchema = z
  .object({
    name: z.string().trim().min(1).max(120).nullable().default(null),
    unit: z.string().trim().min(1).max(40).nullable().default(null),
    baseline: amount.default(0),
    current: amount.default(0),
    target: amount,
  })
  .refine((measure) => measure.baseline !== measure.target, {
    message: "The target must differ from the starting amount.",
    path: ["target"],
  });
export type GoalMeasure = z.infer<typeof goalMeasureSchema>;

/** Whole percent of the way from the starting amount to the target. */
export function goalMeasureProgress(measure: GoalMeasure): number {
  const share = (measure.current - measure.baseline) / (measure.target - measure.baseline);
  // Only the target itself reads as done.
  if (share >= 1) return 100;
  // 29 of 100 is 28.999999999999996 percent in floating point; the nudge keeps it at 29.
  return Math.min(99, Math.max(0, Math.floor(share * 100 + 1e-9)));
}

export const goalLinkKindSchema = z.enum([
  "parent",
  "project",
  "task",
  "habit",
  "motive",
  "finance_goal",
]);
export type GoalLinkKind = z.infer<typeof goalLinkKindSchema>;
export const goalLinkInputSchema = z.object({ kind: goalLinkKindSchema, targetId: idSchema });
export type GoalLinkInput = z.infer<typeof goalLinkInputSchema>;

const linkBase = { targetId: idSchema, title: z.string() };
/** Names and task counts only. Habit progress and money stay in the records that own them. */
export const goalLinkSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("parent"), ...linkBase }),
  z.object({
    kind: z.literal("project"),
    ...linkBase,
    openTasks: z.int().nonnegative(),
    completedTasks: z.int().nonnegative(),
  }),
  z.object({ kind: z.literal("task"), ...linkBase, completed: z.boolean() }),
  z.object({ kind: z.literal("habit"), ...linkBase }),
  z.object({ kind: z.literal("motive"), ...linkBase }),
  z.object({ kind: z.literal("finance_goal"), ...linkBase }),
]);
export type GoalLink = z.infer<typeof goalLinkSchema>;

export const goalSchema = z.object({
  createdAt: isoDateTimeSchema,
  description,
  horizon: goalHorizonSchema.nullable(),
  id: idSchema,
  links: z.array(goalLinkSchema),
  /** False when the caller may not read every kind of linked record. */
  linksComplete: z.boolean(),
  measure: goalMeasureSchema.nullable(),
  priority: goalPrioritySchema,
  progress: z.int().min(0).max(100),
  reviewCadence: goalReviewCadenceSchema.nullable(),
  status: goalStatusSchema,
  targetDate,
  title,
  updatedAt: isoDateTimeSchema,
});
export type Goal = z.infer<typeof goalSchema>;

export const createGoalInputSchema = z.object({
  description,
  horizon: goalHorizonSchema.nullable().optional(),
  /** Chosen by the client, so a retry finds the goal it already created. */
  id: idSchema.optional(),
  measure: goalMeasureSchema.nullable().optional(),
  priority: goalPrioritySchema.optional(),
  progress: progress.default(0),
  reviewCadence: goalReviewCadenceSchema.nullable().optional(),
  targetDate,
  title,
});
export type CreateGoalInput = z.infer<typeof createGoalInputSchema>;

export const goalChangesSchema = z.object({
  description: nullableDescription.optional(),
  horizon: goalHorizonSchema.nullable().optional(),
  measure: goalMeasureSchema.nullable().optional(),
  priority: goalPrioritySchema.optional(),
  progress: progress.optional(),
  reviewCadence: goalReviewCadenceSchema.nullable().optional(),
  status: goalStatusSchema.optional(),
  targetDate: nullableTargetDate.optional(),
  title: title.optional(),
});
export const updateGoalInputSchema = goalChangesSchema.refine(
  (value) => Object.keys(value).length > 0,
  "Provide at least one goal change.",
);
export type UpdateGoalInput = z.infer<typeof updateGoalInputSchema>;

/** A write must refer to the exact version the person or agent reviewed. */
export const reviewedGoalChangesSchema = goalChangesSchema.extend({
  expectedUpdatedAt: isoDateTimeSchema,
});
export const goalWriteSchema = reviewedGoalChangesSchema.refine(
  ({ expectedUpdatedAt: _, ...patch }) => Object.keys(patch).length > 0,
  "Provide at least one goal change.",
);
export type GoalWrite = z.infer<typeof goalWriteSchema>;

export const motiveSchema = z.object({
  createdAt: isoDateTimeSchema,
  detail: description,
  id: idSchema,
  isActive: z.boolean(),
  title,
  updatedAt: isoDateTimeSchema,
});
export type Motive = z.infer<typeof motiveSchema>;

export const createMotiveInputSchema = z.object({ detail: description, title });
export type CreateMotiveInput = z.infer<typeof createMotiveInputSchema>;

export const updateMotiveInputSchema = z
  .object({
    detail: nullableDescription.optional(),
    isActive: z.boolean().optional(),
    title: title.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, "Provide at least one motive change.");
export type UpdateMotiveInput = z.infer<typeof updateMotiveInputSchema>;
