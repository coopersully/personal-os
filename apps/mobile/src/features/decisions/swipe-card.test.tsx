// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import type { DecisionFace } from "./decision-card";
import { SwipeCard } from "./swipe-card";

vi.mock("../../components/dropdown", () => import("../../../test/dropdown"));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({ finish: [] as (() => void)[], spring: vi.fn() }));
vi.mock("react-native", async () => {
  const native = await import("../../../test/native");
  type Handlers = Record<string, (event: unknown, gesture: object) => unknown>;
  return {
    ...native,
    AccessibilityInfo: { ...native.AccessibilityInfo, isReduceMotionEnabled: async () => false },
    Animated: {
      ...native.Animated,
      View: ({ children, swipe }: PropsWithChildren<{ swipe?: (dx: number) => void }>) => (
        <div>
          {children}
          {swipe && (
            <button type="button" onClick={() => swipe(150)}>
              Swipe right
            </button>
          )}
        </div>
      ),
      spring: () => ({ start: h.spring }),
      timing: () => ({
        start: (done: (result: { finished: boolean }) => void) =>
          h.finish.push(() => done({ finished: true })),
        stop: () => {},
      }),
    },
    PanResponder: {
      create: (handlers: Handlers) => ({
        panHandlers: {
          swipe: (dx: number) => {
            const gesture = { dx, dy: 0, vx: 0 };
            if (!handlers.onMoveShouldSetPanResponder?.({}, gesture)) return;
            handlers.onPanResponderMove?.({}, gesture);
            handlers.onPanResponderRelease?.({}, gesture);
          },
        },
      }),
    },
  };
});
vi.mock("../../components/icons", () => ({ Icon: () => null }));
afterEach(() => {
  cleanup();
  h.finish.length = 0;
  vi.clearAllMocks();
});
const face = (question: string): DecisionFace => ({
  workspace: "tasks",
  question,
  yesLabel: "Join",
  noLabel: "Not now",
});
const swipe = () => fireEvent.click(screen.getByRole("button", { name: "Swipe right" }));

it("answers once the card has left, and brings back one that is still asked", async () => {
  let settle = () => {};
  const onAnswer = vi.fn(() => new Promise<void>((resolve) => (settle = resolve)));
  render(<SwipeCard face={face("Join Trip?")} onAnswer={onAnswer} />);
  await act(async () => {});
  swipe();
  expect(onAnswer).not.toHaveBeenCalled();
  // Taking hold of it again on its way out would lose the answer.
  swipe();
  expect(h.finish).toHaveLength(1);
  act(() => h.finish[0]?.());
  expect(onAnswer).toHaveBeenCalledExactlyOnceWith("yes");
  expect(h.spring).not.toHaveBeenCalled();
  await act(async () => settle());
  expect(h.spring).toHaveBeenCalledOnce();
});

it("never gives an answer to a question that took the card's place", async () => {
  const onAnswer = vi.fn();
  const view = render(<SwipeCard face={face("Join Trip?")} onAnswer={onAnswer} />);
  await act(async () => {});
  swipe();
  view.rerender(<SwipeCard face={face("Join Garden?")} onAnswer={onAnswer} />);
  act(() => h.finish[0]?.());
  expect(onAnswer).not.toHaveBeenCalled();
});

it("takes no swipe while an answer is being saved", async () => {
  render(<SwipeCard disabled face={face("Join Trip?")} onAnswer={vi.fn()} />);
  await act(async () => {});
  swipe();
  expect(h.finish).toHaveLength(0);
});
