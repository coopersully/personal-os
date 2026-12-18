import type { CalendarAheadItem, CalendarToday } from "@personal-os/domain";
import { localDateAt, localDateToIso, parseLocalDate } from "@personal-os/domain";
import { router } from "expo-router";
import { useContext } from "react";
import { ActivityIndicator, View } from "react-native";
import { Icon } from "../../components/icons";
import { RecordRow } from "../../components/record-row";
import { spacing, useTheme, workspaceColor } from "../../theme";
import { AttendanceActions } from "./attendance";
import { useCalendarToday, useNow } from "./data";
import { formatClock, formatDay } from "./logic";
import {
  dayNotes,
  durationLabel,
  freeBlockLabel,
  freeTimeCaveats,
  hasCompleteAvailability,
  mustDoSummary,
  occurrenceEvent,
  restOfToday,
  startsInLabel,
} from "./today";
import {
  CalendarDot,
  CalendarEventNavigation,
  type CalendarsById,
  Card,
  Copy,
  EventRow,
  eventColor,
  SectionTitle,
} from "./ui";

/**
 * Calendar's today answer (NOH-187, NOH-188): what's next, then the rest of today with the free
 * time between commitments, then what later this week affects today. A view beside Day and
 * Agenda; it needs no agent, because the API computes it.
 */
export function TodayView({ calendars }: { calendars: CalendarsById }) {
  const t = useTheme();
  const read = useCalendarToday();
  const now = useNow();
  if (read.isPending)
    return (
      <ActivityIndicator
        color={t.secondary}
        accessibilityLabel="Loading today"
        style={{ padding: 24 }}
      />
    );
  const today = read.data;
  if (!today || today.date !== localDateToIso(localDateAt(now, today.timeZone)))
    return (
      <RecordRow
        title="Retry loading"
        leading={<Icon name="disconnected" color={workspaceColor(t, "calendar")} />}
        onPress={() => void read.refetch()}
      />
    );
  // On reconnect a paused read resumes fetching with the old success still cached.
  // Keep its event details, but wait for the new answer before showing free time.
  const answer: CalendarToday =
    read.isRefetchError || read.fetchStatus !== "idle"
      ? {
          ...today,
          freeTime: { ...today.freeTime, coverage: { complete: false, reasons: ["stale"] } },
        }
      : today;
  return (
    <TodayAnswer
      today={answer}
      now={now}
      calendars={calendars}
      attendanceEnabled={
        !read.isError &&
        !read.isPlaceholderData &&
        read.fetchStatus === "idle" &&
        read.failureCount === 0
      }
    />
  );
}

export function TodayAnswer({
  today,
  now,
  calendars,
  attendanceEnabled = true,
}: {
  today: CalendarToday;
  now: Date;
  calendars: CalendarsById;
  attendanceEnabled?: boolean;
}) {
  const t = useTheme();
  const open = useContext(CalendarEventNavigation);
  const day = parseLocalDate(today.date);
  const rows = restOfToday(today);
  const caveats = freeTimeCaveats(today);
  const next = today.next?.occurrence;
  const availabilityComplete = hasCompleteAvailability(today);
  const notes = availabilityComplete ? dayNotes(today.checks, today.timeZone, now) : [];
  const { mustDos } = today.checks;
  const mustDoLine = mustDoSummary(mustDos, availabilityComplete);
  const hasRest =
    today.allDay.length + rows.length > 0 ||
    notes.length > 0 ||
    caveats.length > 0 ||
    (availabilityComplete && today.freeTime.totalMinutes > 0);
  return (
    <>
      <View style={{ gap: spacing.sm }}>
        <SectionTitle>Next</SectionTitle>
        {next ? (
          <Card rows>
            <RecordRow
              title={next.event.title}
              subtitle={[
                `${formatClock(next.startsAt, today.timeZone)} · ${startsInLabel(next.startsAt, now)}`,
                next.event.location,
                calendars.get(next.event.calendarId)?.name,
              ]
                .filter(Boolean)
                .join(" · ")}
              leading={<CalendarDot color={eventColor(next.event, calendars)} />}
              onPress={() => open(next.event)}
            />
            <AttendanceActions
              event={next.event}
              calendar={calendars.get(next.event.calendarId)}
              enabled={attendanceEnabled}
            />
          </Card>
        ) : (
          <Card>
            <Copy>No upcoming commitments on shown calendars.</Copy>
          </Card>
        )}
      </View>
      {hasRest && (
        <View style={{ gap: spacing.sm }}>
          <SectionTitle>Rest of today</SectionTitle>
          {availabilityComplete && !!today.freeTime.totalMinutes && (
            <Copy>{`${durationLabel(today.freeTime.totalMinutes)} free`}</Copy>
          )}
          {today.allDay.length + rows.length ? (
            <Card rows>
              {today.allDay.map((occurrence) => (
                <EventRow
                  key={`all-day-${occurrence.event.id}-${occurrence.startsAt}`}
                  event={occurrenceEvent(occurrence)}
                  day={day}
                  timeZone={today.timeZone}
                  calendars={calendars}
                />
              ))}
              {rows.map((row) =>
                row.kind === "free" ? (
                  <RecordRow
                    key={row.key}
                    title={`Free · ${durationLabel(row.block.minutes)}`}
                    subtitle={freeBlockLabel(row.block, today.timeZone)}
                    leading={<Icon name="clock" size={18} color={t.secondary} />}
                    interactive={false}
                  />
                ) : (
                  <EventRow
                    key={row.key}
                    event={occurrenceEvent(row.occurrence)}
                    day={day}
                    timeZone={today.timeZone}
                    calendars={calendars}
                  />
                ),
              )}
            </Card>
          ) : null}
          {notes.map((note) => (
            <View
              key={note.key}
              style={{ flexDirection: "row", gap: spacing.sm, alignItems: "center" }}
            >
              <Icon
                name={note.kind === "meal" ? "categoryDining" : "attention"}
                size={16}
                color={t.secondary}
              />
              <Copy>{note.text}</Copy>
            </View>
          ))}
          {caveats.map((caveat) => (
            <Copy key={caveat}>{caveat}</Copy>
          ))}
        </View>
      )}
      {mustDoLine && (
        <View style={{ gap: spacing.sm }}>
          <SectionTitle>Must-dos today</SectionTitle>
          <Copy>{mustDoLine}</Copy>
          <Card rows>
            {mustDos.tasks.map((task) => (
              <RecordRow
                key={task.id}
                title={task.title}
                subtitle={[
                  `Due ${formatClock(task.dueAt, today.timeZone)}`,
                  task.estimateMinutes ? durationLabel(task.estimateMinutes) : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                leading={<Icon name="tasks" size={18} color={workspaceColor(t, "tasks")} />}
                onPress={() =>
                  router.push({ pathname: "/task-editor", params: { id: task.id, kind: "task" } })
                }
              />
            ))}
          </Card>
          {!!mustDos.unestimated && (
            <Copy>
              {mustDos.unestimated === 1
                ? "One must-do has no estimate, so it may take longer."
                : `${mustDos.unestimated} must-dos have no estimate, so they may take longer.`}
            </Copy>
          )}
        </View>
      )}
      <View style={{ gap: spacing.sm }}>
        <SectionTitle>Later this week</SectionTitle>
        {today.ahead.items.length ? (
          <Card rows>
            {today.ahead.items.map((item) => (
              <AheadRow key={aheadKey(item)} item={item} calendars={calendars} />
            ))}
          </Card>
        ) : (
          <Card>
            <Copy>
              {today.ahead.from > today.ahead.through
                ? "This is the last day of your week."
                : "Nothing due later this week."}
            </Copy>
          </Card>
        )}
        {!today.ahead.tasksIncluded && <Copy>Deadlines from Tasks aren’t included.</Copy>}
      </View>
    </>
  );
}

function aheadKey(item: CalendarAheadItem) {
  return item.kind === "task_due"
    ? `task-${item.task.id}`
    : `event-${item.occurrence.event.id}-${item.date}`;
}

function AheadRow({ item, calendars }: { item: CalendarAheadItem; calendars: CalendarsById }) {
  const t = useTheme();
  const open = useContext(CalendarEventNavigation);
  const day = formatDay(parseLocalDate(item.date), "weekday");
  if (item.kind === "task_due")
    return (
      <RecordRow
        title={item.task.title}
        subtitle={[
          `Due ${day}`,
          item.task.estimateMinutes ? durationLabel(item.task.estimateMinutes) : null,
        ]
          .filter(Boolean)
          .join(" · ")}
        leading={<Icon name="tasks" size={18} color={workspaceColor(t, "tasks")} />}
        onPress={() =>
          router.push({ pathname: "/task-editor", params: { id: item.task.id, kind: "task" } })
        }
      />
    );
  const { event } = item.occurrence;
  return (
    <RecordRow
      title={event.title}
      subtitle={[day, "All day", calendars.get(event.calendarId)?.name].filter(Boolean).join(" · ")}
      leading={<CalendarDot color={eventColor(event, calendars)} />}
      onPress={() => open(event)}
    />
  );
}
