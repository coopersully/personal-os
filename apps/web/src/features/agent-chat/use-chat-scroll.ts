import { useLayoutEffect, useRef } from "react";

// Follow the tail until the reader scrolls away. Keep their place on prepend,
// including in WebKit where native scroll anchoring may be unavailable.
export function useChatScroll<T extends HTMLElement>(
  first?: string,
  last?: string,
  busy = false,
  target?: string,
) {
  const ref = useRef<T>(null);
  const pinned = useRef(true);
  const prior = useRef<{
    first?: string | undefined;
    last?: string | undefined;
    height: number;
    top: number;
    busy: boolean;
  }>(undefined);
  useLayoutEffect(() => {
    const view = ref.current;
    if (!view) return;
    let width = view.clientWidth;
    let height = view.clientHeight;
    const scroll = () => {
      // WebKit can report the old scroll position against the new viewport
      // before delivering ResizeObserver. That isn't a reader scrolling up.
      if (resize && height > 0 && (width !== view.clientWidth || height !== view.clientHeight))
        return;
      pinned.current = view.scrollHeight - view.clientHeight - view.scrollTop < 48;
      if (prior.current) prior.current.top = view.scrollTop;
    };
    view.addEventListener("scroll", scroll, { passive: true });
    const resize =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            width = view.clientWidth;
            height = view.clientHeight;
            if (!height || target) return;
            // Updating the offset doesn't resize the observed box. Apply it
            // before paint, including each frame of a dock transition.
            if (pinned.current) view.scrollTop = view.scrollHeight;
            if (prior.current) {
              prior.current.height = view.scrollHeight;
              prior.current.top = view.scrollTop;
            }
          })
        : undefined;
    resize?.observe(view);
    return () => {
      resize?.disconnect();
      view.removeEventListener("scroll", scroll);
    };
  }, [target]);
  useLayoutEffect(() => {
    const view = ref.current;
    if (!view) return;
    const old = prior.current;
    if (!target && last) {
      if (old?.first && old.first !== first && old.last === last) {
        view.scrollTop = old.top + view.scrollHeight - old.height;
      } else if (pinned.current && (!old?.last || old.last !== last || old.busy !== busy)) {
        if (
          old?.last &&
          view.scrollTo &&
          !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
        ) {
          view.scrollTo({ top: view.scrollHeight, behavior: "smooth" });
          if (old.last !== last) {
            const bubbles = view.querySelectorAll<HTMLElement>(".chat-bubble");
            const bubble = bubbles[bubbles.length - 1];
            bubble?.animate?.(
              [
                {
                  opacity: 0,
                  transform: "translateY(8px) scale(.96)",
                  transformOrigin: bubble.dataset.mine === "true" ? "bottom right" : "bottom left",
                },
                { opacity: 1, transform: "none" },
              ],
              { duration: 220, easing: "cubic-bezier(.2,0,0,1)" },
            );
          }
        } else view.scrollTop = view.scrollHeight;
      }
    }
    prior.current = { first, last, height: view.scrollHeight, top: view.scrollTop, busy };
  }, [first, last, busy, target]);
  return ref;
}
