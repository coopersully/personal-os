// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { SwipeDecisionCard } from "./swipe-decision-card";

it("maps buttons and completed horizontal drags to the same choices", () => {
  const yes = vi.fn(),
    no = vi.fn();
  render(
    <SwipeDecisionCard
      domain="mail"
      title="Highlight this thread?"
      summary="Two replies."
      disabled={false}
      primary={{ label: "Highlight", run: yes }}
      secondary={{ label: "Keep as is", run: no }}
    />,
  );
  const card = screen.getByRole("heading").closest('[data-slot="card"]') as HTMLElement;
  card.setPointerCapture = vi.fn();
  function pointer(type: string, x: number, y: number) {
    const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 });
    Object.defineProperties(event, { pointerId: { value: 1 }, isPrimary: { value: true } });
    fireEvent(card, event);
  }
  const backing = card.closest(".decision-swipe-track")?.previousElementSibling ?? null;
  expect(backing).toBeNull();
  for (const [x, y] of [
    [120, 1],
    [-120, 1],
    [20, 3],
    [3, 100],
  ] as const) {
    pointer("pointerdown", 0, 0);
    pointer("pointermove", x, y);
    if (Math.abs(x) === 120) {
      expect(card.dataset.swiping).toBe(x > 0 ? "right" : "left");
      expect(card.querySelector(".decision-swipe-overlay")?.textContent).toBe(
        x > 0 ? "Highlight" : "Keep as is",
      );
      expect(card.contains(backing)).toBe(false);
    }
    pointer("pointerup", x, y);
    expect(card.querySelector(".decision-swipe-overlay")).toBeNull();
  }
  pointer("pointerdown", 0, 0);
  pointer("pointercancel", 100, 0);
  pointer("pointerup", 100, 0);
  expect([no.mock.calls.length, yes.mock.calls.length]).toEqual([1, 1]);
  const buttons = screen.getAllByRole("button");
  expect(buttons.map((button) => button.textContent)).toEqual(["Keep as is", "Highlight"]);
  const motion = { cancel: vi.fn(), onfinish: () => {} };
  const animate = vi.fn().mockReturnValue(motion);
  card.animate = animate;
  pointer("pointerdown", 0, 0);
  pointer("pointermove", 25, 0);
  pointer("pointerup", 25, 0);
  expect(animate.mock.calls[0]?.[0][1].transform).toBe("translateX(0px) rotate(0deg)");
  act(() => motion.onfinish());
  pointer("pointerdown", 0, 0);
  pointer("pointermove", 80, 0);
  pointer("pointerup", 80, 0);
  expect(animate.mock.calls[1]?.[0][1].opacity).toBe(0);
  expect(yes).toHaveBeenCalledTimes(1);
  act(() => motion.onfinish());
  expect(yes).toHaveBeenCalledTimes(2);
  for (const button of buttons) fireEvent.click(button);
  expect([no.mock.calls.length, yes.mock.calls.length]).toEqual([2, 3]);
});
