import { useReducedMotion } from "motion/react";
import * as motion from "motion/react-m";
import {
  Children,
  isValidElement,
  type PointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "../../components/ui/context-menu.js";

const holdMs = 650;
const controls = 'a,button,input,textarea,select,iframe,[role="tab"],[contenteditable="true"]';

type Gesture = {
  tile: HTMLElement;
  key: string;
  pointer: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  scroll: number;
  timer: number;
  lifted: boolean;
};

function target(g: Gesture) {
  for (const el of document.elementsFromPoint(g.x, g.y)) {
    const tile = el.closest<HTMLElement>("[data-piece]");
    if (tile && tile !== g.tile) return tile.dataset.piece ?? "";
  }
  return "";
}

export function LandingGrid({ children }: { children: ReactNode }) {
  const pieces = new Map<string, ReactNode>();
  Children.forEach(children, (child) => {
    if (isValidElement(child) && child.key !== null) pieces.set(String(child.key), child);
  });
  const original = [...pieces.keys()];
  const [order, setOrder] = useState(original);
  const [locked, setLocked] = useState<string[]>([]);
  const [holding, setHolding] = useState<{ x: number; y: number } | null>(null);
  const [active, setActive] = useState("");
  const [over, setOver] = useState("");
  const gesture = useRef<Gesture | null>(null);
  const reduced = useReducedMotion();

  function sound(name: "release" | "seat" | "lock" | "unlock") {
    void new Audio("/brand/sounds/" + name + ".wav").play().catch(() => {});
  }
  const resetGesture = useCallback(() => {
    const g = gesture.current;
    if (!g) return;
    gesture.current = null;
    clearTimeout(g.timer);
    g.tile.style.removeProperty("--drag-x");
    g.tile.style.removeProperty("--drag-y");
    if (g.tile.hasPointerCapture(g.pointer)) g.tile.releasePointerCapture(g.pointer);
    setHolding(null);
    setActive("");
    setOver("");
  }, []);
  useEffect(() => {
    const cancel = () => resetGesture();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") cancel();
    };
    const touch = (e: TouchEvent) => {
      if (gesture.current?.lifted && e.cancelable) e.preventDefault();
    };
    window.addEventListener("blur", cancel);
    window.addEventListener("keydown", key);
    window.addEventListener("touchmove", touch, { passive: false });
    return () => {
      clearTimeout(gesture.current?.timer);
      window.removeEventListener("blur", cancel);
      window.removeEventListener("keydown", key);
      window.removeEventListener("touchmove", touch);
    };
  }, [resetGesture]);
  useEffect(() => {
    if (!active) return;
    let frame = 0;
    const tick = () => {
      const g = gesture.current;
      if (!g) return;
      const edge = 64;
      if (g.y < edge) window.scrollBy(0, -Math.ceil((edge - g.y) / 7));
      if (g.y > innerHeight - edge) window.scrollBy(0, Math.ceil((g.y - innerHeight + edge) / 7));
      g.tile.style.setProperty("--drag-x", g.x - g.startX + "px");
      g.tile.style.setProperty("--drag-y", g.y - g.startY + window.scrollY - g.scroll + "px");
      const next = target(g);
      setOver(locked.includes(next) ? "" : next);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [active, locked]);

  function begin(e: PointerEvent<HTMLElement>, key: string) {
    if (
      gesture.current ||
      !e.isPrimary ||
      e.button !== 0 ||
      locked.includes(key) ||
      (e.target as Element).closest(controls)
    )
      return;
    const tile = e.currentTarget;
    const g: Gesture = {
      tile,
      key,
      pointer: e.pointerId,
      startX: e.clientX,
      x: e.clientX,
      startY: e.clientY,
      y: e.clientY,
      scroll: window.scrollY,
      timer: 0,
      lifted: false,
    };
    gesture.current = g;
    tile.setPointerCapture(e.pointerId);
    setHolding({ x: g.x, y: g.y });
    g.timer = window.setTimeout(() => {
      g.lifted = true;
      setHolding(null);
      setActive(key);
      sound("release");
    }, holdMs);
  }
  function swap(a: string, b: string | undefined) {
    if (!b || a === b || locked.includes(a) || locked.includes(b)) return;
    setOrder((list) => list.map((key) => (key === a ? b : key === b ? a : key)));
  }
  function sort(mode: "name" | "size") {
    const free = order
      .filter((key) => !locked.includes(key))
      .sort((a, b) =>
        mode === "name"
          ? a.localeCompare(b)
          : span(b) - span(a) || original.indexOf(a) - original.indexOf(b),
      );
    let index = 0;
    setOrder(order.map((key) => (locked.includes(key) ? key : (free[index++] ?? key))));
    sound("seat");
  }
  function span(key: string) {
    const node = pieces.get(key);
    const style = isValidElement<{ className?: string }>(node) ? (node.props.className ?? "") : "";
    return style.includes("site-step") ? 2 : style.includes("site-policy") ? 3 : 6;
  }
  return (
    <div className="landing-grid" data-dragging={active || undefined}>
      {order.map((key) => (
        <ContextMenu
          key={key}
          onOpenChange={(open) => {
            if (open) resetGesture();
          }}
        >
          <ContextMenuTrigger
            asChild
            onPointerDown={(e) => {
              // Touch holds belong to pickup. Scrolling remains native until the hold completes.
              if (
                e.pointerType === "touch" &&
                !locked.includes(key) &&
                !(e.target as Element).closest(controls)
              )
                e.preventDefault();
            }}
          >
            <motion.div
              layout={!reduced}
              transition={{ type: "spring", stiffness: 440, damping: 36 }}
              className="landing-piece"
              data-piece={key}
              data-span={span(key)}
              data-lifted={active === key || undefined}
              data-drop={over === key || undefined}
              tabIndex={0}
              role="group"
              aria-label={key}
              onKeyDown={(e) => {
                if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
                  e.preventDefault();
                  const box = e.currentTarget.getBoundingClientRect();
                  e.currentTarget.dispatchEvent(
                    new MouseEvent("contextmenu", {
                      bubbles: true,
                      clientX: Math.min(innerWidth - 24, Math.max(24, box.left + 24)),
                      clientY: Math.min(innerHeight - 24, Math.max(24, box.top + 24)),
                    }),
                  );
                }
              }}
              onDragStart={(e) => e.preventDefault()}
              onPointerDown={(e) => begin(e, key)}
              onPointerMove={(e) => {
                const g = gesture.current;
                if (!g || e.pointerId !== g.pointer) return;
                g.x = e.clientX;
                g.y = e.clientY;
                if (!g.lifted && Math.hypot(g.x - g.startX, g.y - g.startY) > 8) resetGesture();
              }}
              onLostPointerCapture={resetGesture}
              onPointerCancel={resetGesture}
              onPointerUp={(e) => {
                const g = gesture.current;
                if (!g || g.pointer !== e.pointerId) return;
                if (g.lifted) {
                  g.x = e.clientX;
                  g.y = e.clientY;
                  swap(key, target(g));
                  sound("seat");
                }
                resetGesture();
              }}
            >
              <div className="landing-piece-content">{pieces.get(key)}</div>
            </motion.div>
          </ContextMenuTrigger>
          <ContextMenuContent>
            <ContextMenuItem
              onSelect={() => {
                const wasLocked = locked.includes(key);
                setLocked(wasLocked ? locked.filter((k) => k !== key) : [...locked, key]);
                sound(wasLocked ? "unlock" : "lock");
              }}
            >
              {locked.includes(key) ? "Unlock block" : "Lock block"}
            </ContextMenuItem>
            <ContextMenuItem
              disabled={
                locked.includes(key) ||
                !order.slice(0, order.indexOf(key)).some((k) => !locked.includes(k))
              }
              onSelect={() => {
                swap(
                  key,
                  order
                    .slice(0, order.indexOf(key))
                    .reverse()
                    .find((k) => !locked.includes(k)),
                );
                sound("seat");
              }}
            >
              Move earlier
            </ContextMenuItem>
            <ContextMenuItem
              disabled={
                locked.includes(key) ||
                !order.slice(order.indexOf(key) + 1).some((k) => !locked.includes(k))
              }
              onSelect={() => {
                swap(
                  key,
                  order.slice(order.indexOf(key) + 1).find((k) => !locked.includes(k)),
                );
                sound("seat");
              }}
            >
              Move later
            </ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem onSelect={() => sort("name")}>Sort by name</ContextMenuItem>
            <ContextMenuItem onSelect={() => sort("size")}>Sort by size</ContextMenuItem>
            <ContextMenuItem
              onSelect={() => {
                setOrder(original);
                setLocked([]);
                sound("seat");
              }}
            >
              Reset grid
            </ContextMenuItem>
          </ContextMenuContent>
        </ContextMenu>
      ))}
      {holding && (
        <div
          aria-hidden="true"
          className="landing-hold-ring"
          style={{ left: holding.x, top: holding.y, animationDuration: holdMs + "ms" }}
        />
      )}
    </div>
  );
}
