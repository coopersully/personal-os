import { describe, expect, it } from "vitest";
import { MAIL_OPENING_MAX, mailBriefEventInputSchema, mailOpening } from "./mail-brief.js";

describe("mailOpening", () => {
  it("keeps a short email whole, without its links", () => {
    expect(mailOpening("Hi!\n\nTickets: https://example.com/a?b=c  here\n> older")).toBe(
      "Hi!\nTickets: here",
    );
  });
  it("cuts a long one at a word, or in the middle when it has none", () => {
    const opening = mailOpening("word ".repeat(100));
    expect(opening.length).toBeLessThanOrEqual(MAIL_OPENING_MAX);
    expect(opening.endsWith("word…")).toBe(true);
    expect(mailOpening("x".repeat(400))).toHaveLength(MAIL_OPENING_MAX);
  });
});

it("refuses an event that ends before it starts", () => {
  const event = { title: "Game", startsAt: "2026-12-27T01:00:00.000Z", timezone: "UTC" };
  expect(mailBriefEventInputSchema.safeParse({ ...event, endsAt: null }).success).toBe(true);
  expect(
    mailBriefEventInputSchema.safeParse({ ...event, endsAt: "2026-12-27T00:00:00.000Z" }).success,
  ).toBe(false);
});
