import type { CalendarAheadItem, CalendarOccurrence, CalendarToday } from "@personal-os/domain";
import { localDateAt, localDateToIso, parseLocalDate } from "@personal-os/domain";
import { router } from "expo-router";
import { Fragment, useContext } from "react";
import { View } from "react-native";
import { Icon } from "../../components/icons";
import { Placeholder } from "../../components/placeholder";
import { RecordRow } from "../../components/record-row";
import { spacing, useTheme, workspaceColor } from "../../theme";
import { AttendanceActions } from "./attendance";
import { useCalendarToday, useNow } from "./data";
import { eventPlace, formatClock, formatDay } from "./logic";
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
  untilLabel,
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
 * Calendar's today answer (NOH-187, NOH-188): what's happening now, what's next, then the rest of today with the free
 * time between commitments, then what later this week affects today. A view beside Day and
 * Agenda; it needs no agent, because the API computes it.
 */
export function TodayView({ calendars }: { calendars: CalendarsById }) {
  const t = useTheme();
  const read = useCalendarToday();
  const now = useNow();
  if (read.isPending) return <Placeholder label="Loading today" shape="card" />;
  const today = read.data;
  if (!today || today.date !== localDateToIso(localDateAt(now, today.timeZone)))
    return (
      <RecordRow
        title="Retry loading"
        leading={<Icon name="disconnected" color={workspaceColor(t, "calendar")} />}
        onPress={() => void read.refetch()}
      />
    );
  const answer = currentAnswer(today, read);
  return <TodayAnswer today={answer} now={now} calendars={calendars} />;
}

/**
 * On reconnect a paused read resumes fetching with the old success still cached. Keep its event
 * details, but wait for the new answer before showing free time.
 */
export function currentAnswer(
  today: CalendarToday,
  read: Pick<ReturnType<typeof useCalendarToday>, "isRefetchError" | "fetchStatus">,
): CalendarToday {
  return read.isRefetchError || read.fetchStatus !== "idle"
    ? {
        ...today,
        freeTime: { ...today.freeTime, coverage: { complete: false, reasons: ["stale"] } },
      }
    : today;
}

export function TodayAnswer({
  today,
  now,
  calendars,
  lead,
}: {
  today: CalendarToday;
  now: Date;
  calendars: CalendarsById;
  /**
   * The event the drawing above already names, with its links; null when it names none. The next
   * commitment then joins the rest of today instead of having a section of its own.
   */
  lead?: CalendarOccurrence | null;
}) {
  const t = useTheme();
  const open = useContext(CalendarEventNavigation);
  const day = parseLocalDate(today.date);
  const pictured = lead !== undefined;
  const next = today.next?.occurrence;
  // Late in the evening the next commitment can be just past midnight, so not part of today.
  const tomorrow =
    !!next && localDateToIso(localDateAt(new Date(next.startsAt), today.timeZone)) > today.date;
  const rows = restOfToday(
    pictured && next && !tomorrow ? { ...today, later: [next, ...today.later] } : today,
  );
  const caveats = freeTimeCaveats(today);
  const availabilityComplete = hasCompleteAvailability(today);
  const notes = availabilityComplete ? dayNotes(today.checks, today.timeZone, now) : [];
  const { mustDos } = today.checks;
  const mustDoLine = mustDoSummary(mustDos, availabilityComplete);
  const hasRest =
    today.allDay.length + rows.length > 0 ||
    notes.length > 0 ||
    caveats.length > 0 ||
    (availabilityComplete && today.freeTime.totalMinutes > 0);
  const freeTotal = availabilityComplete && !!today.freeTime.totalMinutes && (
    <Copy>{`${durationLabel(today.freeTime.totalMinutes)} free`}</Copy>
  );
  // An event can end between two reads of the answer; it is then no longer happening.
  const happening = today.happeningNow.filter(({ endsAt }) => Date.parse(endsAt) > now.getTime());
  return (
    <>
      {happening.length > 0 && (
        <View style={{ gap: spacing.sm }}>
          <SectionTitle>Now</SectionTitle>
          <Card rows>
            {happening.map((occurrence) => (
              <Fragment key={`now-${occurrence.event.id}-${occurrence.startsAt}`}>
                <RecordRow
                  title={occurrence.event.title}
                  subtitle={[
                    untilLabel(occurrence.endsAt, today.timeZone, now),
                    eventPlace(occurrence.event),
                    calendars.get(occurrence.event.calendarId)?.name,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  leading={<CalendarDot color={eventColor(occurrence.event, calendars)} />}
                  onPress={() => open(occurrence.event)}
                />
                {occurrence !== lead && <AttendanceActions event={occurrence.event} />}
              </Fragment>
            ))}
          </Card>
        </View>
      )}
      {(!pictured || tomorrow) && (
        <View style={{ gap: spacing.sm }}>
          <SectionTitle>{tomorrow ? "After midnight" : "Next"}</SectionTitle>
          {next ? (
            <Card rows>
              <RecordRow
                title={next.event.title}
                subtitle={[
                  `${formatClock(next.startsAt, today.timeZone)} · ${startsInLabel(next.startsAt, now)}`,
                  eventPlace(next.event),
                  calendars.get(next.event.calendarId)?.name,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                leading={<CalendarDot color={eventColor(next.event, calendars)} />}
                onPress={() => open(next.event)}
              />
              {next !== lead && <AttendanceActions event={next.event} />}
            </Card>
          ) : (
            <Card>
              <Copy>No upcoming commitments on shown calendars.</Copy>
            </Card>
          )}
        </View>
      )}
      {hasRest && (
        <View style={{ gap: spacing.sm }}>
          {pictured ? (
            <View
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                alignItems: "baseline",
                justifyContent: "space-between",
                columnGap: spacing.sm,
              }}
            >
              <SectionTitle>Rest of today</SectionTitle>
              {freeTotal}
            </View>
          ) : (
            <>
              <SectionTitle>Rest of today</SectionTitle>
              {freeTotal}
            </>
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
      {today.ahead.items.length > 0 && (
        <View style={{ gap: spacing.sm }}>
          <SectionTitle>Later this week</SectionTitle>
          <Card rows>
            {today.ahead.items.map((item) => (
              <AheadRow key={aheadKey(item)} item={item} calendars={calendars} />
            ))}
          </Card>
        </View>
      )}
      {!today.ahead.tasksIncluded && <Copy>Deadlines from Tasks aren’t included.</Copy>}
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
