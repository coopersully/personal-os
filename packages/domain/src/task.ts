import { z } from "zod";
import { idSchema, isoDateTimeSchema, paginationSchema, timeZoneSchema } from "./common.js";
import { reminderPrioritySchema } from "./reminder.js";
import {
  localTaskMaterialSourceSchema,
  taskLifecycleSchema,
  taskSystemViewSchema,
} from "./task-organization.js";
import { taskRecurrenceRuleSchema } from "./task-recurrence.js";

/** Compatibility-only metadata retained while legacy Task rows are reviewed. */
export const taskStatusSchema = z.enum(["inbox", "next", "scheduled", "completed", "cancelled"]);
export type TaskStatus = z.infer<typeof taskStatusSchema>;

const nullableEstimateMinutesSchema = z
  .number()
  .int()
  .min(5)
  .max(24 * 60)
  .nullable();
const estimateMinutesSchema = nullableEstimateMinutesSchema.default(null);
const tagsSchema = z
  .array(z.string().trim().min(1).max(60))
  .max(20)
  .transform((tags) => [...new Set(tags)]);
const nullableTaskTextSchema = z.string().trim().max(10_000).nullable();
const revisionSchema = z.number().int().positive();
/** A real calendar date, YYYY-MM-DD, in the planner's own day. */
export const taskWorkDaySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const date = new Date(`${value}T00:00:00Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value);
  }, "Use a real calendar date.");
const taskSourceSchema = localTaskMaterialSourceSchema("task");

const taskContentFieldsSchema = z.object({
  activeReminder: z.boolean(),
  dueAt: isoDateTimeSchema.nullable(),
  estimateMinutes: nullableEstimateMinutesSchema,
  notes: nullableTaskTextSchema,
  priority: reminderPrioritySchema,
  /**
   * How the Task repeats. Completing it creates the next occurrence once; null for a one-off.
   * Shared with everyone who can see the Task, like its title.
   */
  recurrence: taskRecurrenceRuleSchema.nullable(),
  scheduledAt: isoDateTimeSchema.nullable(),
  tags: tagsSchema,
  timezone: timeZoneSchema.nullable(),
  title: z.string().trim().min(1).max(240),
  why: nullableTaskTextSchema,
  /**
   * The day the planner means to work on it. It surfaces the Task on Today from that day on and is
   * independent of the deadline, alerts and reserved time. Private to the planner, like reserved time.
   */
  workDay: taskWorkDaySchema.nullable(),
});

export const createTaskInputSchema = taskContentFieldsSchema
  .extend({
    activeReminder: z.boolean().optional(),
    dueAt: isoDateTimeSchema.nullable().default(null),
    estimateMinutes: estimateMinutesSchema,
    idempotencyKey: z.uuid().optional(),
    lifecycle: taskLifecycleSchema.default("open"),
    listId: idSchema.optional(),
    notes: nullableTaskTextSchema.default(null),
    priority: reminderPrioritySchema.default("medium"),
    projectId: idSchema.optional(),
    recurrence: taskRecurrenceRuleSchema.nullable().optional(),
    scheduledAt: isoDateTimeSchema.nullable().default(null),
    tags: tagsSchema.default([]),
    timezone: timeZoneSchema.nullable().default(null),
    why: nullableTaskTextSchema.default(null),
    workDay: taskWorkDaySchema.nullable().optional(),
  })
  .strict();
export type CreateTaskInput = z.infer<typeof createTaskInputSchema>;

/**
 * The details a repeating Task hands to its next occurrence. Kept apart from the Task only while
 * one occurrence differs from its series. Work day and reserved time never carry over.
 */
export const taskSeriesContentSchema = taskContentFieldsSchema.pick({
  activeReminder: true,
  dueAt: true,
  estimateMinutes: true,
  notes: true,
  priority: true,
  tags: true,
  timezone: true,
  title: true,
  why: true,
});
export type TaskSeriesContent = z.infer<typeof taskSeriesContentSchema>;

/**
 * Which occurrences an edit to a repeating Task reaches: just this one, or this and later ones.
 * A changed repeat rule always applies to later ones.
 */
export const taskEditScopeSchema = z.enum(["occurrence", "series"]);
export type TaskEditScope = z.infer<typeof taskEditScopeSchema>;

export const updateTaskInputSchema = taskContentFieldsSchema
  .partial()
  .extend({
    /** Repeating Tasks only. Just this one unless "series". */
    applyTo: taskEditScopeSchema.optional(),
    expectedRevision: revisionSchema.optional(),
  })
  .strict()
  .refine(
    (value) =>
      Object.entries(value).some(
        ([key, fieldValue]) =>
          key !== "expectedRevision" && key !== "applyTo" && fieldValue !== undefined,
      ),
    "At least one task field is required",
  );
export type UpdateTaskInput = z.infer<typeof updateTaskInputSchema>;

export const taskSchema = taskContentFieldsSchema.extend({
  activeReminder: z.boolean().default(false),
  cancelledAt: isoDateTimeSchema.nullable(),
  completedAt: isoDateTimeSchema.nullable(),
  createdAt: isoDateTimeSchema,
  deletedAt: isoDateTimeSchema.nullable(),
  id: idSchema,
  legacyStatus: taskStatusSchema.nullable(),
  lifecycle: taskLifecycleSchema,
  listId: idSchema,
  projectId: idSchema.nullable(),
  revision: revisionSchema,
  source: taskSourceSchema,
  updatedAt: isoDateTimeSchema,
  /** Who the Task is handed to, in a shared Project. */
  assigneeUserId: idSchema.nullable().optional(),
  /** Who completed it; null while open or when unknown. */
  completedByUserId: idSchema.nullable().optional(),
  /** Who added it; null for Tasks created before sharing existed. */
  createdByUserId: idSchema.nullable().optional(),
  /** Absent from clients and fixtures that predate work days; null when unset or not yours. */
  workDay: taskWorkDaySchema.nullable().optional(),
  /** Absent from clients and fixtures that predate repeats; null for a one-off. */
  recurrence: taskRecurrenceRuleSchema.nullable().optional(),
  /**
   * The local date this occurrence of a repeating Task was planned for. Its first Task's ID plus
   * this date identify the occurrence; null for a one-off.
   */
  occurrenceDate: taskWorkDaySchema.nullable().optional(),
  /** True while this occurrence was edited on its own, so later ones keep the series details. */
  occurrenceEdited: z.boolean().optional(),
  /** An older series has a due time, but its original wall minute was never recorded. */
  deadlineNeedsReview: z.boolean().optional(),
  /** The ID of the first Task in its repeat series; null for a one-off. */
  seriesId: idSchema.nullable().optional(),
});
export type Task = z.infer<typeof taskSchema>;

const taskTransitionInputSchema = z
  .object({ expectedRevision: revisionSchema.optional() })
  .strict();

export const completeTaskInputSchema = taskTransitionInputSchema;
export type CompleteTaskInput = z.infer<typeof completeTaskInputSchema>;

export const cancelTaskInputSchema = taskTransitionInputSchema;
export type CancelTaskInput = z.infer<typeof cancelTaskInputSchema>;

/** Skip one occurrence of a repeating Task. Reopening it undoes the skip. */
export const skipTaskInputSchema = taskTransitionInputSchema;
export type SkipTaskInput = z.infer<typeof skipTaskInputSchema>;

export const reopenTaskInputSchema = taskTransitionInputSchema;
export type ReopenTaskInput = z.infer<typeof reopenTaskInputSchema>;

export const trashTaskInputSchema = taskTransitionInputSchema;
export type TrashTaskInput = z.infer<typeof trashTaskInputSchema>;

export const restoreTaskInputSchema = taskTransitionInputSchema;
export type RestoreTaskInput = z.infer<typeof restoreTaskInputSchema>;

export const taskMovePreviewInputSchema = z
  .object({
    destinationListId: idSchema,
    destinationProjectId: idSchema.nullable().optional(),
    expectedRevision: revisionSchema.optional(),
  })
  .strict();
export type TaskMovePreviewInput = z.infer<typeof taskMovePreviewInputSchema>;

export const moveTaskInputSchema = taskMovePreviewInputSchema.extend({
  previewToken: z.string().trim().min(1).max(512),
});
export type MoveTaskInput = z.infer<typeof moveTaskInputSchema>;

const taskMovePreviewFieldsSchema = z.object({
  destinationListId: idSchema,
  destinationListRevision: revisionSchema,
  detachedProjectId: idSchema.nullable(),
  previewToken: z.string().trim().min(1).max(512),
  sourceListId: idSchema,
  sourceListRevision: revisionSchema,
  sourceProjectId: idSchema.nullable(),
  taskId: idSchema,
  taskRevision: revisionSchema,
});
export const taskMovePreviewSchema = z.union([
  taskMovePreviewFieldsSchema.extend({
    destinationProjectId: z.null(),
    destinationProjectRevision: z.null(),
  }),
  taskMovePreviewFieldsSchema.extend({
    destinationProjectId: idSchema,
    destinationProjectRevision: revisionSchema,
  }),
]);
export type TaskMovePreview = z.infer<typeof taskMovePreviewSchema>;

export const taskListQuerySchema = paginationSchema.extend({
  dueAfter: isoDateTimeSchema.optional(),
  dueBefore: isoDateTimeSchema.optional(),
  includeUnavailableProject: z
    .union([z.boolean(), z.enum(["true", "false"]).transform((value) => value === "true")])
    .optional(),
  lifecycle: taskLifecycleSchema.optional(),
  listId: idSchema.optional(),
  projectId: idSchema.optional(),
  query: z.string().trim().min(1).max(200).optional(),
  scheduledAfter: isoDateTimeSchema.optional(),
  scheduledBefore: isoDateTimeSchema.optional(),
  view: taskSystemViewSchema.optional(),
});
export type TaskListQuery = z.infer<typeof taskListQuerySchema>;
