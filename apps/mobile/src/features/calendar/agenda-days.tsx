import type { CalendarEvent, LocalDate, TaskWorkspaceItem } from "@personal-os/domain";
import { addLocalDays, localDateToIso, sameLocalDate } from "@personal-os/domain";
import { useMemo } from "react";
import { View } from "react-native";
import { Placeholder } from "../../components/placeholder";
import { agendaDay } from "./agenda-day";
import { AgendaTimeline, AllDayStrip } from "./agenda-timeline";
import { useCalendarToday, useNow } from "./data";
import { agendaDayCount, dayTitle, formatDay, itemsDueOnDay } from "./logic";
import { Quiet, SheetHeading } from "./phone-parts";
import { DayTaskItems } from "./task-items";
import { currentAnswer, dayNotes, hasCompleteAvailability } from "./today";
import type { CalendarsById } from "./ui";

/**
 * Two weeks of days that have something on them, each a timeline read from top to bottom. The
 * iPhone, the browser and the Mac share it. Today also says what is free and what has no room.
 */
export function AgendaDays({
  events,
  items,
  from,
  days = agendaDayCount,
  today,
  timeZone,
  calendars,
  loading,
  dayInTitle = false,
}: {
  events: readonly CalendarEvent[];
  /** Dated tasks and reminders; empty when they are turned off. */
  items: readonly TaskWorkspaceItem[];
  from: LocalDate;
  /** How many days to list. Two weeks unless the page is about one day. */
  days?: number;
  today: LocalDate;
  timeZone: string;
  calendars: CalendarsById;
  /** The events are the previous range's, kept on screen while this range loads. */
  loading: boolean;
  /** The page's title already names the first day, so its heading would say it twice. */
  dayInTitle?: boolean;
}) {
  const now = useNow();
  const startsToday = sameLocalDate(from, today);
  // The agenda is complete without it, so a failed read says nothing here.
  const read = useCalendarToday(startsToday, true);
  const answer =
    startsToday && read.data?.date === localDateToIso(today)
      ? currentAnswer(read.data, read)
      : undefined;
  const sure = answer && hasCompleteAvailability(answer) ? answer : undefined;
  const sections = useMemo(
    () =>
      Array.from({ length: days }, (_, index) => addLocalDays(from, index))
        .map((day) => {
          const isToday = sameLocalDate(day, today);
          return {
            day,
            due: itemsDueOnDay(items, day, timeZone),
            ...agendaDay({
              events,
              day,
              timeZone,
              now,
              today: isToday,
              ...(isToday &&
                sure && {
                  free: sure.freeTime.blocks,
                  notes: dayNotes(sure.checks, timeZone, now),
                }),
            }),
          };
        })
        .filter(
          // Free time alone is not something on a day.
          ({ allDay, earlier, rows, due }) =>
            allDay.length + earlier.length + due.length > 0 ||
            rows.some(({ kind }) => kind === "event"),
        ),
    [events, items, from, days, today, timeZone, now, sure],
  );
  if (!sections.length)
    // Kept events cannot prove a day is empty; say it is loading instead.
    return loading ? (
      <Placeholder label="Loading calendar" shape="card" />
    ) : (
      <Quiet
        words={days === 1 ? "Nothing scheduled." : `Nothing scheduled in these ${days} days.`}
      />
    );
  return (
    <View style={{ gap: 24 }}>
      {sections.map(({ day, allDay, earlier, rows, due }) => (
        <View key={localDateToIso(day)} style={{ gap: 8 }}>
          {!(dayInTitle && sameLocalDate(day, from)) && (
            <SheetHeading
              title={dayTitle(day, today)}
              fact={formatDay(day, "short", today).replace(/^\w+, /, "")}
            />
          )}
          <AllDayStrip items={allDay} calendars={calendars} />
          <AgendaTimeline
            rows={rows}
            earlier={earlier}
            day={day}
            timeZone={timeZone}
            calendars={calendars}
          />
          {due.length > 0 && <DayTaskItems items={due} title={null} />}
        </View>
      ))}
    </View>
  );
}
