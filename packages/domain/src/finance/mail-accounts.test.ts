import { describe, expect, it } from "vitest";
import { type MailMessageAuthentication, mailProviderAuthentication } from "../mail-ingest.js";
import {
  answerFinanceMailAccountInputSchema,
  financeMailAccountIsLinked,
  financeMailAccountsSchema,
  financeMailDomainFromUrl,
  financeMailGmailQuery,
  financeMailInstitutionFor,
  financeMailInstitutions,
  financeMailLinkedInstitutions,
  financeMailSenderAddress,
  financeMailSenderAuthenticated,
  financeMailSenderDomains,
  financeMailSenderInstitution,
  findFinanceMailAccount,
} from "./mail-accounts.js";

/** What an honest provider reports for mail that really came from the From domain. */
function passed(from: string): MailMessageAuthentication {
  const domain = financeMailSenderAddress(from)?.split("@")[1];
  return { dkim: "pass", dmarc: "pass", spf: "pass", ...(domain ? { alignedDomain: domain } : {}) };
}
const read = (
  message: { from: string; subject: string; text: string },
  own?: Parameters<typeof findFinanceMailAccount>[1],
) => findFinanceMailAccount({ authentication: passed(message.from), ...message }, own);

describe("reading an email for an account", () => {
  it("uses visible account digits and ignores incomplete or repeated markup", () => {
    const lookup = (text: string) =>
      read({ from: "alerts@chase.com", subject: "Your statement is ready", text })?.last4;
    expect(lookup("<SCRIPT>ending in 1111</script><style>ending in 2222</style>xxxx - 4567")).toBe(
      "4567",
    );
    expect(lookup("<script>".repeat(10000) + "ending in 3333")).toBeNull();
    expect(lookup("<".repeat(10000) + " last four digits is **** 6789")).toBe("6789");
    expect(lookup("x".repeat(20000))).toBeNull();
  });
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

describe("knowing a bank by its sender", () => {
  it("knows reviewed large credit unions by their own domains", () => {
    for (const [from, name] of [
      ["alerts@navyfederal.org", "Navy Federal"],
      ["estatements@schoolsfirstfcu.org", "SchoolsFirst FCU"],
      ["notices@ncsecu.org", "State Employees’ Credit Union"],
      ["alerts@alliantcreditunion.org", "Alliant Credit Union"],
      ["statements@americafirst.com", "America First Credit Union"],
      ["alerts@golden1.com", "Golden 1"],
      ["no-reply@suncoast.com", "Suncoast Credit Union"],
      ["alerts@macu.com", "Mountain America"],
      ["alerts@mail.rbfcu.org", "Randolph-Brooks FCU"],
      ["alerts@ssfcu.org", "Security Service FCU"],
      ["alerts@dcu.org", "Digital Federal Credit Union"],
      ["alerts@lmcu.org", "Lake Michigan Credit Union"],
    ] as const)
      expect(financeMailSenderInstitution(from)?.name).toBe(name);
    expect(
      read({
        from: "Golden 1 <alerts@golden1.com>",
        subject: "Your statement is ready",
        text: "Your Visa card ending in 2020 statement is ready.",
      }),
    ).toEqual({
      institutionKey: "golden1",
      institution: "Golden 1",
      kind: "credit_card",
      last4: "2020",
    });
    expect(financeMailInstitutionFor("Randolph-Brooks Federal Credit Union")).toBe("rbfcu");
    // Every reviewed domain is unique, so a sender belongs to one bank.
    const domains = financeMailInstitutions.flatMap((row) => row.domains);
    expect(new Set(domains).size).toBe(domains.length);
  });

  it("reads a bank's domain from its website and treats a linked bank as the owner's own", () => {
    expect(financeMailDomainFromUrl("https://www.online.hometowncu.org/login")).toBe(
      "hometowncu.org",
    );
    expect(financeMailDomainFromUrl("https://bank.example.co.uk/")).toBe("example.co.uk");
    expect(financeMailDomainFromUrl("http://hometowncu.org")).toBeNull();
    expect(financeMailDomainFromUrl("https://10.0.0.1/")).toBeNull();
    expect(financeMailDomainFromUrl("https://localhost/")).toBeNull();
    expect(financeMailDomainFromUrl("not a url")).toBeNull();
    const own = financeMailLinkedInstitutions([
      { institution: "Hometown Credit Union", url: "https://www.hometowncu.org" },
      { institution: "Hometown again", url: "https://hometowncu.org/" },
      // Already on the reviewed list: nothing extra.
      { institution: "Chase", url: "https://www.chase.com" },
      { institution: " ", url: "https://blank.org" },
      { institution: "No site", url: null },
    ]);
    expect(own).toEqual([
      { key: "linked:hometowncu.org", name: "Hometown Credit Union", domains: ["hometowncu.org"] },
    ]);
    expect(financeMailSenderInstitution("Hometown <notices@hometowncu.org>")).toBeNull();
    expect(financeMailSenderInstitution("notices@e.hometowncu.org", own)?.key).toBe(
      "linked:hometowncu.org",
    );
    expect(
      read(
        { from: "notices@hometowncu.org", subject: "Statement", text: "Card ending in 7788" },
        own,
      ),
    ).toMatchObject({ institutionKey: "linked:hometowncu.org", last4: "7788" });
    expect(
      read({
        from: "notices@hometowncu.org",
        subject: "Statement",
        text: "Card ending in 7788",
      }),
    ).toBeNull();
    expect(financeMailSenderInstitution("no address")).toBeNull();
    expect(financeMailSenderDomains(own)).toContain("hometowncu.org");
    expect(financeMailSenderDomains()).not.toContain("hometowncu.org");
  });

  it("searches Gmail for statements or mail from known domains over the last year", () => {
    const query = financeMailGmailQuery(["chase.com", "bad domain", "golden1.com"]);
    expect(query).toMatch(/^newer_than:1y \(statement OR /);
    expect(query).toContain("OR from:(chase.com OR golden1.com))");
    expect(query).toMatch(/-category:promotions -category:social$/);
    expect(financeMailGmailQuery([])).not.toContain("from:");
  });

  it("describes a look through Mail with its progress", () => {
    const scan = {
      id: "00000000-0000-4000-8000-000000000001",
      state: "running",
      startedAt: "2026-12-07T12:00:00.000Z",
      finishedAt: null,
      found: 1,
      mailboxes: [
        {
          mailAccountId: "00000000-0000-4000-8000-000000000002",
          provider: "google",
          address: "me@gmail.com",
          state: "running",
          examined: 340,
          total: 1_200,
          capped: false,
          failure: null,
        },
      ],
    };
    expect(financeMailAccountsSchema.parse({ mailConnected: true, finds: [], scan }).scan).toEqual(
      scan,
    );
    expect(
      financeMailAccountsSchema.safeParse({
        mailConnected: true,
        finds: [],
        scan: { ...scan, mailboxes: [{ ...scan.mailboxes[0], cursor: "token" }] },
      }).success,
    ).toBe(false);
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
    expect(financeMailAccountIsLinked({ institutionKey: "chase", last4: null }, linked)).toBe(
      false,
    );
    expect(financeMailAccountIsLinked({ institutionKey: "citi", last4: null }, linked)).toBe(false);
    expect(
      financeMailAccountIsLinked({ institutionKey: "chase", last4: "0001" }, [
        { institution: "Chase", mask: null },
      ]),
    ).toBe(false);
    expect(
      financeMailAccountIsLinked({ institutionKey: "chase", last4: "4821", kind: "savings" }, [
        { ...linked[0], institution: "Chase", mask: "4821", kind: "credit_card" },
      ]),
    ).toBe(false);
    // A bank known only by its website is matched by the key its domain gave it.
    const own = [
      {
        institution: "Hometown Credit Union",
        mask: "1100",
        institutionKey: "linked:hometowncu.org",
      },
    ];
    expect(
      financeMailAccountIsLinked({ institutionKey: "linked:hometowncu.org", last4: "1100" }, own),
    ).toBe(true);
    expect(
      financeMailAccountIsLinked({ institutionKey: "linked:hometowncu.org", last4: "7788" }, own),
    ).toBe(false);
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
    const google = (header: string) =>
      mailProviderAuthentication("google", { source: "provider", authenticationResults: [header] });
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
      mailProviderAuthentication("google"),
      // DMARC failed: a forged From.
      google("mx.google.com; spf=fail; dmarc=fail header.from=chase.com"),
      // Passed, but for the sender's own domain, not the bank's.
      google("mx.google.com; dmarc=pass header.from=evil.example"),
      // A header the sender wrote, under a server name the provider never uses.
      google("mx.evil.example; dmarc=pass header.from=chase.com"),
      // Generic IMAP: nohmi can't tell the server's stamp from a forged one.
      mailProviderAuthentication("imap", {
        source: "provider",
        authenticationResults: ["mail.example.net; dmarc=pass header.from=chase.com"],
      }),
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
