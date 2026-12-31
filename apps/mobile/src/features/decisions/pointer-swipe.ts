import type { RefObject } from "react";
import type { SwipeGesture } from "./card-swipe";

/** What a browser and the Mac app need besides touch. A phone has only fingers. */
export function usePointerSwipe(
  _card: RefObject<unknown>,
  _gesture: SwipeGesture | undefined,
): void {}
