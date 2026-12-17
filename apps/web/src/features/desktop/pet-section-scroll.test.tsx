// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { TooltipProvider } from "../../components/ui/tooltip.js";
import { PetSectionScroll } from "./pet-section-scroll.js";

it("navigates section starts, clamps the last section, and respects reduced motion", () => {
  const media = vi.fn(() => ({ matches: false }));
  Object.defineProperty(window, "matchMedia", { configurable: true, value: media });
  const { container } = render(
    <TooltipProvider>
      <PetSectionScroll>
        <header data-pet-scroll-anchor>Today</header>
        <section data-pet-scroll-anchor>Calendar</section>
        <section data-pet-scroll-anchor>Tasks</section>
      </PetSectionScroll>
    </TooltipProvider>,
  );
  const viewport = container.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]');
  if (!viewport) throw new Error("Missing viewport");
  Object.defineProperties(viewport, { clientHeight: { value: 300 }, scrollHeight: { value: 900 } });
  viewport.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
  container.querySelectorAll<HTMLElement>("[data-pet-scroll-anchor]").forEach((element, index) => {
    element.getBoundingClientRect = () =>
      ({ top: ([12, 212, 812][index] ?? 0) - viewport.scrollTop }) as DOMRect;
  });
  const scrollTo = vi.fn();
  viewport.scrollTo = scrollTo;
  fireEvent.scroll(viewport);
  const previous = screen.getByRole("button", { name: "Previous section" });
  const next = screen.getByRole("button", { name: "Next section" });
  expect(previous).toBeDisabled();
  fireEvent.click(next);
  expect(scrollTo).toHaveBeenLastCalledWith({ top: 200, behavior: "smooth" });
  viewport.scrollTop = 200;
  fireEvent.scroll(viewport);
  fireEvent.click(next);
  expect(scrollTo).toHaveBeenLastCalledWith({ top: 600, behavior: "smooth" });
  viewport.scrollTop = 600;
  fireEvent.scroll(viewport);
  expect(next).toBeDisabled();
  media.mockReturnValue({ matches: true });
  fireEvent.click(previous);
  expect(scrollTo).toHaveBeenLastCalledWith({ top: 200, behavior: "instant" });
  viewport.scrollTop = 325;
  fireEvent.scroll(viewport);
  expect(scrollTo).toHaveBeenCalledTimes(3); // Ordinary scrolling is owned by native proximity snapping.
});

it("gives sections without anchors runway and re-measures on resize", () => {
  const observers: Array<() => void> = [];
  const observe = vi.fn();
  const disconnect = vi.fn();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        observers.push(callback);
      }
      observe = observe;
      disconnect = disconnect;
    },
  );
  try {
    const { container, unmount } = render(
      <TooltipProvider>
        <PetSectionScroll>
          <p>Plain content</p>
        </PetSectionScroll>
      </TooltipProvider>,
    );
    const viewport = container.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]');
    const content = container.querySelector<HTMLElement>("[data-pet-scroll-content]");
    if (!viewport || !content) throw new Error("Missing scroll area");
    expect(content.style.paddingBottom).toBe("48px");
    Object.defineProperties(viewport, { clientHeight: { value: 400 } });
    observers[0]?.();
    expect(content.style.paddingBottom).toBe("388px");
    expect(observe).toHaveBeenCalledWith(viewport);
    expect(observe).toHaveBeenCalledWith(content);
    expect(screen.getByRole("button", { name: "Next section" })).toBeDisabled();
    unmount();
    expect(disconnect).toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});

it("measures once without ResizeObserver support", () => {
  vi.stubGlobal("ResizeObserver", undefined);
  try {
    const { container } = render(
      <TooltipProvider>
        <PetSectionScroll>
          <section data-pet-scroll-anchor>Only</section>
        </PetSectionScroll>
      </TooltipProvider>,
    );
    const content = container.querySelector<HTMLElement>("[data-pet-scroll-content]");
    expect(content?.style.paddingBottom).toBe("48px");
    expect(screen.getByRole("button", { name: "Previous section" })).toBeDisabled();
  } finally {
    vi.unstubAllGlobals();
  }
});
