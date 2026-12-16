// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { domAnimation, LazyMotion } from "motion/react";
import { FloatingActionButton, FloatingActionSurface } from "./floating-actions";

const glass = vi.hoisted(() => ({ enabled: false }));
vi.mock("@/features/desktop/glass", () => ({ hasGlass: () => glass.enabled }));
beforeEach(() => {
  glass.enabled = false;
});

describe("FloatingActionButton", () => {
  it("uses the full label outside the Mac app", () => {
    render(
      <FloatingActionButton label="New task" macLabel="New">
        +
      </FloatingActionButton>,
    );
    const button = screen.getByRole("button", { name: "New task" });
    expect(button).not.toHaveAttribute("data-mac-action");
  });

  it("names the native action with the Mac label when it is not a prefix of the label", () => {
    glass.enabled = true;
    render(
      <FloatingActionButton label="Create a reminder" macLabel="New reminder">
        +
      </FloatingActionButton>,
    );
    const button = screen.getByRole("button", { name: "New reminder" });
    expect(button).toHaveAttribute("data-mac-action", "New reminder");
  });

  it("keeps the full label when the Mac label is its prefix", () => {
    glass.enabled = true;
    render(
      <FloatingActionButton label="New task in Work" macLabel="New task">
        +
      </FloatingActionButton>,
    );
    expect(screen.getByRole("button", { name: "New task in Work" })).toHaveAttribute(
      "data-mac-action",
      "New task",
    );
  });
});

describe("FloatingActionSurface", () => {
  it("swaps visible content when the surface changes state", () => {
    const view = render(
      <LazyMotion features={domAnimation}>
        <FloatingActionSurface contentClassName="surface-content" state="closed">
          <button type="button">Open actions</button>
        </FloatingActionSurface>
      </LazyMotion>,
    );
    expect(screen.getByRole("button", { name: "Open actions" })).toBeVisible();
    view.rerender(
      <LazyMotion features={domAnimation}>
        <FloatingActionSurface contentClassName="surface-content" state="open">
          <button type="button">Save event</button>
        </FloatingActionSurface>
      </LazyMotion>,
    );
    expect(screen.getByRole("button", { name: "Save event" })).toBeInTheDocument();
  });
});
