import { type LocalDate, parseLocalDate } from "@personal-os/domain";
import { useEffect, useRef } from "react";
import { type GridView, isGridView, zoomedView } from "./phone-grid";

/** Trackpad travel, in pixels, that turns a page or changes the view. */
const swipeTravel = 80;
const pinchTravel = 30;
/** A swipe keeps gliding after the fingers leave; it has ended once it is quiet for this long. */
const quiet = 140;

/*
 * Each address is a new screen, so a turned page starts a new grid while the same swipe still
 * glides. What was travelled is kept here, where the next grid finds it.
 */
let travelled = { x: 0, pinch: 0 };
let last = 0;
let spent = false;

/** For tests: forgets a swipe that is still gliding. */
export const forgetGesture = () => {
  travelled = { x: 0, pinch: 0 };
  last = 0;
  spent = false;
};

/** WebKit, which the Mac app and Safari use, names a trackpad pinch itself. */
type PinchEvent = Event & { scale?: number };

/**
 * The trackpad on Day, Week and Month: a sideways swipe turns the page, and a pinch moves between
 * the three. Fingers apart look closer, at the day under the pointer.
 */
export function useGridGestures(
  /** Something inside the pane, or null until it is drawn. */
  pane: () => HTMLElement | null | undefined,
  ready: boolean,
  {
    view,
    step,
    zoom,
  }: {
    view: string;
    step: (direction: -1 | 1) => void;
    zoom: (view: GridView, day: LocalDate | null) => void;
  },
) {
  const latest = useRef({ view, step, zoom });
  latest.current = { view, step, zoom };
  const find = useRef(pane);
  find.current = pane;
  useEffect(() => {
    const element = find.current();
    if (!ready || !element) return;
    const zoomBy = (scale: number, target: EventTarget | null) => {
      const { view, zoom } = latest.current;
      if (!isGridView(view)) return;
      const next = zoomedView(view, scale);
      if (next === view) return;
      const under =
        scale > 1 && target instanceof Element
          ? target.closest<HTMLElement>("[data-zoom-day]")?.dataset.zoomDay
          : undefined;
      zoom(next, under ? parseLocalDate(under) : null);
    };
    const wheel = (event: WheelEvent) => {
      const pinching = event.ctrlKey;
      if (!isGridView(latest.current.view)) return;
      if (!pinching) {
        if (Math.abs(event.deltaX) <= Math.abs(event.deltaY) * 1.5) return;
        const scroller =
          event.target instanceof Element && event.target.closest("[data-workspace-scroll]");
        // A page too narrow for its days scrolls sideways to show them.
        if (!scroller || scroller.scrollWidth > scroller.clientWidth + 1) return;
      }
      event.preventDefault();
      const rested = event.timeStamp - last > quiet;
      last = event.timeStamp;
      if (rested) {
        travelled = { x: 0, pinch: 0 };
        spent = false;
      }
      if (spent) return;
      if (pinching) {
        travelled.pinch += event.deltaY;
        if (Math.abs(travelled.pinch) < pinchTravel) return;
        spent = true;
        zoomBy(travelled.pinch > 0 ? 0.5 : 2, event.target);
      } else {
        travelled.x += event.deltaX;
        if (Math.abs(travelled.x) < swipeTravel) return;
        spent = true;
        latest.current.step(travelled.x > 0 ? 1 : -1);
      }
    };
    const hold = (event: Event) => {
      if (isGridView(latest.current.view)) event.preventDefault();
    };
    const pinched = (event: PinchEvent) => {
      hold(event);
      zoomBy(event.scale ?? 1, event.target);
    };
    element.addEventListener("wheel", wheel, { passive: false });
    element.addEventListener("gesturestart", hold);
    element.addEventListener("gesturechange", hold);
    element.addEventListener("gestureend", pinched);
    return () => {
      element.removeEventListener("wheel", wheel);
      element.removeEventListener("gesturestart", hold);
      element.removeEventListener("gesturechange", hold);
      element.removeEventListener("gestureend", pinched);
    };
  }, [ready]);
}
