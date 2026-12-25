import type {
  CalendarEvent,
  CalendarEventCopies,
  CalendarOccurrence,
  CalendarToday,
} from "@personal-os/domain";
import { localDateAt, localDateToIso, parseLocalDate } from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useContext, useState } from "react";
import { actionToast } from "../../components/action-toast";
import { Arrive } from "../../components/motion";
import { useTheme } from "../../theme";
import { allDayItems } from "./agenda-day";
import { AllDayStrip } from "./agenda-timeline";
import { useCalendarScope } from "./data";
import { eventWhenLabel } from "./logic";
import {
  clockWord,
  EventLine,
  eventDetail,
  foldRoutines,
  listWords,
  PageRow,
  Patch,
  Quiet,
  quietColor,
  RowButton,
  RowGroup,
  SheetHeading,
} from "./phone-parts";
import { mergedRows } from "./same-event";
import {
  dayNotes,
  durationLabel,
  freeTimeCaveats,
  hasCompleteAvailability,
  occurrenceEvent,
} from "./today";
import { CalendarEventNavigation, type CalendarsById } from "./ui";

/** What is left of today after the event in the headline, with how much of it is free. */
export function RestOfToday({
  today,
  lead,
  now,
  calendars,
  eventsOnly = false,
}: {
  today: CalendarToday;
  now: Date;
  lead: CalendarOccurrence | null;
  calendars: CalendarsById;
  /** For Today at a Glance: the events left today, and nothing at all without one. */
  eventsOnly?: boolean;
}) {
  const open = useContext(CalendarEventNavigation);
  const { timeZone } = today;
  const onDay = (item: CalendarOccurrence) =>
    localDateToIso(localDateAt(new Date(item.startsAt), timeZone)) <= today.date;
  const day = parseLocalDate(today.date);
  const allDay = (
    <AllDayStrip
      items={allDayItems(today.allDay.map(occurrenceEvent), day, timeZone)}
      calendars={calendars}
    />
  );
  const items = [
    ...today.happeningNow,
    ...(today.next ? [today.next.occurrence] : []),
    ...today.later,
  ].filter((item) => item !== lead);
  const complete = hasCompleteAvailability(today);
  const free = complete && today.freeTime.totalMinutes > 0;
  const caveats = freeTimeCaveats(today);
  // A missed meal or a stretch without a break is only certain once free time is.
  const notes = complete ? dayNotes(today.checks, timeZone, now) : [];
  const row = ({ key, items: [first, ...more] }: ReturnType<typeof foldRoutines>[number]) => {
    const item = first as CalendarOccurrence;
    return more.length ? (
      <PageRow
        key={key}
        title={`${item.event.title}, ${more.length + 1} times`}
        detail={`Your routine, ${listWords([item, ...more].map((each) => clockWord(each.startsAt, timeZone)))}`}
        leading={<Patch icon="refresh" color={quietColor} />}
        onPress={() => open(item.event)}
      />
    ) : (
      <EventLine
        key={key}
        event={item.event}
        detail={eventDetail(item, timeZone)}
        calendars={calendars}
      />
    );
  };
  const rest = items.filter(onDay);
  // Late in the evening the next commitment can be just past midnight, so not part of today.
  const after = items.filter((item) => !onDay(item));
  if (eventsOnly)
    return rest.length + today.allDay.length ? (
      <Arrive style={{ gap: 10 }}>
        <SheetHeading
          title="Rest of today"
          fact={free ? `${durationLabel(today.freeTime.totalMinutes)} free` : undefined}
        />
        {allDay}
        {rest.length > 0 && <RowGroup>{foldRoutines(rest).map(row)}</RowGroup>}
      </Arrive>
    ) : null;
  return (
    <>
      {(rest.length + today.allDay.length > 0 ||
        notes.length > 0 ||
        free ||
        caveats.length > 0) && (
        <SheetHeading
          title="Rest of today"
          fact={free ? `${durationLabel(today.freeTime.totalMinutes)} free` : undefined}
        />
      )}
      {allDay}
      {rest.length + notes.length > 0 && (
        <RowGroup>
          {foldRoutines(rest).map(row)}
          {notes.map((note) => (
            <PageRow
              key={note.key}
              title={note.title}
              detail={note.when.replace(" – ", " to ")}
              leading={
                <Patch
                  icon={note.kind === "meal" ? "categoryDining" : "attention"}
                  color={quietColor}
                />
              }
            />
          ))}
        </RowGroup>
      )}
      {!rest.length && free && <Quiet words="Nothing else on your calendars." />}
      {caveats.map((caveat) => (
        <Quiet key={caveat} words={caveat} />
      ))}
      {after.length > 0 && (
        <>
          <SheetHeading title="After midnight" />
          <RowGroup>{foldRoutines(after).map(row)}</RowGroup>
        </>
      )}
    </>
  );
}

/** The copies Calendar folded by itself, by where they came from. */
export function MergedForYou({
  groups,
  events,
  calendars,
}: {
  groups: readonly CalendarEventCopies[];
  events: readonly CalendarEvent[];
  calendars: CalendarsById;
}) {
  const t = useTheme();
  const { timeZone = "UTC" } = useCalendarScope();
  const open = useContext(CalendarEventNavigation);
  const [shown, setShown] = useState<string | null>(null);
  const rows = mergedRows(groups, calendars);
  if (!rows.length) return null;
  return (
    <>
      <SheetHeading title="Merged for you" />
      <RowGroup>
        {rows.flatMap((merged) => [
          <PageRow
            key={merged.key}
            title={merged.title}
            detail={merged.detail}
            leading={<Patch icon="check" color={t.finances} />}
            trailing={
              <RowButton
                label={shown === merged.key ? "Hide" : "Show"}
                accessibilityLabel={`${shown === merged.key ? "Hide" : "Show"} ${merged.title}`}
                onPress={() => setShown(shown === merged.key ? null : merged.key)}
              />
            }
          />,
          ...(shown === merged.key
            ? events
                .filter(({ id }) => merged.eventIds.includes(id))
                .map((event) => (
                  <PageRow
                    key={event.id}
                    title={event.title}
                    detail={eventWhenLabel(event, timeZone)}
                    onPress={() => open(event)}
                  />
                ))
            : []),
        ])}
      </RowGroup>
    </>
  );
}

/** How long something added from Mail stays on the page. */
const recent = 2 * 86_400_000;

/** Events the Calendar agent added from Mail in the last days, each with Undo. */
export function AddedForYou({ calendars }: { calendars: CalendarsById }) {
  const t = useTheme();
  const { api, owner, timeZone = "UTC" } = useCalendarScope();
  const cache = useQueryClient();
  const [undoing, setUndoing] = useState(false);
  const added = useQuery({
    queryKey: ["calendar", owner, "agent-events"],
    queryFn: () => api.listCalendarAgentEvents(),
    enabled: !!owner && calendars.size > 0,
    // The page is complete without it.
    meta: { scopedReadFeedback: true },
  });
  const now = Date.now();
  const events = (added.data?.events ?? []).filter(
    ({ status, createdAt, endsAt }) =>
      status === "added" && now - Date.parse(createdAt) < recent && Date.parse(endsAt) > now,
  );
  if (!events.length) return null;
  const undo = async (id: string, title: string) => {
    setUndoing(true);
    const toast = actionToast("Undoing…").loading();
    try {
      await api.undoCalendarAgentEvent(id);
      await cache.invalidateQueries({ queryKey: ["calendar"] });
      actionToast(`Removed ${title}`).success({ id: toast });
    } catch {
      actionToast("Couldn’t undo").error({ id: toast, description: "Try again in a moment." });
    } finally {
      setUndoing(false);
    }
  };
  const today = localDateToIso(localDateAt(new Date(now), timeZone));
  const when = (startsAt: string) => {
    const clock = clockWord(startsAt, timeZone);
    return localDateToIso(localDateAt(new Date(startsAt), timeZone)) === today
      ? clock
      : `${new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" }).format(new Date(startsAt))} ${clock}`;
  };
  return (
    <>
      <SheetHeading title="Added for you" />
      <RowGroup>
        {events.map((event) => (
          <PageRow
            key={event.id}
            title={`${event.title}, ${when(event.startsAt)}`}
            detail={event.evidence.summary}
            leading={<Patch icon="calendar" color={t.calendar} />}
            trailing={
              <RowButton
                label="Undo"
                accessibilityLabel={`Undo ${event.title}`}
                disabled={undoing}
                onPress={() => void undo(event.id, event.title)}
              />
            }
          />
        ))}
      </RowGroup>
    </>
  );
}
