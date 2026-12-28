// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { LaunchMark, LaunchMarkStill } from "./launch-mark";
import { finishMotion } from "./motion";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  reduced: false,
  dark: false,
  steps: [] as string[],
  finish: [] as ((result: { finished: boolean }) => void)[],
}));
vi.mock("react-native", async () => {
  const native = await import("../../test/native");
  type Step = { start: (done?: (result: { finished: boolean }) => void) => void; stop: () => void };
  const step = (name: string): Step => ({
    start: (done) => {
      h.steps.push(`start:${name}`);
      if (done) h.finish.push(done);
    },
    stop: () => h.steps.push(`stop:${name}`),
  });
  class Value {
    constructor(public value: number) {}
    setValue(value: number) {
      this.value = value;
    }
  }
  return {
    ...native,
    StyleSheet: { ...native.StyleSheet, absoluteFill: {} },
    Animated: {
      Value,
      View: native.View,
      timing: (_value: Value, { toValue }: { toValue: number }) => step(`timing:${toValue}`),
      sequence: (steps: Step[]) => step(`sequence:${steps.length}`),
      parallel: (steps: Step[]) => step(`parallel:${steps.length}`),
      loop: () => step("loop"),
    },
    Easing: { inOut: () => 0, in: () => 0, out: () => 0, quad: 0, cubic: 0 },
  };
});
vi.mock("../theme", () => ({
  useTheme: () => ({ dark: h.dark, ink: "#18181b", canvas: "#faf9f7" }),
}));
vi.mock("react-native-reanimated", () => ({ useReducedMotion: () => h.reduced }));
vi.mock("react-native-svg", () => ({ default: "svg", G: "g", Path: "path", Rect: "rect" }));
afterEach(() => {
  cleanup();
  h.reduced = false;
  h.dark = false;
  h.steps = [];
  h.finish = [];
});

it("pulses while loading, then zooms into the mark's center and reports when it is done", () => {
  const onDone = vi.fn();
  const { rerender } = render(<LaunchMark ready={false} onDone={onDone} />);
  expect(screen.getByRole("progressbar", { name: "Loading nohmi" })).toBeVisible();
  // iOS already shows ink while the app starts, so the first ink screen is simply there.
  expect(h.steps).toEqual(["start:loop"]);
  rerender(<LaunchMark ready onDone={onDone} />);
  // Dip, zoom and fade run as one sequence after the pulse stops.
  expect(h.steps).toEqual(["start:loop", "stop:loop", "start:sequence:3"]);
  expect(onDone).not.toHaveBeenCalled();
  act(() => h.finish[0]?.({ finished: true }));
  expect(onDone).toHaveBeenCalledOnce();
  cleanup();
  // When the session is checked again there is a page on screen, so the ink eases in over it.
  h.steps = [];
  render(<LaunchMark ready={false} onDone={onDone} />);
  expect(h.steps).toEqual(["start:timing:1", "start:loop"]);
});

it("opens at once on a tap, and reports nothing when the zoom was interrupted", () => {
  const onDone = vi.fn();
  const first = render(<LaunchMark ready onDone={onDone} />);
  act(() => h.finish[0]?.({ finished: false }));
  expect(onDone).not.toHaveBeenCalled();
  first.unmount();
  render(<LaunchMark ready onDone={onDone} />);
  act(finishMotion);
  expect(h.steps.at(-1)).toBe("stop:sequence:3");
  expect(onDone).toHaveBeenCalledOnce();
});

it("stays dark in dark appearance: the mark grows a little and fades, and never fills the screen", () => {
  h.dark = true;
  const { rerender } = render(<LaunchMark ready={false} onDone={vi.fn()} />);
  // No ink screen eases in over the dark one.
  expect(h.steps).toEqual(["start:loop"]);
  rerender(<LaunchMark ready onDone={vi.fn()} />);
  expect(h.steps).toEqual(["start:loop", "stop:loop", "start:sequence:2"]);
});

it("only fades under Reduce Motion", () => {
  h.reduced = true;
  const onDone = vi.fn();
  const { rerender, unmount } = render(<LaunchMark ready={false} onDone={onDone} />);
  expect(h.steps).toEqual([]);
  rerender(<LaunchMark ready onDone={onDone} />);
  expect(h.steps).toEqual(["start:timing:0"]);
  unmount();
  expect(h.steps).toEqual(["start:timing:0", "stop:timing:0"]);
});

it("draws the resting mark", () => {
  render(<LaunchMarkStill />);
  expect(screen.getByRole("group", { name: "nohmi" })).toBeVisible();
});
