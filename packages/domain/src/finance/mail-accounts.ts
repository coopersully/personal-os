import { z } from "zod";
import { idSchema, isoDateTimeSchema } from "../common.js";
import type { MailMessageAuthentication } from "../mail-ingest.js";

/**
 * Accounts nohmi finds in connected Mail that aren't linked through Plaid yet. Only the bank, the
 * kind of account, its last four digits and a reference to the email are kept; never the message.
 */
export const financeMailAccountKindSchema = z.enum([
  "credit_card",
  "checking",
  "savings",
  "loan",
  "investment",
  "account",
]);
export type FinanceMailAccountKind = z.infer<typeof financeMailAccountKindSchema>;

export const financeMailAccountAnswerSchema = z.enum(["connected", "not_mine", "closed"]);
export type FinanceMailAccountAnswer = z.infer<typeof financeMailAccountAnswerSchema>;

export const financeMailAccountFindSchema = z
  .object({
    id: idSchema,
    revision: z.number().int().positive(),
    institution: z.string().min(1).max(120),
    kind: financeMailAccountKindSchema,
    last4: z
      .string()
      .regex(/^\d{4}$/)
      .nullable(),
    /** The sender's address, so the person can recognise the email. */
    sender: z.string().max(320),
    receivedAt: isoDateTimeSchema,
    mailAccountId: idSchema,
    answer: financeMailAccountAnswerSchema.nullable(),
  })
  .strict();
export type FinanceMailAccountFind = z.infer<typeof financeMailAccountFindSchema>;

/** Where a background look through Mail has got to. */
export const financeMailScanStateSchema = z.enum(["queued", "running", "done", "failed"]);
export type FinanceMailScanState = z.infer<typeof financeMailScanStateSchema>;

export const financeMailScanMailboxSchema = z
  .object({
    mailAccountId: idSchema,
    provider: z.enum(["google", "icloud"]),
    /** The mailbox's own address, to tell two of the same kind apart. */
    address: z.string().max(320),
    state: financeMailScanStateSchema,
    /** Emails whose sender and subject have been looked at so far. */
    examined: z.number().int().nonnegative(),
    /** About how many emails match the search; `null` until the first page. */
    total: z.number().int().nonnegative().nullable(),
    /** True when the look stopped at its limit with more mail left; `total` is then an estimate. */
    capped: z.boolean().default(false),
    /** Why a failed mailbox stopped: it needs reconnecting, or it couldn't be reached. */
    failure: z.enum(["reconnect", "unavailable"]).nullable(),
  })
  .strict();
export type FinanceMailScanMailbox = z.infer<typeof financeMailScanMailboxSchema>;

export const financeMailScanSchema = z
  .object({
    id: idSchema,
    /** `done` when at least one mailbox finished; `failed` only when every mailbox failed. */
    state: financeMailScanStateSchema,
    startedAt: isoDateTimeSchema,
    finishedAt: isoDateTimeSchema.nullable(),
    mailboxes: z.array(financeMailScanMailboxSchema),
    /** Accounts this look has found so far, answered or not. */
    found: z.number().int().nonnegative(),
  })
  .strict();
export type FinanceMailScan = z.infer<typeof financeMailScanSchema>;

export const financeMailAccountsSchema = z
  .object({
    /** False when no mailbox is connected; setup then skips the page. */
    mailConnected: z.boolean(),
    /** Connected sources outside this bounded pass or currently without usable credentials. */
    uncheckedMailboxes: z.array(z.string().max(320)).optional(),
    /** Finds still waiting for an answer, newest first. */
    finds: z.array(financeMailAccountFindSchema),
    /** The latest look through Mail, running or finished; `null` before the first. */
    scan: financeMailScanSchema.nullable(),
  })
  .strict();
export type FinanceMailAccounts = z.infer<typeof financeMailAccountsSchema>;

export const answerFinanceMailAccountInputSchema = z
  .object({
    revision: z.number().int().positive(),
    /** `null` takes an answer back, for Undo. */
    answer: financeMailAccountAnswerSchema.nullable(),
  })
  .strict();
export type AnswerFinanceMailAccountInput = z.infer<typeof answerFinanceMailAccountInputSchema>;

export const answerFinanceMailAccountResultSchema = z
  .object({ find: financeMailAccountFindSchema })
  .strict();

/* ---------- reading an email ---------- */

export type FinanceMailInstitution = {
  key: string;
  name: string;
  domains: readonly string[];
  /** How a linked account's institution name refers to it; absent for a person's own bank. */
  names?: RegExp;
};
type Institution = FinanceMailInstitution;

/**
 * Banks and card issuers nohmi recognises, by the domains they send from. Mail from any other
 * sender is never read as an account, even when it names a bank, so a forwarded email, a
 * newsletter or a stranger can't create one.
 */
export const financeMailInstitutions: readonly Institution[] = [
  { key: "chase", name: "Chase", domains: ["chase.com"], names: /\bchase\b/i },
  {
    key: "bank_of_america",
    name: "Bank of America",
    domains: ["bankofamerica.com", "bofa.com"],
    names: /\bbank of america\b/i,
  },
  {
    key: "wells_fargo",
    name: "Wells Fargo",
    domains: ["wellsfargo.com"],
    names: /\bwells fargo\b/i,
  },
  { key: "citi", name: "Citi", domains: ["citi.com", "citibank.com"], names: /\bciti(bank)?\b/i },
  {
    key: "capital_one",
    name: "Capital One",
    domains: ["capitalone.com"],
    names: /\bcapital one\b/i,
  },
  {
    key: "american_express",
    name: "American Express",
    domains: ["americanexpress.com", "aexp.com"],
    names: /\b(american express|amex)\b/i,
  },
  { key: "discover", name: "Discover", domains: ["discover.com"], names: /\bdiscover\b/i },
  { key: "us_bank", name: "U.S. Bank", domains: ["usbank.com"], names: /\bu\.?s\.? bank\b/i },
  { key: "pnc", name: "PNC", domains: ["pnc.com"], names: /\bpnc\b/i },
  { key: "ally", name: "Ally", domains: ["ally.com"], names: /\bally (bank|financial)\b/i },
  { key: "schwab", name: "Charles Schwab", domains: ["schwab.com"], names: /\bschwab\b/i },
  { key: "fidelity", name: "Fidelity", domains: ["fidelity.com"], names: /\bfidelity\b/i },
  { key: "vanguard", name: "Vanguard", domains: ["vanguard.com"], names: /\bvanguard\b/i },
  {
    key: "synchrony",
    name: "Synchrony",
    domains: ["synchrony.com", "syf.com"],
    names: /\bsynchrony\b/i,
  },
  {
    key: "barclays",
    name: "Barclays",
    domains: ["barclays.com", "barclaysus.com"],
    names: /\bbarclays\b/i,
  },
  {
    key: "marcus",
    name: "Marcus by Goldman Sachs",
    domains: ["marcus.com"],
    names: /\bmarcus by goldman sachs\b/i,
  },
  { key: "apple_card", name: "Apple Card", domains: ["applecard.apple"], names: /\bapple card\b/i },
  { key: "sofi", name: "SoFi", domains: ["sofi.com", "sofi.org"], names: /\bsofi\b/i },
  { key: "chime", name: "Chime", domains: ["chime.com"], names: /\bchime\b/i },
  { key: "td_bank", name: "TD Bank", domains: ["td.com", "tdbank.com"], names: /\btd bank\b/i },
  { key: "truist", name: "Truist", domains: ["truist.com"], names: /\btruist\b/i },
  {
    key: "navy_federal",
    name: "Navy Federal",
    domains: ["navyfederal.org"],
    names: /\bnavy federal\b/i,
  },
  { key: "usaa", name: "USAA", domains: ["usaa.com"], names: /\busaa\b/i },
  { key: "citizens", name: "Citizens", domains: ["citizensbank.com"], names: /\bcitizens bank\b/i },
  { key: "huntington", name: "Huntington", domains: ["huntington.com"], names: /\bhuntington\b/i },
  { key: "keybank", name: "KeyBank", domains: ["key.com", "keybank.com"], names: /\bkey ?bank\b/i },
  { key: "regions", name: "Regions", domains: ["regions.com"], names: /\bregions bank\b/i },
  { key: "fifth_third", name: "Fifth Third", domains: ["53.com"], names: /\bfifth third\b/i },
  { key: "m_and_t", name: "M&T Bank", domains: ["mtb.com"], names: /\bm&t bank\b/i },
  {
    key: "santander",
    name: "Santander",
    domains: ["santanderbank.com", "santander.us"],
    names: /\bsantander\b/i,
  },
  { key: "bmo", name: "BMO", domains: ["bmo.com"], names: /\bbmo\b/i },
  { key: "penfed", name: "PenFed", domains: ["penfed.org"], names: /\bpenfed\b/i },
  { key: "becu", name: "BECU", domains: ["becu.org"], names: /\bbecu\b/i },
  { key: "varo", name: "Varo", domains: ["varomoney.com"], names: /\bvaro\b/i },
  { key: "robinhood", name: "Robinhood", domains: ["robinhood.com"], names: /\brobinhood\b/i },
  {
    key: "wealthfront",
    name: "Wealthfront",
    domains: ["wealthfront.com"],
    names: /\bwealthfront\b/i,
  },
  { key: "betterment", name: "Betterment", domains: ["betterment.com"], names: /\bbetterment\b/i },
  { key: "etrade", name: "E*TRADE", domains: ["etrade.com"], names: /\be\*?trade\b/i },
  { key: "sallie_mae", name: "Sallie Mae", domains: ["salliemae.com"], names: /\bsallie mae\b/i },
  { key: "navient", name: "Navient", domains: ["navient.com"], names: /\bnavient\b/i },
  { key: "nelnet", name: "Nelnet", domains: ["nelnet.com", "nelnet.net"], names: /\bnelnet\b/i },
  { key: "mohela", name: "MOHELA", domains: ["mohela.com"], names: /\bmohela\b/i },
  { key: "affirm", name: "Affirm", domains: ["affirm.com"], names: /\baffirm\b/i },
  { key: "bilt", name: "Bilt", domains: ["biltrewards.com"], names: /\bbilt\b/i },
  /*
   * Large US credit unions, reviewed 2026-12-07: each domain is the credit union's own public
   * website and mail domain. Navy Federal, PenFed and BECU are listed above. Only domains we are
   * sure of are here; Alliant's .com address and others we couldn't confirm are left out.
   */
  {
    key: "schoolsfirst",
    name: "SchoolsFirst FCU",
    domains: ["schoolsfirstfcu.org"],
    names: /\bschoolsfirst\b/i,
  },
  {
    key: "ncsecu",
    name: "State Employees’ Credit Union",
    domains: ["ncsecu.org"],
    names: /\bstate employees[’']? credit union\b/i,
  },
  {
    key: "alliant",
    name: "Alliant Credit Union",
    domains: ["alliantcreditunion.org"],
    names: /\balliant credit union\b/i,
  },
  {
    key: "america_first",
    name: "America First Credit Union",
    domains: ["americafirst.com"],
    names: /\bamerica first credit union\b/i,
  },
  { key: "golden1", name: "Golden 1", domains: ["golden1.com"], names: /\bgolden ?1\b/i },
  {
    key: "suncoast",
    name: "Suncoast Credit Union",
    domains: ["suncoast.com"],
    names: /\bsuncoast credit union\b/i,
  },
  {
    key: "mountain_america",
    name: "Mountain America",
    domains: ["macu.com"],
    names: /\bmountain america\b/i,
  },
  {
    key: "rbfcu",
    name: "Randolph-Brooks FCU",
    domains: ["rbfcu.org"],
    names: /\b(randolph[- ]brooks|rbfcu)\b/i,
  },
  {
    key: "security_service",
    name: "Security Service FCU",
    domains: ["ssfcu.org"],
    names: /\bsecurity service\b/i,
  },
  {
    key: "dcu",
    name: "Digital Federal Credit Union",
    domains: ["dcu.org"],
    names: /\b(digital federal credit union|dcu)\b/i,
  },
  {
    key: "lmcu",
    name: "Lake Michigan Credit Union",
    domains: ["lmcu.org"],
    names: /\b(lake michigan credit union|lmcu)\b/i,
  },
];

const statementOrAlert =
  /\b(statement|account alert|transaction alert|payment (is )?due|minimum payment|payment (was )?received|autopay|available balance|direct deposit|low balance|card ending|account ending)\b/i;
const marketing =
  /\b(pre-?approved|pre-?qualified|apply now|special offer|you'?re invited|limited[- ]time|earn \$?\d+ bonus|open an account)\b/i;

/**
 * The sender's own address from a From header. A display name can hold anything, including a
 * bracketed address, so only an unambiguous address counts: the one angle-bracketed address, or a
 * bare address. Anything with more than one candidate address is refused.
 */
export function financeMailSenderAddress(from: string): string | null {
  const bracketed = [...from.matchAll(/<([^<>]*)>/g)].map((match) => match[1]?.trim() ?? "");
  const withAt = bracketed.filter((value) => value.includes("@"));
  if (withAt.length > 1) return null;
  const candidate = withAt[0] ?? (bracketed.length ? null : from.trim());
  if (!candidate || /\s/.test(candidate) || candidate.split("@").length !== 2) return null;
  return candidate.toLowerCase();
}

/** The sender's domain, lowercased, from an unambiguous sender address. */
function senderDomain(from: string): string | null {
  const domain = financeMailSenderAddress(from)?.split("@")[1]?.replace(/\.$/, "");
  return domain || null;
}

const domainMatches = (domain: string, known: string) =>
  domain === known || domain.endsWith(`.${known}`);

/**
 * The institution a sender's address belongs to, by its domain or a parent domain. `own` adds the
 * banks this person has linked, so their mail is read only for them.
 */
export function financeMailSenderInstitution(
  from: string,
  own: readonly FinanceMailInstitution[] = [],
): FinanceMailInstitution | null {
  const domain = senderDomain(from);
  if (!domain) return null;
  return (
    [...financeMailInstitutions, ...own].find((row) =>
      row.domains.some((known) => domainMatches(domain, known)),
    ) ?? null
  );
}

/**
 * True only when the receiving provider says the email passed DMARC for one of the institution's
 * own domains. A From header alone is trivial to forge, so an unauthenticated email, or one whose
 * provider nohmi can't recognise (generic IMAP), never counts as coming from a bank.
 */
export function financeMailSenderAuthenticated(
  authentication: MailMessageAuthentication,
  domains: readonly string[],
): boolean {
  const aligned = authentication.alignedDomain?.toLowerCase().replace(/\.$/, "");
  if (authentication.dmarc !== "pass" || !aligned) return false;
  return domains.some((known) => domainMatches(aligned, known.toLowerCase()));
}

/** The institution an account's own institution name refers to, if nohmi knows it. */
export function financeMailInstitutionFor(name: string): string | null {
  return financeMailInstitutions.find((row) => row.names?.test(name))?.key ?? null;
}

/**
 * The domain a bank's website lives on, from its URL: `https://www.online.navyfederal.org/x` is
 * `navyfederal.org`. Two labels are kept, or three under a two-letter country code with a short
 * second level such as `co.uk`. Returns `null` for anything that isn't an https URL.
 */
export function financeMailDomainFromUrl(url: string): string | null {
  let host: string;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return null;
    host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    return null;
  }
  if (!/^[a-z0-9.-]+$/.test(host) || /^\d+(\.\d+){3}$/.test(host)) return null;
  const labels = host.split(".").filter(Boolean);
  if (labels.length < 2) return null;
  const tld = labels.at(-1) ?? "";
  const second = labels.at(-2) ?? "";
  const keep = tld.length === 2 && second.length <= 3 && labels.length >= 3 ? 3 : 2;
  return labels.slice(-keep).join(".");
}

/**
 * The banks a person has linked through Plaid, as institutions their own mail may be read for.
 * A bank already on the reviewed list keeps that entry; any other becomes `linked:<domain>` and
 * counts only for this person, since it comes from their own linked account.
 */
export function financeMailLinkedInstitutions(
  linked: readonly { institution: string; url: string | null }[],
): FinanceMailInstitution[] {
  const own = new Map<string, FinanceMailInstitution>();
  for (const account of linked) {
    const domain = account.url ? financeMailDomainFromUrl(account.url) : null;
    if (!domain || own.has(domain)) continue;
    if (
      financeMailInstitutions.some((row) =>
        row.domains.some((known) => domainMatches(domain, known)),
      )
    )
      continue;
    const name = account.institution.trim().slice(0, 120);
    if (!name) continue;
    own.set(domain, { key: `linked:${domain}`, name, domains: [domain] });
  }
  return [...own.values()];
}

/** Every domain a search should look for mail from: the reviewed list and the person's own. */
export function financeMailSenderDomains(own: readonly FinanceMailInstitution[] = []): string[] {
  return [...new Set([...financeMailInstitutions, ...own].flatMap((row) => row.domains))];
}

/**
 * Where an email gives an account's last four digits. Each needs "ending in", "card/account
 * ending", "last 4" or a mask before the digits, and digits followed by a dash or slash are a
 * date, so "period ending 2026-12-31" is never read as an account.
 */
const lastFourPatterns = [
  /\bending\s+in\s*(?:[:#-]\s*)?(?:[x*•]+\s*)?(\d{4})(?![\d/-])/i,
  /\b(?:card|account)\s+ending\s*(?:[:#-]\s*)?(?:[x*•]+\s*)?(\d{4})(?![\d/-])/i,
  /\blast (?:4|four)(?: digits)?(?: of)?(?: your)?(?: account| card)?(?: number)?\s*(?:(?:is|:|#|-)\s*)?(?:[x*•]+\s*)?(\d{4})(?![\d/-])/i,
  /[x*•]{2}\s*(?:-\s*)?(\d{4})(?![\d/-])/i,
];

function lastFour(text: string): string | null {
  for (const pattern of lastFourPatterns) {
    const match = pattern.exec(text);
    if (match?.[1]) return match[1];
  }
  return null;
}

function kindOf(text: string): FinanceMailAccountKind {
  if (
    /\b(credit card|card ending|card account|minimum payment|card ?member|statement balance)\b/i.test(
      text,
    )
  )
    return "credit_card";
  if (/\bsavings\b/i.test(text)) return "savings";
  if (/\bchecking\b/i.test(text)) return "checking";
  if (/\b(loan|mortgage)\b/i.test(text)) return "loan";
  if (/\b(brokerage|ira|401\(?k\)?|investment account)\b/i.test(text)) return "investment";
  return "account";
}

/** Text with HTML tags and entities taken out, for mail that only has an HTML body. */
function plain(text: string) {
  // Scan each tag once. An unterminated script or stylesheet cannot supply evidence.
  const visible: string[] = [];
  let hidden: string | undefined;
  let offset = 0;
  for (const tag of text.matchAll(/<[^<>]*>/g)) {
    if (hidden) {
      if (tag[0].toLowerCase() === "</" + hidden + ">") hidden = undefined;
    } else {
      visible.push(text.slice(offset, tag.index));
      hidden = /^<(script|style)\b/i.exec(tag[0])?.[1]?.toLowerCase();
    }
    offset = tag.index + tag[0].length;
  }
  if (!hidden) visible.push(text.slice(offset));
  return visible
    .join(" ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#?\w+;/g, " ")
    .replace(/\s+/g, " ");
}

export type FinanceMailAccountEvidence = {
  institutionKey: string;
  institution: string;
  kind: FinanceMailAccountKind;
  last4: string | null;
};

/**
 * Reads one email for a bank or card account: the institution from the sender's domain, and the
 * kind and last four digits from the statement or alert itself. Returns `null` for anything that
 * isn't clearly a statement or alert from a known institution, and for any email the provider
 * didn't authenticate (DMARC pass) as coming from that institution's domain.
 */
export function findFinanceMailAccount(
  message: {
    authentication: MailMessageAuthentication;
    from: string;
    subject: string;
    text: string;
  },
  own: readonly FinanceMailInstitution[] = [],
): FinanceMailAccountEvidence | null {
  const institution = financeMailSenderInstitution(message.from, own);
  if (!institution) return null;
  if (!financeMailSenderAuthenticated(message.authentication, institution.domains)) return null;
  const subject = message.subject;
  if (marketing.test(subject)) return null;
  const body = plain(message.text).slice(0, 20_000);
  const content = `${subject} ${body}`;
  if (!statementOrAlert.test(content)) return null;
  return {
    institutionKey: institution.key,
    institution: institution.name,
    kind: kindOf(content),
    last4: lastFour(content),
  };
}

/**
 * A missing suffix is not a match, and two products can have the same suffix.
 */
export function financeMailAccountIsLinked(
  evidence: Pick<FinanceMailAccountEvidence, "institutionKey" | "last4"> & {
    kind?: FinanceMailAccountKind;
  },
  linked: readonly {
    institution: string;
    mask: string | null;
    institutionKey?: string | null;
    kind?: string | null;
  }[],
): boolean {
  const same = linked.filter(
    (account) =>
      (account.institutionKey ?? financeMailInstitutionFor(account.institution)) ===
      evidence.institutionKey,
  );
  if (!evidence.last4) return false;
  return same.some(
    (account) =>
      account.mask === evidence.last4 && (!evidence.kind || account.kind === evidence.kind),
  );
}

const statementTerms =
  'statement OR estatement OR "account alert" OR "payment due" OR "ending in" OR "minimum payment" OR "available balance" OR autopay OR "direct deposit" OR "payment received"';

/**
 * The Gmail search for a look through Mail: statements and alerts, or anything from a known
 * bank's domain, over the last year. Only senders and subjects are read for every match; a body
 * is opened only when the sender is a known bank.
 */
export function financeMailGmailQuery(domains: readonly string[]): string {
  const from = domains.filter((domain) => /^[a-z0-9.-]+$/.test(domain));
  const senders = from.length ? ` OR from:(${from.join(" OR ")})` : "";
  return `newer_than:1y (${statementTerms}${senders}) -category:promotions -category:social`;
}

/** The subjects an IMAP mailbox is searched for, alongside the known senders. */
export const financeMailImapSubjects = [
  "statement",
  "alert",
  "payment due",
  "ending in",
  "balance",
  "autopay",
  "payment received",
  "direct deposit",
] as const;

/**
 * How far one look through a mailbox goes: a year back, at most this many senders and subjects
 * read, and at most this many bodies opened, all from known banks.
 */
export const financeMailScanLimits = {
  lookbackDays: 365,
  messagesPerMailbox: 2_000,
  bodiesPerMailbox: 300,
  /** So one busy sender can't use the whole body budget before other banks are reached. */
  bodiesPerInstitution: 20,
} as const;
