import { describe, expect, it } from "vitest";
import { financeGuidanceReview, financeLoopHealth } from "./loop-health.js";

const now = new Date("2026-12-08T12:00:00Z");
const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 3_600_000);

describe("financeLoopHealth", () => {
  it("is not started before any run", () => {
    expect(
      financeLoopHealth({ lastSettledAt: null, firstUnsettledAt: null, lastInvokedAt: null, now }),
    ).toEqual({ lastSettledAt: null, lastInvokedAt: null, state: "not_started" });
  });

  it("stays healthy while runs settle inside 48 hours", () => {
    expect(
      financeLoopHealth({
        lastSettledAt: hoursAgo(47),
        firstUnsettledAt: null,
        lastInvokedAt: hoursAgo(1),
        now,
      }).state,
    ).toBe("healthy");
  });

  it("reads stalled when daily runs keep stopping at the same blocker", () => {
    expect(
      financeLoopHealth({
        lastSettledAt: null,
        firstUnsettledAt: hoursAgo(72),
        lastInvokedAt: hoursAgo(2),
        now,
      }),
    ).toEqual({
      lastSettledAt: null,
      lastInvokedAt: hoursAgo(2).toISOString(),
      state: "stalled",
    });
    expect(
      financeLoopHealth({
        lastSettledAt: hoursAgo(49),
        firstUnsettledAt: hoursAgo(24),
        lastInvokedAt: hoursAgo(1),
        now,
      }).state,
    ).toBe("stalled");
  });

  it("gives a brand-new loop time before calling it stalled", () => {
    expect(
      financeLoopHealth({
        lastSettledAt: null,
        firstUnsettledAt: hoursAgo(5),
        lastInvokedAt: hoursAgo(5),
        now,
      }).state,
    ).toBe("healthy");
  });
});

describe("financeGuidanceReview", () => {
  it("is due 60 days after the guidance last changed", () => {
    const updatedAt = new Date("2026-08-17T12:00:00.000Z");
    expect(
      financeGuidanceReview({ version: 5, updatedAt, now: new Date("2026-10-01T00:00:00Z") }),
    ).toEqual({
      version: 5,
      updatedAt: "2026-08-17T12:00:00.000Z",
      reviewAt: "2026-10-16T12:00:00.000Z",
      stale: false,
    });
    expect(
      financeGuidanceReview({ version: 5, updatedAt, now: new Date("2026-12-09T00:00:00Z") }).stale,
    ).toBe(true);
  });
});
