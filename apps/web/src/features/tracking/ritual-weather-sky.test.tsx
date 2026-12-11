// @vitest-environment jsdom
import type { WeatherSnapshot } from "@personal-os/domain";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { RitualWeatherSky } from "./ritual-weather-sky.js";

const mocks = vi.hoisted(() => ({ weather: vi.fn() }));
vi.mock("../../api.js", () => ({ api: { getWeather: mocks.weather } }));
vi.mock("./ritual-clouds.js", () => ({ RitualClouds: () => null }));
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("CanvasRenderingContext2D", undefined);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
it("keeps an unavailable weather read decorative and never prompts for location", async () => {
  const locate = vi.fn();
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: { getCurrentPosition: locate },
  });
  Object.defineProperty(navigator, "permissions", {
    configurable: true,
    value: { query: vi.fn().mockResolvedValue({ state: "prompt" }) },
  });
  mocks.weather.mockRejectedValue(new Error("offline"));
  const view = render(<RitualWeatherSky kind="morning" timeZone="America/New_York" />);
  await waitFor(() => expect(mocks.weather).toHaveBeenCalledOnce());
  expect(locate).not.toHaveBeenCalled();
  expect(view.container.firstElementChild).toHaveAttribute("data-sky-source", "time");
  expect(view.queryByRole("alert")).not.toBeInTheDocument();
});
it("uses already-granted coordinates without persisting or requesting permission", async () => {
  const locate = vi.fn((done: PositionCallback) =>
    done({ coords: { latitude: 40.7, longitude: -74 } } as GeolocationPosition),
  );
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: { getCurrentPosition: locate },
  });
  Object.defineProperty(navigator, "permissions", {
    configurable: true,
    value: { query: vi.fn().mockResolvedValue({ state: "granted" }) },
  });
  mocks.weather.mockRejectedValue(new Error("offline"));
  render(<RitualWeatherSky kind="morning" />);
  await waitFor(() =>
    expect(mocks.weather).toHaveBeenCalledWith({ latitude: 40.7, longitude: -74 }),
  );
});
it("keeps settings thumbnails local without weather or location work", () => {
  const view = render(<RitualWeatherSky kind="night" thumbnail />);
  expect(mocks.weather).not.toHaveBeenCalled();
  expect(view.container.firstElementChild).toHaveAttribute("data-sky-phase", "night");
});

function snapshot(code = 63): WeatherSnapshot {
  const observedAt = new Date().toISOString();
  return {
    alerts: [],
    condition: "Rain",
    temperatureF: 50,
    usAqi: null,
    observedAt,
    location: {
      city: "New York",
      coordinates: { latitude: 40.7, longitude: -74 },
      country: "US",
      label: "New York",
      mapUrl: "https://example.com",
      region: "NY",
      shortLabel: "NYC",
      source: "saved",
    },
    atmosphere: {
      observedAt,
      weatherCode: code,
      cloudCoverPercent: 90,
      windSpeedKmh: 12,
      isDay: true,
      sunriseAt: new Date(Date.now() - 3 * 3_600_000).toISOString(),
      sunsetAt: new Date(Date.now() + 3 * 3_600_000).toISOString(),
    },
  };
}
function withoutLocation() {
  Object.defineProperty(navigator, "permissions", { configurable: true, value: undefined });
}
it("adopts a weather observation from the saved location when no device location is granted", async () => {
  withoutLocation();
  mocks.weather.mockResolvedValue(snapshot());
  const view = render(<RitualWeatherSky kind="morning" />);
  await waitFor(() =>
    expect(view.container.firstElementChild).toHaveAttribute("data-sky-source", "weather"),
  );
  expect(mocks.weather).toHaveBeenCalledWith(undefined);
  expect(view.container.firstElementChild).toHaveAttribute("data-sky-condition", "rain");
});
it("falls back to the saved location when the permission query itself fails", async () => {
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: { getCurrentPosition: vi.fn() },
  });
  Object.defineProperty(navigator, "permissions", {
    configurable: true,
    value: { query: vi.fn().mockRejectedValue(new Error("unsupported")) },
  });
  mocks.weather.mockResolvedValue(snapshot());
  render(<RitualWeatherSky kind="night" />);
  await waitFor(() => expect(mocks.weather).toHaveBeenCalledWith(undefined));
});
it("waits for a hidden window to become visible before reading weather", async () => {
  withoutLocation();
  mocks.weather.mockResolvedValue(snapshot());
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  render(<RitualWeatherSky kind="morning" />);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(mocks.weather).not.toHaveBeenCalled();
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(mocks.weather).not.toHaveBeenCalled();
  hidden.mockReturnValue(false);
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await waitFor(() => expect(mocks.weather).toHaveBeenCalledOnce());
  hidden.mockRestore();
});
it("drops a weather read that finishes after the sky closes", async () => {
  let grant: (value: { state: string }) => void = () => {};
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: { getCurrentPosition: vi.fn() },
  });
  Object.defineProperty(navigator, "permissions", {
    configurable: true,
    value: {
      query: vi.fn(
        () =>
          new Promise((resolve) => {
            grant = resolve;
          }),
      ),
    },
  });
  const view = render(<RitualWeatherSky kind="morning" />);
  view.unmount();
  grant({ state: "denied" });
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(mocks.weather).not.toHaveBeenCalled();
});
it("ignores a weather response that arrives after the sky closes", async () => {
  withoutLocation();
  let respond: (value: WeatherSnapshot) => void = () => {};
  mocks.weather.mockImplementation(
    () =>
      new Promise<WeatherSnapshot>((resolve) => {
        respond = resolve;
      }),
  );
  const view = render(<RitualWeatherSky kind="morning" />);
  await waitFor(() => expect(mocks.weather).toHaveBeenCalledOnce());
  view.unmount();
  respond(snapshot());
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(view.container).toBeEmptyDOMElement();
});
describe("atmosphere canvas", () => {
  let motionListener: (() => void) | undefined;
  let reduced = false;
  const context = {
    createImageData: vi.fn(),
    putImageData: vi.fn(),
  };
  const frames: FrameRequestCallback[] = [];
  beforeEach(() => {
    vi.stubGlobal("CanvasRenderingContext2D", function CanvasRenderingContext2D() {});
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    vi.stubGlobal(
      "requestAnimationFrame",
      vi.fn((callback: FrameRequestCallback) => frames.push(callback)),
    );
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    reduced = false;
    motionListener = undefined;
    frames.length = 0;
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({
        get matches() {
          return reduced;
        },
        addEventListener: (_: string, listener: () => void) => {
          motionListener = listener;
        },
        removeEventListener: vi.fn(),
      })),
    );
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      context as unknown as CanvasRenderingContext2D,
    );
    context.putImageData.mockReset();
    context.createImageData.mockImplementation((width: number, height: number) => ({
      width,
      height,
      data: new Uint8ClampedArray(width * height * 4),
    }));
  });
  afterEach(() => vi.restoreAllMocks());

  it("paints a still sky once and animates only precipitation until motion is reduced", async () => {
    withoutLocation();
    mocks.weather.mockResolvedValue(snapshot(63));
    const view = render(<RitualWeatherSky kind="morning" />);
    const canvas = view.container.querySelector("canvas")!;
    expect(canvas.width).toBe(4);
    expect(context.putImageData).toHaveBeenCalled();
    // A clear time-of-day sky paints without scheduling animation frames.
    expect(frames).toHaveLength(0);
    await waitFor(() =>
      expect(view.container.firstElementChild).toHaveAttribute("data-sky-condition", "rain"),
    );
    expect(frames.length).toBeGreaterThan(0);
    const painted = context.putImageData.mock.calls.length;
    act(() => frames.shift()!(200));
    expect(context.putImageData.mock.calls.length).toBe(painted + 1);
    // Frames closer than 100ms apart skip painting but keep the loop alive.
    act(() => frames.shift()!(250));
    expect(context.putImageData.mock.calls.length).toBe(painted + 1);
    act(() => frames.shift()!(400));
    expect(context.putImageData.mock.calls.length).toBe(painted + 2);
    reduced = true;
    act(() => motionListener?.());
    frames.length = 0;
    act(() => motionListener?.());
    expect(frames).toHaveLength(0);
    view.unmount();
    expect(cancelAnimationFrame).toHaveBeenCalled();
  });

  it("leaves the canvas blank when no 2D context is available", () => {
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null);
    render(<RitualWeatherSky kind="night" thumbnail />);
    expect(context.putImageData).not.toHaveBeenCalled();
  });
});
