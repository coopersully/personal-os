/**
 * Plain, model-free Mail rules. They run with no agent connected, so every rule here must be
 * explainable from the message's own headers and the person's history.
 */

import { z } from "zod";

/**
 * Matches the part of an address before "@" that machines send from. Written so PostgreSQL's `~*`
 * and JavaScript read it the same way, which keeps the inbox query and these helpers in step.
 */
export const AUTOMATED_LOCAL_PART_PATTERN =
  "^(no-?reply|do-?not-?reply|donotreply|noreply[-.+].*|notifications?|notify|alerts?|news(letter)?s?|updates?|marketing|mailer(-daemon)?|bounces?|receipts?|billing|orders?|info|hello|team)$";
/** Subjects that read as a receipt rather than a newsletter. Same dual-engine constraint. */
export const RECEIPT_SUBJECT_PATTERN =
  "(receipt|invoice|order confirm|your order|order #|payment received|payment confirmation|has shipped|was delivered|out for delivery)";
/** Gmail's own category labels for mail that is not personal correspondence. */
export const FILED_PROVIDER_CATEGORIES = ["CATEGORY_PROMOTIONS", "CATEGORY_UPDATES"] as const;
/** Days after the person's last message before an unanswered thread comes back to the inbox. */
export const MAIL_RULE_RETURN_AFTER_DAYS = 3;
/** Unanswered threads older than this stop coming back; they count neither as waiting nor returned. */
export const MAIL_RULE_WAITING_WINDOW_DAYS = 14;

const automatedLocalPart = new RegExp(AUTOMATED_LOCAL_PART_PATTERN, "i");
const receiptSubject = new RegExp(RECEIPT_SUBJECT_PATTERN, "i");

/** True when the sender's address is the kind a machine sends from rather than a person. */
export function isAutomatedSender(address: string): boolean {
  const local = address.trim().toLowerCase().split("@")[0] ?? "";
  return automatedLocalPart.test(local);
}

export type FlagRuleInput = {
  from: string;
  ownAddresses: readonly string[];
  unread: boolean;
  starred: boolean;
  messageCount: number;
};

/**
 * The first guess at "needs you" before anything is learned: a person, not a machine, wrote to
 * you and the conversation is still open (unread, starred or an ongoing exchange).
 */
export function wouldFlagByRule(input: FlagRuleInput): boolean {
  const from = input.from.trim().toLowerCase();
  if (!from || input.ownAddresses.some((own) => own.trim().toLowerCase() === from)) return false;
  if (isAutomatedSender(from)) return false;
  return input.unread || input.starred || input.messageCount > 1;
}

export const mailFilingSchema = z.enum(["receipt", "newsletter"]);
export type MailFiling = z.infer<typeof mailFilingSchema>;

/**
 * Receipts and newsletters leave the main list by rule. Nothing changes at the provider; the
 * person can keep any filed conversation in the inbox instead.
 */
export function mailFilingByRule(input: {
  from: string;
  subject: string;
  mailboxIds: readonly string[];
}): MailFiling | null {
  const machine =
    isAutomatedSender(input.from) ||
    input.mailboxIds.some((id) => (FILED_PROVIDER_CATEGORIES as readonly string[]).includes(id));
  if (!machine) return null;
  return receiptSubject.test(input.subject) ? "receipt" : "newsletter";
}

/** The counts behind the inbox's one-line status, all computed without a model. */
export const mailRuleSummarySchema = z.object({
  needReply: z.int().nonnegative(),
  waiting: z.int().nonnegative(),
  filedToday: z.int().nonnegative(),
  /** Filed by rule plus archived, snoozed or drafted by an agent since local midnight, not undone. */
  handledToday: z.int().nonnegative(),
  /** When a connected inbox last finished a sync, or null before the first one. */
  checkedAt: z.iso.datetime({ offset: true }).nullable(),
});
export type MailRuleSummary = z.infer<typeof mailRuleSummarySchema>;

export const keepMailInInboxSchema = z.object({ kept: z.boolean() }).strict();
export type KeepMailInInboxInput = z.infer<typeof keepMailInInboxSchema>;

/**
 * The inbox status line answers four things: what needs you, what is waiting, what was handled and
 * when Mail was last checked. "3 need a reply, 2 waiting, 41 handled today · Checked 9:40 AM",
 * leaving out parts that are zero. `checked` is the caller's local rendering of `checkedAt`.
 */
export function mailRuleSummaryLine(
  summary: Pick<MailRuleSummary, "needReply" | "waiting" | "handledToday">,
  checked?: string,
): string {
  const parts = [
    summary.needReply
      ? `${summary.needReply} need${summary.needReply === 1 ? "s" : ""} a reply`
      : "",
    summary.waiting ? `${summary.waiting} waiting` : "",
    summary.handledToday ? `${summary.handledToday} handled today` : "",
  ].filter(Boolean);
  const line = parts.length ? parts.join(", ") : "Nothing needs you right now";
  return checked ? `${line} · Checked ${checked}` : line;
}
