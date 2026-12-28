import { describe, expect, it } from "vitest";
import type { WeatherSnapshot } from "./weather.js";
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

describe("resolveRitualSky with weather", () => {
  const now = Date.parse("2026-12-08T12:00:00Z");
  const weather = (change: object = {}) =>
    ({
      atmosphere: {
        observedAt: "2026-12-08T11:55:00Z",
        sunriseAt: "2026-12-08T07:00:00Z",
        sunsetAt: "2026-12-08T17:00:00Z",
        isDay: true,
        weatherCode: 0,
        cloudCoverPercent: 5,
        windSpeedKmh: 60,
        ...change,
      },
    }) as unknown as WeatherSnapshot;
  const sky = (change?: object, at = now) =>
    resolveRitualSky({ now: at, timeZone: "UTC", weather: weather(change) });

  it.each([
    [0, "clear"],
    [2, "cloudy"],
    [3, "overcast"],
    [45, "fog"],
    [48, "fog"],
    [55, "rain"],
    [81, "rain"],
    [73, "snow"],
    [86, "snow"],
    [96, "storm"],
  ])("draws weather code %i as %s", (weatherCode, condition) => {
    expect(sky({ weatherCode })).toMatchObject({ condition, source: "weather", phase: "day" });
  });
  it("follows the sun that was observed, not the clock", () => {
    const at = (time: string) => {
      const instant = Date.parse(`2026-12-08T${time}:00Z`);
      return sky({ observedAt: new Date(instant).toISOString() }, instant).phase;
    };
    expect(["03:00", "06:00", "12:00", "16:30", "17:45", "20:00"].map(at)).toEqual([
      "night",
      "dawn",
      "day",
      "sunset",
      "twilight",
      "night",
    ]);
  });
  it("uses only whether it is day where the sun does not rise or set", () => {
    const polar = { sunriseAt: null, sunsetAt: null };
    expect(sky({ ...polar, isDay: true })).toMatchObject({ phase: "day", celestial: "sun" });
    expect(sky({ ...polar, isDay: false })).toMatchObject({ phase: "night", celestial: "moon" });
    expect(sky({ ...polar, isDay: null }).phase).toBe("day");
  });
  it("ignores weather that is too old, and fills in what a report leaves out", () => {
    expect(sky({ observedAt: "2026-12-08T10:00:00Z", weatherCode: 96 })).toMatchObject({
      source: "time",
      condition: "clear",
    });
    expect(sky({ cloudCoverPercent: null, windSpeedKmh: null, weatherCode: 3 }).cover).toBe(0.85);
    expect(resolveRitualSky({ now, timeZone: "Not/AZone" }).phase).toBe("day");
  });
  it("keeps text readable on a rainy sky by day and by night", () => {
    const rain = (observedAt: string) =>
      ritualSkyPresentation(
        Date.parse(observedAt),
        "UTC",
        weather({ observedAt, weatherCode: 63 }),
      );
    expect(rain("2026-12-08T12:00:00Z").hazeOpacity).toBeGreaterThan(0.1);
    expect(rain("2026-12-08T22:00:00Z").inkOnDark).toBe(true);
  });
});
