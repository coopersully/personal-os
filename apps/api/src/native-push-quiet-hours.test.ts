import { describe, expect, it } from "vitest";
import { MORNING_BRIEFING_QUIET_HOURS, quietHoursHold } from "./native-push-service.js";

describe("morning briefing quiet-hours rule", () => {
  it("exempts the briefing by default and holds every other notification", () => {
    expect(MORNING_BRIEFING_QUIET_HOURS).toBe("exempt");
    expect(quietHoursHold("today_briefing")).toBe(false);
    expect(quietHoursHold("mail_message")).toBe(true);
    expect(quietHoursHold(undefined)).toBe(true);
  });

  it("holds the briefing until quiet hours end when the rule is wait", () => {
    expect(quietHoursHold("today_briefing", "wait")).toBe(true);
    expect(quietHoursHold("review_case", "wait")).toBe(true);
  });
});
