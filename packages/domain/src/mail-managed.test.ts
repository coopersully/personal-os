import { describe, expect, it } from "vitest";
import {
  isPreparedManagedReply,
  MANAGED_MAIL_CALIBRATION_LIMIT,
  managedMailAsk,
  managedMailOfferSchema,
  managedMailSegmentSchema,
  normalizeManagedMailProfile,
  updateManagedMailDecisionSchema,
  updateManagedMailProfileSchema,
} from "./mail-managed.js";

describe("Mail interrupt setting", () => {
  it("maps the old alert level one to one and drops the retired levels", () => {
    expect(
      normalizeManagedMailProfile({
        preset: "proactive",
        flag: "proactive",
        alerts: "quiet",
        followUp: "proactive",
        goal: "Inbox zero",
        instructions: "Short replies",
        setupComplete: true,
      }),
    ).toEqual({
      interrupt: "daily",
      goal: "Inbox zero",
      instructions: "Short replies",
      setupComplete: true,
      calibration: [],
    });
    expect(normalizeManagedMailProfile({ preset: "proactive" }).interrupt).toBe("as_it_happens");
    expect(normalizeManagedMailProfile(null)).toMatchObject({
      interrupt: "when_it_cant_wait",
      setupComplete: false,
    });
    expect(normalizeManagedMailProfile({ interrupt: "daily", alerts: "proactive" }).interrupt).toBe(
      "daily",
    );
  });

  it("rejects the retired profile fields and bounds calibration answers", () => {
    expect(updateManagedMailProfileSchema.safeParse({ preset: "quiet" }).success).toBe(false);
    const answer = {
      threadId: "10000000-0000-4000-8000-000000000001",
      sender: "sam@example.test",
      wouldFlag: true,
      agreed: false,
      answeredAt: "2026-12-06T12:00:00.000Z",
    };
    expect(
      updateManagedMailProfileSchema.safeParse({
        interrupt: "as_it_happens",
        calibration: [answer],
      }).success,
    ).toBe(true);
    expect(
      updateManagedMailProfileSchema.safeParse({
        calibration: Array.from({ length: MANAGED_MAIL_CALIBRATION_LIMIT + 1 }, () => answer),
      }).success,
    ).toBe(false);
  });

  it("leaves calibration out of a save that does not mention it", () => {
    expect(updateManagedMailProfileSchema.parse({ interrupt: "daily" })).toEqual({
      interrupt: "daily",
    });
  });
});

describe("Managed Mail reply choices", () => {
  const candidate = (id: string, segments: Array<{ kind: string; value: string }>) => ({
    id,
    label: id,
    segments,
  });

  it("recognizes a complete personal reply on an open card regardless of option order", () => {
    const own = {
      id: "write_my_own",
      label: "Write my own",
      segments: [{ kind: "freeform" as const, value: "Thank you, Jo." }],
    };
    const proposed = { ...own, id: "suggested" };
    expect(isPreparedManagedReply({ state: "open", candidates: [own, proposed] })).toBe(true);
    expect(isPreparedManagedReply({ state: "open", candidates: [proposed, own] })).toBe(true);
    const updated = {
      ...own,
      segments: [...own.segments, { kind: "date" as const, value: "2026-12-18" }],
    };
    expect(isPreparedManagedReply({ state: "open", candidates: [updated] })).toBe(true);
    expect(isPreparedManagedReply({ state: "open" })).toBe(false);
    expect(isPreparedManagedReply({ state: "resolved", candidates: [own] })).toBe(false);
    for (const candidates of [
      [],
      [proposed],

      [{ ...own, segments: [{ kind: "freeform" as const, value: " " }] }],
      [{ ...own, segments: [...own.segments, { kind: "date" as const, value: "" }] }],
    ]) {
      expect(isPreparedManagedReply({ state: "open", candidates })).toBe(false);
    }
  });

  it("accepts blank or well-formed dates and times and rejects malformed ones", () => {
    const parse = (kind: string, value: string) =>
      managedMailSegmentSchema.safeParse({ kind, value }).success;
    expect(parse("date", "")).toBe(true);
    expect(parse("date", "2026-12-10")).toBe(true);
    expect(parse("date", "2026-13-40")).toBe(false);
    expect(parse("time", "")).toBe(true);
    expect(parse("time", "23:59")).toBe(true);
    expect(parse("time", "24:00")).toBe(false);
    expect(parse("text", "2026-13-40")).toBe(true);
  });

  it("allows a ninth edited choice only when it is the write-my-own option", () => {
    const eight = Array.from({ length: 8 }, (_, index) =>
      candidate(`choice-${index}`, [{ kind: "text", value: "Yes" }]),
    );
    const edit = (candidates: unknown[]) =>
      updateManagedMailDecisionSchema.safeParse({ action: "edit", expectedVersion: 1, candidates })
        .success;
    expect(edit(eight)).toBe(true);
    expect(edit([...eight, candidate("write_my_own", [{ kind: "freeform", value: "" }])])).toBe(
      true,
    );
    expect(edit([...eight, candidate("another", [{ kind: "text", value: "No" }])])).toBe(false);
  });
});

describe("What a Mail decision asks", () => {
  const card = { candidates: [], category: "decision" as const, offer: null };
  const offer = managedMailOfferSchema.parse({ kind: "task", title: "Renew the passport" });

  it("asks for a reply only when there are words to send", () => {
    const candidates = [{ id: "yes", label: "Yes", segments: [] }];
    expect(managedMailAsk({ ...card, candidates })).toBe("reply");
    expect(managedMailAsk({ ...card, category: "reply" as const })).toBe("reply");
    expect(managedMailAsk({ ...card, category: "reply" as const, offer })).toBe("offer");
    expect(managedMailAsk(card)).toBe("do");
  });

  it("offers one thing with only its own fields", () => {
    expect(offer).toEqual({ kind: "task", title: "Renew the passport", dueAt: null });
    expect(managedMailOfferSchema.safeParse({ kind: "reminder", title: "Call" }).success).toBe(
      false,
    );
    expect(managedMailOfferSchema.safeParse({ ...offer, at: null }).success).toBe(false);
  });
});
