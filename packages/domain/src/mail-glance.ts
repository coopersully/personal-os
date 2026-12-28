/**
 * The Mail glance: one small, read-only answer for widgets and voice. It names who needs the
 * person, who they are waiting on, the next new sender and what was handled, from the same plain
 * rules and learned habits as the inbox status line, so it works with no agent connected.
 *
 * The payload is versioned because native widgets cache it and decode it outside the app. Add
 * optional fields within a version; anything that would break an older decoder bumps `version`.
 */

import { z } from "zod";
import { idSchema, isoDateTimeSchema } from "./common.js";
import { mailFilingSchema } from "./mail-rules.js";

export const MAIL_GLANCE_VERSION = 1;
/** Rows in each list. A large widget shows six; smaller sizes and Siri take the first few. */
export const MAIL_GLANCE_ROW_LIMIT = 6;
/** The longest agent reason a widget row carries; longer card titles are cut at a word. */
export const MAIL_GLANCE_REASON_MAX = 120;

export const mailGlanceQuerySchema = z.object({
  /** Comma-separated account IDs. Absent means every connected Mail account. */
  accountIds: z
    .string()
    .transform((value) => value.split(",").filter(Boolean))
    .pipe(z.array(idSchema).max(20))
    .optional(),
});
export type MailGlanceQuery = z.infer<typeof mailGlanceQuerySchema>;

const personSchema = z.object({
  /** Display name when the message carried one; clients fall back to the address. */
  name: z.string().nullable(),
  address: z.string(),
});

/** A conversation that needs the person's reply, longest waiting first. */
export const mailGlanceNeedsReplySchema = z.object({
  threadId: idSchema,
  accountId: idSchema,
  from: personSchema,
  /**
   * The latest message's Reply-To, where a reply goes instead of `from` (as the app's composer
   * does). Null when the message named none.
   */
  replyTo: personSchema.nullable().optional(),
  subject: z.string(),
  /** When the other person's latest message arrived. */
  waitingSince: isoDateTimeSchema,
  /** An agent's one-line reason from its open decision card, or null with no agent. */
  reason: z.string().nullable(),
  /** When the reply is needed, from the same open decision card. */
  deadlineAt: isoDateTimeSchema.nullable().optional(),
  /** An unsent nohmi draft exists for this conversation. */
  draftReady: z.boolean(),
});
export type MailGlanceNeedsReply = z.infer<typeof mailGlanceNeedsReplySchema>;

/** A conversation the person answered last, waiting on the other side, longest first. */
export const mailGlanceWaitingOnSchema = z.object({
  threadId: idSchema,
  accountId: idSchema,
  /** The first recipient of the person's latest message. */
  person: personSchema,
  subject: z.string(),
  /** When the person's latest message was sent. */
  since: isoDateTimeSchema,
  /** When the conversation's newest message arrived; clearing it covers messages up to this one. */
  receivedAt: isoDateTimeSchema.optional(),
});
export type MailGlanceWaitingOn = z.infer<typeof mailGlanceWaitingOnSchema>;

export const mailGlanceNewSenderSchema = z.object({
  threadId: idSchema,
  name: z.string().nullable(),
  address: z.string(),
  subject: z.string(),
  receivedAt: isoDateTimeSchema,
});
export type MailGlanceNewSender = z.infer<typeof mailGlanceNewSenderSchema>;

/** A connected Mail account, so a widget can offer an account filter without another request. */
export const mailGlanceAccountSchema = z.object({
  id: idSchema,
  label: z.string(),
  email: z.string().nullable(),
});
export type MailGlanceAccount = z.infer<typeof mailGlanceAccountSchema>;

/** Mail of one kind the plain rules filed in the last seven days. */
export const mailGlanceFiledSchema = z.object({
  filing: mailFilingSchema,
  count: z.int().positive(),
  /** Up to three senders, newest first. */
  senders: z.array(z.string()).max(3),
});
export type MailGlanceFiled = z.infer<typeof mailGlanceFiledSchema>;

export const mailGlanceSchema = z.object({
  version: z.literal(MAIL_GLANCE_VERSION),
  /** The accounts this glance covers; empty when no Mail account is connected. */
  accounts: z.array(mailGlanceAccountSchema),
  needsReply: z.array(mailGlanceNeedsReplySchema).max(MAIL_GLANCE_ROW_LIMIT),
  waitingOn: z.array(mailGlanceWaitingOnSchema).max(MAIL_GLANCE_ROW_LIMIT),
  /** What the rules filed in the last seven days, by kind, most first. Empty kinds are left out. */
  filed: z.array(mailGlanceFiledSchema).optional(),
  /** The newest unanswered new sender, or null when nobody new is waiting. */
  nextNewSender: mailGlanceNewSenderSchema.nullable(),
  counts: z.object({
    needReply: z.int().nonnegative(),
    waiting: z.int().nonnegative(),
    newSenders: z.int().nonnegative(),
    /** Filed by rule plus archived, snoozed or drafted by an agent since local midnight. */
    handledToday: z.int().nonnegative(),
  }),
  /** When a covered inbox last finished a sync, or null before the first one. */
  checkedAt: isoDateTimeSchema.nullable(),
  /** When the server computed this glance; clients compute "how long" against it. */
  generatedAt: isoDateTimeSchema,
});
export type MailGlance = z.infer<typeof mailGlanceSchema>;

/** Cuts an agent's card title to one widget line, at a word when it can. */
export function mailGlanceReason(title: string | null | undefined): string | null {
  const line = title?.replace(/\s+/g, " ").trim();
  if (!line) return null;
  if (line.length <= MAIL_GLANCE_REASON_MAX) return line;
  const cut = line.slice(0, MAIL_GLANCE_REASON_MAX - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > MAIL_GLANCE_REASON_MAX / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/**
 * The glance's footer and spoken summary: "2 waiting · 45 handled today", leaving out zero parts.
 * Names lead the widget; this line never stands alone as a count of what needs the person.
 */
export function mailGlanceFooter(counts: Pick<MailGlance["counts"], "waiting" | "handledToday">) {
  return [
    counts.waiting ? `${counts.waiting} waiting` : "",
    counts.handledToday ? `${counts.handledToday} handled today` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
