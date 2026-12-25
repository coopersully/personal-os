import type { CalendarEvent } from "@personal-os/domain";
import { router } from "expo-router";
import { useContext } from "react";
import { Pressable, Text, View } from "react-native";
import { spacing, useTheme } from "../../theme";
import type { DecisionFace } from "../decisions/decision-card";
import {
  MovePicture,
  PairPicture,
  ThingPicture,
  WhenPicture,
} from "../decisions/decision-pictures";
import { useCalendarScope } from "./data";
import { eventPlace, formatClock } from "./logic";
import { clockWord, EventLine, PageRow, Patch, quietColor, RowGroup } from "./phone-parts";
import type { CalendarQuestion } from "./questions";
import { CalendarEventNavigation, type CalendarsById } from "./ui";

const weekday = (instant: string, timeZone: string, style: "short" | "long") =>
  new Intl.DateTimeFormat("en-US", { timeZone, weekday: style }).format(new Date(instant));

/** The two events a duplicate question is about, side by side. Each opens itself. */
export function PairTiles({
  events,
  calendars,
}: {
  events: readonly CalendarEvent[];
  calendars: CalendarsById;
}) {
  const t = useTheme();
  const open = useContext(CalendarEventNavigation);
  const { timeZone = "UTC" } = useCalendarScope();
  return (
    <View style={{ flexDirection: "row", gap: 8, marginTop: 4 }}>
      {events.map((event) => {
        const when = `${weekday(event.startsAt, timeZone, "short")} ${formatClock(event.startsAt, timeZone)}`;
        const calendar = calendars.get(event.calendarId)?.name ?? "Another calendar";
        return (
          <Pressable
            key={event.id}
            accessibilityRole="button"
            accessibilityLabel={[event.title, when, calendar].join(", ")}
            accessibilityHint="Opens event details"
            onPress={() => open(event)}
            style={({ pressed }) => ({
              flex: 1,
              gap: 2,
              padding: spacing.md,
              borderRadius: 16,
              backgroundColor: t.canvas,
              opacity: pressed ? 0.6 : 1,
            })}
          >
            <Text style={{ color: t.ink, fontSize: 15, fontWeight: "700" }}>{event.title}</Text>
            <Text style={{ color: t.ink, fontSize: 14 }}>{when}</Text>
            <Text style={{ color: t.secondary, fontSize: 13 }}>{calendar}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** What the away question would hide, and what is still only tentative. */
export function AwayRows({
  home,
  events,
  calendars,
}: {
  home: readonly CalendarEvent[];
  events: readonly CalendarEvent[];
  calendars: CalendarsById;
}) {
  const { timeZone = "UTC" } = useCalendarScope();
  const waiting = events.filter(
    (event) => event.status === "tentative" && Date.parse(event.startsAt) > Date.now(),
  );
  return (
    <RowGroup>
      {home.map((event) => (
        <EventLine
          key={event.id}
          event={event}
          calendars={calendars}
          detail={`${weekday(event.startsAt, timeZone, "long")} ${clockWord(event.startsAt, timeZone)} · ${eventPlace(event)}`}
        />
      ))}
      {waiting.length > 0 && (
        <PageRow
          title="Waiting to be confirmed"
          detail={
            waiting.length === 1
              ? `${waiting[0]?.title} is still tentative`
              : `${waiting.length} events are still tentative`
          }
          leading={<Patch icon="clock" color={quietColor} />}
          onPress={() =>
            router.push({ pathname: "/calendar-event", params: { id: waiting[0]?.id as string } })
          }
        />
      )}
    </RowGroup>
  );
}

/** What a question looks like on its card: two events side by side, a time moving, or a trip. */
export function questionFace(
  item: CalendarQuestion,
  calendars: CalendarsById,
  timeZone: string,
): Partial<DecisionFace> {
  if (item.kind === "away")
    return {
      detail: item.detail,
      picture: <ThingPicture icon="globe" workspace="calendar" title={item.title} />,
    };
  if (item.kind === "clash") {
    const { clash } = item;
    const place = { to: clash.startsAt, endsAt: clash.endsAt, timeZone };
    return {
      detail: item.title,
      picture:
        clash.kind === "move" ? (
          <MovePicture {...place} from={clash.event.startsAt} workspace="calendar" />
        ) : (
          <WhenPicture
            at={clash.startsAt}
            endsAt={clash.endsAt}
            timeZone={timeZone}
            workspace="calendar"
            title={clash.task.title}
          />
        ),
    };
  }
  const { events } = item.pair;
  const when = (event: CalendarEvent) =>
    `${weekday(event.startsAt, timeZone, "short")} ${formatClock(event.startsAt, timeZone)}`;
  return {
    detail: events.map((event) => `${event.title}, ${when(event)}`).join(" and "),
    picture: (
      <PairPicture
        items={events.map((event) => ({
          key: event.id,
          title: event.title,
          sub: when(event),
          color: calendars.get(event.calendarId)?.color ?? undefined,
        }))}
      />
    ),
    more: "See both events",
    body: <PairTiles events={events} calendars={calendars} />,
  };
}
