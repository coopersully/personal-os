import { z } from "zod";
import { idSchema, isoDateTimeSchema, timeZoneSchema } from "./common.js";
import { reminderPrioritySchema } from "./reminder.js";

/**
 * The Tasks agent's own writes (docs/specs/workspace-agents.md, "Who owns what").
 *
 * - It finds to-dos and deadlines in Mail and offers each as a yes/no card; the person says yes
 *   before anything is added. Mail can only offer one on its own decision.
 * - It completes a task by itself only when evidence shows it is done (decided December 8),
 *   records the evidence and offers Undo. It never deletes a task.
 * - It asks about stale tasks as yes/no cards in the Tasks channel: drop, or move the due date.
 *   No is "keep it".
 * - On Sundays it picks which tasks get time this week; the Calendar agent picks when.
 */

/** Binds a write to the Tasks agent's own live registration. */
export const tasksAgentHostSchema = z
  .object({ scheduleId: idSchema, expectedVersion: z.int().positive() })
  .strict();

const summarySchema = z.string().trim().min(1).max(500);
const revisionSchema = z.int().positive();

export const suggestTaskFromMailSchema = z
  .object({
    host: tasksAgentHostSchema,
    /** The exact Mail message the to-do came from. One card per message. */
    mailMessageId: idSchema,
    task: z
      .object({
        title: z.string().trim().min(1).max(240),
        notes: z.string().trim().max(2_000).nullable().default(null),
        /** A deadline the message gives, such as "form due Friday". Never a guess. */
        dueAt: isoDateTimeSchema.nullable().default(null),
        timezone: timeZoneSchema.nullable().default(null),
      })
      .strict(),
    /** One or two sentences quoting where the to-do came from, shown on the card. */
    evidence: z.object({ summary: summarySchema }).strict(),
  })
  .strict();
export type SuggestTaskFromMailInput = z.input<typeof suggestTaskFromMailSchema>;
export type ParsedSuggestTaskFromMail = z.output<typeof suggestTaskFromMailSchema>;

/**
 * Keep calendar_event readable for historical receipts and retries. The service refuses
 * new close-outs based on an elapsed event.
 */
export const tasksAgentEvidenceKindSchema = z.enum(["mail_message", "calendar_event", "reminder"]);
export type TasksAgentEvidenceKind = z.infer<typeof tasksAgentEvidenceKindSchema>;

export const tasksAgentEvidenceSchema = z
  .object({ kind: tasksAgentEvidenceKindSchema, id: idSchema, summary: summarySchema })
  .strict();
export type TasksAgentEvidence = z.infer<typeof tasksAgentEvidenceSchema>;

export const closeOutTaskSchema = z
  .object({
    host: tasksAgentHostSchema,
    taskId: idSchema,
    /** The task revision the agent read; a changed task is never closed. */
    expectedRevision: revisionSchema,
    evidence: tasksAgentEvidenceSchema,
  })
  .strict();
export type CloseOutTaskInput = z.input<typeof closeOutTaskSchema>;
export type ParsedCloseOutTask = z.output<typeof closeOutTaskSchema>;

/** A yes/no about a stale task. Yes does it; no keeps the task as it is. */
export const staleTaskProposalSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("drop") }).strict(),
  z.object({ action: z.literal("reschedule"), dueAt: isoDateTimeSchema }).strict(),
]);
export type StaleTaskProposal = z.infer<typeof staleTaskProposalSchema>;

export const askAboutStaleTaskSchema = z
  .object({
    host: tasksAgentHostSchema,
    taskId: idSchema,
    expectedRevision: revisionSchema,
    /** Plain words, such as "No change since October and it's three weeks overdue." */
    reason: z.string().trim().min(1).max(400),
    proposal: staleTaskProposalSchema,
  })
  .strict();
export type AskAboutStaleTaskInput = z.input<typeof askAboutStaleTaskSchema>;
export type ParsedAskAboutStaleTask = z.output<typeof askAboutStaleTaskSchema>;

export const planWeekTasksSchema = z
  .object({
    host: tasksAgentHostSchema,
    /** The first day of the week planned, in the person's time zone. */
    weekOf: z.iso.date(),
    picks: z
      .array(z.object({ taskId: idSchema, reason: z.string().trim().min(1).max(200) }).strict())
      .max(15)
      .refine((picks) => new Set(picks.map((pick) => pick.taskId)).size === picks.length, {
        message: "List each task once.",
      }),
  })
  .strict();
export type PlanWeekTasksInput = z.input<typeof planWeekTasksSchema>;
export type ParsedPlanWeekTasks = z.output<typeof planWeekTasksSchema>;

export const tasksAgentItemKindSchema = z.enum(["suggestion", "close_out", "stale"]);
export type TasksAgentItemKind = z.infer<typeof tasksAgentItemKindSchema>;

/**
 * - `pending`: a card waiting for the person.
 * - `accepted` / `declined`: the person answered.
 * - `closed`: the agent completed the task on evidence.
 * - `undone`: a close-out the person undid; the task is open again.
 * - `expired`: a stale question whose task changed or closed before it was answered.
 */
export const tasksAgentItemStatusSchema = z.enum([
  "pending",
  "accepted",
  "declined",
  "closed",
  "undone",
  "expired",
]);
export type TasksAgentItemStatus = z.infer<typeof tasksAgentItemStatusSchema>;

/** One thing the Tasks agent did or asks, as the app and MCP both show it. */
export const tasksAgentItemSchema = z.object({
  id: idSchema,
  kind: tasksAgentItemKindSchema,
  status: tasksAgentItemStatusSchema,
  /** Changes with every answer and Undo; an answer names the revision it saw. */
  revision: z.int().positive(),
  /** `add` a task from Mail, `complete` on evidence, `drop` or `reschedule` a stale task. */
  action: z.enum(["add", "complete", "drop", "reschedule"]),
  title: z.string(),
  /** The task added, closed or asked about. Null for a suggestion not yet accepted. */
  taskId: idSchema.nullable(),
  /** The due date proposed: from Mail for a suggestion, the new date for a reschedule. */
  dueAt: isoDateTimeSchema.nullable(),
  timezone: z.string().nullable(),
  notes: z.string().nullable(),
  reason: z.string().nullable(),
  mailMessageId: idSchema.nullable(),
  mailThreadId: idSchema.nullable(),
  evidence: z
    .object({ kind: tasksAgentEvidenceKindSchema, id: idSchema.nullable(), summary: z.string() })
    .nullable(),
  /** Which registered run did it, such as "Tasks agent on Claude". */
  addedBy: z.string().nullable(),
  createdAt: isoDateTimeSchema,
  answeredAt: isoDateTimeSchema.nullable(),
  /** Until when the person's answer can be undone; null when there is nothing to undo. */
  undoUntil: isoDateTimeSchema.nullable(),
  undoneAt: isoDateTimeSchema.nullable(),
});
export type TasksAgentItem = z.infer<typeof tasksAgentItemSchema>;

export const tasksAgentWriteResultSchema = z.object({
  /** `created` the first time; `replayed` when the same call was already recorded. */
  outcome: z.enum(["created", "replayed"]),
  item: tasksAgentItemSchema,
});
export type TasksAgentWriteResult = z.infer<typeof tasksAgentWriteResultSchema>;

export const answerTasksAgentItemSchema = z
  .object({ answer: z.enum(["yes", "no"]), expectedRevision: z.int().positive() })
  .strict();
export type AnswerTasksAgentItemInput = z.infer<typeof answerTasksAgentItemSchema>;

export const tasksAgentAnswerResultSchema = z.object({
  /** `stale` when the card or its task changed; nothing was written. */
  outcome: z.enum(["applied", "stale"]),
  item: tasksAgentItemSchema,
});
export type TasksAgentAnswerResult = z.infer<typeof tasksAgentAnswerResultSchema>;

export const weekTaskPicksSchema = z.object({
  weekOf: z.iso.date(),
  pickId: idSchema,
  pickRevision: revisionSchema,
  picks: z.array(
    z.object({
      taskId: idSchema,
      taskRevision: revisionSchema,
      /** Null means readiness is unchecked. Do not automatically reserve this pick. */
      readinessRevision: revisionSchema.nullable(),
      priority: reminderPrioritySchema,
      title: z.string(),
      reason: z.string(),
      dueAt: isoDateTimeSchema.nullable(),
      scheduledAt: isoDateTimeSchema.nullable(),
      estimateMinutes: z.int().nullable(),
    }),
  ),
  pickedAt: isoDateTimeSchema,
  pickedBy: z.string().nullable(),
});
export type WeekTaskPicks = z.infer<typeof weekTaskPicksSchema>;
