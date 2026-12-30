import { textWorkspaceSchema } from "./texting-workspace.js";

export { type TextWorkspace, textWorkspaceSchema } from "./texting-workspace.js";

import { parsePhoneNumberFromString } from "libphonenumber-js/max";
import { z } from "zod";
import { idSchema, isoDateTimeSchema } from "./common.js";
import { financeHumanWorkRefSchema } from "./finance/workflow-contracts.js";

export const textingConsentVersion = "2026-10-07-v2" as const;
export const textingCountrySchema = z.enum(["US", "CA"]);
export const textingConnectionStateSchema = z.enum([
  "active",
  "opted_out",
  "sync_error",
  "suspended",
  "disconnected",
]);
export const textMessageDirectionSchema = z.enum(["inbound", "outbound"]);
export const textMessageStatusSchema = z.enum([
  "accepted",
  "queued",
  "sending",
  "sent",
  "delivered",
  "undelivered",
  "failed",
  "unknown",
]);
export const textContentKindSchema = z.enum([
  "concise",
  "essential_context",
  "structured_data",
  "requested_large_content",
  "safety_critical",
]);
export const textOccurredAtSourceSchema = z.enum(["provider", "nohmi"]);

/** Redacted, exact-owner status for a signed Finance reply; no answer or receipt evidence. */
export const financeTextReplyStatusReasonSchema = z.enum([
  "ambiguous_reply",
  "unsupported_reply",
  "delivery_unconfirmed",
  "texting_disabled",
  "consent_revoked",
  "delivery_failed",
  "source_unavailable",
  "finance_pending",
  "receipt_unavailable",
  "receipt_mismatch",
  "answer_not_applied",
  "processing_uncertain",
]);
export const financeTextReplyStatusChildSchema = z
  .object({
    itemNumber: z.int().min(1).max(3),
    state: z.enum(["accepted", "waiting", "uncertain", "blocked", "unavailable"]),
    reasonCode: financeTextReplyStatusReasonSchema.nullable(),
    terminal: z.boolean(),
  })
  .strict()
  .refine((child) => child.state !== "accepted" || (child.terminal && child.reasonCode === null))
  .refine((child) => !["waiting", "uncertain"].includes(child.state) || !child.terminal);
export const financeTextReplyStatusSchema = z
  .object({
    inboundMessageId: idSchema,
    state: z.enum(["attached", "waiting", "unavailable", "uncertain"]),
    reasonCode: financeTextReplyStatusReasonSchema.nullable(),
    children: z.array(financeTextReplyStatusChildSchema).max(3),
    reviewHref: z.literal("/settings?section=reviews"),
  })
  .strict();
export type FinanceTextReplyStatus = z.infer<typeof financeTextReplyStatusSchema>;

/** Internal, bounded evidence for one question printed in an outbound SMS. */
export const textReplyBindingInputSchema = z
  .object({
    outboundMessageId: idSchema,
    itemNumber: z.int().min(1).max(3),
    work: financeHumanWorkRefSchema,
    answerMode: z.enum(["choices", "free_text"]),
    answerVocabulary: z.array(z.string().trim().min(1).max(80)).min(1).max(8).nullable(),
    expiresAt: isoDateTimeSchema,
    operationId: idSchema,
  })
  .strict()
  .refine((value) => (value.answerMode === "choices") === (value.answerVocabulary !== null));
export type TextReplyBindingInput = z.infer<typeof textReplyBindingInputSchema>;

export type TextReplyChoice = { bindingId: string; answer: string };
export type TextReplyParseResult =
  | { state: "matched"; choices: TextReplyChoice[] }
  | { state: "unavailable"; reason: "ambiguous" | "unsupported" };

/** A numbered reply is required whenever more than one child is answerable. */
export function parseTextReply(
  body: string,
  bindings: ReadonlyArray<{
    id: string;
    itemNumber: number;
    answerMode: "choices" | "free_text";
    answerVocabulary: readonly string[] | null;
  }>,
): TextReplyParseResult {
  if (bindings.length === 0 || bindings.length > 3)
    return { state: "unavailable", reason: "unsupported" };
  const canonical = body.trim();
  const only = bindings[0];
  if (bindings.length === 1 && only?.answerMode === "choices") {
    const exact =
      only.answerVocabulary?.filter((word) => word.toLowerCase() === canonical.toLowerCase()) ?? [];
    if (exact.length > 1) return { state: "unavailable", reason: "ambiguous" };
    const answer = exact[0];
    if (answer) {
      if (answer.length > 10_000) return { state: "unavailable", reason: "unsupported" };
      const first = canonical.charCodeAt(0);
      const separator = canonical[1];
      const selectedText =
        first >= 48 &&
        first <= 57 &&
        first - 48 === only.itemNumber &&
        (separator === ":" || (separator !== undefined && /\s/u.test(separator)))
          ? canonical.slice(2).trim()
          : null;
      const selectedAnswer = selectedText
        ? only.answerVocabulary?.find((word) => word.toLowerCase() === selectedText.toLowerCase())
        : undefined;
      if (selectedAnswer && selectedAnswer !== answer)
        return { state: "unavailable", reason: "ambiguous" };
      return { state: "matched", choices: [{ bindingId: only.id, answer }] };
    }
  }
  if (
    bindings.length === 1 &&
    only &&
    !(only.answerMode === "free_text" ? /^\d\s*:(?!\d)/u : /^\d(?::|\s+)/u).test(canonical)
  ) {
    const binding = bindings[0];
    if (!binding) return { state: "unavailable", reason: "unsupported" };
    const answer =
      binding.answerMode === "free_text"
        ? canonical
        : binding.answerVocabulary?.find((word) => word.toLowerCase() === canonical.toLowerCase());
    return answer && answer.length <= 10_000
      ? { state: "matched", choices: [{ bindingId: binding.id, answer }] }
      : { state: "unavailable", reason: "unsupported" };
  }
  const hasFreeText = bindings.some((row) => row.answerMode === "free_text");
  // Free-text clauses use a whole-line separator. A delimiter-looking line without a
  // valid following selector is rejected; commas, semicolons, and other newlines stay in text.
  // Split choices on punctuation alone; trim each clause after splitting to keep long
  // separator-free whitespace runs linear to scan.
  const parts = canonical.split(hasFreeText ? /\r?\n---\r?\n/u : /[,;]/u);
  if (parts.length === 0 || parts.length > bindings.length)
    return { state: "unavailable", reason: "ambiguous" };
  const choices: TextReplyChoice[] = [];
  const used = new Set<number>();
  for (const part of parts) {
    const match = hasFreeText
      ? /^(\d)\s*:[ \t]*(.+)$/su.exec(part)
      : /^(\d)(?::[ \t]*|\s+)(.+)$/su.exec(part.trim());
    if (!match) return { state: "unavailable", reason: "ambiguous" };
    const itemNumber = Number(match[1]);
    const binding = bindings.find((row) => row.itemNumber === itemNumber);
    if (!binding || used.has(itemNumber)) return { state: "unavailable", reason: "ambiguous" };
    if (hasFreeText && binding.answerMode === "free_text" && /^\d\s*:\d/u.test(part))
      return { state: "unavailable", reason: "ambiguous" };
    const rawAnswer = match[2]?.trim() ?? "";
    if (
      hasFreeText &&
      (/(?:^|\r?\n)---(?:\r?\n|$)/u.test(rawAnswer) ||
        /(?:[,;]|\r?\n)\s*[1-3]\s*:/u.test(rawAnswer))
    )
      return { state: "unavailable", reason: "ambiguous" };
    const answer =
      binding.answerMode === "free_text"
        ? rawAnswer
        : binding.answerVocabulary?.find((word) => word.toLowerCase() === rawAnswer.toLowerCase());
    if (!answer || answer.length > 10_000) return { state: "unavailable", reason: "unsupported" };
    used.add(itemNumber);
    choices.push({ bindingId: binding.id, answer });
  }
  return { state: "matched", choices };
}

/** A free-text field alone is not evidence that an arbitrary SMS answers it.
 * Recognize explicit selectors, bounded words and short direct answers before
 * parsing. A malformed or ambiguous answer must never fall through to an agent. */
export function classifyInboundText(
  body: string,
  bindings: Parameters<typeof parseTextReply>[1],
): TextReplyParseResult | { state: "request" } {
  const text = body.trim();
  const numbered = /^\d+(?:\s|[.:),;])/u.test(text);
  const direct = /^(?:yes|no|unsure|approve|reject)\b/iu.test(text);
  const exact = /^(?:yes|no|unsure|approve|reject)[.!?]?$/iu.test(text);
  if (!bindings.length)
    return numbered || exact
      ? { state: "unavailable", reason: "unsupported" }
      : { state: "request" };
  if (/^Finance(?: context)?:/iu.test(text)) return { state: "request" };
  const bounded = bindings.some((row) =>
    row.answerVocabulary?.some((word) => word.toLowerCase() === text.toLowerCase()),
  );
  if (text && !numbered && !direct && !bounded) return { state: "request" };
  if (
    bindings.length === 1 &&
    bindings[0]?.answerMode === "free_text" &&
    !/^\d\s*:(?!\d)/u.test(text)
  )
    return { state: "unavailable", reason: "ambiguous" };
  return parseTextReply(body, bindings);
}

export const startTextingVerificationInputSchema = z.object({
  consentAccepted: z.literal(true),
  consentVersion: z.literal(textingConsentVersion, {
    error: "Refresh nohmi and review the current SMS consent before requesting a code.",
  }),
  country: textingCountrySchema,
  phoneNumber: z
    .string()
    .trim()
    .min(7, "Enter a complete mobile number.")
    .max(32, "Enter a complete mobile number."),
});
export const checkTextingVerificationInputSchema = z.object({
  code: z.string().regex(/^\d{4,10}$/u),
});
export const textingVerificationChallengeSchema = z.object({
  expiresAt: isoDateTimeSchema,
  id: idSchema,
  maskedPhoneNumber: z.string(),
  status: z.enum(["pending", "approved", "expired", "failed", "cancelled"]),
});
export const textingConnectionSchema = z.object({
  consentEpoch: z.int().nonnegative(),
  country: textingCountrySchema.nullable(),
  id: idSchema.nullable(),
  maskedPhoneNumber: z.string().nullable(),
  providerReady: z.boolean(),
  senderPhoneNumber: z.string().nullable(),
  state: textingConnectionStateSchema.nullable(),
  verifiedAt: isoDateTimeSchema.nullable(),
});
export const textMessageSchema = z.object({
  workspaces: z.array(textWorkspaceSchema).max(4).default([]),
  senderKind: z.enum(["human", "agent", "system"]),
  replyToMessageIds: z.array(idSchema).max(25).default([]),
  classifiedAt: isoDateTimeSchema.nullable(),
  actualSegments: z.int().positive().nullable(),
  contentKind: textContentKindSchema.nullable(),
  deliveredAt: isoDateTimeSchema.nullable(),
  direction: textMessageDirectionSchema,
  id: idSchema,
  localDateTime: z.string().min(1),
  occurredAt: isoDateTimeSchema,
  occurredAtSource: textOccurredAtSourceSchema,
  predictedSegments: z.int().positive().nullable(),
  sentAt: isoDateTimeSchema.nullable(),
  seriesId: z.uuid().nullable(),
  seriesPart: z.int().min(1).max(3).nullable(),
  seriesTotal: z.int().min(2).max(3).nullable(),
  status: textMessageStatusSchema,
  text: z.string(),
});
export const textConversationQuerySchema = z
  .object({
    workspace: textWorkspaceSchema.optional(),
    afterCursor: z.string().min(1).optional(),
    aroundCursor: z.string().min(1).optional(),
    beforeCursor: z.string().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(100),
  })
  .refine(
    (value) =>
      [value.afterCursor, value.beforeCursor, value.aroundCursor].filter(Boolean).length <= 1,
    {
      message: "Use only one conversation cursor.",
    },
  );
export const textConversationPageSchema = z.object({
  asOf: isoDateTimeSchema,
  connection: textingConnectionSchema,
  conversationReceipt: z.string().nullable(),
  currentLocalDateTime: z.string().min(1),
  earlierCursor: z.string().nullable(),
  hasEarlierMessages: z.boolean(),
  messages: z.array(textMessageSchema),
  newerCursor: z.string().nullable(),
  timeZone: z.string().min(1),
});
export const sendTextMessageInputSchema = z.object({
  workspaces: z.array(textWorkspaceSchema).max(4).optional(),
  replyToMessageIds: z.array(idSchema).max(25).optional(),
  body: z.string().trim().min(1).max(1_600),
  contentKind: textContentKindSchema.default("concise"),
  /** Proof of what the sender read. Without it, an unread text from the person stops the send. */
  conversationReceipt: z.string().min(1).optional(),
  exceptionalLengthToken: z.string().min(1).optional(),
  lengthReviewToken: z.string().min(1).optional(),
  necessity: z.string().trim().min(1).max(240).optional(),
  seriesId: z.uuid().optional(),
  seriesPart: z.int().min(1).max(3).optional(),
  seriesTotal: z.int().min(2).max(3).optional(),
});

/** National input defaults to the US; an explicit calling code selects the numbering plan. */
export const waitlistPhoneSchema = z
  .string()
  .trim()
  .max(40)
  .transform((input, ctx) => {
    const parsed = parsePhoneNumberFromString(input, { defaultCountry: "US", extract: false });
    if (!parsed?.isValid() || parsed.ext || !/^\+?[0-9 ().-]+$/.test(input)) {
      ctx.addIssue({
        code: "custom",
        message: "Enter a valid phone number, including the country code outside the US.",
      });
      return z.NEVER;
    }
    return parsed.number;
  });

export function normalizeTextingPhoneNumber(input: {
  country: TextingCountry;
  phoneNumber: string;
}): { country: TextingCountry; e164: string; lastFour: string } {
  const parsed = parsePhoneNumberFromString(input.phoneNumber, input.country);
  if (!parsed?.isValid() || parsed.country !== input.country || parsed.countryCallingCode !== "1") {
    throw new Error("Enter a valid US or Canadian phone number.");
  }
  return {
    country: input.country,
    e164: parsed.number,
    lastFour: parsed.nationalNumber.slice(-4),
  };
}

export type CheckTextingVerificationInput = z.infer<typeof checkTextingVerificationInputSchema>;
export type SendTextMessageInput = z.infer<typeof sendTextMessageInputSchema>;
export type StartTextingVerificationInput = z.infer<typeof startTextingVerificationInputSchema>;
export type TextContentKind = z.infer<typeof textContentKindSchema>;
export type TextConversationPage = z.infer<typeof textConversationPageSchema>;
export type TextConversationQuery = z.infer<typeof textConversationQuerySchema>;
export type TextMessage = z.infer<typeof textMessageSchema>;
export type TextMessageDirection = z.infer<typeof textMessageDirectionSchema>;
export type TextMessageStatus = z.infer<typeof textMessageStatusSchema>;
export type TextOccurredAtSource = z.infer<typeof textOccurredAtSourceSchema>;
export type TextingConnection = z.infer<typeof textingConnectionSchema>;
export type TextingConnectionState = z.infer<typeof textingConnectionStateSchema>;
export type TextingCountry = z.infer<typeof textingCountrySchema>;
export type TextingVerificationChallenge = z.infer<typeof textingVerificationChallengeSchema>;

export * from "./notification-policy.js";
export * from "./texting-agent.js";

// Linked replies retain their decision in the transport text so external agents see the same context.
/** Normalize a chat command while preserving punctuation inside the reply. */
export function normalizeReplyCommand(text: string) {
  const value = text.trim().toLowerCase();
  let end = value.length;
  while (end > 0 && (value[end - 1] === "." || value[end - 1] === "!")) end--;
  return value.slice(0, end);
}

export type MailConversationTag = { id: string; subject: string };
export function formatMailConversation(tag: MailConversationTag, note: string) {
  const subject = tag.subject.replace(/\s+/g, " ").trim().slice(0, 180) || "No subject";
  return `Mail conversation: ${subject} [mail-thread:${tag.id}]${note.trim() ? "\n\n" + note.trim() : ""}`;
}
export function splitMailConversation(text: string) {
  const match =
    /^Mail conversation: ([^\n]{1,180}) \[mail-thread:([0-9a-f-]{36})\](?:\n\n|$)/i.exec(text);
  return match && match[1] && match[2] && idSchema.safeParse(match[2]).success
    ? { tag: { id: match[2], subject: match[1] }, body: text.slice(match[0].length) }
    : { tag: null, body: text };
}
export function splitDecisionReply(text: string) {
  const match = /^Decision: ([^\n]+) \[[^\n]+\]\n\n/.exec(text);
  return match
    ? { reference: match[1]!, body: text.slice(match[0].length) }
    : { reference: null, body: text };
}

export function nextAgentCheckLabel(
  nextCheckAt: string | null | undefined,
  timeZone: string,
  now = Date.now(),
) {
  const at = nextCheckAt ? Date.parse(nextCheckAt) : NaN;
  if (!(at > now)) return null;
  return (
    "Next check · " +
    new Intl.DateTimeFormat(undefined, {
      weekday: "short",
      hour: "numeric",
      minute: "2-digit",
      timeZone,
      timeZoneName: "short",
    }).format(at)
  );
}
