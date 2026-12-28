import type { MailGlance, MailThreadSummary } from "@personal-os/domain";
import { expect, it } from "vitest";
import { accountNotices, inboxLetter, inboxSentence, waitedFor, wrapText } from "./inbox-glance";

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

it("breaks and shortens the letter's text between words, never inside one", () => {
  expect(wrapText("  ", 200, 18, 3)).toEqual([]);
  expect(wrapText("Lease \n renewal", 200, 18, 3)).toEqual(["Lease renewal"]);
  const subject = "Action needed: sign your renewal before Friday so we can file it";
  const lines = wrapText(subject, 200, 18, 3);
  expect(lines).toEqual(["Action needed: sign", "your renewal before", "Friday so we can…"]);
  const words = subject.split(" ");
  for (const width of [90, 120, 150, 180, 210])
    for (const max of [1, 2, 3])
      for (const word of wrapText(subject, width, 18, max).join(" ").replace("…", "").split(" "))
        expect(words.map((whole) => whole.replace(/:$/, ""))).toContain(word.replace(/:$/, ""));
  // A run with no spaces is the one thing that has to break inside.
  expect(wrapText("会".repeat(12), 200, 18, 3)).toEqual(["会".repeat(10), "会会"]);
  const long = wrapText("W".repeat(90), 200, 18, 2);
  expect(long).toHaveLength(2);
  expect(long[1]).toMatch(/^W+…$/);
});

it("writes who, since when and about what", () => {
  expect(inboxLetter(need("a@example.test"))).toEqual({
    initial: "M",
    name: "Maya Chen",
    nameSize: 17,
    about: "Since Dec 3",
    lines: ["Board & packet"],
  });
  const company = { name: "Harbor Property Management", address: "x@example.test" };
  expect(inboxLetter(need("a@example.test", { from: company }))).toMatchObject({
    name: "Harbor Property…",
    nameSize: 14,
  });
  expect(
    inboxLetter(need("a@example.test", { from: { name: "🎉", address: "" }, subject: "" })),
  ).toMatchObject({ initial: "", lines: ["No subject"] });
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
