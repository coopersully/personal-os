import { describe, expect, it } from "vitest";
import {
  isAutomatedSender,
  keepMailInInboxSchema,
  mailFilingByRule,
  mailRuleSummaryLine,
  wouldFlagByRule,
} from "./mail-rules.js";

describe("plain Mail rules", () => {
  it("recognizes machine senders by their address", () => {
    for (const address of [
      "noreply@shop.example",
      "no-reply@shop.example",
      "Do-Not-Reply@bank.example",
      "notifications@app.example",
      "newsletter@paper.example",
      "receipts@store.example",
    ])
      expect(isAutomatedSender(address)).toBe(true);
    for (const address of ["sam@example.test", "replying@example.test", "info.sam@example.test"])
      expect(isAutomatedSender(address)).toBe(false);
  });

  it("flags open conversations a person started, never the owner's own or a machine's", () => {
    const base = {
      from: "sam@example.test",
      ownAddresses: ["me@example.test"],
      unread: false,
      starred: false,
      messageCount: 1,
    };
    expect(wouldFlagByRule(base)).toBe(false);
    expect(wouldFlagByRule({ ...base, unread: true })).toBe(true);
    expect(wouldFlagByRule({ ...base, starred: true })).toBe(true);
    expect(wouldFlagByRule({ ...base, messageCount: 3 })).toBe(true);
    expect(wouldFlagByRule({ ...base, unread: true, from: "ME@example.test" })).toBe(false);
    expect(wouldFlagByRule({ ...base, unread: true, from: "noreply@example.test" })).toBe(false);
    expect(wouldFlagByRule({ ...base, unread: true, from: "" })).toBe(false);
  });

  it("files machine mail as a receipt or newsletter and leaves people's mail alone", () => {
    expect(
      mailFilingByRule({ from: "orders@shop.test", subject: "Your order #123", mailboxIds: [] }),
    ).toBe("receipt");
    expect(
      mailFilingByRule({ from: "news@paper.test", subject: "This week", mailboxIds: ["INBOX"] }),
    ).toBe("newsletter");
    expect(
      mailFilingByRule({
        from: "sam@brand.test",
        subject: "Payment received",
        mailboxIds: ["INBOX", "CATEGORY_UPDATES"],
      }),
    ).toBe("receipt");
    expect(
      mailFilingByRule({ from: "support@vendor.test", subject: "Re: your ticket", mailboxIds: [] }),
    ).toBeNull();
    expect(
      mailFilingByRule({
        from: "alex@friend.test",
        subject: "Receipt from dinner",
        mailboxIds: [],
      }),
    ).toBeNull();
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
