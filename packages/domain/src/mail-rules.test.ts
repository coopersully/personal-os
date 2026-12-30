import { describe, expect, it } from "vitest";
import {
  isAutomatedSender,
  keepMailInInboxSchema,
  mailFilingByRule,
  mailRuleSummaryLine,
  wouldFlagByRule,
} from "./mail-rules.js";

describe("plain Mail rules", () => {
  const at = new Date("2026-12-23T12:00:00Z");

  it("recognizes machine senders by their address", () => {
    for (const address of [
      "noreply@shop.example",
      "no-reply@shop.example",
      "Do-Not-Reply@bank.example",
      "notifications@app.example",
      "newsletter@paper.example",
      "receipts@store.example",
      "friends-noreply@social.example",
      "no_reply@bank.example",
      "noreply2@app.example",
      "jobs.no-reply+abc@work.example",
      "calendar-notification@app.example",
      "account-alerts@bank.example",
      "testflight@builds.example",
    ])
      expect(isAutomatedSender(address)).toBe(true);
    for (const address of [
      "sam@example.test",
      "replying@example.test",
      "info.sam@example.test",
      "noreplyson@example.test",
    ])
      expect(isAutomatedSender(address)).toBe(false);
  });

  it("flags open conversations a person started, never the owner's own or a machine's", () => {
    const base = {
      from: "sam@example.test",
      ownAddresses: ["me@example.test"],
      unread: false,
      starred: false,
      messageCount: 1,
      receivedAt: new Date("2026-12-20T12:00:00Z"),
    };
    const flag = (input: Parameters<typeof wouldFlagByRule>[0]) => wouldFlagByRule(input, at);
    expect(flag(base)).toBe(false);
    expect(flag({ ...base, unread: true })).toBe(true);
    expect(flag({ ...base, starred: true })).toBe(true);
    expect(flag({ ...base, messageCount: 3 })).toBe(true);
    expect(flag({ ...base, unread: true, from: "ME@example.test" })).toBe(false);
    expect(flag({ ...base, unread: true, from: "noreply@example.test" })).toBe(false);
    expect(flag({ ...base, unread: true, from: "" })).toBe(false);
    // One mass email is not a person waiting; a conversation that quotes one still is.
    for (const personal of [
      "Can you help me unsubscribe from this service?",
      "I want to opt out of the dental plan. How?",
      "How do I get Mom to unsubscribe?",
    ])
      expect(wouldFlagByRule({ ...base, starred: true, bodyText: personal }, at), personal).toBe(
        true,
      );
    for (const footer of [
      "Sale! Click here to unsubscribe.",
      "News. Privacy Policy Unsubscribe 12 Oak St",
      "To unsubscribe, reply STOP",
      "Unsubscribe: https://example.com/u",
      "Hi\nUnsubscribe from this list",
    ])
      expect(wouldFlagByRule({ ...base, starred: true, bodyText: footer }, at), footer).toBe(false);
    const bulk = { ...base, starred: true, bodyText: "See you there.\n\nUnsubscribe" };
    expect(flag({ ...bulk, messageCount: 1 })).toBe(false);
    expect(flag({ ...bulk, messageCount: 2 })).toBe(true);
    expect(flag({ ...bulk, bodyText: "See you there." })).toBe(true);
    const march = new Date("2026-03-04T12:00:00Z");
    expect(flag({ ...base, unread: true, receivedAt: march })).toBe(false);
    expect(flag({ ...base, starred: true, receivedAt: march })).toBe(true);
  });

  it("files machine mail as a receipt or newsletter and leaves people's mail alone", () => {
    const file = (input: { from: string; subject: string; mailboxIds: string[] }, minutes = 0) =>
      mailFilingByRule({ ...input, receivedAt: new Date(at.getTime() - minutes * 60_000) }, at);
    expect(file({ from: "orders@shop.test", subject: "Your order #123", mailboxIds: [] })).toBe(
      "receipt",
    );
    for (const subject of [
      "Pocket Notes 3 is ready to test",
      "Pocket Notes 1.2 (14) for iOS is now available to test",
      "Your build has completed processing",
      "Run failed: CI",
    ])
      expect(file({ from: "no-reply@builds.test", subject, mailboxIds: [] })).toBe("build");
    for (const subject of ["Building a calmer home", "How to run a workshop"])
      expect(file({ from: "news@paper.test", subject, mailboxIds: [] })).toBe("newsletter");
    expect(file({ from: "news@paper.test", subject: "This week", mailboxIds: ["INBOX"] })).toBe(
      "newsletter",
    );
    expect(
      file({
        from: "sam@brand.test",
        subject: "Payment received",
        mailboxIds: ["INBOX", "CATEGORY_UPDATES"],
      }),
    ).toBe("receipt");
    expect(
      file({ from: "support@vendor.test", subject: "Re: your ticket", mailboxIds: [] }),
    ).toBeNull();
    expect(
      file({
        from: "alex@friend.test",
        subject: "Receipt from dinner",
        mailboxIds: [],
      }),
    ).toBeNull();
    const bank = { from: "no-reply@bank.test", mailboxIds: [] };
    for (const subject of [
      "Security alert: new sign-in from Mac",
      "Your password was changed",
      "Suspicious activity on your account",
      "Action needed: your card on file",
      "Your Acme Account Is Locked",
      "New Device Logged In From Springfield",
      "New Acme Sign In",
      "Reset your Acme password",
      "You shared some Acme Account data with Example",
      "Your order from Example has been canceled",
      "Auto-renewal notice",
      "Your Acme Plus subscription will renew soon",
      "Notice of service closure",
      "Completed: Lease agreement",
      "Please review and sign: Lease agreement",
      "Please review an important message from Example Bank",
      "The uploaded build has one or more issues",
    ])
      expect(file({ ...bank, subject })).toBeNull();
    expect(file({ ...bank, subject: "Your verification code is 000000" }, 59)).toBeNull();
    expect(file({ ...bank, subject: "Your verification code is 000000" }, 60)).toBe("code");
    for (const subject of [
      "How we write secure code",
      "New blog in our series",
      "New devices, new deals",
      "Plan your weekend",
      "Our design system is complete",
    ])
      expect(file({ ...bank, subject })).toBe("newsletter");
  });

  it("writes the status line without zero parts and with a calm empty state", () => {
    expect(mailRuleSummaryLine({ needReply: 3, waiting: 2, handledToday: 41 }, "9:40 AM")).toBe(
      "3 need a reply, 2 waiting, 41 handled today · Checked 9:40 AM",
    );
    expect(mailRuleSummaryLine({ needReply: 1, waiting: 0, handledToday: 0 })).toBe(
      "1 needs a reply",
    );
    expect(mailRuleSummaryLine({ needReply: 0, waiting: 0, handledToday: 0 })).toBe(
      "Nothing needs you right now",
    );
  });

  it("accepts only the kept flag when keeping a conversation in the inbox", () => {
    expect(keepMailInInboxSchema.parse({ kept: true })).toEqual({ kept: true });
    expect(() => keepMailInInboxSchema.parse({ kept: true, extra: 1 })).toThrow();
  });
});
