// @vitest-environment jsdom

import { act, cleanup, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { RitualScene } from "./ritual-scene";

const h = vi.hoisted(() => ({
  still: false,
  frame: undefined as ((state: { value: number }) => void) | undefined,
  finish: undefined as (() => void) | undefined,
  stop: vi.fn(),
}));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", () => ({
  View: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Animated: {
    Value: class {
      addListener(listener: (state: { value: number }) => void) {
        h.frame = listener;
        return "listener";
      }
      removeListener() {
        h.frame = undefined;
      }
    },
    timing: () => ({}),
  },
}));
vi.mock("react-native-svg", () => {
  const Shape = ({ children }: { children?: ReactNode }) => <>{children}</>;
  return {
    default: Shape,
    Defs: Shape,
    G: Shape,
    LinearGradient: Shape,
    RadialGradient: Shape,
    Rect: Shape,
    Stop: Shape,
    Path: ({ d }: { d: string }) => <i data-path={d} />,
    Circle: ({ cy, r }: { cy: number; r: number }) => <i data-cy={cy} data-r={r} />,
  };
});
vi.mock("../../components/motion", () => ({
  motionIsStill: () => h.still,
  settle: undefined,
  playMotion: (_animation: unknown, finish: () => void) => {
    h.finish = finish;
    return h.stop;
  },
}));

const scene = (phase: "morning" | "evening", done: number, card = false) => (
  <RitualScene
    phase={phase}
    done={done}
    total={4}
    width={390}
    height={card ? 178 : 844}
    card={card}
  />
);
/** The sun itself, drawn after its glow. */
const sun = (view: ReturnType<typeof render>) =>
  Number(view.container.querySelectorAll("[data-cy]")[1]?.getAttribute("data-cy"));
const litStars = (view: ReturnType<typeof render>) =>
  [...view.container.querySelectorAll("[data-r]")].filter((star) =>
    ["4.5"].includes(star.getAttribute("data-r") ?? ""),
  ).length;

beforeEach(() => {
  h.still = false;
  h.stop.mockClear();
});
afterEach(cleanup);

it.each([false, true])("raises the sun as steps are done, frame by frame (card: %s)", (card) => {
  const view = render(scene("morning", 0, card));
  const low = sun(view);
  view.rerender(scene("morning", 2, card));
  act(() => h.frame?.({ value: 1 }));
  const rising = sun(view);
  expect(rising).toBeLessThan(low);
  act(() => h.finish?.());
  expect(sun(view)).toBeLessThan(rising);
  view.unmount();
  expect(h.stop).toHaveBeenCalled();
});

it("goes straight there when motion is reduced", () => {
  h.still = true;
  const view = render(scene("morning", 0));
  const low = sun(view);
  view.rerender(scene("morning", 4));
  expect(sun(view)).toBeLessThan(low);
});

it.each([false, true])("lights a star for each step done and joins them (card: %s)", (card) => {
  expect(litStars(render(scene("evening", 0, card)))).toBe(0);
  cleanup();
  const one = render(scene("evening", 1, card));
  expect(litStars(one)).toBe(1);
  const lines = one.container.querySelectorAll("[data-path]").length;
  cleanup();
  const three = render(scene("evening", 3, card));
  expect(litStars(three)).toBe(3);
  expect(three.container.querySelectorAll("[data-path]")).toHaveLength(lines + 1);
});
