import { managedMailDecisionSchema, managedMailProfileSchema } from "@personal-os/domain";
import { expect, it } from "vitest";
import { mailDigestTime, mailNoticeTier } from "./mail-managed-notices.js";

const now = new Date("2026-12-02T18:00:00Z");
const digest = mailDigestTime(now, "America/New_York", 8);
const profile = managedMailProfileSchema.parse({
  setupComplete: true,
  preset: "balanced",
  flag: "balanced",
  alerts: "balanced",
  followUp: "balanced",
  goal: "",
  instructions: "",
});
const card = managedMailDecisionSchema.parse({
  title: "Confirm availability",
  summary: "A decision is due.",
  evidence: "The offer expires today.",
  category: "reply",
  obligationKey: "confirm",
  sourceSender: "office@example.test",
  sourceMessageId: crypto.randomUUID(),
  threadId: crypto.randomUUID(),
  sourceThreadRevision: now.toISOString(),
  urgency: "urgent",
  consequential: true,
  deadlineAt: "2026-12-02T21:00:00Z",
  recipients: [],
  version: 1,
  state: "open",
  snoozedUntil: null,
  candidates: [],
});

it("puts ordinary decisions in the digest and regulates interruptions independently of flagging", () => {
  expect(mailNoticeTier({ ...card, urgency: "digest" }, profile, now, digest)).toBe("digest");
  expect(mailNoticeTier(card, { ...profile, alerts: "quiet" }, now, digest)).toBe("urgent");
  expect(
    mailNoticeTier(
      { ...card, deadlineAt: null },
      { ...profile, alerts: "quiet", flag: "proactive" },
      now,
      digest,
    ),
  ).toBe("digest");
  expect(mailNoticeTier({ ...card, deadlineAt: null }, profile, now, digest)).toBe("urgent");
  expect(
    mailNoticeTier(
      { ...card, deadlineAt: null, consequential: false },
      { ...profile, alerts: "proactive" },
      now,
      digest,
    ),
  ).toBe("urgent");
  expect(mailNoticeTier({ ...card, state: "resolved" }, profile, now, digest)).toBe("silent");
  expect(
    mailNoticeTier({ ...card, category: "receipt", consequential: false }, profile, now, digest),
  ).toBe("silent");
  expect(
    mailNoticeTier(
      { ...card, category: "follow_up", expectedReplyAt: digest.toISOString() },
      profile,
      now,
      digest,
    ),
  ).toBe("silent");
  expect(mailNoticeTier(card, { ...profile, setupComplete: false }, now, digest)).toBe("silent");
});
it("keeps the morning digest at the local hour across daylight saving changes", () => {
  expect(
    mailDigestTime(new Date("2026-03-07T23:00:00Z"), "America/New_York", 8).toISOString(),
  ).toBe("2026-03-08T12:00:00.000Z");
});
