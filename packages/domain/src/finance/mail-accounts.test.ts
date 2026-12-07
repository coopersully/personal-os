import { describe, expect, it } from "vitest";
import { type MailMessageAuthentication, mailProviderAuthentication } from "../mail-ingest.js";
import {
  answerFinanceMailAccountInputSchema,
  financeMailAccountIsLinked,
  financeMailInstitutionFor,
  financeMailSenderAddress,
  financeMailSenderAuthenticated,
  findFinanceMailAccount,
} from "./mail-accounts.js";

/** What an honest provider reports for mail that really came from the From domain. */
function passed(from: string): MailMessageAuthentication {
  const domain = financeMailSenderAddress(from)?.split("@")[1];
  return { dkim: "pass", dmarc: "pass", spf: "pass", ...(domain ? { alignedDomain: domain } : {}) };
}
const read = (message: { from: string; subject: string; text: string }) =>
  findFinanceMailAccount({ authentication: passed(message.from), ...message });

describe("reading an email for an account", () => {
  it("reads the bank from the sender and the kind and last four from the content", () => {
    expect(
      read({
        from: "Chase <no.reply.alerts@chase.com>",
        subject: "Your credit card statement is ready",
        text: "Your statement for the account ending in 4821 is available.",
      }),
    ).toEqual({
      institutionKey: "chase",
      institution: "Chase",
      kind: "credit_card",
      last4: "4821",
    });
    expect(
      read({
        from: "alerts@notify.wellsfargo.com",
        subject: "Account alert",
        text: "<p>Your <b>Everyday Checking</b> XXXXXX9012 available balance is low.</p>",
      }),
    ).toMatchObject({ institution: "Wells Fargo", kind: "checking", last4: "9012" });
    expect(
      read({
        from: "Ally <ally@ally.com>",
        subject: "Your eStatement is ready",
        text: "Your Online Savings statement is ready to view.",
      }),
    ).toMatchObject({ institution: "Ally", kind: "savings", last4: null });
  });

  it("reads regional banks, brokerages and student loan servicers by their own domains", () => {
    expect(
      read({
        from: "Huntington <alerts@email.huntington.com>",
        subject: "Your statement is ready",
        text: "Checking account ending in 3310",
      }),
    ).toMatchObject({ institution: "Huntington", kind: "checking", last4: "3310" });
    expect(
      read({
        from: "no-reply@mohela.com",
        subject: "Payment due",
        text: "Your student loan payment is due. Account ending in 9021",
      }),
    ).toMatchObject({ institution: "MOHELA", kind: "loan", last4: "9021" });
  });

  it("never takes a bank named in the subject of mail it didn't send", () => {
    for (const from of [
      "me@example.com",
      "Chase <alerts@chase.com.example.net>",
      "evil@notchase.com",
      '"<alerts@chase.com>" <x@evil.com>',
      "<alerts@chase.com> <x@evil.com>",
      "Chase alerts@chase.com <x@evil.com>",
      "alerts@chase.com x@evil.com",
    ])
      expect(
        read({
          from,
          subject: "Fwd: Your Chase statement",
          text: "Minimum payment due. Card ending 7710.",
        }),
      ).toBeNull();
  });

  it("reads the sender's one real address, never one in the display name", () => {
    expect(financeMailSenderAddress("Chase <Alerts@Chase.com>")).toBe("alerts@chase.com");
    expect(financeMailSenderAddress("alerts@chase.com")).toBe("alerts@chase.com");
    expect(financeMailSenderAddress('"<alerts@chase.com>" <x@evil.com>')).toBeNull();
    expect(financeMailSenderAddress("Chase alerts@chase.com")).toBeNull();
    expect(financeMailSenderAddress("Chase <>")).toBeNull();
  });

  it("never reads marketing, unknown senders or plain mail as an account", () => {
    expect(
      read({
        from: "offers@chase.com",
        subject: "You're pre-approved for a new card",
        text: "Statement credit offer ending 2027.",
      }),
    ).toBeNull();
    expect(
      read({
        from: "billing@utility.example",
        subject: "Your statement",
        text: "Account ending in 1234",
      }),
    ).toBeNull();
    expect(
      read({
        from: "hello@chase.com",
        subject: "Tips for your trip",
        text: "We hope you enjoy 2026.",
      }),
    ).toBeNull();
  });

  it("doesn't take a year or an amount for the last four digits", () => {
    expect(
      read({
        from: "alerts@discover.com",
        subject: "Your 2026 statement",
        text: "Payment due of $1,250.00 by 2026-12-20.",
      }),
    ).toMatchObject({ last4: null, kind: "account" });
    expect(
      read({
        from: "alerts@discover.com",
        subject: "Loan payment due",
        text: "Last 4 digits: 3344",
      }),
    ).toMatchObject({ last4: "3344", kind: "loan" });
    expect(
      read({
        from: "x@fidelity.com",
        subject: "Your statement",
        text: "Brokerage account ****5566",
      }),
    ).toMatchObject({ last4: "5566", kind: "investment" });
    for (const text of [
      "Statement period ending 2026-12-31.",
      "Statement period ending 12/31/2026.",
      "Your balance ending in 2026-11 was paid.",
      "Posted Dec 31 ... 2025 activity",
    ])
      expect(read({ from: "alerts@discover.com", subject: "Statement", text })).toMatchObject({
        last4: null,
      });
    expect(
      read({
        from: "alerts@discover.com",
        subject: "Statement",
        text: "Card ending: 7710",
      }),
    ).toMatchObject({ last4: "7710" });
  });
});

describe("matching a find against linked accounts", () => {
  it("knows linked banks by name and compares last four when both are known", () => {
    expect(financeMailInstitutionFor("JPMorgan Chase")).toBe("chase");
    expect(financeMailInstitutionFor("Local Credit Union")).toBeNull();
    const linked = [{ institution: "Chase", mask: "4821" }];
    expect(financeMailAccountIsLinked({ institutionKey: "chase", last4: "4821" }, linked)).toBe(
      true,
    );
    expect(financeMailAccountIsLinked({ institutionKey: "chase", last4: "0001" }, linked)).toBe(
      false,
    );
    expect(financeMailAccountIsLinked({ institutionKey: "chase", last4: null }, linked)).toBe(true);
    expect(financeMailAccountIsLinked({ institutionKey: "citi", last4: null }, linked)).toBe(false);
    expect(
      financeMailAccountIsLinked({ institutionKey: "chase", last4: "0001" }, [
        { institution: "Chase", mask: null },
      ]),
    ).toBe(true);
  });

  it("takes an answer or takes it back", () => {
    expect(
      answerFinanceMailAccountInputSchema.safeParse({ revision: 1, answer: "closed" }).success,
    ).toBe(true);
    expect(
      answerFinanceMailAccountInputSchema.safeParse({ revision: 1, answer: null }).success,
    ).toBe(true);
    expect(
      answerFinanceMailAccountInputSchema.safeParse({ revision: 1, answer: "maybe" }).success,
    ).toBe(false);
  });
});

describe("trusting the sender of a bank email", () => {
  const statement = {
    from: "Chase <alerts@chase.com>",
    subject: "Your statement is ready",
    text: "Credit card ending in 9911",
  };

  it("needs the provider's own DMARC pass for the bank's domain", () => {
    const google = (header: string) => mailProviderAuthentication("google", [header]);
    expect(
      findFinanceMailAccount({
        ...statement,
        authentication: google(
          "mx.google.com; dkim=pass; spf=pass; dmarc=pass header.from=chase.com",
        ),
      }),
    ).toMatchObject({ institutionKey: "chase", last4: "9911" });
    expect(
      findFinanceMailAccount({
        ...statement,
        from: "Chase <alerts@email.chase.com>",
        authentication: google("mx.google.com; dmarc=pass header.from=email.chase.com"),
      }),
    ).toMatchObject({ institutionKey: "chase" });
    for (const authentication of [
      // No Authentication-Results at all.
      mailProviderAuthentication("google", []),
      // DMARC failed: a forged From.
      google("mx.google.com; spf=fail; dmarc=fail header.from=chase.com"),
      // Passed, but for the sender's own domain, not the bank's.
      google("mx.google.com; dmarc=pass header.from=evil.example"),
      // A header the sender wrote, under a server name the provider never uses.
      google("mx.evil.example; dmarc=pass header.from=chase.com"),
      // Generic IMAP: nohmi can't tell the server's stamp from a forged one.
      mailProviderAuthentication("imap", ["mail.example.net; dmarc=pass header.from=chase.com"]),
    ])
      expect(findFinanceMailAccount({ ...statement, authentication })).toBeNull();
  });

  it("matches the aligned domain to the bank's domain or a subdomain of it", () => {
    const pass = (alignedDomain: string): MailMessageAuthentication => ({
      dkim: "pass",
      dmarc: "pass",
      spf: "pass",
      alignedDomain,
    });
    expect(financeMailSenderAuthenticated(pass("chase.com"), ["chase.com"])).toBe(true);
    expect(financeMailSenderAuthenticated(pass("Alerts.Chase.com"), ["chase.com"])).toBe(true);
    expect(financeMailSenderAuthenticated(pass("notchase.com"), ["chase.com"])).toBe(false);
    expect(financeMailSenderAuthenticated(pass("chase.com.evil.example"), ["chase.com"])).toBe(
      false,
    );
    expect(
      financeMailSenderAuthenticated(
        { dkim: "pass", dmarc: "unknown", spf: "pass", alignedDomain: "chase.com" },
        ["chase.com"],
      ),
    ).toBe(false);
  });
});
