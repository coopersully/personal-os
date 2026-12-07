import { z } from "zod";

/**
 * Provider-agnostic notice that Mail sync committed a new inbound message.
 *
 * Mail writes one durable outbox row in the projection transaction that first stores the
 * message; a worker delivers it at least once. Consumers own their reaction and must dedupe on
 * `messageId`. Consumers never read Mail tables to complete this payload.
 */
export const MAIL_MESSAGE_INGESTED_SCHEMA_VERSION = 1 as const;

/** Plain-text body bound carried by the event; the full message stays in Mail. */
export const MAIL_MESSAGE_INGESTED_TEXT_BODY_MAX_CHARS = 20_000;

export const mailIngestProviderSchema = z.enum(["google", "icloud", "imap", "microsoft"]);
export type MailIngestProvider = z.infer<typeof mailIngestProviderSchema>;

export const mailAuthenticationVerdictSchema = z.enum(["pass", "fail", "none", "unknown"]);
export type MailAuthenticationVerdict = z.infer<typeof mailAuthenticationVerdictSchema>;

export const mailMessageAuthenticationSchema = z
  .object({
    alignedDomain: z.string().min(1).max(253).optional(),
    dkim: mailAuthenticationVerdictSchema,
    dmarc: mailAuthenticationVerdictSchema,
    spf: mailAuthenticationVerdictSchema,
  })
  .strict();
export type MailMessageAuthentication = z.infer<typeof mailMessageAuthenticationSchema>;

export const mailMessageIngestedEventSchema = z
  .object({
    schemaVersion: z.literal(MAIL_MESSAGE_INGESTED_SCHEMA_VERSION),
    ownerId: z.string().uuid(),
    accountId: z.string().uuid(),
    provider: mailIngestProviderSchema,
    /** nohmi's stable message identifier; the consumer deduplication key. */
    messageId: z.string().uuid(),
    /** nohmi's conversation identifier for the message. */
    threadId: z.string().uuid(),
    from: z.object({ address: z.string().max(512), name: z.string().max(512).optional() }).strict(),
    /** To and Cc addresses, lowercased and de-duplicated. */
    to: z.array(z.string().max(512)).max(500),
    /** Mailbox address the message landed in: Delivered-To, else the connected account address. */
    deliveredTo: z.string().max(512).optional(),
    authentication: mailMessageAuthenticationSchema,
    receivedAt: z.string().datetime({ offset: true }),
    subject: z.string().max(2_000),
    textBody: z.string().max(MAIL_MESSAGE_INGESTED_TEXT_BODY_MAX_CHARS),
    providerRevision: z.string().max(512).nullable(),
  })
  .strict();
export type MailMessageIngestedEvent = z.infer<typeof mailMessageIngestedEventSchema>;

/** A registered reaction to newly ingested inbound mail. Delivery is at least once. */
export type MailMessageIngestedConsumer = {
  /** Stable, unique consumer name used in delivery diagnostics. */
  name: string;
  onMailMessageIngested(event: MailMessageIngestedEvent): Promise<void>;
};

const UNKNOWN_AUTHENTICATION: MailMessageAuthentication = {
  dkim: "unknown",
  dmarc: "unknown",
  spf: "unknown",
};

type Method = "dkim" | "spf" | "dmarc";

/**
 * Reads DKIM, SPF and DMARC verdicts from `Authentication-Results` headers (RFC 8601).
 *
 * Only headers stamped by the receiving provider are trusted, because a sender can forge its own
 * Authentication-Results. With `authservIds`, a header naming another authentication service
 * (or not a subdomain of one) is ignored. Without them, only headers sharing the topmost
 * header's authserv-id are trusted: the receiving server prepends its own result last, so it is
 * listed first. Without any trusted header every verdict is `unknown`. Several
 * results for one method resolve to `pass` when any passes; otherwise the first observed verdict
 * wins. `alignedDomain` is the DMARC `header.from` domain when DMARC passes.
 */
export function parseMailAuthenticationResults(
  headers: readonly string[],
  options: { authservIds?: readonly string[] } = {},
): MailMessageAuthentication {
  const trusted = (options.authservIds ?? headers.slice(0, 1).map(authservIdOf)).map((id) =>
    (id ?? "").toLowerCase(),
  );
  const verdicts: Partial<Record<Method, MailAuthenticationVerdict>> = {};
  let alignedDomain: string | undefined;
  let sawHeader = false;
  for (const raw of headers) {
    const header = raw
      .replace(/\([^()]*\)/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const separator = header.indexOf(";");
    const authservId = authservIdOf(header);
    if (!authservId) continue;
    if (!trusted.some((id) => id && (authservId === id || authservId.endsWith(`.${id}`)))) continue;
    sawHeader = true;
    if (separator === -1) continue;
    for (const clause of header.slice(separator + 1).split(";")) {
      const match = /^\s*(dkim|spf|dmarc)\s*=\s*([a-z]+)/i.exec(clause);
      if (!match) continue;
      const method = match[1]?.toLowerCase() as Method;
      const verdict = normalizeVerdict(match[2] ?? "");
      const current = verdicts[method];
      if (current === undefined || (verdict === "pass" && current !== "pass")) {
        verdicts[method] = verdict;
      }
      if (method === "dmarc" && verdict === "pass") {
        const domain = /header\.from\s*=\s*([^\s;]+)/i.exec(clause)?.[1]?.toLowerCase();
        if (domain && domain.length <= 253) alignedDomain = domain;
      }
    }
  }
  if (!sawHeader) return { ...UNKNOWN_AUTHENTICATION };
  return {
    dkim: verdicts.dkim ?? "none",
    dmarc: verdicts.dmarc ?? "none",
    spf: verdicts.spf ?? "none",
    ...(alignedDomain ? { alignedDomain } : {}),
  };
}

function authservIdOf(header: string): string | undefined {
  const cleaned = header.replace(/\([^()]*\)/g, " ").trim();
  const separator = cleaned.indexOf(";");
  return (separator === -1 ? cleaned : cleaned.slice(0, separator))
    .trim()
    .split(/\s+/)[0]
    ?.toLowerCase();
}

function normalizeVerdict(value: string): MailAuthenticationVerdict {
  const verdict = value.toLowerCase();
  if (verdict === "pass") return "pass";
  if (verdict === "none") return "none";
  if (["fail", "softfail", "hardfail", "permerror", "policy", "neutral"].includes(verdict))
    return "fail";
  return "unknown";
}

const HTML_ENTITIES: Record<string, string> = {
  amp: "&",
  apos: "'",
  gt: ">",
  lt: "<",
  nbsp: " ",
  quot: '"',
};

/** Plain text for an ingest event: the text part, else readable text derived from HTML. */
export function mailIngestTextBody(input: { bodyHtml?: string | null; bodyText: string }): string {
  const text = input.bodyText.trim();
  const source = text && !looksLikeHtml(text) ? text : htmlToPlainText(input.bodyHtml || text);
  return source.slice(0, MAIL_MESSAGE_INGESTED_TEXT_BODY_MAX_CHARS);
}

function looksLikeHtml(value: string): boolean {
  return /^\s*(<!doctype html|<html[\s>]|<body[\s>]|<div[\s>]|<table[\s>]|<p[\s>])/i.test(value);
}

function htmlToPlainText(html: string): string {
  return html
    .replace(/<(script|style|head)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(br|\/p|\/div|\/tr|\/li|\/h[1-6])\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (entity, code: string) => {
      const lower = code.toLowerCase();
      if (lower.startsWith("#x")) return safeCodePoint(Number.parseInt(lower.slice(2), 16), entity);
      if (lower.startsWith("#")) return safeCodePoint(Number.parseInt(lower.slice(1), 10), entity);
      return HTML_ENTITIES[lower] ?? entity;
    })
    .replace(/[ \t\f\v ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function safeCodePoint(value: number, fallback: string): string {
  return Number.isInteger(value) && value > 0 && value <= 0x10ffff
    ? String.fromCodePoint(value)
    : fallback;
}
