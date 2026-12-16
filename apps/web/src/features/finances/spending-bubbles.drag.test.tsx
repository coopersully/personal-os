// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import type { FinanceSpendingDashboard } from "@personal-os/domain";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { SpendingBubbles } from "./spending-bubbles";

type DragInfo = { offset: { x: number; y: number } };
type BubbleProps = {
  "aria-label": string;
  animate: { x: number; y: number };
  onDragStart: () => void;
  onDrag: (event: unknown, info: DragInfo) => void;
  onDragEnd: (event: unknown, info: DragInfo) => void;
  onClick: () => void;
};
const bubbles = vi.hoisted(() => new Map<string, BubbleProps>());
// The drag gesture belongs to motion; this stand-in replays the gesture callbacks it would emit.
vi.mock("motion/react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("motion/react")>();
  return {
    ...actual,
    m: {
      ...actual.m,
      button: (props: BubbleProps & { children?: React.ReactNode }) => {
        bubbles.set(props["aria-label"].split(":")[0] ?? "", props);
        return createElement(
          "button",
          {
            type: "button",
            "aria-label": props["aria-label"],
            "data-x": String(props.animate.x),
            "data-y": String(props.animate.y),
            onClick: props.onClick,
          },
          props.children,
        );
      },
    },
  };
});
afterEach(() => {
  cleanup();
  bubbles.clear();
});

const groups = [
  {
    id: "food",
    label: "Food",
    kind: "category",
    netCents: 400,
    positiveAreaCents: 400,
    categories: [],
  },
  {
    id: "home",
    label: "Home",
    kind: "category",
    netCents: 100,
    positiveAreaCents: 100,
    categories: [],
  },
] as unknown as FinanceSpendingDashboard["groups"];
const position = (name: string) => {
  const button = screen.getByRole("button", { name: new RegExp(`^${name}:`) });
  return { x: Number(button.dataset.x), y: Number(button.dataset.y) };
};
const bubble = (name: string) => {
  const props = bubbles.get(name);
  if (!props) throw new Error(`Missing ${name} bubble`);
  return props;
};

it("moves a dragged bubble with the pointer, keeps it after release and suppresses selection", () => {
  const select = vi.fn();
  render(createElement(SpendingBubbles, { groups, onSelect: select }));
  const start = position("Home");
  act(() => bubble("Home").onDragStart());
  act(() => bubble("Home").onDrag(null, { offset: { x: -30, y: 0 } }));
  const dragging = position("Home");
  expect(dragging.x).toBeLessThan(start.x);
  act(() => bubble("Home").onDragEnd(null, { offset: { x: -30, y: 0 } }));
  fireEvent.click(screen.getByRole("button", { name: /^Home:/ }));
  expect(select).not.toHaveBeenCalled();
  expect(position("Home").x).not.toBe(start.x);
  fireEvent.click(screen.getByRole("button", { name: "Reset bubble layout" }));
  expect(position("Home")).toEqual(start);
});

it("ignores drag updates that arrive before a drag starts and settles from the current layout", () => {
  render(createElement(SpendingBubbles, { groups, onSelect: vi.fn() }));
  const start = position("Food");
  act(() => bubble("Food").onDrag(null, { offset: { x: 40, y: 40 } }));
  expect(position("Food")).toEqual(start);
  act(() => bubble("Food").onDragEnd(null, { offset: { x: 0, y: 0 } }));
  // Releasing without movement re-settles in place rather than jumping.
  expect(Math.abs(position("Food").x - start.x)).toBeLessThan(30);
});
