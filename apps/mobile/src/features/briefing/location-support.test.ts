import { afterEach, expect, it, vi } from "vitest";
import { supportsLocalWeather } from "./location-support";
import { readSkyLocation } from "./sky-location";

const h = vi.hoisted(() => ({ request: vi.fn(), watch: vi.fn() }));
vi.mock("react-native", () => ({ Platform: { OS: "web" } }));
vi.mock("expo-location", () => ({
  Accuracy: { Low: 2 },
  requestForegroundPermissionsAsync: h.request,
  watchPositionAsync: h.watch,
}));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});
it("prefers the saved city when location is blocked even if the browser has geolocation", async () => {
  vi.stubGlobal("navigator", { geolocation: {} });
  for (const doc of [{}, { featurePolicy: { allowsFeature: () => false } }]) {
    vi.stubGlobal("document", doc);
    expect(supportsLocalWeather()).toBe(false);
    expect(await readSkyLocation(true)).toEqual({ granted: false });
  }
  expect(h.request).not.toHaveBeenCalled();
});
it("only requests location deliberately on allowed hosts and honors denial", async () => {
  vi.stubGlobal("document", {
    permissionsPolicy: { allowsFeature: (key: string) => key === "geolocation" },
  });
  vi.stubGlobal("navigator", { geolocation: {} });
  expect(supportsLocalWeather()).toBe(true);
  expect(await readSkyLocation()).toEqual({ granted: false });
  expect(h.request).not.toHaveBeenCalled();
  h.request.mockResolvedValueOnce({ granted: false }).mockResolvedValue({ granted: true });
  expect(await readSkyLocation(true)).toEqual({ granted: false });
  expect(h.watch).not.toHaveBeenCalled();
  h.watch.mockImplementation(async (_, callback) => {
    callback({ coords: { latitude: 45.01, longitude: 3.1 } });
    return { remove: vi.fn() };
  });
  expect((await readSkyLocation(true)).coordinates).toEqual({ latitude: 45.01, longitude: 3.1 });
});
