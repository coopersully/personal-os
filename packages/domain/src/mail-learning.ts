/**
 * What "needs you" means in Mail, learned from behavior with plain counts and no model. A habit for
 * one sender is learned silently and can be removed; a broader rule applies only after the person
 * accepts a yes/no suggestion. Learning never sends mail or changes anything at the provider.
 */

import { z } from "zod";
import { isoDateTimeSchema } from "./common.js";

/** Signals older than this are not counted. */
export const MAIL_LEARNING_WINDOW_DAYS = 180;
/** Unread for longer than this counts as never opened. */
export const MAIL_NEVER_OPENED_AFTER_DAYS = 3;
/** How many senders from one domain must share a habit before nohmi asks about the domain. */
export const MAIL_DOMAIN_SUGGESTION_SENDERS = 3;

export const mailSenderSignalsSchema = z.object({
  address: z.string(),
  conversations: z.int().nonnegative(),
  replies: z.int().nonnegative(),
  replyMinutes: z.int().nonnegative().nullable(),
  stars: z.int().nonnegative(),
  answeredYes: z.int().nonnegative(),
  answeredNo: z.int().nonnegative(),
  openedThenArchived: z.int().nonnegative(),
  neverOpened: z.int().nonnegative(),
});
export type MailSenderSignals = z.infer<typeof mailSenderSignalsSchema>;

export const mailHabitKindSchema = z.enum(["needs_you", "not_needed"]);
export type MailHabitKind = z.infer<typeof mailHabitKindSchema>;

/** The single-sender habit these counts show, or null when they show none yet. */
export function mailSenderHabit(signals: MailSenderSignals): MailHabitKind | null {
  const engaged = signals.replies + signals.stars + signals.answeredYes;
  if (signals.answeredYes >= signals.answeredNo && (signals.replies >= 2 || engaged >= 3))
    return "needs_you";
  const ignored = signals.neverOpened + signals.openedThenArchived;
  if (engaged === 0 && (ignored >= 5 || signals.answeredNo >= 2)) return "not_needed";
  return null;
}

export const mailLearnedHabitSchema = z.object({
  key: z.string(),
  kind: mailHabitKindSchema,
  sender: z.string(),
  summary: z.string(),
  signals: mailSenderSignalsSchema,
});
export type MailLearnedHabit = z.infer<typeof mailLearnedHabitSchema>;

export const mailLearningSuggestionSchema = z.object({
  key: z.string(),
  domain: z.string(),
  summary: z.string(),
  senders: z.array(z.string()),
});
export type MailLearningSuggestion = z.infer<typeof mailLearningSuggestionSchema>;

export const mailLearningSchema = z.object({
  refreshedAt: isoDateTimeSchema.nullable(),
  /** Single-sender habits in effect, each removable. */
  habits: z.array(mailLearnedHabitSchema),
  /** Broader rules waiting for a yes/no answer. */
  suggestions: z.array(mailLearningSuggestionSchema),
  /** Broader rules the person accepted, each removable. */
  rules: z.array(mailLearningSuggestionSchema),
});
export type MailLearning = z.infer<typeof mailLearningSchema>;

/**
 * `accept` and `decline` answer a broader suggestion; `remove` drops a learned habit or an accepted
 * rule; `restore` forgets the answer, which is how Undo reverses any of the others.
 */
export const answerMailLearningInputSchema = z
  .object({
    key: z.string().min(1).max(400),
    answer: z.enum(["accept", "decline", "remove", "restore"]),
  })
  .strict();
export type AnswerMailLearningInput = z.infer<typeof answerMailLearningInputSchema>;

export const mailHabitKey = (kind: MailHabitKind, address: string) =>
  `${kind}:${address.trim().toLowerCase()}`;
export const mailDomainRuleKey = (domain: string) => `not_needed_domain:${domain.toLowerCase()}`;

/**
 * Domains shared by unrelated people. A habit across senders there says nothing about the domain,
 * so nohmi never suggests a rule for one.
 */
export const MAIL_SHARED_DOMAINS: readonly string[] = [
  "aim.com",
  "aol.com",
  "att.net",
  "bellsouth.net",
  "btinternet.com",
  "charter.net",
  "comcast.net",
  "cox.net",
  "duck.com",
  "earthlink.net",
  "fastmail.com",
  "fastmail.fm",
  "free.fr",
  "gmail.com",
  "gmx.at",
  "gmx.ch",
  "gmx.com",
  "gmx.de",
  "gmx.net",
  "googlemail.com",
  "hey.com",
  "hotmail.ca",
  "hotmail.co.uk",
  "hotmail.com",
  "hotmail.de",
  "hotmail.es",
  "hotmail.fr",
  "hotmail.it",
  "icloud.com",
  "laposte.net",
  "live.ca",
  "live.co.uk",
  "live.com",
  "live.de",
  "live.fr",
  "live.nl",
  "mac.com",
  "mail.com",
  "mail.ru",
  "me.com",
  "msn.com",
  "naver.com",
  "orange.fr",
  "outlook.co.uk",
  "outlook.com",
  "outlook.de",
  "outlook.es",
  "outlook.fr",
  "pm.me",
  "privaterelay.appleid.com",
  "proton.me",
  "protonmail.ch",
  "protonmail.com",
  "qq.com",
  "rocketmail.com",
  "sbcglobal.net",
  "t-online.de",
  "tutanota.com",
  "verizon.net",
  "web.de",
  "yahoo.ca",
  "yahoo.co.in",
  "yahoo.co.jp",
  "yahoo.co.uk",
  "yahoo.com",
  "yahoo.com.au",
  "yahoo.com.br",
  "yahoo.de",
  "yahoo.es",
  "yahoo.fr",
  "yahoo.it",
  "yandex.com",
  "yandex.ru",
  "ymail.com",
  "zoho.com",
  "163.com",
  "126.com",
];

/** Domain-wide suggestions: at least three senders from one domain show the not-needed habit. */
export function mailDomainSuggestions(
  habits: readonly Pick<MailLearnedHabit, "kind" | "sender">[],
): MailLearningSuggestion[] {
  const byDomain = new Map<string, string[]>();
  for (const habit of habits) {
    if (habit.kind !== "not_needed") continue;
    const domain = habit.sender.split("@")[1]?.toLowerCase();
    if (!domain || MAIL_SHARED_DOMAINS.includes(domain)) continue;
    byDomain.set(domain, [...(byDomain.get(domain) ?? []), habit.sender]);
  }
  return [...byDomain]
    .filter(([, senders]) => senders.length >= MAIL_DOMAIN_SUGGESTION_SENDERS)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([domain, senders]) => ({
      key: mailDomainRuleKey(domain),
      domain,
      summary: mailDomainRuleSummary(domain),
      senders: [...senders].sort(),
    }));
}

export function mailHabitSummary(kind: MailHabitKind, address: string): string {
  return kind === "needs_you"
    ? `Mail from ${address} usually needs you.`
    : `Mail from ${address} usually doesn’t need you.`;
}
export function mailDomainRuleSummary(domain: string): string {
  return `Mail from anyone at ${domain} usually doesn’t need you.`;
}
