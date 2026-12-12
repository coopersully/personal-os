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

/**
 * The authserv-ids each provider stamps on the Authentication-Results it adds at delivery. Only
 * these are believed. Generic IMAP and Microsoft have no fixed name, so their verdicts stay
 * `unknown` unless the account's own server name is supplied.
 */
export const MAIL_TRUSTED_AUTHSERV_IDS: Readonly<
  Partial<Record<MailIngestProvider, readonly string[]>>
> = {
  google: ["mx.google.com"],
  icloud: ["icloud.com"],
};

/** A message's DKIM, SPF and DMARC verdicts, believing only its provider's own stamp. */
export function mailProviderAuthentication(
  provider: MailIngestProvider,
  headers: readonly string[] | undefined,
  authservIds?: readonly string[],
): MailMessageAuthentication {
  return parseMailAuthenticationResults(headers ?? [], {
    authservIds: MAIL_TRUSTED_AUTHSERV_IDS[provider] ?? authservIds ?? [],
  });
}

const UNKNOWN_AUTHENTICATION: MailMessageAuthentication = {
  dkim: "unknown",
  dmarc: "unknown",
  spf: "unknown",
};

type Method = "dkim" | "spf" | "dmarc";

/**
 * Reads DKIM, SPF and DMARC verdicts from `Authentication-Results` headers (RFC 8601), given in
 * message order (topmost first).
 *
 * Only headers stamped by the receiving provider are trusted, because a sender can forge its own
 * Authentication-Results lower in the message, even with the provider's authserv-id. A header
 * counts only when its authserv-id is one of `authservIds` (or a subdomain of one); with none
 * configured every verdict is `unknown`, so a server whose stamp nohmi can't recognize is never
 * believed. For each method only the topmost trusted header that reports it is read, and a later
 * header never upgrades it. Several results for one method in that header (one per DKIM
 * signature) resolve to `pass` when any passes; otherwise the first verdict wins.
 * `alignedDomain` is the DMARC `header.from` domain when that DMARC result passes.
 */
export function parseMailAuthenticationResults(
  headers: readonly string[],
  options: { authservIds?: readonly string[] } = {},
): MailMessageAuthentication {
  const trusted = (options.authservIds ?? []).map((id) => id.trim().toLowerCase()).filter(Boolean);
  if (!trusted.length) return { ...UNKNOWN_AUTHENTICATION };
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
    if (!trusted.some((id) => authservId === id || authservId.endsWith(`.${id}`))) continue;
    sawHeader = true;
    if (separator === -1) continue;
    // Methods an earlier trusted header already settled stay as that header said.
    const settled = new Set(Object.keys(verdicts) as Method[]);
    for (const clause of header.slice(separator + 1).split(";")) {
      const match = /^\s*(dkim|spf|dmarc)\s*=\s*([a-z]+)/i.exec(clause);
      if (!match) continue;
      const method = match[1]?.toLowerCase() as Method;
      if (settled.has(method)) continue;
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
