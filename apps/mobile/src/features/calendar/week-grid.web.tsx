import { calendarDropMinute, calendarSnapMinutes } from "@personal-os/client-features/calendar";
import type { CalendarEvent, LocalDate } from "@personal-os/domain";
import { localDateAt, localDateToIso, sameLocalDate } from "@personal-os/domain";
import {
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { actionToast } from "../../components/action-toast";
import { comparisonRail, comparisonZones } from "./comparison-rail";
import { leastEventMinutes } from "./day-timeline";
import { GridScroll, useGridReturn } from "./grid-frame.web";
import {
  canMoveOnGrid,
  canResizeOnGrid,
  gridDayLabel,
  localDaysBetween,
  placeTimelineEvents,
  resizedEventTimes,
  shiftedEventTimes,
} from "./grid-logic";
import { dayMark, type GridTheme, option, reset, todayWash } from "./grid-style.web";
import { LaneLabel } from "./lane-label.web";
import {
  dayEvents,
  eventOccursOnDay,
  eventTimeLabel,
  formatDay,
  formatHour,
  localMinuteAt,
  occurrenceKey,
  overlapsAnother,
} from "./logic";
import { MoveReviewDialog } from "./move-review.web";
import { drawnTime } from "./phone-grid";
import { QuickAdd } from "./quick-add.web";
import { type CalendarsById, eventColor, nowColor } from "./ui";

export const hourHeight = 48;
const gutter = 56;
const dragThreshold = 4;
const hours = Array.from({ length: 24 }, (_, hour) => hour);

type Move = (event: CalendarEvent, times: Pick<CalendarEvent, "startsAt" | "endsAt">) => void;
type Drag = {
  event: CalendarEvent;
  /** The day and drawn start of the segment that was picked up. */
  day: LocalDate;
  start: number;
  pointerId: number;
  x: number;
  y: number;
  /** Minutes between the pointer and the event's start when it was picked up. */
  grab: number;
  /** The bottom edge was picked up, which changes how long the event lasts. */
  end?: { was: number; at: number };
  moved: boolean;
  target: { dayIndex: number; minute: number } | null;
};

/** "10:30 AM" for a minute of the day. */
function formatClock(minute: number) {
  const hour = Math.floor(minute / 60);
  const clock = `${hour % 12 === 0 ? 12 : hour % 12}:${String(minute % 60).padStart(2, "0")}`;
  return `${clock} ${hour < 12 ? "AM" : "PM"}`;
}

function minuteNow(timeZone: string, now: Date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      hourCycle: "h23",
      minute: "numeric",
      timeZone,
    })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  );
  return Number(parts.hour) * 60 + Number(parts.minute);
}

/**
 * The timeline of a week, or of one day under a strip of its week: a day header row, an all-day row and a scrolling 24-hour timeline. A
 * writable timed event moves by dragging it to another time or day, or with Alt and the arrow
 * keys (15 minutes up or down, a day left or right), and its bottom edge drags to change how long it
 * lasts. A click on an empty slot, or a drag down it, draws a new event with a quick box beside it;
 * a compact page opens the full editor instead.
 */
export function WeekGrid({
  scope,
  compact,
  t,
  days,
  strip,
  due,
  options,
  today,
  anchor,
  events,
  loading,
  timeZone,
  calendars,
  follow,
  showDay,
  create,
  quick,
  usual,
  move,
}: {
  scope: string;
  compact: boolean;
  t: GridTheme;
  days: LocalDate[];
  /** Day's own week, drawn where Week draws its days, so the header holds still between them. */
  strip?: LocalDate[] | undefined;
  /** Tasks and reminders due on Day's one day, which last no time and so sit with all day. */
  due: { count: number; open: boolean; toggle: () => void };
  /** The toolbar's place for the time zone choice. */
  options: HTMLElement | null;
  today: LocalDate;
  anchor: LocalDate;
  events: CalendarEvent[];
  loading: boolean;
  timeZone: string;
  calendars: CalendarsById;
  follow: boolean;
  showDay: (day: LocalDate) => void;
  create: (day: LocalDate, minute?: number) => void;
  /** New events are drawn and named in place. */
  quick: boolean;
  /** The usual length of a new event, in minutes. */
  usual: number;
  move: Move;
}) {
  const { openEvent, scroller, saved, restoring } = useGridReturn(scope, timeZone, loading);
  const [comparisonZone, setComparisonZone] = useState<string | null>(saved?.comparison ?? null);
  const comparisons = useMemo(
    () => (comparisonZone ? days.map((day) => comparisonRail(day, timeZone, comparisonZone)) : []),
    [days, timeZone, comparisonZone],
  );
  const comparisonWidth = comparisonZone ? 150 : 0;
  // Two separately named half-hour targets retain a 48px hit area while comparison is shown.
  // Hours grow until midnight reaches the bottom of a tall page, so the grid never stops short.
  const [fill, setFill] = useState(0);
  const rowHeight = Math.max(comparisonZone ? hourHeight * 2 : hourHeight, fill);
  const head = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const pane = scroller.current;
    if (!pane) return;
    const measure = () =>
      setFill(Math.max(0, (pane.clientHeight - (head.current?.offsetHeight ?? 0)) / 24));
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(pane);
    if (head.current) observer.observe(head.current);
    return () => observer.disconnect();
  }, [scroller]);
  const columns = useRef<(HTMLElement | null)[]>([]);
  const dragging = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const [review, setReview] = useState<{
    event: CalendarEvent;
    move: Extract<ReturnType<typeof shiftedEventTimes>, { review: string }>;
  } | null>(null);
  const requestMove = (event: CalendarEvent, days: number, minutes: number) => {
    const result = shiftedEventTimes(event, timeZone, days, minutes);
    if ("review" in result) setReview({ event, move: result });
    else move(event, result);
  };
  const [preview, setPreview] = useState<Drag | null>(null);
  /** A new event being drawn, and then, once `open`, named in its quick box. */
  const [drawn, setDrawn] = useState<{
    dayIndex: number;
    start: number;
    end: number;
    open: boolean;
  } | null>(null);
  const drawing = useRef<{ pointerId: number; dayIndex: number; from: number } | null>(null);
  /** An event that may already have been sent keeps its box until it is settled. */
  const held = useRef(false);
  const drewSlot = useRef(false);
  const startDrawing = (dayIndex: number, e: PointerEvent<HTMLElement>) => {
    // A finger scrolls the hours; a mouse or a pencil draws on them.
    if (!quick || held.current || e.button !== 0 || e.pointerType === "touch") return;
    if (!(e.target as HTMLElement).closest("[data-grid-slot]")) return;
    drawing.current = {
      pointerId: e.pointerId,
      dayIndex,
      from: e.clientY - e.currentTarget.getBoundingClientRect().top,
    };
  };
  const keepDrawing = (e: PointerEvent<HTMLElement>) => {
    const draw = drawing.current;
    if (!draw || draw.pointerId !== e.pointerId) return;
    const to = e.clientY - e.currentTarget.getBoundingClientRect().top;
    if (!drewSlot.current) {
      if (Math.abs(to - draw.from) < 8) return;
      drewSlot.current = true;
      e.currentTarget.setPointerCapture?.(e.pointerId);
    }
    setDrawn({
      dayIndex: draw.dayIndex,
      ...drawnTime(draw.from, to, rowHeight, usual),
      open: false,
    });
  };
  const endDrawing = (e: PointerEvent<HTMLElement>, cancelled = false) => {
    if (drawing.current?.pointerId !== e.pointerId) return;
    drawing.current = null;
    if (!drewSlot.current) return;
    // The click that follows belongs to the drag, not to the slot it ended on.
    setTimeout(() => {
      drewSlot.current = false;
    }, 0);
    setDrawn((current) => (cancelled || !current ? null : { ...current, open: true }));
  };
  const pickSlot = (day: LocalDate, dayIndex: number, minute: number) => {
    if (drewSlot.current || held.current) return;
    if (!quick) return create(day, minute);
    setDrawn({ dayIndex, start: minute, end: Math.min(1440, minute + usual), open: true });
  };
  const closeQuick = () => {
    const slot = drawn && days[drawn.dayIndex];
    setDrawn(null);
    if (!slot || !drawn) return;
    scroller.current
      ?.querySelector<HTMLElement>(
        `[data-grid-slot="${Math.floor(drawn.start / 60) * 60}"][data-day="${localDateToIso(slot)}"]`,
      )
      ?.focus({ preventScroll: true });
  };
  // The drawn width of one day column; lanes narrower than minLaneWidth are capped.
  const [columnWidth, setColumnWidth] = useState(96);
  const [focusedEventId, setFocusedEventId] = useState<string | null>(null);
  const [openChip, setOpenChip] = useState<string | null>(saved?.overflow ?? null);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const single = days.length === 1;
  const todayIndex = days.findIndex((day) => sameLocalDate(day, today));
  const nowMinute = minuteNow(timeZone, now);
  const firstDay = days[0] ? localDateToIso(days[0]) : "";
  // Paging replaces the day columns, so the observer follows the week's current first column.
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-run when the drawn columns change
  useLayoutEffect(() => {
    const first = columns.current[0];
    if (!first) return;
    const measure = () => {
      if (first.clientWidth > 0) setColumnWidth(first.clientWidth);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(first);
    return () => observer.disconnect();
  }, [firstDay, days.length]);
  // Opens on the current time when this week has today and following is on, else at 8 AM. Only
  // when the week changes: the clock ticking never scrolls the page under the reader.
  const openingMinute = useRef(0);
  const scrollDay = useRef<string | null>(null);
  const scrollMinute = useRef<number | null>(null);
  const changeComparison = (zone: string | null) => {
    // Capture before shrinking the DOM, where the browser could clamp scrollTop.
    if (!!zone !== !!comparisonZone && scroller.current)
      scrollMinute.current = (scroller.current.scrollTop / rowHeight) * 60;
    setComparisonZone(zone);
  };
  const anchorIndex = useRef(0);
  anchorIndex.current = Math.max(
    0,
    days.findIndex((day) => sameLocalDate(day, anchor)),
  );
  openingMinute.current = todayIndex >= 0 && follow ? Math.max(0, nowMinute - 90) : 8 * 60;
  useLayoutEffect(() => {
    const container = scroller.current;
    if (!container || !firstDay) return;
    const minute = scrollDay.current !== firstDay ? openingMinute.current : scrollMinute.current;
    if (!restoring.current && minute !== null) container.scrollTop = (minute / 60) * rowHeight;
    // A narrow page shows a few days at a time: start at the one being looked at, not at Sunday.
    if (!restoring.current && scrollDay.current !== firstDay) {
      const column = columns.current[anchorIndex.current]?.parentElement;
      if (column)
        container.scrollLeft +=
          column.getBoundingClientRect().left - container.getBoundingClientRect().left - gutter;
    }
    scrollDay.current = firstDay;
    scrollMinute.current = null;
  }, [firstDay, rowHeight, restoring, scroller]);
  const perDay = useMemo(
    () => days.map((day) => dayEvents(events, day, timeZone, leastEventMinutes)),
    [days, events, timeZone],
  );
  const heads = strip ?? days;
  // A page beside an open chat still fits the whole week; a phone shows a few readable days.
  const dayWidth = compact ? 96 : 76;
  const template = `${gutter}px repeat(${days.length}, minmax(${dayWidth + comparisonWidth}px, 1fr))`;

  const target = (clientX: number, clientY: number, grab: number) => {
    const dayIndex = columns.current.findIndex((column) => {
      if (!column) return false;
      const rect = column.getBoundingClientRect();
      return clientX >= rect.left && clientX < rect.right;
    });
    const column = columns.current[dayIndex];
    if (dayIndex < 0 || !column) return null;
    const top = column.getBoundingClientRect().top;
    return {
      dayIndex,
      minute: calendarDropMinute(clientY - top - (grab / 60) * rowHeight, rowHeight),
    };
  };
  const startDrag = (
    event: CalendarEvent,
    day: LocalDate,
    start: number,
    e: PointerEvent<HTMLElement>,
    end?: Drag["end"],
  ) => {
    if (e.button !== 0 || !canMoveOnGrid(event, calendars.get(event.calendarId))) return;
    const column = e.currentTarget.closest("section");
    const top = column?.getBoundingClientRect().top ?? 0;
    const pointerMinute = ((e.clientY - top) / rowHeight) * 60;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragging.current = {
      event,
      day,
      start,
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      grab: pointerMinute - (end?.was ?? start),
      ...(end && { end }),
      moved: false,
      target: null,
    };
  };
  const continueDrag = (e: PointerEvent<HTMLButtonElement>) => {
    const drag = dragging.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < dragThreshold) return;
    drag.moved = true;
    if (drag.end) {
      const top = e.currentTarget.closest("section")?.getBoundingClientRect().top ?? 0;
      const at = ((e.clientY - top) / rowHeight) * 60 - drag.grab;
      const snapped = Math.round(at / calendarSnapMinutes) * calendarSnapMinutes;
      drag.end = {
        ...drag.end,
        at: Math.min(1440, Math.max(drag.start + calendarSnapMinutes, snapped)),
      };
      setPreview({ ...drag });
      return;
    }
    drag.target = target(e.clientX, e.clientY, drag.grab);
    setPreview({ ...drag });
  };
  const endDrag = (e: PointerEvent<HTMLButtonElement>, cancelled = false) => {
    const drag = dragging.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragging.current = null;
    setPreview(null);
    // A cancelled pointer is followed by no click, so nothing is left to swallow the next one.
    if (cancelled || !drag.moved) {
      suppressClick.current = false;
      return;
    }
    suppressClick.current = true;
    if (drag.end) {
      const by = drag.end.at - drag.end.was;
      if (by) resize(drag.event, by);
      return;
    }
    const day = drag.target && days[drag.target.dayIndex];
    if (!drag.target || !day) return;
    // The segment moved by this much; the event moves by the same from its real start.
    requestMove(drag.event, localDaysBetween(drag.day, day), drag.target.minute - drag.start);
  };
  const resize = (event: CalendarEvent, minutes: number) => {
    const times = resizedEventTimes(event, calendars.get(event.calendarId), timeZone, minutes);
    if (times) move(event, times);
    else refuseResize();
  };
  const keyMove = (event: CalendarEvent, day: LocalDate, e: KeyboardEvent) => {
    if (!e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.shiftKey) {
      if (!["ArrowUp", "ArrowDown"].includes(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
      const times = !sameLocalDate(day, localDateAt(new Date(event.startsAt), timeZone))
        ? null
        : resizedEventTimes(
            event,
            calendars.get(event.calendarId),
            timeZone,
            e.key === "ArrowDown" ? calendarSnapMinutes : -calendarSnapMinutes,
          );
      if (e.repeat) return;
      if (times) move(event, times);
      else refuseResize();
      return;
    }
    const shift = {
      ArrowUp: [0, -calendarSnapMinutes],
      ArrowDown: [0, calendarSnapMinutes],
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
    }[e.key];
    if (!shift || !canMoveOnGrid(event, calendars.get(event.calendarId))) return;
    e.preventDefault();
    e.stopPropagation();
    const [days, minutes] = shift as [number, number];
    if (!e.repeat) requestMove(event, days, minutes);
  };

  const zoneChoice = (
    <fieldset
      aria-label="Comparison time rail"
      style={{
        border: 0,
        margin: 0,
        minWidth: 0,
        display: "flex",
        flexShrink: 0,
        gap: 8,
        alignItems: "center",
        padding: 0,
        color: t.ink,
      }}
    >
      {comparisonZone ? (
        <>
          <label
            style={{
              display: "flex",
              minWidth: 0,
              flex: compact ? "1 1 110px" : undefined,
              alignItems: "center",
              gap: 8,
            }}
          >
            {!compact && "Comparison zone"}
            <select
              aria-label="Comparison rail zone"
              value={comparisonZone}
              style={{ minWidth: 0, minHeight: 36, maxWidth: 220, font: "inherit", fontSize: 14 }}
              onChange={(event) => changeComparison(event.target.value)}
            >
              {comparisonZones.map((zone) => (
                <option
                  key={zone.value}
                  value={zone.value}
                >{`${zone.label} · ${zone.value}`}</option>
              ))}
            </select>
          </label>
          <button type="button" style={option(t)} onClick={() => changeComparison(null)}>
            Remove comparison
          </button>
        </>
      ) : (
        <button
          type="button"
          style={option(t)}
          onClick={() =>
            changeComparison(timeZone === "Europe/London" ? "America/New_York" : "Europe/London")
          }
        >
          Add comparison zone
        </button>
      )}
      {comparisonZone && !compact && (
        <span
          style={{ fontSize: 12 }}
        >{`Home zone: ${timeZone}. Event times stay in the home zone.`}</span>
      )}
    </fieldset>
  );

  return (
    <>
      {review && (
        <MoveReviewDialog
          t={t}
          timeZone={timeZone}
          review={review.move}
          event={review.event}
          close={(times) => {
            setReview(null);
            if (times) move(review.event, times);
          }}
        />
      )}
      {options ? createPortal(zoneChoice, options) : zoneChoice}
      <GridScroll
        scroller={scroller}
        loading={loading}
        style={{
          scrollPaddingLeft: gutter,
          scrollPaddingTop: compact ? 66 : 90,
          borderRadius: 12,
          backgroundColor: t.canvas,
        }}
      >
        <div
          style={{
            display: "grid",
            gridTemplateColumns: template,
            minWidth: gutter + days.length * (dayWidth + comparisonWidth),
          }}
        >
          <div
            ref={head}
            style={{
              position: "sticky",
              top: 0,
              zIndex: 8,
              gridColumn: "1 / -1",
              display: "grid",
              gridTemplateColumns: template,
              backgroundColor: t.canvas,
              borderBottom: `1px solid ${t.line}`,
            }}
          >
            <div
              style={{
                display: "grid",
                gridColumn: "1 / -1",
                gridTemplateColumns: strip
                  ? `${gutter}px repeat(${strip.length}, minmax(0, 1fr))`
                  : template,
              }}
            >
              <div
                aria-hidden="true"
                style={{ position: "sticky", left: 0, zIndex: 1, backgroundColor: t.canvas }}
              />
              {heads.map((day) => {
                const isToday = sameLocalDate(day, today);
                const selected = strip ? sameLocalDate(day, anchor) : isToday;
                // Kept events belong to the week before, so they cannot mark this one's days.
                const busy =
                  !!strip &&
                  !loading &&
                  events.some((event) => eventOccursOnDay(event, day, timeZone));
                return (
                  <div
                    key={`head-${localDateToIso(day)}`}
                    style={{
                      display: "flex",
                      flexDirection: compact && !strip ? "row" : "column",
                      justifyContent: "center",
                      alignItems: "center",
                      gap: 2,
                      padding: compact ? "2px 0" : "6px 0",
                      backgroundColor: isToday && !single ? todayWash(t) : undefined,
                    }}
                  >
                    <span
                      style={{
                        color: isToday ? t.tint : t.secondary,
                        fontSize: 12,
                        lineHeight: "16px",
                        fontWeight: isToday ? 700 : 400,
                      }}
                    >
                      {isToday && !compact
                        ? `${formatDay(day, "weekday")} · Today`
                        : formatDay(day, "weekday")}
                    </span>
                    <button
                      type="button"
                      aria-label={`View ${gridDayLabel(day)}${busy ? ", has events" : ""}`}
                      aria-current={isToday ? "date" : undefined}
                      aria-pressed={strip ? selected : undefined}
                      onClick={() => showDay(day)}
                      style={{
                        ...reset,
                        position: "relative",
                        width: 32,
                        height: 32,
                        borderRadius: 16,
                        textAlign: "center",
                        fontSize: 16,
                        ...dayMark(t, { today: isToday, selected }),
                      }}
                    >
                      {day.day}
                      {busy && !selected && (
                        <span
                          aria-hidden="true"
                          style={{
                            position: "absolute",
                            left: 14,
                            bottom: 1,
                            width: 4,
                            height: 4,
                            borderRadius: 2,
                            backgroundColor: isToday ? "transparent" : t.secondary,
                          }}
                        />
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
            <div
              style={{
                position: "sticky",
                left: 0,
                zIndex: 1,
                backgroundColor: t.canvas,
                color: t.secondary,
                fontSize: 11,
                padding: "4px 6px",
              }}
            >
              All day
            </div>
            {days.map((day, index) => (
              <ul
                key={`all-${localDateToIso(day)}`}
                aria-label={`${formatDay(day)} all-day events`}
                style={{
                  listStyle: "none",
                  maxHeight: compact ? 50 : 95,
                  overflowY: "auto",
                  margin: 0,
                  padding: "2px 2px 6px",
                  display: "flex",
                  flexDirection: "column",
                  gap: 2,
                  backgroundColor: index === todayIndex && !single ? todayWash(t) : undefined,
                }}
              >
                {due.count > 0 && (
                  <li>
                    <button
                      type="button"
                      aria-expanded={due.open}
                      onClick={due.toggle}
                      style={{
                        ...reset,
                        display: "block",
                        width: "100%",
                        borderRadius: 6,
                        padding: "1px 6px",
                        fontSize: 12,
                        lineHeight: "18px",
                        color: t.ink,
                        backgroundColor: t.surface,
                      }}
                    >
                      {`${due.count} due, ${due.open ? "hide" : "show"}`}
                    </button>
                  </li>
                )}
                {perDay[index]?.allDay.map((event) => (
                  <li key={occurrenceKey(event)}>
                    <EventChip
                      t={t}
                      event={event}
                      day={day}
                      timeZone={timeZone}
                      calendars={calendars}
                      open={() => openEvent(event, day, comparisonZone)}
                    />
                  </li>
                ))}
              </ul>
            ))}
          </div>
          <div
            data-testid="calendar-home-time-rail"
            aria-hidden="true"
            style={{
              position: "sticky",
              left: 0,
              zIndex: 7,
              backgroundColor: t.canvas,
              height: 24 * rowHeight,
            }}
          >
            {comparisonZone
              ? hours.flatMap((hour) =>
                  [0, 30].map((half) => (
                    <span
                      key={`${hour}/${half}`}
                      style={{
                        position: "absolute",
                        top: (hour + half / 60) * rowHeight,
                        right: 8,
                        color: t.secondary,
                        fontSize: 11,
                      }}
                    >{`${String(hour).padStart(2, "0")}:${String(half).padStart(2, "0")}`}</span>
                  )),
                )
              : hours.map((hour) =>
                  hour === 0 ||
                  // The time now takes the place of an hour it would print over.
                  (todayIndex >= 0 &&
                    (Math.abs(hour * 60 - nowMinute) / 60) * rowHeight < 13) ? null : (
                    <span
                      key={hour}
                      style={{
                        position: "absolute",
                        top: hour * rowHeight - 7,
                        right: 8,
                        color: t.secondary,
                        fontSize: 11,
                      }}
                    >
                      {formatHour(hour)}
                    </span>
                  ),
                )}
            {!comparisonZone && todayIndex >= 0 && (
              <span
                style={{
                  position: "absolute",
                  top: (nowMinute / 60) * rowHeight - 7,
                  right: 8,
                  color: nowColor,
                  fontSize: 11,
                  fontWeight: 700,
                  whiteSpace: "nowrap",
                }}
              >
                {formatClock(nowMinute).replace(/ [AP]M$/, "")}
              </span>
            )}
          </div>
          {days.map((day, dayIndex) => {
            const { placed, chips } = placeTimelineEvents(
              perDay[dayIndex]?.timed ?? [],
              columnWidth,
              focusedEventId,
            );
            const isToday = dayIndex === todayIndex;
            const dropping = preview?.target?.dayIndex === dayIndex ? preview : null;
            return (
              <div key={`rail-day-${localDateToIso(day)}`} style={{ position: "relative" }}>
                {comparisonZone && (
                  <aside
                    aria-label={`${comparisonZones.find((zone) => zone.value === comparisonZone)?.label ?? comparisonZone} comparison for home date ${localDateToIso(day)}`}
                    style={{
                      position: "absolute",
                      left: 0,
                      top: 0,
                      width: comparisonWidth,
                      height: 24 * rowHeight,
                      borderLeft: `1px solid ${t.line}`,
                      color: t.secondary,
                    }}
                  >
                    {comparisons[dayIndex]?.flatMap((row) =>
                      row.halves.map((half) => (
                        <div
                          key={`${row.hour}/${half.minute}`}
                          role="note"
                          aria-label={half.label}
                          title={half.label}
                          style={{
                            position: "absolute",
                            top: (row.hour + half.minute / 60) * rowHeight,
                            left: 4,
                            right: 4,
                            height: rowHeight / 2,
                            fontSize: 12,
                            lineHeight: "14px",
                            whiteSpace: "nowrap",
                          }}
                        >
                          <div>{`Home ${String(row.hour).padStart(2, "0")}:${String(half.minute).padStart(2, "0")}`}</div>
                          {half.readings.length ? (
                            half.readings.map((reading, index) => (
                              <div key={`${reading.date}/${reading.clock}`}>
                                {`${half.readings.length > 1 ? (index === 0 ? "First " : "Second ") : ""}${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(reading.date.slice(5, 7)) - 1]} ${Number(reading.date.slice(8))} · ${reading.clock.slice(0, 5)}`}
                              </div>
                            ))
                          ) : (
                            <div>Skipped home time</div>
                          )}
                        </div>
                      )),
                    )}
                  </aside>
                )}
                <section
                  key={`time-${localDateToIso(day)}`}
                  ref={(node) => {
                    columns.current[dayIndex] = node;
                  }}
                  data-zoom-day={localDateToIso(day)}
                  onPointerDown={(e) => startDrawing(dayIndex, e)}
                  onPointerMove={keepDrawing}
                  onPointerUp={(e) => endDrawing(e)}
                  onPointerCancel={(e) => endDrawing(e, true)}
                  aria-label={`${formatDay(day)} timeline`}
                  style={{
                    marginLeft: comparisonWidth,
                    position: "relative",
                    height: 24 * rowHeight,
                    borderLeft: `1px solid ${t.line}`,
                    backgroundColor: isToday && !single ? todayWash(t) : undefined,
                    backgroundImage: `repeating-linear-gradient(to bottom, transparent 0, transparent ${rowHeight - 1}px, ${t.line} ${rowHeight - 1}px, ${t.line} ${rowHeight}px)`,
                  }}
                >
                  {hours.flatMap((hour) =>
                    (comparisonZone ? [0, 30] : [0]).map((half) => (
                      <button
                        key={`${hour}/${half}`}
                        data-grid-slot={hour * 60 + half}
                        data-day={localDateToIso(day)}
                        type="button"
                        aria-label={`New event ${formatDay(day)} at ${half ? formatClock(hour * 60 + half) : formatHour(hour)}${comparisonZone ? `. ${comparisons[dayIndex]?.[hour]?.halves[half ? 1 : 0]?.label ?? ""}` : ""}`}
                        onClick={(e) =>
                          pickSlot(
                            day,
                            dayIndex,
                            hour * 60 +
                              (comparisonZone
                                ? half
                                : e.nativeEvent.offsetY >= rowHeight / 2
                                  ? 30
                                  : 0),
                          )
                        }
                        style={{
                          ...reset,
                          position: "absolute",
                          left: 0,
                          right: 0,
                          top: (hour + half / 60) * rowHeight,
                          height: comparisonZone ? rowHeight / 2 : rowHeight,
                          cursor: "cell",
                        }}
                      />
                    )),
                  )}
                  {placed.map(
                    ({
                      event,
                      startMinute,
                      endMinute,
                      column,
                      columns: across,
                      left,
                      width,
                      labelWidth,
                    }) => {
                      const color = eventColor(event, calendars);
                      const height = Math.max(20, ((endMinute - startMinute) / 60) * rowHeight - 2);
                      const time = eventTimeLabel(event, day, timeZone);
                      const movable = canMoveOnGrid(event, calendars.get(event.calendarId));
                      const resizable =
                        canResizeOnGrid(event, calendars.get(event.calendarId)) &&
                        sameLocalDate(day, localDateAt(new Date(event.startsAt), timeZone));
                      // The edge is on the day the event ends, which midnight closes.
                      const ends = localMinuteAt(new Date(event.endsAt), timeZone) || 1440;
                      const edge =
                        resizable && Math.max(ends, startMinute + leastEventMinutes) === endMinute;
                      const lifted = preview?.event.id === event.id;
                      return (
                        <button
                          key={occurrenceKey(event)}
                          type="button"
                          data-testid="calendar-timeline-event"
                          data-grid-event={occurrenceKey(event)}
                          data-day={localDateToIso(day)}
                          aria-label={[
                            event.title,
                            time,
                            calendars.get(event.calendarId)?.name,
                            overlapsAnother(event, perDay[dayIndex]?.timed ?? [])
                              ? "overlaps another event"
                              : null,
                          ]
                            .filter(Boolean)
                            .join(", ")}
                          aria-keyshortcuts={
                            movable
                              ? `Alt+ArrowUp Alt+ArrowDown Alt+ArrowLeft Alt+ArrowRight${resizable ? " Alt+Shift+ArrowUp Alt+Shift+ArrowDown" : ""}`
                              : undefined
                          }
                          title={
                            movable
                              ? `Drag, or use Alt and the arrow keys, to move.${resizable ? " Alt+Shift+Up/Down shortens/extends duration by 15 minutes. Repeats, guests and clock changes need the editor." : " Change duration in the editor."}`
                              : undefined
                          }
                          onClick={() => {
                            if (suppressClick.current) {
                              suppressClick.current = false;
                              return;
                            }
                            openEvent(event, day, comparisonZone);
                          }}
                          onFocus={() => setFocusedEventId(event.id)}
                          onKeyDown={(e) => keyMove(event, day, e)}
                          onPointerDown={(e) => startDrag(event, day, startMinute, e)}
                          onPointerMove={continueDrag}
                          onPointerUp={(e) => endDrag(e)}
                          onPointerCancel={(e) => endDrag(e, true)}
                          style={{
                            ...reset,
                            position: "absolute",
                            // A later lane is drawn over the one it overlaps.
                            zIndex: 1 + column,
                            top: (startMinute / 60) * rowHeight,
                            left: left + 1,
                            width: Math.max(0, width - 3),
                            height,
                            // A button centers what it holds; an event is read from its start.
                            display: "flex",
                            alignItems: "flex-start",
                            overflow: "hidden",
                            borderRadius: 6,
                            // Opaque, so an overlapping lane hides what lies under it.
                            backgroundColor: t.canvas,
                            backgroundImage: `linear-gradient(${color}4D, ${color}4D)`,
                            boxShadow: across > 1 ? `0 0 0 1px ${t.canvas}` : undefined,
                            padding: "2px 6px",
                            color: t.ink,
                            fontSize: 12,
                            lineHeight: "16px",
                            opacity: lifted ? 0.4 : event.status === "cancelled" ? 0.6 : 1,
                            cursor: movable ? "grab" : "pointer",
                            touchAction: movable ? "none" : undefined,
                          }}
                        >
                          <LaneLabel
                            title={event.title}
                            range={time}
                            start={time.includes(" – ") ? time.split(" – ")[0] : ""}
                            width={Math.max(0, labelWidth - 15)}
                            height={height}
                            color={t.secondary}
                          />
                          {edge && (
                            <span
                              aria-hidden="true"
                              data-calendar-edge=""
                              onPointerDown={(e) => {
                                e.stopPropagation();
                                startDrag(event, day, startMinute, e, { was: ends, at: ends });
                              }}
                              style={{
                                position: "absolute",
                                left: 0,
                                right: 0,
                                bottom: 0,
                                height: height < 30 ? 5 : 8,
                                cursor: "ns-resize",
                                touchAction: "none",
                              }}
                            />
                          )}
                        </button>
                      );
                    },
                  )}
                  {chips.map((chip) => {
                    const key = `${localDateToIso(day)}-${chip.startMinute}`;
                    const at = formatClock(chip.startMinute);
                    const open = openChip === key;
                    return (
                      <div key={key}>
                        <button
                          type="button"
                          aria-label={`${chip.events.length} more events at ${at}`}
                          aria-expanded={open}
                          onClick={() => setOpenChip(open ? null : key)}
                          onKeyDown={(e) => {
                            if (e.key !== "Escape" || !open) return;
                            e.stopPropagation();
                            setOpenChip(null);
                          }}
                          style={{
                            ...reset,
                            position: "absolute",
                            zIndex: 3,
                            top: (chip.startMinute / 60) * rowHeight,
                            left: chip.left + 1,
                            width: Math.max(0, chip.width - 2),
                            height: 20,
                            borderRadius: 6,
                            textAlign: "center",
                            fontSize: 12,
                            fontWeight: 600,
                            color: t.tint,
                            backgroundColor: t.surface,
                          }}
                        >
                          +{chip.events.length}
                        </button>
                        {open && (
                          <div
                            role="dialog"
                            aria-label={`More events at ${at}`}
                            onKeyDown={(e) => {
                              if (e.key !== "Escape") return;
                              e.stopPropagation();
                              setOpenChip(null);
                            }}
                            style={{
                              position: "absolute",
                              zIndex: 5,
                              top: (chip.startMinute / 60) * rowHeight + 22,
                              // Opens toward the middle of the week so it stays clear of the time axis.
                              ...(dayIndex < days.length / 2 ? { left: 0 } : { right: 0 }),
                              width: Math.max(columnWidth, 260),
                              display: "flex",
                              flexDirection: "column",
                              gap: 2,
                              padding: 6,
                              borderRadius: 10,
                              backgroundColor: t.canvas,
                              border: `1px solid ${t.line}`,
                              boxShadow: "0 4px 12px rgba(0, 0, 0, 0.18)",
                            }}
                          >
                            {chip.events.map((event) => (
                              <EventChip
                                key={occurrenceKey(event)}
                                t={t}
                                event={event}
                                day={day}
                                timeZone={timeZone}
                                calendars={calendars}
                                open={() => openEvent(event, day, comparisonZone, key)}
                              />
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {dropping?.target && (
                    <div
                      aria-hidden="true"
                      data-calendar-drop=""
                      style={{
                        position: "absolute",
                        zIndex: 2,
                        left: 2,
                        right: 2,
                        top: (dropping.target.minute / 60) * rowHeight,
                        height: Math.max(
                          20,
                          ((new Date(dropping.event.endsAt).getTime() -
                            new Date(dropping.event.startsAt).getTime()) /
                            3_600_000) *
                            rowHeight,
                        ),
                        borderRadius: 6,
                        border: `2px dashed ${t.tint}`,
                        pointerEvents: "none",
                      }}
                    />
                  )}
                  {preview?.end && sameLocalDate(preview.day, day) && (
                    <div
                      aria-hidden="true"
                      data-calendar-drop=""
                      style={{
                        position: "absolute",
                        zIndex: 2,
                        left: 2,
                        right: 2,
                        top: (preview.start / 60) * rowHeight,
                        height: ((preview.end.at - preview.start) / 60) * rowHeight,
                        borderRadius: 6,
                        border: `2px dashed ${t.tint}`,
                        pointerEvents: "none",
                      }}
                    />
                  )}
                  {drawn?.dayIndex === dayIndex && (
                    <div
                      aria-hidden="true"
                      data-calendar-drawn=""
                      style={{
                        position: "absolute",
                        zIndex: 5,
                        left: 1,
                        right: 3,
                        top: (drawn.start / 60) * rowHeight,
                        height: ((drawn.end - drawn.start) / 60) * rowHeight - 2,
                        overflow: "hidden",
                        padding: "1px 6px",
                        borderRadius: 6,
                        backgroundColor: t.tint,
                        color: t.canvas,
                        fontSize: 12,
                        lineHeight: "16px",
                        fontWeight: 600,
                        pointerEvents: "none",
                      }}
                    >
                      {`${formatClock(drawn.start).replace(/ [AP]M$/, "")} – ${formatClock(drawn.end % 1440)}`}
                    </div>
                  )}
                  {drawn?.open && drawn.dayIndex === dayIndex && (
                    <QuickAdd
                      t={t}
                      span={{ day, start: drawn.start, end: drawn.end }}
                      timeZone={timeZone}
                      calendars={[...calendars.values()]}
                      scroller={scroller}
                      style={
                        single
                          ? { left: 8, top: (drawn.end / 60) * rowHeight + 6 }
                          : {
                              top: (drawn.start / 60) * rowHeight,
                              // Beside its day, on the side with more of the week.
                              ...(dayIndex < days.length / 2
                                ? { left: "calc(100% + 6px)" }
                                : { right: "calc(100% + 6px)" }),
                            }
                      }
                      onBusy={(busy) => {
                        held.current = busy;
                      }}
                      onClose={closeQuick}
                    />
                  )}
                  {isToday && (
                    <div
                      data-calendar-now=""
                      aria-hidden="true"
                      style={{
                        position: "absolute",
                        zIndex: 2,
                        left: 0,
                        right: 0,
                        top: (nowMinute / 60) * rowHeight,
                        height: 2,
                        backgroundColor: nowColor,
                        pointerEvents: "none",
                      }}
                    >
                      <span
                        style={{
                          position: "absolute",
                          left: -5,
                          top: -4,
                          width: 10,
                          height: 10,
                          borderRadius: 5,
                          backgroundColor: nowColor,
                        }}
                      />
                    </div>
                  )}
                </section>
              </div>
            );
          })}
        </div>
      </GridScroll>
    </>
  );
}

const refuseResize = () =>
  actionToast("Change the length in the editor.").error(
    "It can last from 15 minutes to 24 hours. Events with guests, and times when the clocks change, need the editor.",
  );

export function EventChip({
  t,
  event,
  day,
  timeZone,
  calendars,
  open,
  bare = false,
}: {
  t: GridTheme;
  event: CalendarEvent;
  day: LocalDate;
  timeZone: string;
  calendars: CalendarsById;
  open: () => void;
  /** No room for the time or the dot: the name alone, on the calendar's color. */
  bare?: boolean;
}) {
  const color = eventColor(event, calendars);
  const time = event.allDay ? null : eventTimeLabel(event, day, timeZone);
  return (
    <button
      type="button"
      aria-label={[
        event.title,
        eventTimeLabel(event, day, timeZone),
        calendars.get(event.calendarId)?.name,
      ]
        .filter(Boolean)
        .join(", ")}
      onClick={open}
      data-grid-event={occurrenceKey(event)}
      data-day={localDateToIso(day)}
      style={{
        ...reset,
        position: "relative",
        display: "block",
        width: "100%",
        overflow: "hidden",
        whiteSpace: "nowrap",
        textOverflow: "ellipsis",
        borderRadius: 6,
        padding: bare ? "1px 3px" : "1px 6px",
        fontSize: 12,
        lineHeight: "18px",
        color: t.ink,
        backgroundColor: event.allDay || bare ? `${color}4D` : "transparent",
        opacity: event.status === "cancelled" ? 0.6 : 1,
      }}
    >
      {!event.allDay && !bare && (
        <span
          aria-hidden="true"
          style={{
            display: "inline-block",
            width: 6,
            height: 6,
            marginRight: 4,
            borderRadius: 3,
            backgroundColor: color,
          }}
        />
      )}
      {time && !bare && (
        <span style={{ color: t.secondary, marginRight: 4 }}>{time.split(" – ")[0]}</span>
      )}
      {event.title}
    </button>
  );
}
