import { describe, expect, it } from "vitest";
import { resolveRitualSky } from "./weather-sky.js";

describe("resolveRitualSky without weather", () => {
  it("reads the approximate local clock as twilight just after sunset", () => {
    const sky = resolveRitualSky({ now: Date.parse("2026-12-08T18:45:00Z"), timeZone: "UTC" });
    expect(sky.phase).toBe("twilight");
  });
});
