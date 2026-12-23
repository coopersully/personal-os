// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Placeholder } from "./placeholder";
import { Pulse } from "./pulse.ios";

const h = vi.hoisted(() => ({ reduced: false, steps: [] as string[] }));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", async () => {
  const native = await import("../../test/native");
  return {
    ...native,
    Animated: {
      ...native.Animated,
      timing: () => ({}),
      sequence: () => ({}),
      loop: () => ({ start: () => h.steps.push("start"), stop: () => h.steps.push("stop") }),
    },
  };
});
vi.mock("../theme", async (original) => ({
  ...(await original<typeof import("../theme")>()),
  useReduceMotion: () => h.reduced,
}));
afterEach(() => {
  cleanup();
  h.reduced = false;
  h.steps = [];
});

it("announces one loading landmark in either shape", () => {
  render(
    <>
      <Placeholder label="Loading accounts" />
      <Placeholder label="Loading today" shape="card" />
    </>,
  );
  expect(screen.getByRole("progressbar", { name: "Loading accounts" })).toBeInTheDocument();
  expect(screen.getByRole("progressbar", { name: "Loading today" })).toBeInTheDocument();
});

it("pulses while it waits and holds still under Reduce Motion", () => {
  render(<Pulse>waiting</Pulse>).unmount();
  expect(h.steps).toEqual(["start", "stop"]);
  h.reduced = true;
  render(<Pulse>waiting</Pulse>);
  expect(h.steps).toEqual(["start", "stop"]);
});
