// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { SwipeGesture } from "./card-swipe";
import { usePointerSwipe } from "./pointer-swipe.web";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});

const gesture = {
  begin: vi.fn(() => true),
  move: vi.fn(),
  release: vi.fn(() => false),
} satisfies SwipeGesture;
const press = vi.fn();
function Card() {
  const card = useRef<HTMLDivElement>(null);
  usePointerSwipe(card, gesture);
  return (
    <div ref={card} data-testid="card">
      <button type="button" onClick={press}>
        Send it
      </button>
    </div>
  );
}
const card = () => {
  const node = screen.getByTestId("card");
  Object.defineProperty(node, "offsetWidth", { value: 360, configurable: true });
  return node;
};
let clock = 10_000;
/** Two fingers moving right scroll the page left, so `right` arrives as a negative deltaX. */
function wheel(right: number, down = 0, more: { after?: number } & WheelEventInit = {}) {
  const { after = 16, ...init } = more;
  clock += after;
  const event = new WheelEvent("wheel", {
    deltaX: -right,
    deltaY: down,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  Object.defineProperty(event, "timeStamp", { value: clock });
  screen.getByTestId("card").dispatchEvent(event);
  return event;
}
beforeEach(() => {
  vi.useFakeTimers();
  render(<Card />);
  card();
});
afterEach(() => {
  // Lets the end of a throw run out, so it can't reach the next test.
  vi.runAllTimers();
  vi.useRealTimers();
  cleanup();
  vi.clearAllMocks();
});

it("moves the card with two fingers and lets go once they rest", () => {
  expect(wheel(4).defaultPrevented).toBe(true);
  wheel(30);
  wheel(40);
  expect(gesture.begin).toHaveBeenCalledOnce();
  expect(gesture.move).toHaveBeenLastCalledWith(74);
  expect(gesture.release).not.toHaveBeenCalled();
  vi.advanceTimersByTime(200);
  expect(gesture.release).toHaveBeenCalledExactlyOnceWith(74, 0);
});

it("throws a card that has gone far enough, and gives none of the rest to the next one", () => {
  for (let step = 0; step < 4; step += 1) wheel(-50);
  expect(gesture.release).toHaveBeenCalledExactlyOnceWith(-200, -1);
  // The trackpad coasts on for a while.
  for (const left of [50, 40, 30, 20, 10, 5]) expect(wheel(-left).defaultPrevented).toBe(true);
  vi.advanceTimersByTime(200);
  expect(gesture.begin).toHaveBeenCalledOnce();
  expect(gesture.release).toHaveBeenCalledOnce();
  // Fingers that come down again start a swipe of their own.
  wheel(-20, 0, { after: 200 });
  expect(gesture.begin).toHaveBeenCalledTimes(2);
});

it("gives a swipe that goes on after a pause to no other card", () => {
  gesture.release.mockReturnValueOnce(true);
  wheel(60);
  wheel(60);
  vi.advanceTimersByTime(200);
  expect(gesture.release).toHaveBeenCalledExactlyOnceWith(120, 0);
  wheel(40, 0, { after: 260 });
  wheel(60);
  wheel(60);
  vi.advanceTimersByTime(200);
  expect(gesture.begin).toHaveBeenCalledOnce();
  expect(gesture.release).toHaveBeenCalledOnce();
});

it("leaves scrolling, pinching and an ordinary mouse wheel to the page", () => {
  expect(wheel(2, 30).defaultPrevented).toBe(false);
  // Fingers that drift sideways in the middle of a scroll are still scrolling.
  wheel(40, 2);
  vi.advanceTimersByTime(200);
  expect(wheel(90, 0, { ctrlKey: true }).defaultPrevented).toBe(false);
  expect(wheel(90, 0, { shiftKey: true }).defaultPrevented).toBe(false);
  expect(wheel(90, 0, { deltaMode: 1 }).defaultPrevented).toBe(false);
  expect(gesture.begin).not.toHaveBeenCalled();
});

it("keeps the browser from going back while the card can't be moved", () => {
  gesture.begin.mockReturnValueOnce(false);
  expect(wheel(30).defaultPrevented).toBe(true);
  wheel(90);
  wheel(90);
  vi.advanceTimersByTime(200);
  expect(gesture.move).not.toHaveBeenCalled();
  expect(gesture.release).not.toHaveBeenCalled();
});

it("doesn't press the button a mouse drag began on", () => {
  const send = screen.getByRole("button", { name: "Send it" });
  fireEvent.pointerDown(send, { clientX: 100 });
  fireEvent.click(send, { clientX: 260, detail: 1 });
  expect(press).not.toHaveBeenCalled();
  fireEvent.pointerDown(send, { clientX: 100 });
  fireEvent.click(send, { clientX: 102, detail: 1 });
  fireEvent.click(send, { detail: 0 });
  expect(press).toHaveBeenCalledTimes(2);
});
