import { calendarMovedTimes } from "@personal-os/client-features/calendar";
import type { Calendar, CalendarEvent, LocalDate } from "@personal-os/domain";
import { addLocalDays, localDateAt } from "@personal-os/domain";
import { canChangeEvent, wallTimeChoices } from "./event-draft";
import { type DayEventLayout, dayEvents, localMinuteAt } from "./logic";

/*
 * Pure pieces of the browser week and month grids (inventory I-4, step 3). The period math is
 * the shared `@personal-os/client-features/calendar` grid contract; this file only shapes what
 * the DOM grid draws.
 */

const monthName = (day: LocalDate, style: "long" | "short" = "long") =>
  new Intl.DateTimeFormat("en-US", { month: style, timeZone: "UTC" }).format(
    new Date(Date.UTC(day.year, day.month - 1, day.day)),
  );

/** The grid heading: "November 2026", or the week's span such as "November 29 – December 5, 2026". */
export function gridTitle(
  view: "Week" | "Month" | "Agenda",
  days: LocalDate[],
  anchor: LocalDate,
  /** Given on a narrow page, which leaves out a year that today already tells. */
  today?: LocalDate,
) {
  if (view === "Month") return `${monthName(anchor)} ${anchor.year}`;
  const first = days[0] ?? anchor;
  const last = days[days.length - 1] ?? anchor;
  // With both years in it, long month names wrap the heading onto a second line.
  const short = !!today || first.year !== last.year;
  const month = (day: LocalDate) => monthName(day, short ? "short" : "long");
  if (today && (first.year === today.year || last.year === today.year))
    return `${month(first)} ${first.day} – ${first.month === last.month ? "" : `${month(last)} `}${last.day}`;
  if (first.year !== last.year)
    return `${month(first)} ${first.day}, ${first.year} – ${month(last)} ${last.day}, ${last.year}`;
  if (first.month !== last.month)
    return `${month(first)} ${first.day} – ${month(last)} ${last.day}, ${last.year}`;
  return `${month(first)} ${first.day} – ${last.day}, ${last.year}`;
}

/**
 * The line under every title. It always names today, and says how far off the day on screen is, so
 * neither has to be worked out from the grid. `day` is null for a view of many days.
 */
export function todayLine(day: LocalDate | null, today: LocalDate) {
  const name = new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
    weekday: "long",
  }).format(new Date(Date.UTC(today.year, today.month - 1, today.day)));
  const away = day && localDaysBetween(today, day);
  if (away === 0) return "Today";
  const words = !away
    ? ""
    : away === 1
      ? "Tomorrow · "
      : away === -1
        ? "Yesterday · "
        : away > 0
          ? `In ${away} days · `
          : `${-away} days ago · `;
  return `${words}Today is ${name}`;
}

/** A day's label for a screen reader, with the year: "Tuesday, November 17, 2026". */
export function gridDayLabel(day: LocalDate) {
  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
    weekday: "long",
    year: "numeric",
  }).format(new Date(Date.UTC(day.year, day.month - 1, day.day)));
}

/**
 * Whether the grid may move an event by dragging or with the keyboard: a timed event on a
 * calendar the person can write to. A repeating event moves its whole series, so it is changed
 * in the editor, which says so, never by a drag.
 */
export function canMoveOnGrid(event: CalendarEvent, calendar: Calendar | undefined) {
  return !event.allDay && !event.recurrence.length && canChangeEvent(event, calendar);
}

/** No known outbound or mirrored effects; absent relationship metadata fails closed. */
export function isStandaloneResizeEvent(event: CalendarEvent) {
  return (
    event.provider === "local" &&
    !event.allDay &&
    Array.isArray(event.recurrence) &&
    event.recurrence.length === 0 &&
    event.status !== "cancelled" &&
    !!event.updatedAt &&
    Array.isArray(event.blocks) &&
    event.blocks.length === 0 &&
    Array.isArray(event.attendees) &&
    event.attendees.length === 0 &&
    Array.isArray(event.sourceCalendarIds) &&
    event.sourceCalendarIds.length === 1 &&
    event.sourceCalendarIds[0] === event.calendarId &&
    !event.blockSourceEventId
  );
}

/** Bounded duration editing is local-only; connected/recurring instances stay in the editor. */
export function canResizeOnGrid(event: CalendarEvent, calendar: Calendar | undefined) {
  return (
    canMoveOnGrid(event, calendar) &&
    isStandaloneResizeEvent(event) &&
    event.status !== "cancelled" &&
    !!event.updatedAt
  );
}

/** Change elapsed duration without moving the start or silently crossing a clock transition. */
export function resizedEventTimes(
  event: CalendarEvent,
  calendar: Calendar | undefined,
  zone: string,
  delta: number,
) {
  if (!canResizeOnGrid(event, calendar) || ![-15, 15].includes(delta)) return null;
  const start = Date.parse(event.startsAt),
    oldEnd = Date.parse(event.endsAt),
    end = oldEnd + delta * 60000;
  if (
    ![start, oldEnd, end].every(Number.isFinite) ||
    end - start < 15 * 60000 ||
    end - start > 24 * 3600000
  )
    return null;
  const wall = (instant: number) => {
    const date = localDateAt(new Date(instant), zone);
    const minute = localMinuteAt(new Date(instant), zone);
    return { date, minute, stamp: Date.UTC(date.year, date.month - 1, date.day) + minute * 60000 };
  };
  const before = wall(oldEnd),
    after = wall(end);
  const time = clockParam(after.minute);
  if (
    after.stamp - before.stamp !== delta * 60000 ||
    wallTimeChoices(
      `${after.date.year}-${String(after.date.month).padStart(2, "0")}-${String(after.date.day).padStart(2, "0")}`,
      time,
      zone,
    ).length !== 1
  )
    return null;
  return { startsAt: event.startsAt, endsAt: new Date(end).toISOString() };
}

/** Whole calendar days from one local date to another. */
export function localDaysBetween(from: LocalDate, to: LocalDate) {
  return Math.round(
    (Date.UTC(to.year, to.month - 1, to.day) - Date.UTC(from.year, from.month - 1, from.day)) /
      86_400_000,
  );
}

/**
 * The event's times after moving it by whole days and minutes of wall-clock time. The shift is
 * applied to the event's real start, never to the part a day draws: a segment that continues
 * from the day before starts at midnight on screen, but moving it moves the whole event.
 */
export function shiftedEventTimes(
  event: Pick<CalendarEvent, "startsAt" | "endsAt">,
  timeZone: string,
  days: number,
  minutes: number,
) {
  const start = new Date(event.startsAt);
  const total = localMinuteAt(start, timeZone) + minutes;
  const day = addLocalDays(localDateAt(start, timeZone), days + Math.floor(total / 1440));
  return calendarMovedTimes(
    event,
    day,
    ((total % 1440) + 1440) % 1440,
    timeZone,
    days * 1440 + minutes,
  );
}

/** A move sent from the grid, drawn at its new time until the calendar is read again. */
export type PendingMove = {
  id: string;
  startsAt: string;
  endsAt: string;
  /** When the write settled; the next read of the calendar after it is authoritative. */
  settledAt?: number;
};

/** The events as the grid draws them: a pending move shows at its new time until re-read. */
export function withPendingMove(
  events: CalendarEvent[],
  pending: PendingMove | null,
  readAt: number,
): CalendarEvent[] {
  if (!pending || (pending.settledAt !== undefined && readAt > pending.settledAt)) return events;
  return events.map((event) =>
    event.id === pending.id
      ? { ...event, startsAt: pending.startsAt, endsAt: pending.endsAt }
      : event,
  );
}

/** Events a month cell lists before "N more": all-day first, then by start time. */
export const monthCellLimit = 3;

export function monthCellEvents(
  events: CalendarEvent[],
  day: LocalDate,
  timeZone: string,
  limit = monthCellLimit,
) {
  const { allDay, timed } = dayEvents(events, day, timeZone);
  const all = [...allDay, ...timed.map((layout) => layout.event)];
  return { shown: all.slice(0, limit), more: Math.max(0, all.length - limit) };
}

/** "HH:MM" for a minute of the day, the editor's start-time parameter. */
export function clockParam(minute: number) {
  const hour = Math.floor(minute / 60);
  return `${String(hour).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}

/** The narrowest an event's lane may be drawn: room for about three title characters. */
export const minLaneWidth = 44;
/** Width of the "+N" chip that stands for an overlap group's hidden events. */
export const overflowChipWidth = 36;

export type PlacedEvent = DayEventLayout & {
  /** Pixels from the column's left edge, and the drawn width. */
  left: number;
  width: number;
  /** The part of this lane a later overlapping event cannot obscure. */
  labelWidth: number;
};
export type OverflowChip = {
  startMinute: number;
  left: number;
  width: number;
  events: CalendarEvent[];
};

/**
 * Places a day's overlapping timed events in a column `columnWidth` pixels wide. Groups that fit
 * keep the shared rule of the web grid and the iPhone day timeline: equal side-by-side lanes. A
 * group whose lanes would be narrower than `minLaneWidth` shows only the lanes that fit, each
 * overlapping the next with an offset so its title stays readable, and a "+N" chip at the
 * group's start that opens the events it hides.
 */
export function placeTimelineEvents(
  layouts: DayEventLayout[],
  columnWidth: number,
  focusedEventId?: string | null,
): { placed: PlacedEvent[]; chips: OverflowChip[] } {
  const placed: PlacedEvent[] = [];
  const chips: OverflowChip[] = [];
  const sorted = [...layouts].sort(
    (left, right) => left.startMinute - right.startMinute || left.column - right.column,
  );
  let group: DayEventLayout[] = [];
  let groupEnd = -1;
  const flush = () => {
    if (!group.length) return;
    const lanes = Math.max(...group.map((layout) => layout.column)) + 1;
    if (lanes * minLaneWidth <= columnWidth) {
      const width = columnWidth / lanes;
      for (const layout of group)
        placed.push({ ...layout, left: layout.column * width, width, labelWidth: width });
    } else {
      const area = Math.max(minLaneWidth, columnWidth - overflowChipWidth);
      const shown = Math.max(1, Math.floor(area / minLaneWidth));
      const step = area / shown;
      const hidden: CalendarEvent[] = [];
      const preferred = group.find((layout) => layout.event.id === focusedEventId)?.column;
      for (const original of group) {
        // Reserve a visible lane for the keyboard target as overlaps change optimistically.
        const layout =
          preferred !== undefined && preferred >= shown
            ? {
                ...original,
                column:
                  original.column === preferred
                    ? 0
                    : original.column === 0
                      ? preferred
                      : original.column,
              }
            : original;
        if (layout.column >= shown) {
          hidden.push(layout.event);
          continue;
        }
        const left = layout.column * step;
        // Every lane but the last reaches under the next one by half a step.
        const width = layout.column === shown - 1 ? area - left : Math.min(step * 1.5, area - left);
        placed.push({ ...layout, left, width, labelWidth: step });
      }
      chips.push({
        startMinute: Math.min(...group.map((layout) => layout.startMinute)),
        left: area,
        width: Math.max(0, Math.min(overflowChipWidth, columnWidth - area)),
        events: hidden,
      });
    }
    group = [];
  };
  for (const layout of sorted) {
    if (layout.startMinute >= groupEnd) {
      flush();
      groupEnd = -1;
    }
    group.push(layout);
    groupEnd = Math.max(groupEnd, layout.endMinute);
  }
  flush();
  return { placed, chips };
}
