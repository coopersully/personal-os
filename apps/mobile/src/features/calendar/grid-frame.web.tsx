import type { CalendarEvent, LocalDate } from "@personal-os/domain";
import { localDateToIso } from "@personal-os/domain";
import {
  type CSSProperties,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { localMinuteAt, occurrenceKey } from "./logic";
import { CalendarEventNavigation } from "./ui";

/** Week and Month own scrolling. Neither one sets a minimum bigger than the remaining pane. */
export function GridScroll({
  scroller,
  loading,
  children,
  style,
}: {
  scroller: React.RefObject<HTMLDivElement | null>;
  loading?: boolean;
  children: ReactNode;
  style: CSSProperties;
}) {
  return (
    <div
      ref={scroller}
      data-workspace-scroll=""
      aria-busy={loading || undefined}
      style={{
        flex: 1,
        minHeight: 0,
        minWidth: 0,
        overflow: "auto",
        overflowAnchor: "none",
        isolation: "isolate",
        ...style,
      }}
    >
      {children}
    </div>
  );
}

type GridPosition = {
  scope: string;
  x: number;
  y: number;
  occurrence: string;
  day: string;
  minute: number;
  comparison: string | null;
  overflow: string | null;
};

// Only a single return from detail, scoped to the viewer, session, view and exact range.
// Remember IDs and offsets only. A direct visit to any other range clears the pending return.
let pending: GridPosition | null = null;
export function useGridReturn(scope: string, timeZone: string, loading: boolean) {
  const open = useContext(CalendarEventNavigation);
  const scroller = useRef<HTMLDivElement>(null);
  const [saved] = useState(() => (pending?.scope === scope ? pending : null));
  const restoring = useRef(saved);
  useLayoutEffect(() => {
    pending = null;
    if (loading || !restoring.current || !scroller.current) return;
    const pos = restoring.current;
    const container = scroller.current;
    const restore = () => {
      if (!container.isConnected || pos.scope !== scope) return;
      const occurrence = Array.from(
        container.querySelectorAll<HTMLElement>("[data-grid-event]"),
      ).find((el) => el.dataset.gridEvent === pos.occurrence && el.dataset.day === pos.day);
      const slot = Array.from(container.querySelectorAll<HTMLElement>("[data-grid-slot]"))
        .filter((el) => el.dataset.day === pos.day)
        .sort(
          (a, b) =>
            Math.abs(Number(a.dataset.gridSlot) - pos.minute) -
            Math.abs(Number(b.dataset.gridSlot) - pos.minute),
        )[0];
      (occurrence ?? slot)?.focus({ preventScroll: true });
      container.scrollLeft = pos.x;
      container.scrollTop = pos.y;
      restoring.current = null;
    };
    // Let columns finish measuring and any overflow list remount before restoring focus.
    const frame = requestAnimationFrame(restore);
    return () => cancelAnimationFrame(frame);
  }, [loading, scope]);
  function openEvent(
    event: CalendarEvent,
    day: LocalDate,
    comparison: string | null = null,
    overflow: string | null = null,
  ) {
    const element = scroller.current;
    if (element)
      pending = {
        scope,
        x: element.scrollLeft,
        y: element.scrollTop,
        occurrence: occurrenceKey(event),
        day: localDateToIso(day),
        minute: localMinuteAt(new Date(event.startsAt), timeZone),
        comparison,
        overflow,
      };
    open(event);
  }
  return { openEvent, scroller, saved, restoring };
}
