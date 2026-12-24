import type { MailGlance, MailThreadSummary } from "@personal-os/domain";
import { expect, it } from "vitest";
import {
  accountNotices,
  fitText,
  inboxLetter,
  inboxSentence,
  letterLines,
  waitedFor,
} from "./inbox-glance";

const need = (address: string, patch = {}): MailGlance["needsReply"][number] => ({
  threadId: address,
  accountId: "personal",
  from: { name: "Maya Chen", address },
  subject: "Board &amp; packet",
  waitingSince: "2025-12-03T12:00:00.000Z",
  reason: null,
  draftReady: false,
  ...patch,
});
const glance = (needsReply: MailGlance["needsReply"], needReply = needsReply.length) => ({
  needsReply,
  checkedAt: "2026-12-24T12:00:00.000Z" as string | null,
  counts: { needReply, waiting: 0, newSenders: 0, handledToday: 0 },
});

it("counts people only when every waiting conversation is named", () => {
  expect(inboxSentence(glance([]))).toBe("Nobody is waiting on you");
  expect(inboxSentence({ ...glance([]), checkedAt: null })).toBe("Your mail is on its way");
  expect(inboxSentence(glance([need("a@example.test")]))).toBe("One person needs you");
  // Two conversations from one person are still one person.
  expect(inboxSentence(glance([need("a@example.test"), need("A@example.test")]))).toBe(
    "One person needs you",
  );
  expect(inboxSentence(glance([need("a@example.test"), need("b@example.test")]))).toBe(
    "Two people need you",
  );
  expect(inboxSentence(glance([need("a@example.test")], 9))).toBe("9 emails need a reply");
  expect(inboxSentence(glance([], 1))).toBe("1 email needs a reply");
});

it("cuts text to the paper, wide letters and unspaced scripts included", () => {
  expect(fitText("  Maya \n Chen ", 104, 14)).toBe("Maya Chen");
  expect(fitText("Wilhelmina Worthington", 104, 14)).toMatch(/^Wilhelm.*…$/);
  expect(fitText("W".repeat(40), 104, 14).length).toBeLessThan(9);
  expect(letterLines("", 138, 14)).toEqual([]);
  expect(letterLines("Short", 138, 14)).toEqual(["Short"]);
  expect(letterLines("Could you confirm by Monday?", 138, 14)).toEqual([
    "Could you confirm",
    "by Monday?",
  ]);
  const [first, second] = letterLines("会".repeat(40), 138, 14);
  expect(first).toBe("会".repeat(8));
  expect(second).toMatch(/^会+…$/);
});

it("writes only what the conversation's own row shows", () => {
  expect(inboxLetter(need("a@example.test"), { snippet: "See you there?" })).toEqual({
    initial: "M",
    name: "Maya Chen",
    about: "Board & packet",
    lines: ["See you there?"],
  });
  expect(
    inboxLetter(need("a@example.test", { from: { name: "🎉", address: "x" }, subject: "" })),
  ).toEqual({ initial: "", name: "🎉", about: "Since Dec 3", lines: ["No subject"] });
});

it("counts a wait in calendar days of the planning time zone", () => {
  const morning = "2026-12-24T13:00:00.000Z"; // 8 AM in New York
  const zone = "America/New_York";
  expect(waitedFor("2026-12-24T05:30:00.000Z", morning, zone)).toBe("today");
  // 9 PM yesterday in New York is already today in UTC.
  expect(waitedFor("2026-12-24T02:00:00.000Z", morning, zone)).toBe("1 day");
  expect(waitedFor("2026-12-24T02:00:00.000Z", morning, "UTC")).toBe("today");
  expect(waitedFor("2026-12-20T17:00:00.000Z", morning, zone)).toBe("4 days");
});

it("keeps account notices to unread machine mail about the account, two at most", () => {
  const row = (id: string, patch = {}) =>
    ({
      id,
      unread: true,
      from: { name: null, address: "no-reply@example.test" },
      subject: "New sign-in from a tablet",
      ...patch,
    }) as MailThreadSummary;
  expect(
    accountNotices([
      row("read", { unread: false }),
      row("person", { from: { name: "Maya", address: "maya@example.test" } }),
      row("news", { subject: "Weekly digest" }),
      row("one"),
      row("two"),
      row("three"),
    ]).map(({ id }) => id),
  ).toEqual(["one", "two"]);
});
