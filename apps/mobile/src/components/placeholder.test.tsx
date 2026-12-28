// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MailLoading } from "../features/mail/loading";
import { Placeholder } from "./placeholder";
import { Pulse } from "./pulse.ios";

const h = vi.hoisted(() => ({
  reduced: false,
  steps: [] as string[],
  waits: [] as number[],
  finish: undefined as undefined | ((result: { finished: boolean }) => void),
}));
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
      Value: class {
        interpolate = () => 0;
      },
      timing: (_value: object, { delay }: { delay: number }) => ({
        start: (finish: typeof h.finish) => {
          h.steps.push("appear");
          h.waits.push(delay);
          h.finish = finish;
        },
        stop: () => h.steps.push("gone"),
      }),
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
  h.waits = [];
  vi.useRealTimers();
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

it("waits out of sight for a moment, then breathes, and holds still under Reduce Motion", () => {
  const view = render(<Pulse>waiting</Pulse>);
  expect(h.steps).toEqual(["appear"]);
  expect(h.waits[0]).toBeGreaterThan(100);
  act(() => h.finish?.({ finished: true }));
  view.unmount();
  expect(h.steps).toEqual(["appear", "start", "gone", "stop"]);
  h.reduced = true;
  h.steps = [];
  render(<Pulse>waiting</Pulse>);
  act(() => h.finish?.({ finished: true }));
  expect(h.steps).toEqual(["appear"]);
});

it("says it is still loading only once the wait is long", () => {
  vi.useFakeTimers();
  const own = render(<Placeholder label="Loading rules">its own shape</Placeholder>);
  expect(screen.getByText("its own shape")).toBeInTheDocument();
  act(() => vi.advanceTimersByTime(3_900));
  expect(screen.queryByText("Still loading…")).toBeNull();
  act(() => vi.advanceTimersByTime(200));
  expect(screen.getByText("Still loading…")).toBeInTheDocument();
  own.unmount();
  render(<MailLoading kind="inbox" label="Loading Inbox" />);
  expect(screen.queryByText("Still loading…")).toBeNull();
  act(() => vi.advanceTimersByTime(4_100));
  expect(screen.getByText("Still loading…")).toBeInTheDocument();
  expect(
    screen.getByRole("progressbar", { name: "Loading Inbox. Still loading…" }),
  ).toBeInTheDocument();
});
