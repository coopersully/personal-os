import type { CalendarEvent, LocalDate } from "@personal-os/domain";
import { localDateToIso, sameLocalDate } from "@personal-os/domain";
import { useWindowDimensions } from "react-native";
import { GridScroll, useGridReturn } from "./grid-frame.web";
import { gridDayLabel, monthCellEvents } from "./grid-logic";
import { type GridTheme, reset } from "./grid-style.web";
import { formatDay, occurrenceKey } from "./logic";
import type { CalendarsById } from "./ui";
import { EventChip } from "./week-grid.web";

/** Seven equal columns that share any width, so a 390pt phone still shows Sunday to Saturday. */
const monthColumns = "repeat(7, minmax(0, 1fr))";

/**
 * The month grid: six whole weeks around the anchor's month. Each day lists its first events
 * and how many more it has; the day number and "N more" open that day.
 */
export function MonthGrid({
  scope,
  t,
  days,
  today,
  anchor,
  events,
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
  timeZone: string;
  calendars: CalendarsById;
  showDay: (day: LocalDate) => void;
}) {
  const { scroller, openEvent } = useGridReturn(scope, timeZone, false);
  const { width } = useWindowDimensions();
  return (
    <GridScroll
      scroller={scroller}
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
            style={{ color: t.secondary, fontSize: 12, padding: "4px 8px" }}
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
          gridAutoRows: "minmax(104px, 1fr)",
          borderTop: `1px solid ${t.line}`,
          borderLeft: `1px solid ${t.line}`,
        }}
      >
        {days.map((day) => {
          const isToday = sameLocalDate(day, today);
          const inMonth = day.month === anchor.month;
          const { shown, more } = monthCellEvents(events, day, timeZone);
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
                backgroundColor: inMonth ? t.canvas : t.surface,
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
                  height: 26,
                  borderRadius: 13,
                  textAlign: "center",
                  fontSize: 13,
                  fontWeight: isToday ? 700 : 400,
                  color: isToday ? t.canvas : inMonth ? t.ink : t.secondary,
                  backgroundColor: isToday ? t.tint : "transparent",
                }}
              >
                {day.day}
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
                  style={{ ...reset, fontSize: 12, color: t.secondary, padding: "0 6px" }}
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
