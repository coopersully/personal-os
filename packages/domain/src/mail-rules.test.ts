import { describe, expect, it } from "vitest";
import { isAutomatedSender, wouldFlagByRule } from "./mail-rules.js";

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
});
