// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

vi.unmock("./decision-glint");
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({ reduced: false, laps: 0 }));
vi.mock("react-native", async () => {
  const native = await import("../../test/native");
  const View = ({
    children,
    onLayout,
  }: {
    children?: unknown;
    onLayout?: (event: { nativeEvent: { layout: { width: number; height: number } } }) => void;
  }) => {
    onLayout?.({ nativeEvent: { layout: { width: 300, height: 120 } } });
    return <div data-testid="glint">{children as never}</div>;
  };
  return { ...native, View };
});
vi.mock("react-native-reanimated", () => ({
  default: { createAnimatedComponent: (C: unknown) => C },
  Easing: { linear: () => 0 },
  useReducedMotion: () => h.reduced,
  useSharedValue: (value: number) => ({ value }),
  useAnimatedProps: (fn: () => object) => fn(),
  withRepeat: (v: unknown) => {
    h.laps++;
    return v;
  },
  withTiming: () => 1,
}));
vi.mock("react-native-svg", () => ({
  default: ({ children }: { children?: unknown }) => (
    <svg aria-hidden="true">{children as never}</svg>
  ),
  Rect: (props: { stroke: string; strokeOpacity: number; strokeDasharray?: number[] }) => (
    <rect
      data-stroke={props.stroke}
      data-opacity={props.strokeOpacity}
      data-dash={props.strokeDasharray?.join(",")}
    />
  ),
}));

import { DecisionGlint } from "./decision-glint";

afterEach(() => {
  cleanup();
  h.reduced = false;
  h.laps = 0;
});

it("draws a soft workspace-colored line under a glow that fades at both tails", async () => {
  const view = render(<DecisionGlint color="#0a0" radius={14} />);
  await act(async () => {});
  const rects = [...view.container.querySelectorAll("rect")];
  expect(rects).toHaveLength(17);
  expect(rects.every((rect) => rect.getAttribute("data-stroke") === "#0a0")).toBe(true);
  const glow = rects.slice(1).map((rect) => Number(rect.getAttribute("data-opacity")));
  expect(glow[0]).toBeLessThan(0.05);
  expect(glow.at(-1)).toBeLessThan(0.05);
  expect(Math.max(...glow)).toBeGreaterThan(0.95);
  expect(rects[1]?.getAttribute("data-dash")).toMatch(/^\d+(\.\d+)?,\d+(\.\d+)?$/);
  expect(h.laps).toBe(1);
});

it("keeps only the line under Reduce Motion", async () => {
  h.reduced = true;
  const view = render(<DecisionGlint color="#0a0" radius={14} />);
  await act(async () => {});
  expect(view.container.querySelectorAll("rect")).toHaveLength(1);
  expect(h.laps).toBe(0);
});
