import type { Calendar, CalendarEvent } from "@personal-os/domain";
import { readableText } from "@personal-os/domain";
import { Stack } from "expo-router";
import { useContext, useMemo } from "react";
import { Pressable, Text, View } from "react-native";
import { Circle, G, Path } from "react-native-svg";
import { actionToast, confirmWithUndo } from "../../components/action-toast";
import { editorActionsOptions } from "../../components/editor-header";
import { MoreOptions } from "../../components/forms/more-options";
import type { PictureProps } from "../../components/picture";
import { picturePalette } from "../../components/picture-palette";
import { PictureScreen } from "../../components/picture-screen";
import type { RowAction } from "../../components/row-action-button";
import { useTheme } from "../../theme";
import { useLooks } from "../appearance/data";
import { useAttendance } from "./attendance";
import {
  useAnsweredEvents,
  useCalendarAnswers,
  useCalendarScope,
  useCopiesDuring,
  useEventsDuring,
} from "./data";
import type { DaySky } from "./day-sky";
import { DaySkyPicture, daySkyHeight } from "./day-sky-picture";
import { blockSummary } from "./event-blocks";
import { EventConflicts } from "./event-conflicts";
import {
  attendeeLabel,
  calendarFreshness,
  calendarSourceLabel,
  eventPlace,
  localMinuteAt,
  reminderLabel,
  timeZoneName,
} from "./logic";
import {
  calendarIcon,
  PageRow,
  Patch,
  Quiet,
  quietColor,
  RowButton,
  RowGroup,
  SheetHeading,
  solidColor,
  whenWords,
} from "./phone-parts";
import { copySource, isFlight, pairKey } from "./same-event";
import { CalendarEventNavigation, type CalendarsById, eventColor } from "./ui";

const conferenceStates = {
  failure: "The link couldn’t be created",
  pending: "The link is still being created",
} as const;

/**
 * One event on iPhone: its time as a drawing, where it is, and every copy of it nohmi folded
 * into one, with a way to split them. What few people need waits under More options.
 */
export function EventPage({
  event,
  calendars,
  timeZone,
  actions,
  onOpenLink,
  onBlocks,
}: {
  event: CalendarEvent;
  calendars: readonly Calendar[] | undefined;
  timeZone: string;
  /** What the "…" menu offers for this event. */
  actions: readonly RowAction[];
  onOpenLink: (url: string) => void;
  /** Opens Block time; undefined when it can't be changed here. */
  onBlocks: (() => void) | undefined;
}) {
  const t = useTheme();
  const byId: CalendarsById = useMemo(
    () => new Map((calendars ?? []).map((calendar) => [calendar.id, calendar])),
    [calendars],
  );
  const calendar = byId.get(event.calendarId);
  const attendance = useAttendance(event);
  const records = useRecords(event);
  const place = eventPlace(event);
  const notes = event.notes ? readableText(event.notes) : null;
  const attendees = event.attendees ?? [];
  const reminders = event.reminders ?? [];
  const freshness = calendar ? calendarFreshness(calendar, timeZone) : null;
  const blocks = blockSummary(event, calendars ?? []);
  const conference =
    event.conferenceStatus === "failure" || event.conferenceStatus === "pending"
      ? conferenceStates[event.conferenceStatus]
      : null;
  const zones = event.allDay
    ? null
    : [
        `Shown in ${timeZoneName(timeZone, event.startsAt)}`,
        event.timezone === timeZone
          ? null
          : `set in ${timeZoneName(event.timezone, event.startsAt)}`,
      ]
        .filter(Boolean)
        .join(", ");
  const facts = [
    whenWords(event, timeZone, new Date()),
    event.status === "tentative" ? "Tentative" : null,
    event.status === "cancelled" ? "Cancelled" : null,
    event.recurrence.length ? "Repeats" : null,
  ].filter(Boolean);
  const hasRows = place || attendance.join || conference || event.url;
  return (
    <PictureScreen
      picture={{
        title: event.title,
        detail: facts.join(" · "),
        ...eventArt(event, timeZone, byId),
      }}
      refreshScope={["calendar", "settings"]}
    >
      <Stack.Screen
        options={{ headerShown: true, title: "", ...editorActionsOptions("More", actions, t) }}
      />
      {hasRows && (
        <RowGroup>
          {!!place && (
            <PageRow
              title={place}
              leading={<Patch icon="location" color={t.calendar} />}
              trailing={
                attendance.directions ? (
                  <RowButton
                    label="Directions"
                    accessibilityLabel={`Directions to ${place}`}
                    onPress={() => attendance.open("directions")}
                  />
                ) : undefined
              }
            />
          )}
          {attendance.join ? (
            <PageRow
              title="Video call"
              detail={new URL(attendance.join).hostname}
              leading={<Patch icon="people" color={t.calendar} />}
              trailing={
                <RowButton
                  label="Join"
                  accessibilityLabel="Join video call"
                  onPress={() => attendance.open("join")}
                />
              }
            />
          ) : (
            conference && (
              <PageRow
                title="Video call"
                detail={conference}
                leading={<Patch icon="people" color={quietColor} />}
              />
            )
          )}
          {!!event.url && (
            <PageRow
              title="Open link"
              detail={new URL(event.url).hostname}
              leading={<Patch icon="globe" color={quietColor} />}
              onPress={() => onOpenLink(event.url as string)}
            />
          )}
        </RowGroup>
      )}
      {!!notes && <Quiet words={notes} />}
      {records && <Copies event={event} records={records} calendars={byId} />}
      <EventConflicts
        event={event}
        timeZone={timeZone}
        calendars={calendars}
        copies={records ?? []}
      />
      {attendees.length > 0 && (
        <>
          <SheetHeading title="Guests" />
          <RowGroup>
            {attendees.map((attendee) => {
              const { title, subtitle } = attendeeLabel(attendee);
              return (
                <PageRow
                  key={attendee.email}
                  title={title}
                  detail={subtitle}
                  leading={<Patch round icon="profile" color={quietColor} />}
                />
              );
            })}
          </RowGroup>
        </>
      )}
      <MoreOptions>
        <RowGroup>
          <PageRow
            title={calendar?.name ?? "Calendar unavailable"}
            detail={
              calendar
                ? [
                    calendarSourceLabel(calendar),
                    calendar.isWritable ? null : "Read only",
                    freshness?.label,
                  ]
                    .filter(Boolean)
                    .join(" · ")
                : "This calendar is no longer connected"
            }
            leading={<Patch round icon="calendar" color={solidColor(eventColor(event, byId))} />}
          />
          {!!zones && (
            <PageRow
              title="Time zone"
              detail={zones}
              leading={<Patch icon="clock" color={quietColor} />}
            />
          )}
          {!!blocks && (
            <PageRow
              title="Blocks time on other calendars"
              detail={blocks}
              leading={<Patch icon="calendar" color={quietColor} />}
              onPress={onBlocks}
            />
          )}
          {reminders.length > 0 && (
            <PageRow
              title="Reminders"
              detail={reminders.map(({ minutes }) => reminderLabel(minutes)).join(" · ")}
              leading={<Patch icon="notification" color={quietColor} />}
            />
          )}
        </RowGroup>
      </MoreOptions>
    </PictureScreen>
  );
}

/** Every record nohmi shows as this one event, the original first. Null when there is only one. */
function useRecords(event: CalendarEvent) {
  const span = { startsAt: event.startsAt, endsAt: event.endsAt };
  const around = useEventsDuring(span);
  const folded = useCopiesDuring({ from: event.startsAt, to: event.endsAt });
  const { events = [], groups } = useAnsweredEvents(around.data, folded.data);
  const group = groups.find(
    ({ eventId, copies }) => eventId === event.id || copies.some(({ id }) => id === event.id),
  );
  const original = events.find(({ id }) => id === group?.eventId);
  return group && original ? ([original, ...group.copies] as const) : null;
}

/** Every copy with where it came from, and the answer that shows them apart. */
function Copies({
  event,
  records,
  calendars,
}: {
  event: CalendarEvent;
  records: readonly [CalendarEvent, ...CalendarEvent[]];
  calendars: CalendarsById;
}) {
  const t = useTheme();
  const open = useContext(CalendarEventNavigation);
  const looks = useLooks();
  const { owner } = useCalendarScope();
  const { answers, save } = useCalendarAnswers();
  if (!answers) return null;
  const [original, ...copies] = records;
  const split = async () => {
    const before = answers.pairs;
    const keys = copies.map((copy) => pairKey(original, copy));
    try {
      await save((latest) => ({
        ...latest,
        pairs: {
          ...latest.pairs,
          ...Object.fromEntries(keys.map((key) => [key, "different" as const])),
        },
      }));
      confirmWithUndo("Shown as separate events", "Each one keeps its own place now.", {
        current: () => !!owner,
        revert: async () => {
          await save((latest) => ({
            ...latest,
            pairs: Object.fromEntries(
              Object.entries({ ...latest.pairs, ...before }).filter(
                ([key]) => !keys.includes(key) || key in before,
              ),
            ),
          }));
          return "undone";
        },
      });
    } catch {
      actionToast("Couldn’t save your answer. Try again.").error();
    }
  };
  return (
    <>
      <SheetHeading
        title={`One ${records.some(({ title }) => isFlight(title)) ? "flight" : "event"}, ${records.length} copies`}
      />
      <View style={{ gap: 12 }}>
        {records.map((record) => {
          const from = calendars.get(record.calendarId);
          return (
            <View
              key={record.id}
              style={{ borderRadius: 18, overflow: "hidden", backgroundColor: t.surface }}
            >
              <PageRow
                title={record.title}
                detail={copySource(record, original, from)}
                leading={
                  <Patch
                    round
                    icon={calendarIcon(from, looks("calendar", record.calendarId))}
                    color={solidColor(eventColor(record, calendars))}
                  />
                }
                onPress={record.id === event.id ? undefined : () => open(record)}
              />
            </View>
          );
        })}
      </View>
      <Pressable
        accessibilityRole="button"
        onPress={() => void split()}
        style={({ pressed }) => ({
          minHeight: 44,
          alignItems: "center",
          justifyContent: "center",
          opacity: pressed ? 0.6 : 1,
        })}
      >
        <Text style={{ color: t.secondary, fontSize: 15, fontWeight: "500" }}>
          These aren’t the same
        </Text>
      </Pressable>
    </>
  );
}

/** A flight is its route; anything else is its place in the day, with the sun over it. */
function eventArt(
  event: CalendarEvent,
  timeZone: string,
  calendars: CalendarsById,
): Pick<PictureProps, "palette" | "art" | "artHeight" | "artLabel"> {
  if (isFlight(event.title))
    return { palette: picturePalette.calendar, art: <Route />, artHeight: 130 };
  const start = localMinuteAt(new Date(event.startsAt), timeZone);
  const end = localMinuteAt(new Date(event.endsAt), timeZone);
  const timed = !event.allDay && end > start;
  const sky: DaySky = {
    from: Math.min(7 * 60, Math.floor(start / 60) * 60),
    to: Math.max(23 * 60, Math.ceil(end / 60) * 60),
    now: event.allDay ? 12 * 60 : start,
    free: [],
    blocks: timed
      ? [{ start, end, color: eventColor(event, calendars), lane: 0, lanes: 1, finished: false }]
      : [],
  };
  return {
    palette: picturePalette.calendar,
    art: <DaySkyPicture sky={event.allDay ? { ...sky, from: 7 * 60, to: 23 * 60 } : sky} />,
    artHeight: daySkyHeight,
  };
}

/** From one airport to the other, with the plane on its way. */
function Route() {
  return (
    <>
      <Path
        d="M14 112 C110 10 280 10 376 92"
        fill="none"
        stroke="#ffffff"
        strokeOpacity={0.45}
        strokeWidth={2.5}
        strokeDasharray="1 8"
        strokeLinecap="round"
      />
      <Circle cx={24} cy={103} r={7} fill="#ffffff" />
      <Circle cx={366} cy={86} r={7} fill="#ffffff" />
      <G transform="translate(182 14) rotate(40)">
        <Path
          d="M3 13l18-8-6 15-3-6zM12 14l4-5"
          transform="scale(1.5)"
          fill="none"
          stroke="#ffffff"
          strokeWidth={2.2}
          strokeLinejoin="round"
        />
      </G>
    </>
  );
}
