/**
 * The daily "handled for you" recap: what was filed, archived, snoozed or drafted today without
 * the person, each one tap away and each with Undo.
 */

import { z } from "zod";
import { idSchema, isoDateTimeSchema } from "./common.js";
import { mailAddressSchema } from "./mail.js";

/** The recap lists and counts at most this many filed and this many agent-handled items. */
export const MAIL_RECAP_ITEM_LIMIT = 200;

export const mailHandledKindSchema = z.enum(["filed", "archived", "snoozed", "drafted"]);
export type MailHandledKind = z.infer<typeof mailHandledKindSchema>;

export const mailRecapItemSchema = z.object({
  /** The conversation for `filed`; the recorded action otherwise. Pass it back to undo. */
  id: idSchema,
  kind: mailHandledKindSchema,
  threadId: idSchema.nullable(),
  subject: z.string(),
  from: mailAddressSchema.nullable(),
  at: isoDateTimeSchema,
  undone: z.boolean(),
});
export type MailRecapItem = z.infer<typeof mailRecapItemSchema>;

export const mailRecapSchema = z.object({
  /** Local midnight in the person's planning time zone; the recap covers everything since. */
  since: isoDateTimeSchema,
  counts: z.object({
    filed: z.int().nonnegative(),
    archived: z.int().nonnegative(),
    snoozed: z.int().nonnegative(),
    drafted: z.int().nonnegative(),
  }),
  items: z.array(mailRecapItemSchema),
});
export type MailRecap = z.infer<typeof mailRecapSchema>;

export const undoMailRecapItemInputSchema = z
  .object({ kind: mailHandledKindSchema, id: idSchema })
  .strict();
export type UndoMailRecapItemInput = z.infer<typeof undoMailRecapItemInputSchema>;

/** "45 handled today" style counts, leaving out parts that are zero. */
export function mailRecapLine(counts: MailRecap["counts"]): string {
  const parts = [
    counts.filed ? `${counts.filed} filed` : "",
    counts.archived ? `${counts.archived} archived` : "",
    counts.snoozed ? `${counts.snoozed} snoozed` : "",
    counts.drafted ? `${counts.drafted} drafted` : "",
  ].filter(Boolean);
  return parts.join(", ");
}
