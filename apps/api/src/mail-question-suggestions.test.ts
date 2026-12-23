import { suggestMailDisposition } from "./mail-question-suggestions.js";

const now = new Date("2026-12-23T12:00:00Z");
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);

describe("suggested place for a conversation", () => {
  it.each([
    ["the owner wrote last, recently", "friend@example.com", true, 3, "waiting"],
    ["the owner wrote last, long ago", "friend@example.com", true, 31, "reference"],
    ["a machine wrote last", "no-reply@example.com", false, 1, "reference"],
    ["a person wrote last, recently", "friend@example.com", false, 30, "active"],
    ["a person wrote last, long ago", "friend@example.com", false, 400, "reference"],
  ])("when %s", (_, from, lastMessageFromOwner, days, answer) => {
    const suggestion = suggestMailDisposition({
      from,
      lastMessageFromOwner,
      now,
      receivedAt: daysAgo(days),
    });
    expect(suggestion.answer).toBe(answer);
    expect(suggestion.reason).not.toBe("");
  });
});
