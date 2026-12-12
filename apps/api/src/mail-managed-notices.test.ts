import {
  managedMailDecisionSchema,
  managedMailProfileSchema,
  normalizeManagedMailProfile,
} from "@personal-os/domain";
import { expect, it } from "vitest";
import { mailDigestTime, mailNoticeTier } from "./mail-managed-notices.js";

const now = new Date("2026-12-02T18:00:00Z");
const digest = mailDigestTime(now, "America/New_York", 8);
const profile = managedMailProfileSchema.parse({
  setupComplete: true,
  interrupt: "when_it_cant_wait",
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

it("puts ordinary decisions in the digest and lets the interrupt setting decide the rest", () => {
  expect(mailNoticeTier({ ...card, urgency: "digest" }, profile, now, digest)).toBe("digest");
  // A deadline before the next digest interrupts even when the person chose once a day.
  expect(mailNoticeTier(card, { ...profile, interrupt: "daily" }, now, digest)).toBe("urgent");
  expect(
    mailNoticeTier({ ...card, deadlineAt: null }, { ...profile, interrupt: "daily" }, now, digest),
  ).toBe("digest");
  expect(mailNoticeTier({ ...card, deadlineAt: null }, profile, now, digest)).toBe("urgent");
  expect(
    mailNoticeTier(
      { ...card, deadlineAt: null, consequential: false },
      { ...profile, interrupt: "as_it_happens" },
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
  expect(
    mailNoticeTier({ ...card, deadlineAt: null, consequential: false }, profile, now, digest),
  ).toBe("digest");
});
it("reads a profile saved before the interrupt setting with the same delivery", () => {
  const legacy = (alerts: string) =>
    normalizeManagedMailProfile({
      preset: "balanced",
      flag: "proactive",
      alerts,
      followUp: "quiet",
      goal: "Inbox zero",
      instructions: "",
      setupComplete: true,
    });
  expect(legacy("quiet").interrupt).toBe("daily");
  expect(legacy("balanced").interrupt).toBe("when_it_cant_wait");
  expect(legacy("proactive")).toEqual({
    interrupt: "as_it_happens",
    goal: "Inbox zero",
    instructions: "",
    setupComplete: true,
    calibration: [],
  });
  const quiet = { ...card, deadlineAt: null };
  expect(mailNoticeTier(quiet, legacy("quiet"), now, digest)).toBe("digest");
  expect(mailNoticeTier(quiet, legacy("balanced"), now, digest)).toBe("urgent");
});
it("keeps the morning digest at the local hour across daylight saving changes", () => {
  expect(
    mailDigestTime(new Date("2026-03-07T23:00:00Z"), "America/New_York", 8).toISOString(),
  ).toBe("2026-03-08T12:00:00.000Z");
});
