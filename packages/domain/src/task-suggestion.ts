import { z } from "zod";
import { idSchema, isoDateTimeSchema } from "./common.js";
import type { managedMailInterruptSchema } from "./mail-managed.js";

const reason = z.string().trim().min(1).max(400);

/**
 * What a Tasks agent may propose as a yes/no card. A `create` card offers a task found in Mail;
 * a `stale` card asks whether an old task still matters. Nothing changes without the person's yes.
 */
export const taskSuggestionInputSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("create"),
      id: idSchema,
      sourceMessageId: idSchema,
      title: z.string().trim().min(1).max(240),
      notes: z.string().trim().max(2000).nullable().default(null),
      dueAt: isoDateTimeSchema.nullable().default(null),
      reason,
    })
    .strict(),
  z
    .object({
      kind: z.literal("stale"),
      id: idSchema,
      taskId: idSchema,
      expectedSourceRevision: z.string().regex(/^[1-9]\d{0,9}$/),
      reason,
    })
    .strict(),
]);
export type TaskSuggestionInput = z.input<typeof taskSuggestionInputSchema>;

export type TaskSuggestionStatus = "pending" | "accepted" | "declined" | "stale";
export type TaskSuggestion =
  | {
      kind: "create";
      id: string;
      title: string;
      notes: string | null;
      dueAt: string | null;
      reason: string;
      source: { messageId: string; threadId: string; subject: string; sender: string };
      createdTaskId: string | null;
      status: TaskSuggestionStatus;
    }
  | {
      kind: "stale";
      id: string;
      taskId: string;
      title: string;
      expectedSourceRevision: string;
      reason: string;
      /** Where the task lived before a no moved it to Someday, so Undo can put it back. */
      previousListId: string | null;
      previousProjectId: string | null;
      status: TaskSuggestionStatus;
    };

/**
 * Tasks has no interrupt setting of its own: it reuses Mail's single "how often may nohmi
 * interrupt" level, which caps how many Tasks cards may wait at once.
 */
export const taskSuggestionLimit = {
  daily: 1,
  when_it_cant_wait: 3,
  as_it_happens: 6,
} as const satisfies Record<z.infer<typeof managedMailInterruptSchema>, number>;
/** A task the person kept is not asked about again for this many days. */
export const STALE_TASK_QUIET_DAYS = 30;
/** The list a no to a stale task moves it to. It is found or created by name, never Trash. */
export const SOMEDAY_LIST_NAME = "Someday";
