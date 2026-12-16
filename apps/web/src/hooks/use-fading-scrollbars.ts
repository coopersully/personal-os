import { useEffect } from "react";

export function useFadingScrollbars() {
  useEffect(() => {
    const timers = new Map<HTMLElement, number>();
    function scroll(event: Event) {
      const element = event.target === document ? document.scrollingElement : event.target;
      if (!(element instanceof HTMLElement)) return;
      if (
        !document.documentElement.classList.contains("mac-glass") &&
        !element.matches(
          '[data-fading-scroll], .chat-scroll, html:has(.app-shell[data-workspace="today"])',
        )
      )
        return;
      element.dataset.scrolling = "";
      window.clearTimeout(timers.get(element));
      timers.set(
        element,
        window.setTimeout(() => {
          delete element.dataset.scrolling;
          timers.delete(element);
        }, 700),
      );
    }
    document.addEventListener("scroll", scroll, { capture: true, passive: true });
    return () => {
      document.removeEventListener("scroll", scroll, true);
      for (const [element, timer] of timers) {
        window.clearTimeout(timer);
        delete element.dataset.scrolling;
      }
    };
  }, []);
}
