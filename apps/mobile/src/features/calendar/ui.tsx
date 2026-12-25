import type { Calendar, CalendarEvent, LocalDate } from "@personal-os/domain";
import { router } from "expo-router";
import { createContext, type PropsWithChildren, useContext } from "react";
import { Platform, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Copy as SharedCopy } from "../../components/copy";
import { FormSave } from "../../components/forms/form-save";
import { Arrive } from "../../components/motion";
import { Segments as SharedSegments } from "../../components/segments";
import { radius, spacing, useTheme } from "../../theme";
import { EventRecordRow } from "./held-event";
import { eventPlace, eventTimeLabel, fallbackEventColor } from "./logic";

export type CalendarsById = ReadonlyMap<string, Calendar>;

export function eventColor(event: CalendarEvent, calendars: CalendarsById) {
  return calendars.get(event.calendarId)?.color ?? fallbackEventColor;
}

export function openEvent(event: CalendarEvent) {
  router.push({ pathname: "/calendar-event", params: { id: event.id } });
}

export const CalendarEventNavigation = createContext(openEvent);

/** Everything a row says about an event besides its title, in reading order. */
export function eventSummary(
  event: CalendarEvent,
  day: LocalDate,
  timeZone: string,
  calendars: CalendarsById,
) {
  return [
    eventTimeLabel(event, day, timeZone),
    event.status === "confirmed" ? null : event.status === "tentative" ? "Tentative" : "Cancelled",
    eventPlace(event),
    event.conferenceUrl ? "Video call" : null,
    calendars.get(event.calendarId)?.name,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function CalendarDot({ color }: { color: string }) {
  return (
    <View
      style={{ width: 12, height: 12, borderRadius: 6, marginTop: 4, backgroundColor: color }}
    />
  );
}

export function Card({ children, rows = false }: PropsWithChildren<{ rows?: boolean }>) {
  const t = useTheme();
  return (
    <Arrive
      style={{
        backgroundColor: t.surface,
        borderRadius: radius.panel,
        paddingHorizontal: spacing.lg,
        paddingVertical: rows ? 2 : spacing.lg,
        gap: rows ? 0 : spacing.md,
      }}
    >
      {children}
    </Arrive>
  );
}

export function Copy({ children }: PropsWithChildren) {
  return <SharedCopy secondary>{children}</SharedCopy>;
}

export { SectionTitle } from "../../components/copy";

export function EventRow({
  event,
  day,
  timeZone,
  calendars,
}: {
  event: CalendarEvent;
  day: LocalDate;
  timeZone: string;
  calendars: CalendarsById;
}) {
  const open = useContext(CalendarEventNavigation);
  return (
    <EventRecordRow
      event={event}
      title={event.title}
      subtitle={eventSummary(event, day, timeZone, calendars)}
      leading={<CalendarDot color={eventColor(event, calendars)} />}
      onPress={() => open(event)}
    />
  );
}

export function Segments<T extends string>(props: {
  value: T;
  options: readonly T[];
  onChange: (value: T) => void;
}) {
  return <SharedSegments stretch {...props} />;
}

/** Calendar's capture button: the shared floating plus, lifted clear of the native tab bar. */
export function AddEventButton({ onPress }: { onPress: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View
      pointerEvents="box-none"
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: Platform.OS === "ios" ? 96 - Math.max(insets.bottom, 16) : 0,
      }}
    >
      <FormSave
        workspace="calendar"
        keyboardOffset={0}
        label="Add event"
        icon="add"
        disabled={false}
        onPress={onPress}
      />
    </View>
  );
}
