// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

vi.unmock("./load-in");
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({ timings: [] as { delay?: number; duration?: number }[] }));
vi.mock("react-native", async () => {
  const native = await import("../../test/native");
  return {
    ...native,
    Animated: {
      ...native.Animated,
      timing: (_value: unknown, config: { delay?: number; duration?: number }) => {
        h.timings.push(config);
        return { start: () => {} };
      },
    },
  };
});
vi.mock("../theme", () => ({
  radius: { panel: 16 },
  spacing: { sm: 8, md: 12, lg: 16 },
  useTheme: () => ({ line: "#ddd" }),
}));

import { Loaded, RevealSections, Skeleton } from "./load-in";

afterEach(() => {
  cleanup();
  h.timings.length = 0;
});

it("staggers page sections and caps the stagger so a long page never waits on its tail", () => {
  render(
    <RevealSections>
      {["a", "b", "c", "d", "e", "f", "g", "h", "i"].map((name) => (
        <p key={name}>section {name}</p>
      ))}
      {null}
    </RevealSections>,
  );
  expect(screen.getByText("section i")).toBeInTheDocument();
  const delays = h.timings.map((timing) => timing.delay);
  expect(delays).toEqual([0, 40, 80, 120, 160, 200, 240, 240, 240]);
  expect(h.timings.every((timing) => timing.duration === 240)).toBe(true);
});

it("holds a labelled skeleton while pending, then reveals the content in its place", () => {
  const view = render(
    <Loaded pending label="Loading tasks">
      <p>Ready</p>
    </Loaded>,
  );
  expect(screen.getByRole("progressbar", { name: "Loading tasks" })).toBeInTheDocument();
  expect(screen.queryByText("Ready")).toBeNull();
  view.rerender(
    <Loaded pending={false} label="Loading tasks">
      <p>Ready</p>
    </Loaded>,
  );
  expect(screen.queryByRole("progressbar")).toBeNull();
  expect(screen.getByText("Ready")).toBeInTheDocument();
});

it("draws each skeleton shape as one loading landmark", () => {
  for (const shape of ["list", "cards", "chips", "text"] as const) {
    render(<Skeleton shape={shape} label={`Loading ${shape}`} />);
    expect(screen.getByRole("progressbar", { name: `Loading ${shape}` })).toBeInTheDocument();
  }
});
