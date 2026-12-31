import { type RefObject, useEffect } from "react";
import type { SwipeGesture } from "./card-swipe";

/** A trackpad never says when the fingers lift. This long without movement means they did. */
const rest = 160;
/** Movement that follows sooner than this still belongs to the swipe before it. */
const gap = 80;
/** After a pause that answered, the fingers may still be down and move on. */
const pausedGap = 500;

let lastWheel = 0;
let quiet = gap;
let stopSwallowing: (() => void) | undefined;
/**
 * A trackpad keeps sending movement after a throw. All of it belongs to the card that left, so none of
 * it may reach the next one, or one swipe would answer two questions.
 */
function swallowRest(since: number, until: number) {
  lastWheel = since;
  quiet = until;
  if (stopSwallowing) return;
  let timer: ReturnType<typeof setTimeout>;
  const swallow = (event: WheelEvent) => {
    if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
    // The event's own time, because a busy page can deliver a run of them late.
    if (event.timeStamp - lastWheel > quiet) return stopSwallowing?.();
    lastWheel = event.timeStamp;
    event.preventDefault();
    event.stopImmediatePropagation();
    wait();
  };
  const wait = () => {
    clearTimeout(timer);
    timer = setTimeout(() => stopSwallowing?.(), 1_000);
  };
  stopSwallowing = () => {
    clearTimeout(timer);
    window.removeEventListener("wheel", swallow, true);
    stopSwallowing = undefined;
  };
  window.addEventListener("wheel", swallow, { capture: true, passive: false });
  wait();
}

/**
 * Two fingers on a trackpad swipe a card like a finger on a phone does, and a card dragged with the
 * mouse isn't also clicked where the drag began.
 */
export function usePointerSwipe(card: RefObject<unknown>, gesture: SwipeGesture | undefined) {
  useEffect(() => {
    const node = card.current as HTMLElement | null;
    if (!node?.addEventListener || !gesture) return;
    let axis: "x" | "y" | "held" | undefined;
    let x = 0;
    let y = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const reset = () => {
      clearTimeout(timer);
      axis = undefined;
      x = 0;
      y = 0;
    };
    const wheel = (event: WheelEvent) => {
      // A pinch, a mouse wheel turned sideways with Shift, and a wheel that counts lines.
      if (event.ctrlKey || event.shiftKey || event.deltaMode !== 0) return;
      const sideways = Math.abs(event.deltaX) > Math.abs(event.deltaY);
      // Without natural scrolling the page moves against the fingers. The card always goes with them.
      const against =
        (event as { webkitDirectionInvertedFromDevice?: boolean })
          .webkitDirectionInvertedFromDevice === false;
      // One turn of a wheel is a single large step, which is not a swipe.
      x += Math.max(-60, Math.min(60, against ? event.deltaX : -event.deltaX));
      y += event.deltaY;
      if (!axis && Math.max(Math.abs(x), Math.abs(y)) > 6) {
        if (Math.abs(x) <= Math.abs(y) * 1.3) axis = "y";
        else axis = gesture.begin() ? "x" : "held";
      }
      // Otherwise the browser takes the same movement as a step back in its history.
      if (axis === "x" || axis === "held" || (!axis && sideways)) event.preventDefault();
      clearTimeout(timer);
      if (axis === "x") {
        gesture.move(x);
        // Far enough that it is meant, so it leaves without waiting for the fingers.
        if (Math.abs(x) >= Math.min(220, node.offsetWidth * 0.5)) {
          swallowRest(event.timeStamp, gap);
          const thrown = x;
          reset();
          gesture.release(thrown, Math.sign(thrown));
          return;
        }
      }
      timer = setTimeout(() => {
        const moved = axis === "x" ? x : undefined;
        reset();
        if (moved !== undefined && gesture.release(moved, 0))
          swallowRest(event.timeStamp, pausedGap);
      }, rest);
    };

    let from: number | undefined;
    const down = (event: PointerEvent) => {
      from = event.clientX;
    };
    const click = (event: MouseEvent) => {
      const start = from;
      from = undefined;
      // A keyboard press has no place, and counts no clicks.
      if (start === undefined || event.detail === 0 || Math.abs(event.clientX - start) <= 8) return;
      event.preventDefault();
      event.stopPropagation();
    };
    // A picture would otherwise be picked up as an image to drop elsewhere.
    const lift = (event: DragEvent) => event.preventDefault();

    // A finger in a browser scrolls the page up and down and leaves sideways to the card.
    node.style.touchAction = "pan-y";
    node.addEventListener("wheel", wheel, { passive: false });
    node.addEventListener("pointerdown", down, true);
    node.addEventListener("click", click, true);
    node.addEventListener("dragstart", lift);
    return () => {
      clearTimeout(timer);
      node.style.touchAction = "";
      node.removeEventListener("wheel", wheel);
      node.removeEventListener("pointerdown", down, true);
      node.removeEventListener("click", click, true);
      node.removeEventListener("dragstart", lift);
    };
  }, [card, gesture]);
}
