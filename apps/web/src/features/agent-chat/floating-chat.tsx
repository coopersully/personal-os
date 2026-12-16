import {
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

const defaults = { right: true, bottom: true, width: 344, height: 420 };
type Layout = typeof defaults;
const key = "agent-chat-floating-layout";
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function readLayout(): Layout {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null");
    if (
      typeof saved?.right === "boolean" &&
      typeof saved.bottom === "boolean" &&
      Number.isFinite(saved.width) &&
      Number.isFinite(saved.height)
    ) {
      return {
        right: saved.right,
        bottom: saved.bottom,
        width: clamp(saved.width, 288, 640),
        height: clamp(saved.height, 280, 840),
      };
    }
  } catch {
    /* Blocked or invalid preferences use the default corner. */
  }
  return defaults;
}

type Gesture = { kind: "move" | "resize"; id: number; x: number; y: number; rect: DOMRect };
export function useFloatingChat(pane: RefObject<HTMLElement | null>) {
  const [layout, setLayout] = useState(readLayout);
  const gesture = useRef<Gesture | null>(null);
  const { right, bottom, width, height } = layout;
  const from = useRef<DOMRect | null>(null);
  const snap = useRef<Animation | null>(null);
  useLayoutEffect(() => {
    const el = pane.current;
    const start = from.current;
    from.current = null;
    if (!el?.animate || !start || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
      return;
    const end = el.getBoundingClientRect();
    snap.current?.cancel();
    snap.current = el.animate(
      [{ translate: `${start.x - end.x}px ${start.y - end.y}px` }, { translate: "0px 0px" }],
      { duration: 190, easing: "cubic-bezier(.2,0,0,1)" },
    );
  });
  const commit = (next: Layout) => {
    setLayout(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* In-memory positioning still works. */
    }
  };
  function resize(rect: DOMRect, x: number, y: number) {
    return {
      ...layout,
      width: clamp(rect.width + (right ? -x : x), 288, Math.min(640, innerWidth - 32)),
      height: clamp(rect.height + (bottom ? -y : y), 280, Math.min(840, innerHeight - 32)),
    };
  }
  const release = useCallback(() => {
    gesture.current = null;
    const el = pane.current;
    if (!el) return;
    delete el.dataset.dragging;
    el.style.removeProperty("translate");
    el.style.removeProperty("--pip-width");
    el.style.removeProperty("--pip-height");
  }, [pane]);
  useLayoutEffect(() => {
    // A window switch can interrupt the drag before WebKit sends pointerup.
    const cancel = () => {
      if (gesture.current) release();
    };
    window.addEventListener("blur", cancel);
    window.addEventListener("nohmi-window-visible", cancel);
    return () => {
      window.removeEventListener("blur", cancel);
      window.removeEventListener("nohmi-window-visible", cancel);
    };
  }, [release]);
  function handle(kind: Gesture["kind"]) {
    return {
      onPointerDown(e: PointerEvent<HTMLButtonElement>) {
        const el = pane.current;
        if (!el || gesture.current || e.button !== 0 || !e.isPrimary) return;
        snap.current?.cancel();
        e.currentTarget.setPointerCapture(e.pointerId);
        gesture.current = {
          kind,
          id: e.pointerId,
          x: e.clientX,
          y: e.clientY,
          rect: el.getBoundingClientRect(),
        };
        el.dataset.dragging = kind;
      },
      onPointerMove(e: PointerEvent<HTMLButtonElement>) {
        const start = gesture.current;
        const el = pane.current;
        if (!el || !start || start.id !== e.pointerId) return;
        const x = e.clientX - start.x,
          y = e.clientY - start.y;
        if (kind === "move") {
          const dx = clamp(x, 8 - start.rect.left, innerWidth - 8 - start.rect.right);
          const dy = clamp(y, 8 - start.rect.top, innerHeight - 8 - start.rect.bottom);
          el.style.translate = `${dx}px ${dy}px`;
        } else {
          const next = resize(start.rect, x, y);
          el.style.setProperty("--pip-width", `${next.width}px`);
          el.style.setProperty("--pip-height", `${next.height}px`);
        }
      },
      onPointerUp(e: PointerEvent<HTMLButtonElement>) {
        const start = gesture.current;
        if (!start || start.id !== e.pointerId) return;
        const x = e.clientX - start.x,
          y = e.clientY - start.y;
        const moved = Math.abs(x) + Math.abs(y) >= 3;
        if (kind === "move" && moved) from.current = pane.current?.getBoundingClientRect() ?? null;
        release();
        if (!moved) return;
        commit(
          kind === "resize"
            ? resize(start.rect, x, y)
            : {
                ...layout,
                right: start.rect.left + start.rect.width / 2 + x >= innerWidth / 2,
                bottom: start.rect.top + start.rect.height / 2 + y >= innerHeight / 2,
              },
        );
      },
      onLostPointerCapture(e: PointerEvent<HTMLButtonElement>) {
        if (gesture.current?.id === e.pointerId) release();
      },
      onKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
        if (e.key === "Escape") {
          release();
          return;
        }
        const x = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
        const y = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
        if (!pane.current || (!x && !y)) return;
        e.preventDefault();
        if (kind === "move") from.current = pane.current.getBoundingClientRect();
        commit(
          kind === "move"
            ? { ...layout, right: x ? x > 0 : right, bottom: y ? y > 0 : bottom }
            : resize(pane.current.getBoundingClientRect(), 24 * x, 24 * y),
        );
      },
    };
  }
  return {
    corner: `${bottom ? "bottom" : "top"}-${right ? "right" : "left"}`,
    style: {
      width: `var(--pip-width,${width}px)`,
      height: `var(--pip-height,${height}px)`,
      left: right ? "auto" : "calc(var(--workspace-rail-width, 0px) + 16px)",
      right: right ? 16 : "auto",
      top: bottom ? "auto" : 16,
      bottom: bottom ? "var(--pip-inset, 16px)" : "auto",
      transformOrigin: `${right ? "right" : "left"} ${bottom ? "bottom" : "top"}`,
    },
    move: handle("move"),
    resize: handle("resize"),
  };
}
