import { useLayoutEffect, useRef, useState } from "react";

/**
 * Which of a page's several owners asks the question in front. It stays with the one being read
 * until that one has nothing left, so a refresh never puts another question under a finger that is
 * on its way to a button. `ready` is false while an owner that would come first is still loading.
 */
export function useFrontOwner<T extends string>(asking: readonly T[], ready: boolean) {
  const kept = useRef<T>(undefined);
  const front =
    kept.current !== undefined && asking.includes(kept.current)
      ? kept.current
      : ready
        ? asking[0]
        : undefined;
  // The last one shown, so the card of another owner comes forward in its place.
  const last = useRef<T>(undefined);
  const enters = last.current !== undefined && last.current !== front;
  useLayoutEffect(() => {
    kept.current = front;
    if (front !== undefined) last.current = front;
  }, [front]);
  const [, redraw] = useState(0);
  /** The person passed over everything the front one asks. */
  const pass = () => {
    kept.current = asking[(asking.indexOf(front as T) + 1) % asking.length];
    redraw((count) => count + 1);
  };
  return { front, enters, pass };
}
