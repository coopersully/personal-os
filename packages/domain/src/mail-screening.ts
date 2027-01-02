/**
 * The new-sender card: the first mail from an address the person has never corresponded with
 * asks one yes/no question. Screening is a plain rule, so it works with no agent connected.
 */

import { z } from "zod";
import { idSchema, isoDateTimeSchema } from "./common.js";

/** A sender whose first message is older than this is part of the person's history, not new. */
export const MAIL_SCREENING_WINDOW_DAYS = 14;

export const mailSenderDecisionSchema = z.enum(["allowed", "blocked"]);
export type MailSenderDecision = z.infer<typeof mailSenderDecisionSchema>;

/**
 * What counts as a screenable sender address: one `@` with something on each side and no spaces.
 * The new-sender card query applies the same test, so every card it shows can be answered.
 */
export const MAIL_SENDER_ADDRESS_PATTERN = "^[^@\\s]+@[^@\\s]+$";

const senderAddressSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(320)
  .regex(new RegExp(MAIL_SENDER_ADDRESS_PATTERN));

/** One new sender waiting for an answer, shown with their latest conversation. */
export const mailSenderScreenCandidateSchema = z.object({
  address: z.string(),
  name: z.string().nullable(),
  threadId: idSchema,
  subject: z.string(),
  snippet: z.string(),
  receivedAt: isoDateTimeSchema,
});
export type MailSenderScreenCandidate = z.infer<typeof mailSenderScreenCandidateSchema>;

/** How many waiting senders come along with the card. */
export const MAIL_SCREENING_UPCOMING_LIMIT = 20;

export const mailSenderScreeningSchema = z.object({
  /** The newest unanswered sender, or null when nobody is waiting. */
  next: mailSenderScreenCandidateSchema.nullable(),
  /** Who is asked about after that one, so the next card is ready under it. */
  after: mailSenderScreenCandidateSchema.nullable().optional(),
  /** The first of everyone waiting, in that order, so several can be answered in a row. */
  upcoming: z.array(mailSenderScreenCandidateSchema).max(MAIL_SCREENING_UPCOMING_LIMIT).optional(),
  pending: z.int().nonnegative(),
});
export type MailSenderScreening = z.infer<typeof mailSenderScreeningSchema>;

/** Answers the card. A null decision clears the answer, which is how Undo and settings reverse it. */
export const screenMailSenderInputSchema = z
  .object({ address: senderAddressSchema, decision: mailSenderDecisionSchema.nullable() })
  .strict();
export type ScreenMailSenderInput = z.infer<typeof screenMailSenderInputSchema>;

/** Every new sender waiting for an answer, newest first; the card shows only the first. */
export const mailWaitingSendersSchema = z.object({
  senders: z.array(mailSenderScreenCandidateSchema),
  total: z.int().nonnegative(),
  /** Pass as `cursor` for the next page; null on the last page. */
  nextCursor: z.string().nullable(),
});
export type MailWaitingSenders = z.infer<typeof mailWaitingSendersSchema>;

/** One page of waiting senders, continued by the previous page's `nextCursor`. */
export const listMailWaitingSendersQuerySchema = z.object({
  cursor: z.string().min(1).max(512).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});
export type ListMailWaitingSendersQuery = z.infer<typeof listMailWaitingSendersQuerySchema>;

/** Several card answers at once, applied together or not at all. One answer per address. */
export const screenMailSendersInputSchema = z
  .object({ items: z.array(screenMailSenderInputSchema).min(1).max(100) })
  .strict()
  .refine((input) => new Set(input.items.map((item) => item.address)).size === input.items.length, {
    message: "Answer each address once.",
    path: ["items"],
  });
export type ScreenMailSendersInput = z.infer<typeof screenMailSendersInputSchema>;

export const mailScreenedSenderSchema = z.object({
  address: z.string(),
  decision: mailSenderDecisionSchema,
  decidedAt: isoDateTimeSchema,
});
export type MailScreenedSender = z.infer<typeof mailScreenedSenderSchema>;
