import { useEffect, useId, useRef, useState } from "react";
import type { BoardDrag } from "./board-drag";

/** Less than this is a click with an unsteady hand. */
const slack = 6;
const columnAt = (board: string, x: number, y: number) => {
  const { dataset } = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-column]") ?? {};
  // A page can show several boards, and a card belongs to its own.
  return dataset?.board === board ? (dataset.column ?? null) : null;
};

/**
 * Drags a card with a mouse or a pen. Pointer events and not the browser's own dragging, which the
 * Mac app keeps for files. A finger scrolls.
 */
export function useBoardDrag(onMove: (page: string, column: string) => void): BoardDrag {
  const [over, setOver] = useState<string | null>(null);
  const board = useId();
  const move = useRef(onMove);
  move.current = onMove;
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const start = (page: string, event: PointerEvent) => {
    if (event.button || event.pointerType === "touch") return;
    if ((event.target as HTMLElement).closest('[aria-haspopup], [aria-label^="Move "]')) return;
    stop.current?.();
    const card = event.currentTarget as HTMLElement;
    const from = { x: event.clientX, y: event.clientY };
    let ghost: HTMLElement | null = null;
    let at: string | null = null;
    const follow = (now: PointerEvent) => {
      const by = { x: now.clientX - from.x, y: now.clientY - from.y };
      if (!ghost) {
        if (Math.hypot(by.x, by.y) < slack) return;
        const rect = card.getBoundingClientRect();
        ghost = card.cloneNode(true) as HTMLElement;
        ghost.setAttribute("aria-hidden", "true");
        Object.assign(ghost.style, {
          position: "fixed",
          left: `${rect.left}px`,
          top: `${rect.top}px`,
          width: `${rect.width}px`,
          pointerEvents: "none",
          zIndex: "1000",
          boxShadow: "0 12px 32px rgba(0,0,0,.22)",
        });
        document.body.append(ghost);
        card.style.opacity = "0.35";
      }
      now.preventDefault();
      ghost.style.transform = `translate(${by.x}px, ${by.y}px) rotate(1.5deg)`;
      const next = columnAt(board, now.clientX, now.clientY);
      if (next !== at) setOver(next);
      at = next;
    };
    // The click that ends a drag would open the page.
    const swallow = (click: MouseEvent) => {
      click.preventDefault();
      click.stopPropagation();
    };
    const end = () => {
      window.removeEventListener("pointermove", follow);
      window.removeEventListener("pointerup", drop);
      window.removeEventListener("pointercancel", end);
      window.removeEventListener("keydown", cancel, true);
      ghost?.remove();
      card.style.opacity = "";
      setOver(null);
      stop.current = null;
    };
    const drop = () => {
      const dragged = !!ghost;
      const column = at;
      end();
      if (!dragged) return;
      window.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", swallow, true));
      if (column) move.current(page, column);
    };
    const cancel = (key: KeyboardEvent) => {
      if (key.key !== "Escape" || !ghost) return;
      key.stopPropagation();
      end();
    };
    window.addEventListener("pointermove", follow);
    window.addEventListener("pointerup", drop);
    window.addEventListener("pointercancel", end);
    window.addEventListener("keydown", cancel, true);
    stop.current = end;
  };
  return {
    over,
    column: (id) => ({ dataSet: { board, column: id } }),
    card: (page) => ({ onPointerDown: (event: PointerEvent) => start(page, event) }),
  };
}
