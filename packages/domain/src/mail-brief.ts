/**
 * What one conversation comes down to, so the person can decide without reading it: a summary, the
 * event it is about and the likely next step. An agent writes summaries; everything else works
 * with no agent connected.
 */

import { z } from "zod";
import { calendarTimeZoneSchema } from "./calendar.js";
import { idSchema, isoDateTimeSchema } from "./common.js";
import { mailOwnText } from "./mail-event.js";

export const MAIL_SUMMARY_MAX = 400;
/** The email's first lines, shown in place of a summary nobody has written. */
export const MAIL_OPENING_MAX = 280;

const eventFields = {
  title: z.string().trim().min(1).max(500),
  startsAt: isoDateTimeSchema,
  /** Null when the email names no end. */
  endsAt: isoDateTimeSchema.nullable(),
  /** All-day dates are UTC midnights, with the end on the day after the last one. */
  allDay: z.boolean().default(false),
  timezone: calendarTimeZoneSchema,
  location: z.string().trim().max(1_000).nullable().default(null),
};

const endsAfterStart = (event: { startsAt: string; endsAt: string | null }) =>
  !event.endsAt || new Date(event.endsAt) > new Date(event.startsAt);

/** The event an agent read in an email. The time is the email's own, never one the agent picked. */
export const mailBriefEventInputSchema = z
  .object(eventFields)
  .strict()
  .refine(endsAfterStart, {
    message: "Event end must be after its start",
    path: ["endsAt"],
  });

export type MailBriefEventInput = z.output<typeof mailBriefEventInputSchema>;

export const mailBriefEventSchema = z.object({
  ...eventFields,
  /** An attached invitation, the agent's reading, or a date and time found in the text. */
  source: z.enum(["invite", "agent", "text"]),
  /** Already on one of the person's calendars. Null when the reader may not see calendars. */
  onCalendar: z.boolean().nullable(),
});
export type MailBriefEvent = z.infer<typeof mailBriefEventSchema>;

export const mailBriefSchema = z.object({
  threadId: idSchema,
  /** The newest message, which everything here describes. Null for a conversation with none. */
  messageId: idSchema.nullable(),
  /** Written by an agent about exactly this message; null once a newer one arrives. */
  summary: z.string().nullable(),
  opening: z.string(),
  event: mailBriefEventSchema.nullable(),
  /** The one action most likely to finish this conversation. */
  next: z.enum(["add_to_calendar", "reply", "done"]),
});
export type MailBrief = z.infer<typeof mailBriefSchema>;

export const summarizeMailSchema = z
  .object({
    /** The newest message that was read. A newer one refuses the write. */
    messageId: idSchema,
    summary: z.string().trim().min(1).max(MAIL_SUMMARY_MAX),
    /** Null says the email has nothing to put on a calendar. */
    event: mailBriefEventInputSchema.nullable(),
  })
  .strict();
export type SummarizeMailInput = z.output<typeof summarizeMailSchema>;
export type SummarizeMail = z.input<typeof summarizeMailSchema>;

/** The first lines of what the sender wrote, cut at a word. */
export function mailOpening(bodyText: string): string {
  const text = mailOwnText(bodyText)
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
  if (text.length <= MAIL_OPENING_MAX) return text;
  const cut = text.slice(0, MAIL_OPENING_MAX - 1);
  const space = Math.max(cut.lastIndexOf(" "), cut.lastIndexOf("\n"));
  return `${(space > MAIL_OPENING_MAX / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}
