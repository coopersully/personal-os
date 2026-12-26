import { describe, expect, it } from "vitest";
import {
  NATIVE_PUSH_DAILY_LIMIT,
  NATIVE_PUSH_HOURLY_LIMIT,
  pushBudgetExceeded,
} from "./notifications/native-push-service.js";
import { SMS_LIMITS, smsBudgetExceeded } from "./texting/service.js";

const at = new Date("2026-12-19T01:00:00Z");
const sent = (count: number, msAgo: number, segments = 1) =>
  Array.from({ length: count }, () => ({
    createdAt: new Date(at.getTime() - msAgo),
    actualSegments: segments,
    predictedSegments: segments,
  }));

describe("native push ceiling", () => {
  it("allows pushes under both limits", () => {
    expect(pushBudgetExceeded({ lastHour: 0, lastDay: 0 })).toBe(false);
    expect(
      pushBudgetExceeded({
        lastHour: NATIVE_PUSH_HOURLY_LIMIT - 1,
        lastDay: NATIVE_PUSH_DAILY_LIMIT - 1,
      }),
    ).toBe(false);
  });

  it("stops at the hourly or the daily limit", () => {
    expect(pushBudgetExceeded({ lastHour: NATIVE_PUSH_HOURLY_LIMIT, lastDay: 4 })).toBe(true);
    expect(pushBudgetExceeded({ lastHour: 0, lastDay: NATIVE_PUSH_DAILY_LIMIT })).toBe(true);
  });

  it("keeps the ceiling low enough that a flood cannot happen", () => {
    expect(NATIVE_PUSH_HOURLY_LIMIT).toBeLessThanOrEqual(4);
    expect(NATIVE_PUSH_DAILY_LIMIT).toBeLessThanOrEqual(12);
  });
});

describe("SMS ceiling", () => {
  it("allows a text when nothing recent was sent", () => {
    expect(smsBudgetExceeded([], at, 1)).toBe(false);
  });

  it("stops a burst within one minute", () => {
    expect(smsBudgetExceeded(sent(SMS_LIMITS.perMinute, 1_000), at, 1)).toBe(true);
  });

  it("stops a steady stream within one hour even when spaced out", () => {
    expect(smsBudgetExceeded(sent(SMS_LIMITS.perHour, 10 * 60_000), at, 1)).toBe(true);
    expect(smsBudgetExceeded(sent(SMS_LIMITS.perHour - 1, 10 * 60_000), at, 1)).toBe(false);
  });

  it("stops at the daily message count", () => {
    expect(smsBudgetExceeded(sent(SMS_LIMITS.perDay, 3 * 3_600_000), at, 1)).toBe(true);
  });

  it("stops at the daily segment total", () => {
    expect(smsBudgetExceeded(sent(1, 5 * 3_600_000, SMS_LIMITS.segmentsPerDay), at, 1)).toBe(true);
    expect(smsBudgetExceeded(sent(1, 5 * 3_600_000, SMS_LIMITS.segmentsPerDay - 1), at, 1)).toBe(
      false,
    );
  });

  it("counts predicted segments, then one, when actual segments are unknown", () => {
    const pending = [
      {
        createdAt: new Date(at.getTime() - 7_200_000),
        actualSegments: null,
        predictedSegments: 39,
      },
      {
        createdAt: new Date(at.getTime() - 7_200_000),
        actualSegments: null,
        predictedSegments: null,
      },
    ];
    expect(smsBudgetExceeded(pending, at, 0)).toBe(false);
    expect(smsBudgetExceeded(pending, at, 1)).toBe(true);
  });
});
