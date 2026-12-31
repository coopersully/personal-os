import { z } from "zod";
import { idSchema, isoDateTimeSchema } from "./common.js";
import { mailBriefEventInputSchema } from "./mail-brief.js";
import { managedReplyText } from "./mail-reply-text.js";

/**
 * How often nohmi may interrupt the person about Mail. It replaces the earlier
 * Quiet/Balanced/Proactive profile and its three review levels.
 */
export const managedMailInterruptSchema = z.enum(["when_it_cant_wait", "daily", "as_it_happens"]);
export const managedMailKindSchema = z.enum(["needs_action", "waiting", "unsubscribe", "custom"]);
export const managedMailRetentionSchema = z.enum(["30_days", "permanent"]);
const text = z.string().trim().min(1).max(2000);
/** One answer from setup: whether the person agreed with the flag shown on a real message. */
export const managedMailCalibrationAnswerSchema = z.object({
  threadId: idSchema,
  sender: z.string().max(320),
  wouldFlag: z.boolean(),
  agreed: z.boolean(),
  answeredAt: isoDateTimeSchema,
});
export const MANAGED_MAIL_CALIBRATION_LIMIT = 20;
const managedMailCalibrationSchema = z
  .array(managedMailCalibrationAnswerSchema)
  .max(MANAGED_MAIL_CALIBRATION_LIMIT);
export const managedMailProfileSchema = z.object({
  interrupt: managedMailInterruptSchema,
  goal: z.string().max(2000),
  instructions: z.string().max(8000),
  setupComplete: z.boolean(),
  calibration: managedMailCalibrationSchema.default([]),
});
/**
 * A partial profile change. Calibration is redeclared without its default: Zod 4 keeps defaults
 * through `.partial()`, which would turn every save that omits it into a reset of the answers.
 */
export const updateManagedMailProfileSchema = managedMailProfileSchema
  .partial()
  .extend({
    calibration: managedMailCalibrationSchema.optional(),
    enabledListIds: z.array(idSchema).max(3).optional(),
  })
  .strict();
/** A recent inbox conversation shown during setup, with the flag the plain rules would give it. */
export const managedMailCalibrationCandidateSchema = z.object({
  threadId: idSchema,
  subject: z.string(),
  sender: z.string(),
  senderName: z.string().nullable(),
  snippet: z.string(),
  receivedAt: isoDateTimeSchema,
  wouldFlag: z.boolean(),
});
export const createManagedMailListSchema = z.object({
  title: text.max(120),
  description: z.string().max(2000).default(""),
  retention: managedMailRetentionSchema.default("30_days"),
  enabled: z.boolean().default(true),
  agentManaged: z.boolean().optional(),
});
export const updateManagedMailListSchema = z
  .object({
    title: text.max(120).optional(),
    description: z.string().max(2000).optional(),
    retention: managedMailRetentionSchema.optional(),
    enabled: z.boolean().optional(),
    agentManaged: z.boolean().optional(),
  })
  .strict();
export const readManagedMailListSchema = z
  .object({ read: z.boolean().default(true), expectedUpdatedAt: isoDateTimeSchema.optional() })
  .strict();
export const managedMailListSchema = createManagedMailListSchema.extend({
  id: idSchema,
  kind: managedMailKindSchema,
  read: z.boolean(),
  updatedAt: isoDateTimeSchema,
  expiresAt: isoDateTimeSchema.nullable(),
  messages: z.array(
    z.object({
      messageId: idSchema,
      threadId: idSchema,
      subject: z.string(),
      sender: z.string(),
      receivedAt: isoDateTimeSchema,
    }),
  ),
});
export const managedMailSegmentSchema = z
  .object({
    kind: z.enum(["text", "freeform", "date", "time"]),
    value: z.string().max(16000),
    label: z.string().max(200).optional(),
  })
  .refine(
    (segment) =>
      segment.value === "" ||
      segment.kind !== "date" ||
      z.iso.date().safeParse(segment.value).success,
    "Choose a valid calendar date.",
  )
  .refine(
    (segment) =>
      segment.value === "" ||
      segment.kind !== "time" ||
      /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(segment.value),
    "Choose a valid time.",
  );
export const managedMailCandidateSchema = z.object({
  id: z.string().min(1).max(100),
  label: text.max(200),
  segments: z.array(managedMailSegmentSchema).min(1).max(40),
});
const candidateList = (limit: number) =>
  z
    .array(managedMailCandidateSchema)
    .max(limit)
    .refine(
      (values) => new Set(values.map((value) => value.id)).size === values.length,
      "Reply choices require unique IDs.",
    );
const offerTitle = z.string().trim().min(1).max(120);
/**
 * What one yes would make instead of a reply: a reminder ahead of a deadline, a task, or an event at
 * the time the email gives. Nothing exists until the person says yes.
 */
export const managedMailOfferSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("reminder"),
      title: offerTitle.describe("What to do, as the reminder will say it."),
      at: isoDateTimeSchema.describe("When to remind the person, ahead of the deadline."),
    })
    .strict(),
  z
    .object({
      kind: z.literal("task"),
      title: offerTitle.describe("What to do, as the task will say it."),
      dueAt: isoDateTimeSchema
        .nullable()
        .default(null)
        .describe("Only a deadline the email gives."),
    })
    .strict(),
  z.object({ kind: z.literal("event"), event: mailBriefEventInputSchema }).strict(),
]);
export type ManagedMailOffer = z.output<typeof managedMailOfferSchema>;
export const upsertManagedMailDecisionSchema = z
  .object({
    sourceMessageId: idSchema,
    sourceThreadRevision: isoDateTimeSchema,
    title: text.max(240),
    summary: text,
    evidence: text,
    category: z.enum(["reply", "follow_up", "decision", "delivery", "receipt", "promotion"]),
    urgency: z.enum(["silent", "digest", "urgent"]).default("digest"),
    deadlineAt: isoDateTimeSchema.nullable().default(null),
    consequential: z.boolean().default(false),
    candidates: candidateList(8),
    /** What a yes makes. A decision has either an offer or replies to choose from. */
    offer: managedMailOfferSchema.nullable().optional(),
    obligationKey: z.string().trim().min(1).max(200).optional(),
    reviseCandidates: z.boolean().optional(),
    expectedReplyAt: isoDateTimeSchema.nullable().default(null),
    expectedVersion: z.int().nonnegative(),
  })
  .strict();
export const managedMailDecisionSchema = upsertManagedMailDecisionSchema
  .omit({ expectedVersion: true, reviseCandidates: true })
  .extend({
    threadId: idSchema,
    obligationKey: z.string(),
    sourceSender: z.string(),
    candidates: candidateList(9),
    recipients: z.array(z.string()),
    version: z.int().positive(),
    state: z.enum(["open", "snoozed", "dismissed", "resolved"]),
    snoozedUntil: isoDateTimeSchema.nullable(),
    /** What the person's yes made, as it was then, so Undo removes only that. */
    accepted: z
      .object({ kind: z.enum(["reminder", "task"]), id: idSchema, revision: z.string() })
      .optional(),
  });
export const updateManagedMailDecisionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("edit"),
    expectedVersion: z.int().positive(),
    candidates: candidateList(9).refine(
      (c) => c.length <= 8 || c.some((v) => v.id === "write_my_own"),
    ),
  }),
  z.object({
    action: z.literal("snooze"),
    days: z.int().min(1).max(365).optional(),
    expectedVersion: z.int().positive(),
  }),
  z.object({
    /** `not_this_kind` dismisses and keeps this kind of decision from this sender out for good. */
    action: z.enum(["dismiss", "resolve", "not_this_kind"]),
    expectedVersion: z.int().positive(),
  }),
  z.object({
    /**
     * `accept` makes the offered reminder or task and settles the decision together. `reopen` takes
     * back the last answer, along with what a yes made. Only the person can do either.
     */
    action: z.enum(["accept", "reopen"]),
    expectedVersion: z.int().positive(),
  }),
]);
export const sendManagedMailDecisionSchema = z.object({
  expectedVersion: z.int().positive(),
  candidateId: z.string().max(100).optional(),
  body: z.string().trim().min(1).max(64000),
});
export const managedMailSuggestionSchema = z.object({
  id: z.string(),
  category: upsertManagedMailDecisionSchema.shape.category,
  summary: text,
});
export const publishMailStatusSchema = z.object({
  message: z
    .string()
    .trim()
    .min(1)
    .max(240)
    .regex(/^[^\r\n]+$/, "Write a single paragraph."),
  previousWrittenAt: isoDateTimeSchema.nullable(),
});
export const mailInboxStatusSchema = z.object({
  message: z.string(),
  writtenAt: isoDateTimeSchema,
});
export type MailInboxStatus = z.infer<typeof mailInboxStatusSchema>;
export type PublishMailStatus = z.infer<typeof publishMailStatusSchema>;
export const managedMailStateSchema = z.object({
  lastCheckInAt: isoDateTimeSchema.nullable().optional(),
  latestStatus: mailInboxStatusSchema.nullable().optional(),
  profile: managedMailProfileSchema,
  lists: z.array(managedMailListSchema),
  decisions: z.array(managedMailDecisionSchema),
  suggestions: z.array(managedMailSuggestionSchema),
  appliedPreferences: z.array(managedMailSuggestionSchema).default([]),
});
export type ManagedMailProfile = z.infer<typeof managedMailProfileSchema>;
export type ManagedMailInterrupt = z.infer<typeof managedMailInterruptSchema>;
export type ManagedMailCalibrationAnswer = z.infer<typeof managedMailCalibrationAnswerSchema>;
export type ManagedMailCalibrationCandidate = z.infer<typeof managedMailCalibrationCandidateSchema>;
export type ManagedMailList = z.infer<typeof managedMailListSchema>;
export type ManagedMailDecision = z.infer<typeof managedMailDecisionSchema>;
export type ManagedMailCandidate = z.infer<typeof managedMailCandidateSchema>;
export type ManagedMailSuggestion = z.infer<typeof managedMailSuggestionSchema>;
export type ManagedMailState = z.infer<typeof managedMailStateSchema>;
export type UpdateManagedMailProfileInput = z.input<typeof updateManagedMailProfileSchema>;
export type CreateManagedMailListInput = z.input<typeof createManagedMailListSchema>;
export type UpdateManagedMailListInput = z.input<typeof updateManagedMailListSchema>;
export type UpsertManagedMailDecisionInput = z.input<typeof upsertManagedMailDecisionSchema>;
export type UpdateManagedMailDecisionInput = z.input<typeof updateManagedMailDecisionSchema>;
export type SendManagedMailDecisionInput = z.input<typeof sendManagedMailDecisionSchema>;

/** A saved personal reply stays open for review. Only the human edit path can
 * add write_my_own. Its presence never authorizes delivery. */
export function isPreparedManagedReply(
  card: Pick<ManagedMailDecision, "state"> & Partial<Pick<ManagedMailDecision, "candidates">>,
): boolean {
  const own = card.candidates?.find((candidate) => candidate.id === "write_my_own");
  return (
    card.state === "open" &&
    !!own &&
    own.segments.every((part) => part.kind === "text" || part.value.trim().length > 0) &&
    managedReplyText(own).trim().length > 0
  );
}

/**
 * What a decision asks for. Only `reply` is about words to send; an offer asks about what a yes
 * makes, and `do` is something the person does themselves.
 */
export function managedMailAsk(
  card: Pick<ManagedMailDecision, "candidates" | "category" | "offer">,
): "reply" | "offer" | "do" {
  if (card.candidates.length) return "reply";
  if (card.offer) return "offer";
  return card.category === "reply" ? "reply" : "do";
}

export function managedMailMuteKey(card: Pick<ManagedMailDecision, "category" | "sourceSender">) {
  return JSON.stringify([card.category, card.sourceSender.trim().toLowerCase()]);
}

const legacyInterrupt: Record<string, ManagedMailInterrupt> = {
  quiet: "daily",
  balanced: "when_it_cant_wait",
  proactive: "as_it_happens",
};

/**
 * Reads a stored profile, including one saved before the interrupt setting existed. The old
 * alert level decided interruptions, so it maps one to one: quiet to daily, balanced to
 * when it can't wait, proactive to as it happens.
 */
export function normalizeManagedMailProfile(stored: unknown): ManagedMailProfile {
  const raw = (stored && typeof stored === "object" ? stored : {}) as Record<string, unknown>;
  const { preset, flag: _flag, alerts, followUp: _followUp, ...rest } = raw;
  const legacy = typeof alerts === "string" ? alerts : typeof preset === "string" ? preset : "";
  return managedMailProfileSchema.parse({
    goal: "",
    instructions: "",
    setupComplete: false,
    ...rest,
    interrupt: rest.interrupt ?? legacyInterrupt[legacy] ?? "when_it_cant_wait",
  });
}

const inWords = (at: string, timeZone: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-US", { ...options, timeZone }).format(new Date(at));
const longDay = { weekday: "long", month: "long", day: "numeric" } as const;
/** "Wednesday, January 27 at 6:00 PM" */
const moment = (at: string, zone: string) =>
  `${inWords(at, zone, longDay)} at ${inWords(at, zone, { hour: "numeric", minute: "2-digit" })}`;
const due = (at: string, zone: string) =>
  `Due ${inWords(at, zone, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`;

/** What a yes makes, or nothing once a reminder's time has passed. */
export function standingMailOffer(
  { offer }: Pick<ManagedMailDecision, "offer">,
  now: Date,
): ManagedMailOffer | undefined {
  return offer?.kind === "reminder" && Date.parse(offer.at) <= now.getTime()
    ? undefined
    : (offer ?? undefined);
}

/** What a decision with nothing to write asks, on its card and on a widget. */
export function mailAskWords(
  decision: Pick<ManagedMailDecision, "offer" | "title" | "deadlineAt">,
  now: Date,
  zone: string,
): { question: string; detail: string } {
  const offer = standingMailOffer(decision, now);
  if (offer?.kind === "reminder")
    return { question: `Set a reminder for ${moment(offer.at, zone)}?`, detail: offer.title };
  if (offer?.kind === "task")
    return {
      question: `Add “${offer.title}” to your tasks?`,
      detail: offer.dueAt ? due(offer.dueAt, zone) : "No due date",
    };
  if (offer?.kind === "event") {
    const { title, startsAt, allDay } = offer.event;
    return {
      question: `Add “${title}” to your calendar?`,
      // An all-day event is stored as UTC midnights.
      detail: allDay ? inWords(startsAt, "UTC", longDay) : moment(startsAt, zone),
    };
  }
  return {
    question: decision.title,
    detail: decision.deadlineAt ? due(decision.deadlineAt, zone) : "Read the email",
  };
}
