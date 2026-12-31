/**
 * Plain, model-free Mail rules. They run with no agent connected, so every rule here must be
 * explainable from the message's own headers and the person's history.
 */

import { z } from "zod";
import { isoDateTimeSchema } from "./common.js";

/**
 * Matches the part of an address before "@" that machines send from. Written so PostgreSQL's `~*`
 * and JavaScript read it the same way, which keeps the inbox query and these helpers in step.
 */
export const AUTOMATED_LOCAL_PART_PATTERN =
  "^(.*[-_.+])?(no[-_.]?reply|do[-_.]?not[-_.]?reply)([-_.+0-9].*)?$|^(.*[-_.+])?(notifications?|notify|alerts?)([-_.+0-9].*)?$|^(news(letter)?s?|updates?|marketing|mailer(-daemon)?|bounces?|receipts?|billing|orders?|info|hello|team|testflight)$";
/** Subjects that read as a receipt rather than a newsletter. Same dual-engine constraint. */
export const RECEIPT_SUBJECT_PATTERN =
  "(receipt|invoice|order confirm|your order|order #|payment received|payment confirmation|has shipped|was delivered|out for delivery)";
/**
 * Subjects about account safety, or that ask the person to act. These are never filed. Written for
 * both engines, so it has no word boundaries and no lazy repeats.
 */
export const ACCOUNT_NOTICE_SUBJECT_PATTERN = `(${[
  "security (alert|notice|warning|update)",
  // "New sign-in", "New Acme sign in", "New device logged in".
  "new ([a-z0-9]+ )?(sign|log)[- ]?in",
  "(device|browser|location) (was |has been |just )?(signed|logged|added|connected)[- ]?(in|on)?",
  "signed in (to|from)",
  "suspicious",
  "unusual (activity|sign)",
  "password (was |has been )?(changed|reset|updated)",
  "(reset|change) your ([a-z0-9]+ ){0,3}password",
  "two[- ](factor|step)",
  "account (is |was |has been )?(now |temporarily )?(locked|suspended|disabled|restricted|limited|deactivated|closed)",
  "account recovery",
  "(account|service) clos(ure|ing)",
  "shutting down",
  "shared [a-z0-9 ]{0,40}data with",
  "access to your ([a-z0-9]+ ){0,3}account",
  "fraud",
  "verify your (account|identity|email)",
  "action (is )?(needed|required)",
  "payment (failed|declined|was declined)",
  "order [^,]{0,40}cancel(l)?ed",
  "renewal notice",
  "auto[- ]?renew",
  "your ([a-z0-9]+ ){0,3}(subscription|plan|membership|trial|policy|card|domain) ([a-z]+ ){0,2}(expire|renew|end)",
  "(please|ready to|waiting for you to) (review and )?sign",
  "signature (requested|needed|required)",
  "^completed: ",
  "(review|read) an? (important|secure) message",
  "one or more issues",
].join("|")})`;
/** Subjects carrying a one-time sign-in code, useless once it expires. */
export const SIGN_IN_CODE_SUBJECT_PATTERN =
  "((verification|security|login|log-in|sign-in|signin|access|authentication|one-time|confirmation) (code|passcode|pin)|(code|passcode) (is|to (sign|log) in)|one-time password)";
/** Subjects about an app's builds, test invites and automated runs. Same dual-engine constraint. */
export const BUILD_NOTICE_SUBJECT_PATTERN =
  "(testflight|(is|are) (now )?(ready|available) (to|for) test|build[^a-z]*[0-9.()]* (is |was |has )?(ready|processed|completed|succeeded|failed)|completed processing|(run|workflow|pipeline|deployment|deploy) (has |was )?(failed|succeeded|cancell?ed|completed))";
/**
 * A mailing list's way out: its unsubscribe link or footer, not a person who mentions
 * unsubscribing. Same dual-engine constraint.
 */
export const BULK_BODY_PATTERN = [
  "(^|\\n)[^a-z\\n]*unsubscribe *([^a-z ]|$|here|now|from (this|these|our|all|future) (list|mailing|e-?mail|message|newsletter|notification))",
  "(click|tap|press|follow|visit|use|link|here|reply)[^.?!\\n]{0,40} to unsubscribe",
  "to unsubscribe *[,:(<]",
  "you (can|may) (also )?unsubscribe",
  "unsubscribe (link|at any ?time|anytime)",
  "unsubscribe *[:(<\\[]* *https?:",
  "(policy|browser|preferences|contact us|help center)[^a-z]{0,10}unsubscribe",
  "unsubscribe[^a-z]{1,10}(privacy|view|manage|update|contact|terms|help|forward)",
  "manage (your )?(email )?preferences",
  "email preferences",
  "opt[- ]out of (these|this|our|future|all|receiving)",
].join("|");
/** How long a sign-in code stays in the inbox before it is filed with the rest. */
export const SIGN_IN_CODE_MINUTES = 60;
/** Unstarred mail older than this stops counting as needing a reply. */
export const MAIL_RULE_REPLY_WINDOW_DAYS = 30;
/** Gmail's own category labels for mail that is not personal correspondence. */
export const FILED_PROVIDER_CATEGORIES = ["CATEGORY_PROMOTIONS", "CATEGORY_UPDATES"] as const;
/** Unanswered threads older than this stop counting as waiting. */
export const MAIL_RULE_WAITING_WINDOW_DAYS = 14;

const automatedLocalPart = new RegExp(AUTOMATED_LOCAL_PART_PATTERN, "i");
const receiptSubject = new RegExp(RECEIPT_SUBJECT_PATTERN, "i");
const accountNoticeSubject = new RegExp(ACCOUNT_NOTICE_SUBJECT_PATTERN, "i");
const buildNoticeSubject = new RegExp(BUILD_NOTICE_SUBJECT_PATTERN, "i");
const bulkBody = new RegExp(BULK_BODY_PATTERN, "i");
const signInCodeSubject = new RegExp(SIGN_IN_CODE_SUBJECT_PATTERN, "i");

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
  receivedAt: Date;
  /** The newest message's text, when known, so a mass email is not taken for a person. */
  bodyText?: string | undefined;
};

/**
 * The first guess at "needs you" before anything is learned: a person, not a machine, wrote to
 * you and the conversation is still open (unread, starred or an ongoing exchange).
 */
export function wouldFlagByRule(input: FlagRuleInput, at: Date): boolean {
  const from = input.from.trim().toLowerCase();
  if (!from || input.ownAddresses.some((own) => own.trim().toLowerCase() === from)) return false;
  if (isAutomatedSender(from)) return false;
  if (input.messageCount === 1 && input.bodyText && bulkBody.test(input.bodyText)) return false;
  const oldest = at.getTime() - MAIL_RULE_REPLY_WINDOW_DAYS * 86_400_000;
  if (!input.starred && input.receivedAt.getTime() <= oldest) return false;
  return input.unread || input.starred || input.messageCount > 1;
}

export const mailFilingSchema = z.enum(["receipt", "build", "newsletter", "code"]);
export type MailFiling = z.infer<typeof mailFilingSchema>;
/** How each kind reads, for the person and for agents. The rest of what is filed is "newsletter". */
export const mailFilingLabel: Record<MailFiling, string> = {
  receipt: "Receipts",
  build: "Builds and testing",
  newsletter: "Newsletters and updates",
  code: "Sign-in codes",
};
/** How far back the inbox's groups of filed mail count. */
export const MAIL_FILED_GROUP_DAYS = 7;

/**
 * Receipts, newsletters and expired sign-in codes leave the main list by rule, while account
 * notices stay. Nothing changes at the provider; the person can keep any filed conversation in
 * the inbox instead.
 */
export function mailFilingByRule(
  input: {
    from: string;
    subject: string;
    mailboxIds: readonly string[];
    receivedAt: Date;
  },
  at: Date,
): MailFiling | null {
  const machine =
    isAutomatedSender(input.from) ||
    input.mailboxIds.some((id) => (FILED_PROVIDER_CATEGORIES as readonly string[]).includes(id));
  if (!machine) return null;
  if (signInCodeSubject.test(input.subject)) {
    const expired = at.getTime() - input.receivedAt.getTime() >= SIGN_IN_CODE_MINUTES * 60_000;
    return expired ? "code" : null;
  }
  if (accountNoticeSubject.test(input.subject)) return null;
  if (receiptSubject.test(input.subject)) return "receipt";
  return buildNoticeSubject.test(input.subject) ? "build" : "newsletter";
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

/** Whether the person is done with a conversation until its next message. */
export const clearMailThreadSchema = z
  .object({
    cleared: z.boolean(),
    /** When the newest message that was reviewed arrived, so one landing meanwhile still shows. */
    through: isoDateTimeSchema.optional(),
  })
  .strict();
export type ClearMailThreadInput = z.infer<typeof clearMailThreadSchema>;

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
