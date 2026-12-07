import { describe, expect, it } from "vitest";
import {
  answerFinanceMailAccountInputSchema,
  financeMailAccountIsLinked,
  financeMailInstitutionFor,
  findFinanceMailAccount,
} from "./mail-accounts.js";

describe("reading an email for an account", () => {
  it("reads the bank from the sender and the kind and last four from the content", () => {
    expect(
      findFinanceMailAccount({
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
      findFinanceMailAccount({
        from: "alerts@notify.wellsfargo.com",
        subject: "Account alert",
        text: "<p>Your <b>Everyday Checking</b> XXXXXX9012 available balance is low.</p>",
      }),
    ).toMatchObject({ institution: "Wells Fargo", kind: "checking", last4: "9012" });
    expect(
      findFinanceMailAccount({
        from: "Ally <ally@ally.com>",
        subject: "Your eStatement is ready",
        text: "Your Online Savings statement is ready to view.",
      }),
    ).toMatchObject({ institution: "Ally", kind: "savings", last4: null });
  });

  it("finds a known bank named in the subject of a forwarded statement", () => {
    expect(
      findFinanceMailAccount({
        from: "me@example.com",
        subject: "Fwd: Your Capital One statement",
        text: "Minimum payment due. Card ending 7710.",
      }),
    ).toMatchObject({ institution: "Capital One", kind: "credit_card", last4: "7710" });
  });

  it("never reads marketing, unknown senders or plain mail as an account", () => {
    expect(
      findFinanceMailAccount({
        from: "offers@chase.com",
        subject: "You're pre-approved for a new card",
        text: "Statement credit offer ending 2027.",
      }),
    ).toBeNull();
    expect(
      findFinanceMailAccount({
        from: "billing@utility.example",
        subject: "Your statement",
        text: "Account ending in 1234",
      }),
    ).toBeNull();
    expect(
      findFinanceMailAccount({
        from: "hello@chase.com",
        subject: "Tips for your trip",
        text: "We hope you enjoy 2026.",
      }),
    ).toBeNull();
  });

  it("doesn't take a year or an amount for the last four digits", () => {
    expect(
      findFinanceMailAccount({
        from: "alerts@discover.com",
        subject: "Your 2026 statement",
        text: "Payment due of $1,250.00 by 2026-12-20.",
      }),
    ).toMatchObject({ last4: null, kind: "account" });
    expect(
      findFinanceMailAccount({
        from: "alerts@discover.com",
        subject: "Loan payment due",
        text: "Last 4 digits: 3344",
      }),
    ).toMatchObject({ last4: "3344", kind: "loan" });
    expect(
      findFinanceMailAccount({
        from: "x@fidelity.com",
        subject: "Your statement",
        text: "Brokerage account ****5566",
      }),
    ).toMatchObject({ last4: "5566", kind: "investment" });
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
