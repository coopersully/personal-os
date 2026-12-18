// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { expect, it, vi } from "vitest";
import type { ChatDecision } from "./decision-reply";
import { SwipeDecisionCard } from "./swipe-decision-card";

function cardGestures() {
  const card = screen.getByRole("heading").closest<HTMLElement>('[data-slot="card"]');
  if (!card) throw new Error("Missing decision card");
  card.setPointerCapture = vi.fn();
  function pointer(
    type: string,
    x: number,
    { y = 0, id = 1, primary = true, button = 0, target = card } = {},
  ) {
    const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button });
    Object.defineProperties(event, { pointerId: { value: id }, isPrimary: { value: primary } });
    fireEvent(target as HTMLElement, event);
  }
  return { card, pointer };
}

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
  const { card, pointer } = cardGestures();
  const backing = card.closest(".decision-swipe-track")?.previousElementSibling ?? null;
  expect(backing).toBeNull();
  for (const [x, y] of [
    [120, 1],
    [-120, 1],
    [20, 3],
    [3, 100],
  ] as const) {
    pointer("pointerdown", 0);
    pointer("pointermove", x, { y });
    if (Math.abs(x) === 120) {
      expect(card.dataset.swiping).toBe(x > 0 ? "right" : "left");
      expect(card.querySelector(".decision-swipe-overlay")?.textContent?.trim()).toBe(
        x > 0 ? "Highlight" : "Keep as is",
      );
      expect(card.contains(backing)).toBe(false);
    }
    pointer("pointerup", x, { y });
    expect(card.querySelector(".decision-swipe-overlay")).toBeNull();
  }
  pointer("pointerdown", 0);
  pointer("pointercancel", 100);
  pointer("pointerup", 100);
  expect([no.mock.calls.length, yes.mock.calls.length]).toEqual([1, 1]);
  const buttons = screen.getAllByRole("button");
  expect(buttons.map((button) => button.textContent?.trim())).toEqual(["Keep as is", "Highlight"]);
  const motion = { cancel: vi.fn(), onfinish: () => {} };
  const animate = vi.fn().mockReturnValue(motion);
  card.animate = animate;
  pointer("pointerdown", 0);
  pointer("pointermove", 25);
  pointer("pointerup", 25);
  expect(animate.mock.calls[0]?.[0][1].transform).toBe("translateX(0px) rotate(0deg)");
  act(() => motion.onfinish());
  pointer("pointerdown", 0);
  pointer("pointermove", 80);
  pointer("pointerup", 80);
  expect(animate.mock.calls[1]?.[0][1].opacity).toBe(0);
  expect(yes).toHaveBeenCalledTimes(1);
  act(() => motion.onfinish());
  expect(yes).toHaveBeenCalledTimes(2);
  for (const button of buttons) fireEvent.click(button);
  expect([no.mock.calls.length, yes.mock.calls.length]).toEqual([2, 3]);
});

it("keeps gestures on child controls and secondary pointers from consuming a one-choice card", () => {
  const accept = vi.fn(),
    decline = vi.fn();
  const ref = createRef<ChatDecision>();
  const props = {
    domain: "finances" as const,
    title: "Use suggested category?",
    summary: "",
    primaryOnly: true,
    primary: { label: "Accept", run: accept },
    secondary: { label: "Decline", run: decline, disabled: true },
    replyRef: ref,
  };
  const view = render(
    <SwipeDecisionCard {...props} disabled>
      <input aria-label="Category" />
    </SwipeDecisionCard>,
  );
  const { card, pointer } = cardGestures();
  pointer("pointerdown", 0);
  expect(ref.current?.run("primary")).toBe(false);
  view.rerender(
    <SwipeDecisionCard {...props} disabled={false}>
      <input aria-label="Category" />
    </SwipeDecisionCard>,
  );
  pointer("pointerdown", 0, { target: screen.getByRole("textbox") });
  pointer("pointerdown", 0, { primary: false });
  pointer("pointerdown", 0, { button: 2 });
  expect(card.setPointerCapture).not.toHaveBeenCalled();
  pointer("pointerdown", 0);
  pointer("pointermove", 100, { id: 2 });
  expect(card.dataset.swiping).toBeUndefined();
  pointer("pointermove", -100);
  pointer("pointerup", -100);
  expect(decline).not.toHaveBeenCalled();
  expect(ref.current?.run("secondary")).toBe(false);
  expect(ref.current?.id).toBe("Use suggested category?");
  expect(ref.current?.run("primary")).toBe(true);
  expect(accept).toHaveBeenCalledOnce();
  pointer("pointerdown", 0);
  pointer("pointermove", 90);
  pointer("lostpointercapture", 90);
  pointer("lostpointercapture", 90);
  pointer("pointercancel", 90);
  pointer("pointerup", 90);
  expect(card.dataset.swiping).toBeUndefined();
  expect(accept).toHaveBeenCalledOnce();
});

it("finishes a left swipe once, ignores repeat answers in flight and cancels motion on unmount", () => {
  const decline = vi.fn(),
    accept = vi.fn(),
    ref = createRef<ChatDecision>();
  const view = render(
    <SwipeDecisionCard
      domain="mail"
      title="Archive?"
      summary=""
      disabled={false}
      primary={{ label: "Archive", run: accept }}
      secondary={{ label: "Keep", run: decline }}
      replyRef={ref}
    />,
  );
  const { card, pointer } = cardGestures();
  const motion = { cancel: vi.fn(), onfinish: () => {} };
  card.animate = vi.fn().mockReturnValue(motion);
  function dragLeft() {
    pointer("pointerdown", 100);
    pointer("pointermove", 0);
    pointer("pointerup", 0);
  }
  dragLeft();
  dragLeft();
  expect(card.animate).toHaveBeenCalledTimes(1);
  expect(ref.current?.run("secondary")).toBe(false);
  expect(decline).not.toHaveBeenCalled();
  act(() => motion.onfinish());
  expect(decline).toHaveBeenCalledOnce();
  dragLeft();
  view.unmount();
  expect(motion.cancel).toHaveBeenCalledTimes(2);
  expect(decline).toHaveBeenCalledOnce();
});

it("answers a chat reply with the secondary choice unless that choice is disabled", () => {
  const ref = createRef<ChatDecision>();
  const no = vi.fn();
  const view = render(
    <SwipeDecisionCard
      domain="calendar"
      title="Move lunch?"
      summary=""
      disabled={false}
      replyRef={ref}
      primary={{ label: "Yes", run: vi.fn() }}
      secondary={{ label: "No", run: no }}
    />,
  );
  let answered = false;
  act(() => {
    answered = ref.current?.run("secondary") ?? false;
  });
  expect(answered).toBe(true);
  expect(no).toHaveBeenCalledOnce();
  view.rerender(
    <SwipeDecisionCard
      domain="calendar"
      title="Move lunch?"
      summary=""
      disabled={false}
      replyRef={ref}
      primary={{ label: "Yes", run: vi.fn() }}
      secondary={{ label: "No", run: no, disabled: true }}
    />,
  );
  act(() => {
    answered = ref.current?.run("secondary") ?? true;
  });
  expect(answered).toBe(false);
  expect(no).toHaveBeenCalledOnce();
  expect(screen.getByRole("heading", { name: /Move lunch\?/ })).toBeTruthy();
});
