// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installGlass } from "./glass";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

let stop: () => void;
let sync: FrameRequestCallback;
let reduce: MediaQueryList;
const ready = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  reduce = Object.assign(new EventTarget(), { matches: false }) as MediaQueryList;
  vi.stubGlobal("matchMedia", () => reduce);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    sync = callback;
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  document.body.innerHTML =
    '<div class="chat-composer" style="background-color:white"><textarea>private draft</textarea></div>';
  invoke.mockResolvedValue({ available: true });
  stop = installGlass(ready);
});
afterEach(() => {
  stop();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe("Mac glass", () => {
  it("sends geometry alone and follows a growing composer", async () => {
    const group = document.querySelector(".chat-composer") as HTMLElement;
    const bounds = vi
      .spyOn(group, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(24, 32, 300, 50));
    await sync(0);
    expect(invoke).toHaveBeenCalledWith("desktop_glass", {
      layout: { dark: false, frames: [[24, 32, 300, 50, 20, 0]] },
    });
    expect(group.style.getPropertyValue("--mac-backdrop")).toContain("data:image/svg+xml");
    bounds.mockReturnValue(new DOMRect(24, 12, 300, 70));
    window.dispatchEvent(new Event("resize"));
    await sync(1);
    expect(invoke.mock.lastCall?.[1].layout.frames).toEqual([[24, 12, 300, 70, 20, 0]]);
    group.remove();
    await sync(2);
    expect(invoke.mock.lastCall?.[1].layout.frames).toEqual([]);
    expect(group.hasAttribute("data-mac-backdrop")).toBe(false);
  });
  it("restores opaque controls when transparency is reduced", async () => {
    await sync(0);
    expect(ready).toHaveBeenCalledWith(true);
    Object.assign(reduce, { matches: true });
    reduce.dispatchEvent(new Event("change"));
    await sync(1);
    expect(ready).toHaveBeenLastCalledWith(false);
    expect(document.documentElement.hasAttribute("data-mac-glass")).toBe(false);
  });
  it("leaves the original UI intact on older systems", async () => {
    invoke.mockResolvedValueOnce({ available: false });
    await sync(0);
    expect(ready).toHaveBeenCalledWith(false);
    expect(document.querySelector("[data-mac-backdrop]")).toBeNull();
  });
});
