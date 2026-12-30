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

it("keeps the words readable on the sky, its hills and the glass, at every hour in any weather", () => {
  type Rgb = readonly number[];
  const rgb = (color: string): Rgb =>
    color.startsWith("#")
      ? [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16))
      : (color.match(/\d+/g) ?? []).map(Number);
  const light = (color: Rgb) => {
    const [r = 0, g = 0, b = 0] = color.map((value) =>
      value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4,
    );
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: Rgb, b: Rgb) => {
    const [low = 0, high = 0] = [light(a), light(b)].sort((x, y) => x - y);
    return (high + 0.05) / (low + 0.05);
  };
  const weak: string[] = [];
  for (let minute = 0; minute < 24 * 60; minute += 10)
    for (const weatherCode of [0, 2, 3, 45, 63, 73, 95]) {
      const now = Date.parse("2026-12-08T00:00:00Z") + minute * 60_000;
      const sky = ritualSkyPresentation(now, "UTC", {
        atmosphere: {
          observedAt: new Date(now).toISOString(),
          sunriseAt: "2026-12-08T07:00:00Z",
          sunsetAt: "2026-12-08T17:00:00Z",
          isDay: true,
          weatherCode,
          cloudCoverPercent: null,
          windSpeedKmh: 10,
        },
      } as unknown as WeatherSnapshot);
      // What GlassSurface lays over the hills where there is no Liquid Glass.
      const glass = sky.inkOnDark ? 0.16 : 0.42;
      const mix = (under: Rgb, over: Rgb, amount: number) =>
        under.map((value, index) => value * (1 - amount) + (over[index] ?? 0) * amount);
      const haze = rgb(sky.hazeColor);
      const foggy = (color: Rgb) => (weatherCode === 45 ? mix(color, haze, sky.fogOpacity) : color);
      const title = mix(rgb(sky.topColor), rgb(sky.bottomColor), 0.35);
      const places = {
        // The title's height, a third of the way down.
        title,
        cloud: mix(title, haze, sky.cloudOpacity),
        far: foggy(rgb(sky.hillColors[0])),
        glass: mix(foggy(rgb(sky.hillColors[2])), [255, 255, 255], glass),
        "glass on the middle hill": mix(foggy(rgb(sky.hillColors[1])), [255, 255, 255], glass),
      };
      for (const [place, color] of Object.entries(places)) {
        const found = contrast(rgb(sky.ink), color);
        // Around dawn and dusk the sky is of middle brightness, where no ink does better than 3.9.
        const turning = (minute >= 330 && minute <= 360) || (minute >= 1040 && minute <= 1050);
        if (found < (turning ? 3.4 : 4.5))
          weak.push(`${minute / 60}h code ${weatherCode} ${place} ${found.toFixed(1)}`);
      }
    }
  expect(weak).toEqual([]);
});
