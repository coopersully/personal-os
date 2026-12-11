// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { RitualClouds } from "./ritual-clouds.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("draws deterministic transparent clouds, dims them at night, and releases resize observation", () => {
  vi.stubGlobal("CanvasRenderingContext2D", class {});
  const disconnect = vi.fn();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = vi.fn();
      disconnect = disconnect;
    },
  );
  const putImageData = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, "getBoundingClientRect").mockReturnValue({
    width: 200,
    height: 100,
  } as DOMRect);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    createImageData: (width: number, height: number) => ({
      data: new Uint8ClampedArray(width * height * 4),
    }),
    putImageData,
    createPattern: vi.fn(() => ({})),
    setTransform: vi.fn(),
    fillRect: vi.fn(),
    clearRect: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  const view = render(<RitualClouds kind="morning" />);
  const morning = putImageData.mock.calls[0]![0].data as Uint8ClampedArray;
  const alpha = (pixels: Uint8ClampedArray) => pixels.filter((_, index) => index % 4 === 3);
  expect(alpha(morning).some((value) => value === 0)).toBe(true);
  expect(Math.max(...alpha(morning))).toBeGreaterThan(0);
  view.rerender(<RitualClouds kind="night" />);
  const night = putImageData.mock.calls[1]![0].data as Uint8ClampedArray;
  expect(Math.max(...alpha(night))).toBeLessThan(Math.max(...alpha(morning)));
  expect(alpha(night).filter(Boolean).length).toBeGreaterThan(0);
  expect(view.container.querySelector("canvas")).toHaveAttribute("aria-hidden", "true");
  view.unmount();
  expect(disconnect).toHaveBeenCalledTimes(2);
});

it("scrubs the sky when dragging the background without intercepting form controls", () => {
  vi.stubGlobal("CanvasRenderingContext2D", class {});
  vi.stubGlobal("PointerEvent", MouseEvent);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  const putImageData = vi.fn();
  const setTransform = vi.fn();
  const fillRect = vi.fn();
  let nextFrame: FrameRequestCallback = () => {};
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    nextFrame = callback;
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  vi.spyOn(HTMLCanvasElement.prototype, "getBoundingClientRect").mockReturnValue({
    width: 200,
    height: 100,
  } as DOMRect);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData,
    createPattern: vi.fn(() => ({})),
    setTransform,
    fillRect,
    clearRect: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  const view = render(
    <div className="ritual-surface">
      <RitualClouds kind="morning" />
      <div data-slot="card">
        <input aria-label="Answer" />
      </div>
    </div>,
  );
  const surface = view.container.firstElementChild as HTMLElement;
  surface.setPointerCapture = vi.fn();
  surface.hasPointerCapture = vi.fn(() => false);
  fireEvent.pointerDown(view.getByLabelText("Answer"), { button: 0, clientX: 100 });
  fireEvent.pointerMove(surface, { clientX: 160 });
  expect(putImageData).toHaveBeenCalledTimes(1);
  fireEvent.pointerDown(surface, { button: 0, clientX: 100 });
  fireEvent.pointerMove(surface, { clientX: 160 });
  for (let x = 161; x < 200; x++) fireEvent.pointerMove(surface, { clientX: x });
  expect(putImageData).toHaveBeenCalledTimes(1);
  nextFrame(performance.now() + 200);
  expect(putImageData).toHaveBeenCalledTimes(2);
  expect(setTransform.mock.calls.at(-1)?.[4]).not.toBe(0);
  expect(fillRect).toHaveBeenCalledTimes(2);
  const canvas = view.container.querySelector("canvas")!;
  expect(canvas.width).toBeGreaterThanOrEqual(200);
  expect(surface.style.cursor).toBe("grabbing");
  fireEvent.pointerUp(surface);
  expect(surface.style.cursor).toBe("");
  const openPreview = vi.fn();
  view.rerender(
    <button type="button" className="ritual-sky-preview" onClick={openPreview}>
      <RitualClouds kind="morning" />
    </button>,
  );
  const thumbnail = view.container.firstElementChild as HTMLElement;
  thumbnail.setPointerCapture = vi.fn();
  thumbnail.hasPointerCapture = vi.fn(() => false);
  fireEvent.pointerDown(thumbnail, { button: 0, clientX: 20 });
  fireEvent.pointerMove(thumbnail, { clientX: 120 });
  fireEvent.pointerUp(thumbnail);
  fireEvent.click(thumbnail, { detail: 1 });
  expect(openPreview).not.toHaveBeenCalled();
  fireEvent.pointerDown(thumbnail, { button: 0, clientX: 20 });
  fireEvent.pointerUp(thumbnail);
  fireEvent.click(thumbnail, { detail: 1 });
  expect(openPreview).toHaveBeenCalledTimes(1);
});

it("yields during large texture setup and cancels unfinished work on unmount", () => {
  vi.useFakeTimers();
  try {
    vi.stubGlobal("CanvasRenderingContext2D", class {});
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    vi.stubGlobal(
      "requestAnimationFrame",
      vi.fn(() => 1),
    );
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    let clock = 0;
    vi.spyOn(performance, "now").mockImplementation(() => ++clock);
    vi.spyOn(HTMLCanvasElement.prototype, "getBoundingClientRect").mockReturnValue({
      width: 1600,
      height: 1000,
    } as DOMRect);
    const paint = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
      putImageData: paint,
      createPattern: vi.fn(() => ({})),
      setTransform: vi.fn(),
      fillRect: vi.fn(),
      clearRect: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
    const view = render(<RitualClouds kind="night" />);
    expect(paint).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    view.unmount();
    vi.runAllTimers();
    expect(paint).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it("honors reduced motion while allowing manual scrubbing and releases a captured drag when preferences change", () => {
  vi.stubGlobal("CanvasRenderingContext2D", class {});
  vi.stubGlobal("PointerEvent", MouseEvent);
  const listeners = new Set<() => void>();
  const motion = {
    matches: true,
    addEventListener: vi.fn((_type: string, listener: () => void) => listeners.add(listener)),
    removeEventListener: vi.fn((_type: string, listener: () => void) => listeners.delete(listener)),
  };
  vi.stubGlobal("matchMedia", (query: string) =>
    query.includes("resolution")
      ? { matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }
      : motion,
  );
  const frames = new Map<number, FrameRequestCallback>();
  let sequence = 0;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frames.set(++sequence, callback);
    return sequence;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  let resize!: () => void;
  const disconnect = vi.fn();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        resize = callback;
      }
      observe() {}
      disconnect = disconnect;
    },
  );
  let bounds = { width: 200, height: 100 };
  vi.spyOn(HTMLCanvasElement.prototype, "getBoundingClientRect").mockImplementation(
    () => bounds as DOMRect,
  );
  const paint = vi.fn();
  const fill = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: paint,
    createPattern: () => ({}),
    setTransform: vi.fn(),
    fillRect: fill,
    clearRect: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  const view = render(
    <div className="ritual-surface">
      <RitualClouds kind="morning" />
    </div>,
  );
  const surface = view.container.firstElementChild as HTMLElement;
  surface.setPointerCapture = vi.fn();
  surface.hasPointerCapture = vi.fn(() => true);
  surface.releasePointerCapture = vi.fn();
  expect(paint).toHaveBeenCalledTimes(1);
  expect(frames.size).toBe(0);
  resize();
  expect(paint).toHaveBeenCalledTimes(1);
  bounds = { width: 0, height: 0 };
  resize();
  expect(paint).toHaveBeenCalledTimes(1);
  bounds = { width: 240, height: 120 };
  resize();
  expect(paint).toHaveBeenCalledTimes(2);
  fireEvent.pointerDown(surface, { button: 2, clientX: 100 });
  expect(surface.setPointerCapture).not.toHaveBeenCalled();
  fireEvent.pointerDown(surface, { button: 0, clientX: 100 });
  fireEvent.pointerMove(surface, { clientX: 140 });
  expect(paint).toHaveBeenCalledTimes(3);
  expect(surface.style.cursor).toBe("grabbing");
  motion.matches = false;
  listeners.forEach((listener) => {
    listener();
  });
  expect(frames.size).toBe(1);
  motion.matches = true;
  listeners.forEach((listener) => {
    listener();
  });
  expect(frames.size).toBe(0);
  expect(surface.releasePointerCapture).toHaveBeenCalledTimes(1);
  expect(surface.style.cursor).toBe("");
  motion.matches = false;
  listeners.forEach((listener) => {
    listener();
  });
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  const runFrame = (time: number) => {
    const [id, callback] = [...frames.entries()][0]!;
    frames.delete(id);
    callback(time);
  };
  const before = fill.mock.calls.length;
  runFrame(performance.now() + 500);
  expect(fill).toHaveBeenCalledTimes(before);
  hidden.mockReturnValue(false);
  runFrame(performance.now() + 1000);
  expect(fill).toHaveBeenCalledTimes(before + 1);
  view.unmount();
  expect(frames.size).toBe(0);
  expect(disconnect).toHaveBeenCalledTimes(1);
  expect(listeners.size).toBe(0);
});

it.each([
  "display",
  "texture",
])("keeps the ritual usable without a %s canvas context", (unavailable) => {
  vi.stubGlobal("CanvasRenderingContext2D", class {});
  const frame = vi.fn();
  vi.stubGlobal("requestAnimationFrame", frame);
  let first = true;
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => {
    const display = first;
    first = false;
    return (
      (display ? unavailable === "display" : unavailable === "texture") ? null : {}
    ) as CanvasRenderingContext2D | null;
  });
  const view = render(
    <div className="ritual-surface">
      <RitualClouds kind="morning" />
      <button type="button">Continue ritual</button>
    </div>,
  );
  const button = view.getByRole("button", { name: "Continue ritual" });
  const click = vi.fn();
  button.addEventListener("click", click);
  fireEvent.click(button);
  expect(click).toHaveBeenCalledOnce();
  expect(view.container.querySelector("canvas")).toHaveAttribute("aria-hidden", "true");
  expect(frame).not.toHaveBeenCalled();
});

it("updates lighting without rebuilding the cloud field or resetting its animation lifecycle", async () => {
  const { resolveRitualSky } = await import("./ritual-sky.js");
  const sky = resolveRitualSky({ now: Date.parse("2026-10-27T12:00:00Z"), timeZone: "UTC" });
  vi.stubGlobal("CanvasRenderingContext2D", class {});
  const disconnect = vi.fn();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect = disconnect;
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getBoundingClientRect").mockReturnValue({
    width: 200,
    height: 100,
  } as DOMRect);
  const create = vi.fn((w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }));
  const paint = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    createImageData: create,
    putImageData: paint,
    createPattern: () => ({}),
    setTransform: vi.fn(),
    fillRect: vi.fn(),
    clearRect: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  const view = render(<RitualClouds kind="morning" appearance={sky} />);
  view.rerender(
    <RitualClouds
      kind="morning"
      appearance={{ ...sky, moonPhase: 0.25, cloud: [255, 211, 175] }}
    />,
  );
  expect(create).toHaveBeenCalledOnce();
  expect(disconnect).not.toHaveBeenCalled();
  expect(paint).toHaveBeenCalledTimes(2);
  view.unmount();
  expect(disconnect).toHaveBeenCalledOnce();
});

it("updates its backing canvas when monitor pixel density changes without a CSS resize", () => {
  vi.stubGlobal("CanvasRenderingContext2D", class {});
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  const queries: {
    query: string;
    listener: (() => void) | undefined;
    remove: ReturnType<typeof vi.fn>;
  }[] = [];
  vi.stubGlobal("devicePixelRatio", 1);
  vi.stubGlobal("matchMedia", (query: string) => {
    const entry = { query, listener: undefined as (() => void) | undefined, remove: vi.fn() };
    queries.push(entry);
    return {
      matches: false,
      addEventListener: (_event: string, listener: () => void) => {
        entry.listener = listener;
      },
      removeEventListener: entry.remove,
    };
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getBoundingClientRect").mockReturnValue({
    width: 200,
    height: 100,
  } as DOMRect);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: vi.fn(),
    createPattern: () => ({}),
    setTransform: vi.fn(),
    fillRect: vi.fn(),
    clearRect: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  const view = render(<RitualClouds kind="morning" />);
  const canvas = view.container.querySelector("canvas")!;
  expect(canvas.width).toBe(200);
  const original = queries.find(({ query }) => query === "(resolution: 1dppx)")!;
  vi.stubGlobal("devicePixelRatio", 2);
  original.listener?.();
  expect(canvas.width).toBe(400);
  expect(canvas.height).toBe(200);
  expect(original.remove).toHaveBeenCalled();
  const next = queries.find(({ query }) => query === "(resolution: 2dppx)")!;
  view.unmount();
  expect(next.remove).toHaveBeenCalled();
});

function cloudContext() {
  vi.stubGlobal("CanvasRenderingContext2D", class {});
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getBoundingClientRect").mockReturnValue({
    width: 200,
    height: 100,
  } as DOMRect);
  const putImageData = vi.fn();
  const context = {
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData,
    createPattern: () => ({}),
    setTransform: vi.fn(),
    fillRect: vi.fn(),
    clearRect: vi.fn(),
  } as unknown as CanvasRenderingContext2D;
  const getContext = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context);
  return { putImageData, getContext, context };
}
const opaque = (pixels: Uint8ClampedArray) => {
  const alphas: number[] = [];
  for (let index = 3; index < pixels.length; index += 4)
    if (pixels[index]) alphas.push(pixels[index]!);
  return alphas;
};

it("lights moonlit clouds translucently and daylight clouds solidly", async () => {
  const { resolveRitualSky } = await import("./ritual-sky.js");
  const { putImageData } = cloudContext();
  const moonlit = resolveRitualSky({ now: Date.parse("2026-10-27T02:00:00Z"), timeZone: "UTC" });
  expect(moonlit.celestial).toBe("moon");
  const view = render(<RitualClouds kind="night" appearance={{ ...moonlit, cover: 0.9 }} />);
  const night = opaque(putImageData.mock.calls.at(-1)![0].data as Uint8ClampedArray);
  expect(night.length).toBeGreaterThan(0);
  expect(night.every((alpha) => alpha >= 165 && alpha < 255)).toBe(true);
  const dusk = resolveRitualSky({ now: Date.parse("2026-10-27T17:00:00Z"), timeZone: "UTC" });
  view.rerender(
    <RitualClouds
      kind="morning"
      appearance={{ ...dusk, celestial: "sun", phase: "sunset", cover: 0.9 }}
    />,
  );
  const sunset = opaque(putImageData.mock.calls.at(-1)![0].data as Uint8ClampedArray);
  expect(sunset.length).toBeGreaterThan(0);
  expect(sunset.every((alpha) => alpha === 240)).toBe(true);
});

it("draws without media queries or a reported pixel ratio", () => {
  const { putImageData } = cloudContext();
  vi.stubGlobal("matchMedia", undefined);
  vi.stubGlobal("devicePixelRatio", 0);
  const view = render(<RitualClouds kind="morning" />);
  expect(putImageData).toHaveBeenCalledOnce();
  expect(view.container.querySelector("canvas")!.width).toBe(200);
});

it("leaves the sky empty when an offscreen texture cannot be drawn", () => {
  const { putImageData, getContext, context } = cloudContext();
  getContext.mockReturnValueOnce(context).mockReturnValueOnce(null);
  render(<RitualClouds kind="morning" />);
  expect(putImageData).not.toHaveBeenCalled();
});
