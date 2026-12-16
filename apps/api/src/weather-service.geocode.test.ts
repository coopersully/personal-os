import { createWeatherService } from "./weather-service.js";

const now = new Date("2026-07-21T16:00:00.000Z");

function json(value: unknown, status = 200) {
  return Response.json(value, { status });
}

describe("weather reverse geocoding", () => {
  afterEach(() => vi.restoreAllMocks());

  it("spaces reverse-geocoder requests a second apart and keeps a country-only place", async () => {
    // The clock stands still, so the first lookup must wait out the one-second spacing.
    vi.spyOn(Date, "now").mockReturnValue(900);
    const responses = [
      json({ address: { country: "Only Country" } }),
      json({ current: { temperature_2m: 70, weather_code: 1 } }),
      json({ current: {} }),
    ];
    const fetch = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
      return responses.shift() ?? json({}, 503);
    });
    const timeout = vi.spyOn(globalThis, "setTimeout");
    const weather = createWeatherService({ fetch, now: () => now });
    await expect(
      weather.current({ coordinates: { latitude: 5, longitude: 5 }, savedLocation: null }),
    ).resolves.toMatchObject({
      location: { city: null, country: "Only Country", region: null },
    });
    expect(timeout.mock.calls.some(([, delay]) => delay === 100)).toBe(true);
    expect(String(fetch.mock.calls[0]?.[0])).toContain("nominatim.openstreetmap.org/reverse");
  });
});
