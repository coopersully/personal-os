import { z } from "zod";
import { calendarAutomaticEvidenceKindSchema, calendarTimeZoneSchema } from "./calendar.js";
import { idSchema, isoDateTimeSchema } from "./common.js";

/**
 * The Calendar agent's own writes (docs/specs/workspace-agents.md, "Who owns what").
 *
 * - It adds an event by itself only when Mail shows a time that was agreed or given. The time
 *   comes from the message; the agent never picks one. Every event it adds has Undo.
 * - It never adds attendees, conferencing or recurrence, so nothing it adds reaches other people.
 *   Anything that would (an invite, a response) is asked in the Calendar channel first.
 * - It surfaces every time clash as a yes/no decision in the Calendar channel.
 */

/** Binds a write to the Calendar agent's own live registration. */
export const calendarAgentHostSchema = z
  .object({ scheduleId: idSchema, expectedVersion: z.int().positive() })
  .strict();

/**
 * What Mail showed. Only kinds that carry an agreed or given time are accepted: a ticket, a
 * booking, a registration or an explicit acceptance ("see you at 3 on Tuesday").
 */
export const calendarMailEvidenceSchema = z
  .object({
    kind: calendarAutomaticEvidenceKindSchema,
    /** One or two sentences quoting where the time came from, shown beside Undo. */
    summary: z.string().trim().min(1).max(500),
  })
  .strict();

const calendarAgentEventFieldsSchema = z
  .object({
    calendarId: idSchema,
    title: z.string().trim().min(1).max(500),
    startsAt: isoDateTimeSchema,
    endsAt: isoDateTimeSchema,
    timezone: calendarTimeZoneSchema,
    allDay: z.boolean().default(false),
    location: z.string().trim().max(1_000).nullable().default(null),
    notes: z.string().trim().max(5_000).nullable().default(null),
  })
  .strict()
  .refine((value) => new Date(value.endsAt) > new Date(value.startsAt), {
    message: "Event end must be after its start",
    path: ["endsAt"],
  });

export const addCalendarEventFromMailSchema = z
  .object({
    host: calendarAgentHostSchema,
    /** The exact Mail message that shows the agreed or given time. One event per message. */
    mailMessageId: idSchema,
    evidence: calendarMailEvidenceSchema,
    event: calendarAgentEventFieldsSchema,
  })
  .strict();
export type AddCalendarEventFromMailInput = z.input<typeof addCalendarEventFromMailSchema>;
export type ParsedAddCalendarEventFromMail = z.output<typeof addCalendarEventFromMailSchema>;

export const calendarAgentEventStatusSchema = z.enum(["added", "undone"]);

/** One event the Calendar agent added, with where its time came from. */
export const calendarAgentEventSchema = z.object({
  id: idSchema,
  status: calendarAgentEventStatusSchema,
  eventId: idSchema.nullable(),
  title: z.string(),
  startsAt: isoDateTimeSchema,
  endsAt: isoDateTimeSchema,
  timezone: z.string(),
  mailMessageId: idSchema.nullable(),
  mailThreadId: idSchema.nullable(),
  evidence: calendarMailEvidenceSchema,
  /** Which registered run added it, such as "Calendar agent on Claude". */
  addedBy: z.string().nullable(),
  createdAt: isoDateTimeSchema,
  undoneAt: isoDateTimeSchema.nullable(),
});
export type CalendarAgentEvent = z.infer<typeof calendarAgentEventSchema>;

export const addCalendarEventFromMailResultSchema = z.object({
  /** `added` on the first call; `replayed` when the same message was already handled. */
  outcome: z.enum(["added", "replayed", "already_on_calendar"]),
  record: calendarAgentEventSchema.nullable(),
  /** The event on the calendar: the one added, or the one that was already there. */
  eventId: idSchema,
});
export type AddCalendarEventFromMailResult = z.infer<typeof addCalendarEventFromMailResultSchema>;

/** Something whose time clashes. Calendar reads all of these and writes only its own events. */
export const calendarClashItemSchema = z
  .object({
    kind: z.enum(["calendar_event", "task", "reminder", "mail_message"]),
    id: idSchema,
  })
  .strict();
export type CalendarClashItem = z.infer<typeof calendarClashItemSchema>;

export const surfaceCalendarConflictSchema = z
  .object({
    host: calendarAgentHostSchema,
    /** Caller-chosen id. A retry with the same id and input returns the same decision. */
    id: idSchema,
    /** Plain words naming the clash, such as "Dentist overlaps your 2:00 call." */
    reason: z.string().trim().min(1).max(400),
    /** What clashes. The same set is asked about once. */
    clash: z.array(calendarClashItemSchema).min(2).max(5),
    /**
     * Optional "Move it?" yes/no for an event the person owns locally with no attendees, so a
     * yes changes nothing for anyone else. Without it, the clash is asked as a question in the
     * channel and the person answers there.
     */
    move: z
      .object({
        eventId: idSchema,
        expectedUpdatedAt: isoDateTimeSchema,
        scheduledAt: z.iso.datetime({ offset: true }),
      })
      .strict()
      .optional(),
  })
  .strict()
  .refine(
    (value) =>
      new Set(value.clash.map((item) => `${item.kind}:${item.id}`)).size === value.clash.length,
    { message: "List each clashing item once.", path: ["clash"] },
  )
  .refine(
    (value) =>
      !value.move ||
      value.clash.some((item) => item.kind === "calendar_event" && item.id === value.move?.eventId),
    { message: "The event to move must be one of the clashing items.", path: ["move"] },
  );
export type SurfaceCalendarConflictInput = z.input<typeof surfaceCalendarConflictSchema>;

export const calendarConflictResultSchema = z.object({
  /** `asked` the first time; `already_asked` when this clash was raised before. */
  outcome: z.enum(["asked", "already_asked"]),
  /** The Calendar channel message carrying the question. */
  messageId: idSchema,
  /** The yes/no decision in the stack when a move was proposed. */
  proposalId: idSchema.nullable(),
});
export type CalendarConflictResult = z.infer<typeof calendarConflictResultSchema>;
