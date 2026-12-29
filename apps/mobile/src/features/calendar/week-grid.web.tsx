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
import { actionToast } from "../../components/action-toast";
import { comparisonRail, comparisonZones } from "./comparison-rail";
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
import { type GridTheme, reset } from "./grid-style.web";
import { LaneLabel } from "./lane-label.web";
import { dayEvents, eventTimeLabel, formatDay, formatHour, occurrenceKey } from "./logic";
import { MoveReviewDialog } from "./move-review.web";
import { type CalendarsById, eventColor } from "./ui";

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
 * The week timeline: a day header row, an all-day row and a scrolling 24-hour timeline. A
 * writable timed event moves by dragging it to another time or day, or with Alt and the arrow
 * keys (15 minutes up or down, a day left or right). An empty slot opens the new-event editor
 * at that time.
 */
export function WeekGrid({
  scope,
  compact,
  t,
  days,
  today,
  events,
  loading,
  timeZone,
  calendars,
  follow,
  showDay,
  create,
  move,
}: {
  scope: string;
  compact: boolean;
  t: GridTheme;
  days: LocalDate[];
  today: LocalDate;
  anchor: LocalDate;
  events: CalendarEvent[];
  loading: boolean;
  timeZone: string;
  calendars: CalendarsById;
  follow: boolean;
  showDay: (day: LocalDate) => void;
  create: (day: LocalDate, minute?: number) => void;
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
  const rowHeight = comparisonZone ? hourHeight * 2 : hourHeight;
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
  // The drawn width of one day column; lanes narrower than minLaneWidth are capped.
  const [columnWidth, setColumnWidth] = useState(96);
  const [focusedEventId, setFocusedEventId] = useState<string | null>(null);
  const [openChip, setOpenChip] = useState<string | null>(saved?.overflow ?? null);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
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
  openingMinute.current = todayIndex >= 0 && follow ? Math.max(0, nowMinute - 90) : 8 * 60;
  useLayoutEffect(() => {
    const container = scroller.current;
    if (!container || !firstDay) return;
    const minute = scrollDay.current !== firstDay ? openingMinute.current : scrollMinute.current;
    if (!restoring.current && minute !== null) container.scrollTop = (minute / 60) * rowHeight;
    scrollDay.current = firstDay;
    scrollMinute.current = null;
  }, [firstDay, rowHeight, restoring, scroller]);
  const perDay = useMemo(
    () => days.map((day) => dayEvents(events, day, timeZone)),
    [days, events, timeZone],
  );
  const template = `${gutter}px repeat(${days.length}, minmax(${96 + comparisonWidth}px, 1fr))`;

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
    e: PointerEvent<HTMLButtonElement>,
  ) => {
    if (e.button !== 0 || !canMoveOnGrid(event, calendars.get(event.calendarId))) return;
    const column = e.currentTarget.parentElement;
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
      grab: pointerMinute - start,
      moved: false,
      target: null,
    };
  };
  const continueDrag = (e: PointerEvent<HTMLButtonElement>) => {
    const drag = dragging.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < dragThreshold) return;
    drag.moved = true;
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
    const day = drag.target && days[drag.target.dayIndex];
    if (!drag.target || !day) return;
    // The segment moved by this much; the event moves by the same from its real start.
    requestMove(drag.event, localDaysBetween(drag.day, day), drag.target.minute - drag.start);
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
      else
        actionToast("Resize in the editor.").error(
          "Use a writable, nonrepeating nohmi event with a duration from 15 minutes to 24 hours. Clock transitions need explicit review.",
        );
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
      <fieldset
        aria-label="Comparison time rail"
        style={{
          border: 0,
          margin: 0,
          minWidth: 0,
          display: "flex",
          flexWrap: "wrap",
          gap: 8,
          alignItems: "center",
          padding: compact ? "0" : "4px 0",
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
                style={{ minWidth: 0, minHeight: 44, maxWidth: "100%", font: "inherit" }}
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
            <button
              type="button"
              style={{ ...reset, minHeight: 44, color: t.tint, padding: "0 8px" }}
              onClick={() => changeComparison(null)}
            >
              Remove comparison
            </button>
          </>
        ) : (
          <button
            type="button"
            style={{ ...reset, minHeight: 44, color: t.tint }}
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
            minWidth: gutter + days.length * (96 + comparisonWidth),
          }}
        >
          <div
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
              aria-hidden="true"
              style={{ position: "sticky", left: 0, zIndex: 1, backgroundColor: t.canvas }}
            />
            {days.map((day, index) => {
              const isToday = index === todayIndex;
              return (
                <div
                  key={`head-${localDateToIso(day)}`}
                  style={{
                    display: "flex",
                    flexDirection: compact ? "row" : "column",
                    justifyContent: "center",
                    alignItems: "center",
                    gap: 2,
                    padding: compact ? "2px 0" : "6px 0",
                  }}
                >
                  <span style={{ color: t.secondary, fontSize: 12 }}>
                    {formatDay(day, "weekday")}
                  </span>
                  <button
                    type="button"
                    aria-label={`View ${gridDayLabel(day)}`}
                    aria-current={isToday ? "date" : undefined}
                    onClick={() => showDay(day)}
                    style={{
                      ...reset,
                      width: 32,
                      height: 32,
                      borderRadius: 16,
                      textAlign: "center",
                      fontSize: 16,
                      fontWeight: isToday ? 700 : 400,
                      color: isToday ? t.canvas : t.ink,
                      backgroundColor: isToday ? t.tint : "transparent",
                    }}
                  >
                    {day.day}
                  </button>
                </div>
              );
            })}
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
                  maxHeight: compact ? 34 : 95,
                  overflowY: "auto",
                  margin: 0,
                  padding: "2px 2px 6px",
                  display: "flex",
                  flexDirection: "column",
                  gap: 2,
                }}
              >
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
                  hour === 0 ? null : (
                    <span
                      key={hour}
                      style={{
                        position: "absolute",
                        top: hour * rowHeight,
                        right: 8,
                        color: t.secondary,
                        fontSize: 11,
                      }}
                    >
                      {formatHour(hour)}
                    </span>
                  ),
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
                  aria-label={`${formatDay(day)} timeline`}
                  style={{
                    marginLeft: comparisonWidth,
                    position: "relative",
                    height: 24 * rowHeight,
                    borderLeft: `1px solid ${t.line}`,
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
                          create(
                            day,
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
                            across > 1 ? "overlaps another event" : null,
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
                              ? `Drag, or use Alt and the arrow keys, to move.${resizable ? " Alt+Shift+Up/Down shortens/extends duration by 15 minutes. Repeats, connected calendars and clock transitions require the editor." : " Change duration in the editor."}`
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
                        backgroundColor: t.tint,
                        pointerEvents: "none",
                      }}
                    />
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
