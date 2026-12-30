import type { CalendarEvent, LocalDate } from "@personal-os/domain";
import { localDateToIso, sameLocalDate } from "@personal-os/domain";
import { useLayoutEffect, useState } from "react";
import { useWindowDimensions } from "react-native";
import { GridScroll, useGridReturn } from "./grid-frame.web";
import { gridDayLabel, monthCellEvents, monthCellLimit } from "./grid-logic";
import { dayMark, type GridTheme, reset, todayWash } from "./grid-style.web";
import { formatDay, occurrenceKey } from "./logic";
import type { CalendarsById } from "./ui";
import { EventChip } from "./week-grid.web";

/** Seven equal columns that share any width, so a 390pt phone still shows Sunday to Saturday. */
const monthColumns = "repeat(7, minmax(0, 1fr))";

const weekdayRow = 24;
/** A cell's padding, day number and "N more" line, then each event it lists. */
const cellFixed = 58;
const cellEvent = 22;

/**
 * The month grid: the whole weeks that touch the anchor's month, as tall as the page. Each day
 * lists as many events as its cell has room for and how many more it has; the day number and
 * "N more" open that day.
 */
export function MonthGrid({
  scope,
  t,
  days,
  today,
  anchor,
  events,
  loading,
  timeZone,
  calendars,
  showDay,
}: {
  scope: string;
  t: GridTheme;
  days: LocalDate[];
  today: LocalDate;
  anchor: LocalDate;
  events: CalendarEvent[];
  loading: boolean;
  timeZone: string;
  calendars: CalendarsById;
  showDay: (day: LocalDate) => void;
}) {
  const { scroller, openEvent } = useGridReturn(scope, timeZone, false);
  const { width } = useWindowDimensions();
  const weeks = days.length / 7;
  const [limit, setLimit] = useState(monthCellLimit);
  useLayoutEffect(() => {
    const pane = scroller.current;
    if (!pane) return;
    const measure = () => {
      if (!pane.clientHeight) return;
      const cell = (pane.clientHeight - weekdayRow) / weeks;
      setLimit(Math.max(1, Math.floor((cell - cellFixed) / cellEvent)));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(pane);
    return () => observer.disconnect();
  }, [scroller, weeks]);
  return (
    <GridScroll
      scroller={scroller}
      loading={loading}
      style={{ display: "flex", flexDirection: "column", scrollPaddingTop: 24 }}
    >
      <div
        aria-hidden="true"
        style={{
          display: "grid",
          position: "sticky",
          top: 0,
          zIndex: 1,
          backgroundColor: t.canvas,
          gridTemplateColumns: monthColumns,
        }}
      >
        {days.slice(0, 7).map((day) => (
          <span
            key={localDateToIso(day)}
            style={{
              color: t.secondary,
              fontSize: 12,
              lineHeight: "16px",
              padding: "4px 8px",
            }}
          >
            {formatDay(day, "weekday")}
          </span>
        ))}
      </div>
      <div
        style={{
          flex: 1,
          display: "grid",
          gridTemplateColumns: monthColumns,
          gridAutoRows: "minmax(84px, 1fr)",
          borderTop: `1px solid ${t.line}`,
          borderLeft: `1px solid ${t.line}`,
        }}
      >
        {days.map((day) => {
          const isToday = sameLocalDate(day, today);
          const inMonth = day.month === anchor.month;
          const { shown, more } = monthCellEvents(events, day, timeZone, limit);
          return (
            <section
              key={localDateToIso(day)}
              aria-label={formatDay(day)}
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 2,
                minWidth: 0,
                padding: width < 600 ? "4px 1px" : 4,
                borderRight: `1px solid ${t.line}`,
                borderBottom: `1px solid ${t.line}`,
                backgroundColor: isToday ? todayWash(t) : t.canvas,
              }}
            >
              <button
                type="button"
                data-grid-slot={0}
                data-day={localDateToIso(day)}
                aria-label={`View ${gridDayLabel(day)}`}
                aria-current={isToday ? "date" : undefined}
                onClick={() => showDay(day)}
                style={{
                  ...reset,
                  alignSelf: "flex-start",
                  minWidth: 26,
                  padding: inMonth ? 0 : width < 600 ? "0 1px" : "0 4px",
                  whiteSpace: "nowrap",
                  height: 26,
                  borderRadius: 13,
                  textAlign: "center",
                  fontSize: 13,
                  ...dayMark(t, { today: isToday, selected: isToday }),
                  ...(!inMonth && !isToday && { color: t.secondary }),
                }}
              >
                {/* The month before and after say whose days they are. */}
                {!inMonth &&
                (day.day === 1 || localDateToIso(day) === localDateToIso(days[0] ?? day))
                  ? formatDay(day, "short").replace(/^\w+, /, "")
                  : day.day}
              </button>
              {shown.map((event) => (
                <EventChip
                  key={occurrenceKey(event)}
                  t={t}
                  event={event}
                  day={day}
                  timeZone={timeZone}
                  calendars={calendars}
                  open={() => openEvent(event, day)}
                  bare={width < 600}
                />
              ))}
              {more > 0 && (
                <button
                  type="button"
                  aria-label={`${more} more on ${gridDayLabel(day)}`}
                  onClick={() => showDay(day)}
                  style={{
                    ...reset,
                    fontSize: 12,
                    // A second line would make every week taller than its share of the page.
                    whiteSpace: "nowrap",
                    color: t.secondary,
                    padding: width < 600 ? "0 3px" : "0 6px",
                  }}
                >
                  {more} more
                </button>
              )}
            </section>
          );
        })}
      </div>
    </GridScroll>
  );
}
