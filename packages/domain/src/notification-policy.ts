import { z } from "zod";
import { isoDateTimeSchema } from "./common.js";
import { financeHumanWorkRefSchema } from "./finance/workflow-contracts.js";

export const notificationDetailSchema = z.enum(["minimal", "context"]);
export const notificationScopeSchema = z.enum(["global", "finances"]);
export const notificationPreferencesSchema = z
  .object({
    enabled: z.boolean(),
    quietMode: z.enum(["window", "any_time"]),
    quietStartMinute: z.int().min(0).max(1439),
    quietEndMinute: z.int().min(0).max(1439),
    reminderDays: z.int().min(1).max(365).nullable(),
    detail: notificationDetailSchema,
  })
  .strict()
  .refine(
    (value) => value.quietMode !== "window" || value.quietStartMinute !== value.quietEndMinute,
    { message: "Quiet hours must have distinct start and end times." },
  );
export type NotificationPreferences = z.infer<typeof notificationPreferencesSchema>;
export const defaultNotificationPreferences: NotificationPreferences = {
  enabled: true,
  quietMode: "window",
  quietStartMinute: 1320,
  quietEndMinute: 480,
  reminderDays: 7,
  detail: "context",
};

/** Resolved by the owning domain, never accepted as client-authored notification evidence. */
export const notificationWorkSchema = z
  .object({
    work: financeHumanWorkRefSchema,
    active: z.boolean(),
    expiresAt: isoDateTimeSchema.nullable(),
    disclosure: notificationDetailSchema,
    questionPrompt: z.string().trim().min(1).max(120).nullable().optional(),
    context: z.string().trim().min(1).max(120).nullable(),
    occurredAt: isoDateTimeSchema.nullable(),
    destination: z.union([
      z.literal("/finances?review=open"),
      z.templateLiteral(["/finances/review?contextualQuestion=", z.uuid()]),
      z.templateLiteral(["/finances/review?case=", z.uuid()]),
      z.templateLiteral(["/finances/review?question=", z.uuid()]),
      z.templateLiteral(["/finances/review?approval=", z.uuid()]),
    ]),
  })
  .strict()
  .refine(
    (value) =>
      value.destination === "/finances?review=open" ||
      (value.work.kind === "question" &&
        !value.questionPrompt &&
        value.destination === `/finances/review?question=${value.work.id}`) ||
      (value.work.kind === "approval" &&
        value.destination === `/finances/review?approval=${value.work.id}`) ||
      (value.work.kind === "question" &&
        value.destination ===
          `/finances/review?contextualQuestion=${encodeURIComponent(value.work.id)}`) ||
      (value.work.kind === "question" &&
        value.destination === `/finances/review?case=${encodeURIComponent(value.work.id)}`),
    { message: "Contextual destinations must match the exact question.", path: ["destination"] },
  );
export type NotificationWork = z.infer<typeof notificationWorkSchema>;
export const publishNotificationInputSchema = z
  .object({
    work: z.array(financeHumanWorkRefSchema).min(1).max(100),
  })
  .strict();
export const saveNotificationPreferencesSchema = z
  .object({
    expectedRevision: z.int().positive().nullable(),
    preferences: notificationPreferencesSchema,
  })
  .strict();

export const resetFinanceNotificationPreferencesSchema = z
  .object({
    expectedRevision: z.int().positive(),
  })
  .strict();

export type NotificationAttemptHistory = {
  actionRevision: string;
  state: "accepted" | "submitting" | "uncertain" | "failed";
  submittedAt: Date;
};

function localParts(now: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return {
    minute: part("hour") * 60 + part("minute"),
    day: Date.UTC(part("year"), part("month") - 1, part("day")),
  };
}

function isNotificationQuietMinute(preferences: NotificationPreferences, minute: number) {
  const start = preferences.quietStartMinute;
  const end = preferences.quietEndMinute;
  return (
    preferences.quietMode === "window" &&
    (start > end ? minute >= start || minute < end : minute >= start && minute < end)
  );
}

export function isNotificationQuietAt(
  preferences: NotificationPreferences,
  instant: Date,
  timeZone: string,
) {
  return isNotificationQuietMinute(preferences, localParts(instant, timeZone).minute);
}

/** Evaluate wall time at the attempt instant: both repeated DST hours remain quiet, skipped hours
 * need no invented offset. Call again at send time using the current canonical user timezone. */
export function notificationEligibility(input: {
  work: NotificationWork;
  preferences: NotificationPreferences;
  timeZone: string;
  now: Date;
  attempts: NotificationAttemptHistory[];
}) {
  const { work, preferences, now, attempts } = input;
  if (!work.active) return "resolved";
  if (work.expiresAt && new Date(work.expiresAt) <= now) return "expired";
  if (!preferences.enabled) return "disabled";
  let minute: number;
  try {
    minute = localParts(now, input.timeZone).minute;
  } catch {
    return "timezone_unavailable";
  }
  if (attempts.some((a) => a.state === "submitting" || a.state === "uncertain"))
    return "delivery_uncertain";
  const sameAction = attempts.filter((a) => a.actionRevision === work.work.actionRevision);
  const last = sameAction.reduce<Date | null>(
    (latest, a) => (!latest || a.submittedAt > latest ? a.submittedAt : latest),
    null,
  );
  // Current repair episodes obey reminders after acceptance; known rejection gets at most
  // two bounded retries after the most recent accepted handoff.
  // Uncertain acceptance above always wins, including across action revisions.
  if (work.work.kind === "repair") {
    const accepted = sameAction
      .filter((a) => a.state === "accepted")
      .reduce<Date | null>(
        (latest, a) => (!latest || a.submittedAt > latest ? a.submittedAt : latest),
        null,
      );
    if (accepted) {
      if (preferences.reminderDays === null) return "reminder_never";
      if (now.getTime() - accepted.getTime() < preferences.reminderDays * 86400000)
        return "reminder_wait";
    }
    const failures = sameAction.filter(
      (a) => a.state === "failed" && (!accepted || a.submittedAt > accepted),
    );
    if (failures.length >= 3) return "retry_exhausted";
    if (
      failures.length &&
      last &&
      now.getTime() - last.getTime() < (failures.length > 1 ? 300_000 : 60_000)
    )
      return "retry_wait";
  } else if (last) {
    if (preferences.reminderDays === null) return "reminder_never";
    if (now.getTime() - last.getTime() < preferences.reminderDays * 86400000)
      return "reminder_wait";
  }
  if (isNotificationQuietMinute(preferences, minute)) return "quiet_hours";
  return "eligible";
}

function relativeDate(instant: string, now: Date, timeZone: string) {
  const date = new Date(instant);
  const delta = (localParts(date, timeZone).day - localParts(now, timeZone).day) / 86400000;
  if (delta === -1) return "yesterday";
  if (delta === 0) return "today";
  if (delta === 1) return "tomorrow";
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

/** Reply instructions are enabled only when the caller creates exact durable answer bindings. */
export function composeNotification(input: {
  works: NotificationWork[];
  now: Date;
  timeZone: string;
  detail: "minimal" | "context";
  origin: string;
  replyable?: boolean;
}) {
  const only = input.works.length === 1 ? input.works[0] : null;
  const actionPath =
    only &&
    (only.work.kind === "question" || only.work.kind === "approval") &&
    only.destination === `/finances/review?${only.work.kind}=${encodeURIComponent(only.work.id)}`
      ? only.destination
      : "/finances?review=open";
  const actionUrl = new URL(input.origin).origin + actionPath;
  if (only?.work.kind === "question" && actionPath !== "/finances?review=open") {
    return `nohmi: A Finance question needs your answer. Answer in the app: ${actionUrl}`;
  }
  const labels = input.works.slice(0, 3).map((work) => {
    if (input.replyable && work.questionPrompt) return work.questionPrompt;
    const label = work.context;
    // Defense in depth, not a sensitivity classifier: the domain's disclosure ceiling is mandatory.
    const safe = label && !/(?:\d[ .()-]*){5}|@|https?:|[\r\n]/iu.test(label);
    if (input.detail !== "context" || work.disclosure !== "context" || !safe) return "Finance item";
    const date = work.occurredAt
      ? ` (${relativeDate(work.occurredAt, input.now, input.timeZone)})`
      : "";
    return `${label}${work.work.kind === "approval" ? "" : date}`;
  });
  if (
    input.replyable &&
    input.works.length <= 3 &&
    input.works.every((work) => work.work.kind === "question" && work.questionPrompt)
  )
    return `nohmi: ${labels.map((label, index) => `${index + 1}. ${label}`).join("; ")}. Reply with the item number and answer. Review: ${new URL(input.origin).origin}/finances?review=open`;
  if (
    input.replyable &&
    input.works.length === 1 &&
    input.works[0]?.work.kind === "approval" &&
    input.detail === "context" &&
    input.works[0].disclosure === "context" &&
    input.works[0].context &&
    labels[0] !== "Finance item"
  )
    return `nohmi: 1. ${labels[0]} Reply 1 approve or 1 reject. Review: ${actionUrl}`;
  if (input.works.length > 0 && input.works.every((work) => work.work.kind === "repair"))
    return `nohmi: Finance maintenance needs attention. Review progress: ${new URL(input.origin).origin}/finances?review=open. For context, reply Finance: followed by your note.`;
  const overflow = input.works.length > 3 ? `; ${input.works.length - 3} more` : "";
  return `nohmi: Review needed: ${labels.join("; ")}${overflow}. Review: ${actionUrl}`;
}

export const notificationResolutionSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("current"), value: notificationWorkSchema }).strict(),
  z.object({ state: z.literal("unavailable") }).strict(),
  z.object({ state: z.literal("stale") }).strict(),
  z.object({ state: z.literal("resolved") }).strict(),
]);
export type NotificationResolution = z.infer<typeof notificationResolutionSchema>;

/** Never allow an adapter mismatch to become disclosure or channel authority. */
export function validateNotificationResolution(
  reference: NotificationWork["work"],
  result: unknown,
): NotificationResolution {
  const parsed = notificationResolutionSchema.safeParse(result);
  if (!parsed.success) return { state: "unavailable" };
  if (parsed.data.state !== "current") return parsed.data;
  const current = parsed.data.value;
  if (
    (["id", "domain", "kind", "revision", "actionRevision"] as const).some(
      (key) => reference[key] !== current.work[key],
    )
  )
    return { state: "stale" };
  if (!current.active) return { state: "resolved" };
  return parsed.data;
}

export const notificationDeliveryStateSchema = z.enum([
  "claimed",
  "submitting",
  "accepted",
  "uncertain",
  "failed",
  "suppressed",
]);
export type NotificationDeliveryState = z.infer<typeof notificationDeliveryStateSchema>;

export const notificationStatusSchema = z.object({
  capability: z.enum(["available", "unavailable"]),
  reason: z.enum(["producer_not_registered", "delivery_not_enabled"]).nullable(),
  timeZone: z.string(),
  preferences: z.array(
    z.object({
      scope: notificationScopeSchema,
      revision: z.int().positive(),
      preferences: notificationPreferencesSchema,
    }),
  ),
  effective: notificationPreferencesSchema,
  intents: z.array(
    z.object({
      id: z.uuid(),
      work: financeHumanWorkRefSchema,
      state: z.string(),
      reason: z.string().nullable(),
    }),
  ),
  attempts: z.array(
    z.object({
      id: z.uuid(),
      state: notificationDeliveryStateSchema,
      reason: z.string().nullable(),
      messageId: z.uuid().nullable(),
      submittedAt: isoDateTimeSchema.nullable(),
      updatedAt: isoDateTimeSchema,
      recovery: z.enum(["reconcile_delivery", "retry_after_lease", "review_in_app"]),
    }),
  ),
});
export type NotificationStatus = z.infer<typeof notificationStatusSchema>;
export type PublishNotificationResult =
  | { state: "accepted"; intentIds: string[] }
  | { state: "unavailable"; reason: "producer_not_registered" | "delivery_not_enabled" };

/** Machine reasons only; never echo arbitrary stored/provider text into a diagnostic result. */
export const notificationDiagnosticReasonSchema = z.enum([
  "resolved",
  "expired",
  "disabled",
  "timezone_unavailable",
  "delivery_uncertain",
  "reminder_never",
  "reminder_wait",
  "retry_exhausted",
  "retry_wait",
  "quiet_hours",
  "unavailable",
  "stale",
  "consent_changed",
  "unsupported_delivery_shape",
  "delivery_blocked",
  "provider_rejected",
  "unknown_reason",
]);
const notificationCurrentIntentSchema = z
  .object({
    basis: z.literal("current"),
    work: financeHumanWorkRefSchema,
    state: z.enum(["pending", "deferred", "blocked", "resolved"]),
    reason: notificationDiagnosticReasonSchema.nullable(),
  })
  .strict();
const notificationRecordedSubmissionSchema = z
  .object({
    basis: z.literal("attempt_record"),
    connectionId: z.uuid().nullable(),
    consentEpoch: z.int().positive().nullable(),
    timeZone: z.string().min(1).max(120).nullable(),
    timezoneRevision: isoDateTimeSchema.nullable(),
  })
  .strict();

export const notificationAttemptLookupSchema = z.object({ attemptId: z.uuid() }).strict();

/** Exact native inspection only. Current policy and missing history cannot become send authority. */
export const notificationAttemptDetailSchema = z
  .object({
    id: z.uuid(),
    state: notificationDeliveryStateSchema,
    reason: notificationDiagnosticReasonSchema.nullable(),
    createdAt: isoDateTimeSchema,
    updatedAt: isoDateTimeSchema,
    dispatchRecordedAt: isoDateTimeSchema.nullable(),
    initiatingActor: z.object({ basis: z.literal("unavailable") }).strict(),
    membership: z
      .array(
        z
          .object({
            intentId: z.uuid(),
            work: financeHumanWorkRefSchema,
            currentIntent: notificationCurrentIntentSchema.nullable(),
          })
          .strict(),
      )
      .max(100),
    policy: z
      .object({
        historicalPreferences: z
          .object({ basis: z.literal("unavailable"), reason: z.literal("not_persisted") })
          .strict(),
        recordedAttempt: notificationRecordedSubmissionSchema,
        current: z
          .object({
            basis: z.literal("current"),
            timeZone: z.string().min(1).max(120),
            timezoneRevision: isoDateTimeSchema,
            preferences: z
              .array(
                z
                  .object({
                    scope: notificationScopeSchema,
                    revision: z.int().positive(),
                    preferences: notificationPreferencesSchema,
                  })
                  .strict(),
              )
              .max(2),
            effective: notificationPreferencesSchema,
            connection: z
              .object({
                id: z.uuid(),
                state: z.enum([
                  "active",
                  "opted_out",
                  "sync_error",
                  "suspended",
                  "disconnected",
                  "unknown",
                ]),
                consentEpoch: z.int().positive(),
                updatedAt: isoDateTimeSchema,
                matchesRecordedEpoch: z.boolean().nullable(),
              })
              .strict()
              .nullable(),
          })
          .strict(),
      })
      .strict(),
    transport: z
      .object({
        message: z
          .object({
            id: z.uuid(),
            status: z.enum([
              "accepted",
              "queued",
              "sending",
              "sent",
              "delivered",
              "undelivered",
              "failed",
              "unknown",
            ]),
            providerSubmittedAt: isoDateTimeSchema.nullable(),
            sentAt: isoDateTimeSchema.nullable(),
            deliveredAt: isoDateTimeSchema.nullable(),
            updatedAt: isoDateTimeSchema,
          })
          .strict()
          .nullable(),
        callbackProvenance: z
          .object({ basis: z.literal("unavailable"), reason: z.literal("not_persisted") })
          .strict(),
      })
      .strict(),
    coverage: z
      .object({
        state: z.literal("partial"),
        membership: z.enum(["complete", "partial", "unavailable"]),
        limit: z.literal(100),
        returnedItems: z.int().min(0).max(100),
        hasMore: z.boolean(),
        reasons: z
          .array(
            z.enum([
              "historical_policy_unavailable",
              "callback_provenance_unavailable",
              "membership_unavailable",
              "membership_inconsistent",
              "membership_limit",
              "message_unavailable",
              "intent_unavailable",
              "connection_state_unrecognized",
              "message_status_unrecognized",
            ]),
          )
          .min(2)
          .max(9),
      })
      .strict(),
    recovery: z.enum(["inspect_delivery_do_not_resend", "review_in_app"]),
  })
  .strict()
  .superRefine((value, context) => {
    if (
      value.coverage.returnedItems !== value.membership.length ||
      (value.coverage.hasMore && value.coverage.membership !== "partial") ||
      (value.coverage.membership === "complete" && value.membership.length === 0)
    )
      context.addIssue({
        code: "custom",
        message: "Notification membership coverage is inconsistent.",
      });
  });
export type NotificationAttemptDetail = z.infer<typeof notificationAttemptDetailSchema>;
