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

if (typeof HTMLElement !== "undefined") {
  HTMLElement.prototype.setPointerCapture ??= () => {};
  HTMLElement.prototype.releasePointerCapture ??= () => {};
  HTMLElement.prototype.hasPointerCapture ??= () => false;
}
