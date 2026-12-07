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

export const financeMailAccountsSchema = z
  .object({
    /** False when no mailbox is connected; setup then skips the page. */
    mailConnected: z.boolean(),
    /** Finds still waiting for an answer, newest first. */
    finds: z.array(financeMailAccountFindSchema),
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

type Institution = { key: string; name: string; domains: readonly string[]; names: RegExp };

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

/** The institution a sender's address belongs to, by its domain or a parent domain. */
function bySender(from: string): Institution | null {
  const address = financeMailSenderAddress(from);
  const domain = address?.split("@")[1];
  if (!domain) return null;
  return (
    financeMailInstitutions.find((row) =>
      row.domains.some((known) => domain === known || domain.endsWith(`.${known}`)),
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
  const aligned = authentication.alignedDomain?.toLowerCase();
  if (authentication.dmarc !== "pass" || !aligned) return false;
  return domains.some((known) => aligned === known || aligned.endsWith(`.${known}`));
}

/** The institution an account's own institution name refers to, if nohmi knows it. */
export function financeMailInstitutionFor(name: string): string | null {
  return financeMailInstitutions.find((row) => row.names.test(name))?.key ?? null;
}

/**
 * Where an email gives an account's last four digits. Each needs "ending in", "card/account
 * ending", "last 4" or a mask before the digits, and digits followed by a dash or slash are a
 * date, so "period ending 2026-12-31" is never read as an account.
 */
const lastFourPatterns = [
  /\bending\s+in\s*(?:[:#-]\s*)?(?:[x*•]+\s*)?(\d{4})(?![\d/-])/i,
  /\b(?:card|account)\s+ending\s*(?:[:#-]\s*)?(?:[x*•]+\s*)?(\d{4})(?![\d/-])/i,
  /\blast (?:4|four)(?: digits)?(?: of)?(?: your)?(?: account| card)?(?: number)?\s*(?:is|:|#|-)?\s*(?:[x*•]+\s*)?(\d{4})(?![\d/-])/i,
  /[x*•]{2,}\s*-?\s*(\d{4})(?![\d/-])/i,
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
  return text
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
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
export function findFinanceMailAccount(message: {
  authentication: MailMessageAuthentication;
  from: string;
  subject: string;
  text: string;
}): FinanceMailAccountEvidence | null {
  const subject = message.subject;
  if (marketing.test(subject)) return null;
  const body = plain(message.text).slice(0, 20_000);
  const content = `${subject} ${body}`;
  if (!statementOrAlert.test(content)) return null;
  const institution = bySender(message.from);
  if (!institution) return null;
  if (!financeMailSenderAuthenticated(message.authentication, institution.domains)) return null;
  return {
    institutionKey: institution.key,
    institution: institution.name,
    kind: kindOf(content),
    last4: lastFour(content),
  };
}

/**
 * True when a linked account already covers what the email shows: the same institution and, when
 * both are known, the same last four digits.
 */
export function financeMailAccountIsLinked(
  evidence: Pick<FinanceMailAccountEvidence, "institutionKey" | "last4">,
  linked: readonly { institution: string; mask: string | null }[],
): boolean {
  const same = linked.filter(
    (account) => financeMailInstitutionFor(account.institution) === evidence.institutionKey,
  );
  if (!same.length) return false;
  // Without digits to compare, a linked account at the same bank is taken to be this one.
  if (!evidence.last4 || same.every((account) => account.mask === null)) return true;
  return same.some((account) => account.mask === evidence.last4);
}

/** The provider search nohmi runs: statements and alerts over the last year. */
export const financeMailSearchQuery =
  'newer_than:1y (statement OR estatement OR "account alert" OR "payment due" OR "ending in" OR "minimum payment" OR "available balance" OR autopay OR "direct deposit" OR "payment received") -category:promotions -category:social';
