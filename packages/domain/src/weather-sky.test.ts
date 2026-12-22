import { describe, expect, it } from "vitest";
import { resolveRitualSky, ritualSkyPresentation } from "./weather-sky.js";

describe("resolveRitualSky without weather", () => {
  it("reads the approximate local clock as twilight just after sunset", () => {
    const sky = resolveRitualSky({ now: Date.parse("2026-12-08T18:45:00Z"), timeZone: "UTC" });
    expect(sky.phase).toBe("twilight");
  });
});

it("says when its text is light, so glass on the sky matches it", () => {
  const at = (now: string) => ritualSkyPresentation(Date.parse(now), "UTC");
  expect(at("2026-12-08T02:00:00Z")).toMatchObject({ inkOnDark: true, ink: "#f8f8fc" });
  expect(at("2026-12-08T12:00:00Z")).toMatchObject({ inkOnDark: false, ink: "#202024" });
});
