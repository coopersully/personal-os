import { z } from "zod";

/**
 * Provider-agnostic notice that Mail sync committed a new inbound message.
 *
 * Mail writes one durable outbox row in the projection transaction that first stores the
 * message; a worker delivers it at least once. Consumers own their reaction and must dedupe on
 * `messageId`. Consumers never read Mail tables to complete this payload.
 */
export const MAIL_MESSAGE_INGESTED_SCHEMA_VERSION = 2 as const;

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
    // Version 1 remains readable for dispatch, but its authentication is unproven.
    schemaVersion: z.union([z.literal(1), z.literal(MAIL_MESSAGE_INGESTED_SCHEMA_VERSION)]),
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
  .strict()
  .transform((event) =>
    event.schemaVersion === 1
      ? {
          ...event,
          authentication: {
            dkim: "unknown" as const,
            dmarc: "unknown" as const,
            spf: "unknown" as const,
          } as MailMessageAuthentication,
        }
      : event,
  );
export type MailMessageIngestedEvent = z.infer<typeof mailMessageIngestedEventSchema>;

/** A registered reaction to newly ingested inbound mail. Delivery is at least once. */
export type MailMessageIngestedConsumer = {
  /** Stable, unique consumer name used in delivery diagnostics. */
  name: string;
  onMailMessageIngested(event: MailMessageIngestedEvent): Promise<void>;
};

/** Connector-owned evidence, never constructed from sender-controlled header names alone.
 * Every result must belong to the receiving provider's verified authentication boundary.
 * Omit this field when that boundary cannot be established. An attested empty list means
 * verification ran but supplied no verdict; it differs from unavailable provenance.
 */
export type MailAuthenticationEvidence = {
  source: "provider";
  authenticationResults: readonly string[];
};

export const MAIL_TRUSTED_AUTHSERV_IDS: Readonly<
  Partial<Record<MailIngestProvider, readonly string[]>>
> = {
  google: ["mx.google.com"],
  icloud: ["icloud.com"],
};

/** Raw RFC headers and recognizable authserv IDs alone never establish provenance. */
export function mailProviderAuthentication(
  provider: MailIngestProvider,
  evidence?: MailAuthenticationEvidence,
  authservIds?: readonly string[],
): MailMessageAuthentication {
  if (evidence?.source !== "provider") return { ...UNKNOWN_AUTHENTICATION };
  return parseMailAuthenticationResults(evidence, {
    authservIds: MAIL_TRUSTED_AUTHSERV_IDS[provider] ?? authservIds ?? [],
  });
}

const UNKNOWN_AUTHENTICATION: MailMessageAuthentication = {
  dkim: "unknown",
  dmarc: "unknown",
  spf: "unknown",
};

type Method = "dkim" | "spf" | "dmarc";

/** Parse only the connector-attested result set. authserv IDs filter evidence, not attest it.
 * Split receiving-provider stamps may contribute separate methods. Conflicting stamps fail
 * closed; multiple DKIM signatures within one stamp may legitimately include a passing one.
 */
export function parseMailAuthenticationResults(
  evidence: MailAuthenticationEvidence | undefined,
  options: { authservIds?: readonly string[] } = {},
): MailMessageAuthentication {
  const trusted = (options.authservIds ?? []).map((id) => id.trim().toLowerCase()).filter(Boolean);
  if (evidence?.source !== "provider" || !trusted.length) return { ...UNKNOWN_AUTHENTICATION };
  if (evidence.authenticationResults.length > 64) return { ...UNKNOWN_AUTHENTICATION };
  let totalChars = 0;
  for (const result of evidence.authenticationResults) {
    totalChars += result.length;
    if (totalChars > 131_072) return { ...UNKNOWN_AUTHENTICATION };
  }
  const verdicts: Partial<Record<Method, MailAuthenticationVerdict>> = {};
  const domains = new Set<string>();
  const conflicts = new Set<Method>();
  let sawHeader = false;
  for (const raw of evidence.authenticationResults) {
    const syntax = scanAuthenticationText(raw);
    const header = syntax.text.replace(/\s+/g, " ").trim();
    const separator = header.indexOf(";");
    const authservId = header
      .slice(0, separator === -1 ? undefined : separator)
      .trim()
      .split(/\s+/)[0]
      ?.toLowerCase();
    if (!authservId || !trusted.some((id) => authservId === id || authservId.endsWith(`.${id}`)))
      continue;
    sawHeader = true;
    if (!syntax.valid) {
      for (const method of ["dkim", "spf", "dmarc"] as const) conflicts.add(method);
      continue;
    }
    if (separator === -1) continue;
    const stamp: Partial<Record<Method, MailAuthenticationVerdict>> = {};
    for (const clause of header.slice(separator + 1).split(";")) {
      const match = /^\s*(dkim|spf|dmarc)\s*=\s*([a-z]+)(?=\s|$)/i.exec(clause);
      if (!match) {
        const malformed = /^\s*(dkim|spf|dmarc)\s*=/i.exec(clause)?.[1]?.toLowerCase() as
          | Method
          | undefined;
        if (malformed) conflicts.add(malformed);
        continue;
      }
      const method = match[1]?.toLowerCase() as Method;
      const verdict = normalizeVerdict(match[2] ?? "");
      const current = stamp[method];
      if (current !== undefined && current !== verdict && method !== "dkim") conflicts.add(method);
      if (current === undefined || verdict === "pass") stamp[method] = verdict;
      if (method === "dmarc" && verdict === "pass") {
        const fromClaims = [...clause.matchAll(/(?:^|\s)header\.from\s*=\s*([^\s;]*)/gi)];
        if (fromClaims.length !== 1) conflicts.add("dmarc");
        const domain = fromClaims[0]?.[1]?.toLowerCase();
        if (domain && domain.length <= 253 && /^[a-z0-9]+(?:[a-z0-9.-]*[a-z0-9])?$/.test(domain))
          domains.add(domain);
        else conflicts.add("dmarc");
      }
    }
    for (const method of ["dkim", "spf", "dmarc"] as const) {
      const verdict = stamp[method];
      if (verdict === undefined) continue;
      if (verdicts[method] !== undefined && verdicts[method] !== verdict) conflicts.add(method);
      verdicts[method] = verdict;
    }
  }
  if (!sawHeader) return { ...UNKNOWN_AUTHENTICATION };
  if (domains.size > 1) conflicts.add("dmarc");
  for (const method of conflicts) verdicts[method] = "fail";
  return {
    dkim: verdicts.dkim ?? "none",
    dmarc: verdicts.dmarc ?? "none",
    spf: verdicts.spf ?? "none",
    ...(verdicts.dmarc === "pass" && domains.size === 1 ? { alignedDomain: [...domains][0] } : {}),
  };
}

/** Bound work and comment nesting, discard quoted reason text and nested comments linearly.
 * Malformed trusted stamps invalidate the set, so a later pass cannot repair swallowed failure.
 */
function scanAuthenticationText(raw: string): { text: string; valid: boolean } {
  const maxChars = 65_536;
  const maxDepth = 16;
  let text = "";
  let depth = 0;
  let quoted = false;
  let escaped = false;
  let valid = raw.length <= maxChars;
  for (const char of raw.slice(0, maxChars)) {
    if (escaped) {
      escaped = false;
      continue;
    }
    if (quoted || depth > 0) {
      if (char === "\\") escaped = true;
      else if (quoted) {
        if (char === '"') quoted = false;
      } else if (char === "(") {
        depth++;
        if (depth > maxDepth) valid = false;
      } else if (char === ")") depth--;
      continue;
    }
    if (char === '"') {
      quoted = true;
      text += '""';
    } else if (char === "(") {
      depth = 1;
      text += " ";
    } else if (char === ")") {
      valid = false;
      text += " ";
    } else text += char;
  }
  return { text, valid: valid && depth === 0 && !quoted && !escaped };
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
