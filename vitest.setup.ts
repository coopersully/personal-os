import "@testing-library/jest-dom/vitest";
import { vi } from "vitest";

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

// The mobile page load-in is motion only, and jsdom runs no motion. Its sections and arriving
// content render in place, and a skeleton is the loading landmark it presents to assistive
// technology. load-in.test.tsx unmocks the module to cover the real component.
vi.mock("./apps/mobile/src/components/load-in", async () => {
  const { createElement, Fragment } = await import("react");
  const pass = ({ children }: { children?: unknown }) => createElement(Fragment, null, children);
  return {
    Reveal: pass,
    RevealSections: pass,
    Loaded: ({
      pending,
      children,
      label = "Loading",
    }: {
      pending: boolean;
      children?: unknown;
      label?: string;
    }) =>
      pending
        ? createElement("div", { role: "progressbar", "aria-label": label })
        : pass({ children }),
    Skeleton: ({ label = "Loading" }: { label?: string }) =>
      createElement("div", { role: "progressbar", "aria-label": label }),
  };
});

// The decision glint is an SVG border with a reanimated lap; jsdom draws neither, and the card
// it decorates is what tests read.
vi.mock("./apps/mobile/src/components/decision-glint", () => ({ DecisionGlint: () => null }));
