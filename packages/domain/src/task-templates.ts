import { z } from "zod";
import { idSchema, isoDateTimeSchema } from "./common.js";
import { reminderPrioritySchema } from "./reminder.js";
import { createTaskProjectInputSchema } from "./task-organization.js";
import { addLocalDays, localDateTimeToUtc, localDateToIso, parseLocalDate } from "./time.js";

export const TASK_TEMPLATE_LIMIT = 200;
const name = createTaskProjectInputSchema.shape.name;
const text = z.string().trim().max(10_000).nullable();

/** One reusable task. Nothing here says who did it, when it was done or where it came from. */
export const taskTemplateItemSchema = z.object({
  title: z.string().trim().min(1).max(240),
  notes: text.default(null),
  why: text.default(null),
  priority: reminderPrioritySchema.default("medium"),
  estimateMinutes: z.int().positive().nullable().default(null),
  tags: z.array(z.string()).default([]),
  /** Days from the chosen date; negative before it. Null for a task without a due date. */
  dueInDays: z.int().min(-3650).max(3650).nullable().default(null),
  /** Local time of day in minutes. */
  dueMinute: z.int().min(0).max(1439).nullable().default(null),
});
export type TaskTemplateItem = z.infer<typeof taskTemplateItemSchema>;

/** Which date the person picks when using it: the day it starts or the day it finishes. */
export const taskTemplateAnchorSchema = z.enum(["start", "end"]);
export const taskTemplateSchema = z.object({
  id: idSchema,
  name,
  notes: text,
  why: text,
  anchor: taskTemplateAnchorSchema.nullable(),
  tasks: z.array(taskTemplateItemSchema).max(TASK_TEMPLATE_LIMIT),
  revision: z.int().positive(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});
export type TaskTemplate = z.infer<typeof taskTemplateSchema>;

export const saveTaskTemplateInputSchema = z.strictObject({
  /** Chosen by the client, so a retry finds the template it already saved. */
  id: idSchema,
  projectId: idSchema,
  name: name.optional(),
});
export type SaveTaskTemplateInput = z.infer<typeof saveTaskTemplateInputSchema>;

export const updateTaskTemplateInputSchema = z.strictObject({
  expectedRevision: z.int().positive(),
  name: name.optional(),
  notes: text.optional(),
  why: text.optional(),
  tasks: z.array(taskTemplateItemSchema).max(TASK_TEMPLATE_LIMIT).optional(),
  deleted: z.boolean().optional(),
});
export type UpdateTaskTemplateInput = z.infer<typeof updateTaskTemplateInputSchema>;

export const copyTaskTemplateInputSchema = z.strictObject({
  /** Identifies this one copy. Repeating it returns the same Project and never a second one. */
  id: idSchema,
  listId: idSchema,
  name,
  /** The start or finish date, by the template's anchor. Null leaves every task undated. */
  date: z.iso.date().nullable().default(null),
});
export type CopyTaskTemplateInput = z.infer<typeof copyTaskTemplateInputSchema>;

export const taskTemplateCopySchema = z.object({
  id: idSchema,
  templateId: idSchema,
  projectId: idSchema,
  listId: idSchema,
  name,
  taskCount: z.int().nonnegative(),
});
export type TaskTemplateCopy = z.infer<typeof taskTemplateCopySchema>;

/** What Undo took back. Anything the person already changed or added stays. */
export const taskTemplateUndoSchema = z.object({
  removedTasks: z.int().nonnegative(),
  keptTasks: z.int().nonnegative(),
  projectRemoved: z.boolean(),
});
export type TaskTemplateUndo = z.infer<typeof taskTemplateUndoSchema>;

/** When one task of a copy is due. The preview and the copy both use this. */
export function templateTaskDue(
  item: Pick<TaskTemplateItem, "dueInDays" | "dueMinute">,
  date: string | null,
  timeZone: string,
): { date: string; dueAt: string } | null {
  if (item.dueInDays === null || !date) return null;
  const day = addLocalDays(parseLocalDate(date), item.dueInDays);
  return {
    date: localDateToIso(day),
    dueAt: localDateTimeToUtc(day, item.dueMinute ?? 0, timeZone).toISOString(),
  };
}
