import { describe, expect, it } from "vitest";
import {
  MANAGED_MAIL_CALIBRATION_LIMIT,
  normalizeManagedMailProfile,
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
