import type { CalendarEvent } from "@personal-os/domain";
import { useLayoutEffect, useRef } from "react";
import type { shiftedEventTimes } from "./grid-logic";
import { type GridTheme, pill } from "./grid-style.web";

const explanations = {
  skipped: "The clock skips that time. You can move by the same number of minutes instead.",
  repeated: "The clock shows that time twice. Choose the start and end you want.",
  changed: "The clock changes during this move. Check the new time.",
};

export function MoveReviewDialog({
  t,
  event,
  review,
  timeZone,
  close,
}: {
  t: GridTheme;
  event: CalendarEvent;
  review: Extract<ReturnType<typeof shiftedEventTimes>, { review: string }>;
  timeZone: string;
  close: (times?: Pick<CalendarEvent, "startsAt" | "endsAt">) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal?.();
    return () => dialog?.close?.();
  }, []);
  const clock = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone,
    timeZoneName: "shortOffset",
  });
  return (
    <dialog
      ref={ref}
      aria-label="Review event move"
      onCancel={() => close()}
      style={{
        border: 0,
        borderRadius: 16,
        color: t.ink,
        background: t.canvas,
        width: 420,
        maxWidth: "90vw",
        boxSizing: "border-box",
      }}
    >
      <strong>Move {event.title}</strong>
      <p>{explanations[review.review]}</p>
      <div style={{ display: "grid", gap: 8 }}>
        <button type="button" style={pill(t)} onClick={() => close()}>
          Cancel
        </button>
        {review.choices.map((times) => {
          const shift = (Date.parse(times.startsAt) - Date.parse(event.startsAt)) / 60_000;
          return (
            <button
              key={times.startsAt}
              type="button"
              style={{ ...pill(t), paddingBlock: 10 }}
              onClick={() => close(times)}
            >
              {clock.format(new Date(times.startsAt))} – {clock.format(new Date(times.endsAt))}
              <br />
              {Math.abs(shift)} minutes {shift < 0 ? "earlier" : "later"}
            </button>
          );
        })}
      </div>
    </dialog>
  );
}
