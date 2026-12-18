import "@testing-library/jest-dom/vitest";
import { afterAll } from "vitest";
import type {} from "vitest/jsdom";

// Node 25+ defines host Web Storage even without a backing file. Vitest 3 leaves
// those existing globals in place, so explicitly use this jsdom document's stores.
if (typeof jsdom !== "undefined") {
  const stores = ["localStorage", "sessionStorage"] as const;
  const originals = stores.map(
    (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
  );
  Object.defineProperties(globalThis, {
    localStorage: { configurable: true, writable: true, value: jsdom.window.localStorage },
    sessionStorage: { configurable: true, writable: true, value: jsdom.window.sessionStorage },
  });
  afterAll(() => {
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  });
}

// Hosted runners are slower and busier than a development machine. As with the
// test timeout in vitest.config.ts, give DOM waits headroom there: an assertion
// still has to become true, it is only allowed longer than one second to do so.
if (process.env.CI && typeof window !== "undefined") {
  const { configure } = await import("@testing-library/react");
  configure({ asyncUtilTimeout: 5_000 });
}

class ResizeObserverMock {
  disconnect() {}

  observe() {}

  unobserve() {}
}

globalThis.ResizeObserver = ResizeObserverMock;

if (typeof window !== "undefined" && !window.matchMedia) {
  window.matchMedia = (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent: () => false,
  });
}

// jsdom 31 implements pointer capture but only for pointers it saw become active, and events
// dispatched by tests never activate one, so its setPointerCapture throws NotFoundError. Keep the
// inert stand-ins every jsdom version used before.
if (typeof HTMLElement !== "undefined") {
  HTMLElement.prototype.setPointerCapture = () => {};
  HTMLElement.prototype.releasePointerCapture = () => {};
  HTMLElement.prototype.hasPointerCapture = () => false;
}

// jsdom 31 returns live computed styles, so Radix Presence and vaul now see the exit animation
// their own stylesheets declare and wait for an `animationend` that jsdom never dispatches: a
// closed dialog would stay mounted and keep the page aria-hidden. jsdom runs no animations, so
// declare none, as a browser with finished (or reduced) motion would report.
if (typeof document !== "undefined") {
  const noAnimation = document.createElement("style");
  noAnimation.dataset.testEnvironment = "no-animation";
  noAnimation.textContent = "*, *::before, *::after { animation: none !important; }";
  document.head.append(noAnimation);
}

// Sonner keeps its toasts in module state, and since 2.0.8 a newly mounted Toaster replays the
// toasts that are still active. A test that ends with a toast on screen would leak it into the
// next test's Toaster. Dismiss them between tests, unless the file mocks Sonner.
if (typeof window !== "undefined") {
  const { afterAll, afterEach, vi } = await import("vitest");
  let dismissed = false;
  afterEach(async () => {
    const { toast } = await import("sonner");
    if (typeof toast?.dismiss === "function" && !vi.isMockFunction(toast.dismiss)) {
      toast.dismiss();
      dismissed = true;
    }
  });
  // A dismissed toast unmounts on a short Sonner timer. Let the last test's timer fire before
  // the file's DOM environment is torn down, or it throws "window is not defined".
  afterAll(async () => {
    if (dismissed && !vi.isFakeTimers()) await new Promise((resolve) => setTimeout(resolve, 400));
  });
}
