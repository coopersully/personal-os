import type { Calendar, CalendarEvent, LocalDate } from "@personal-os/domain";
import { router } from "expo-router";
import { createContext, type PropsWithChildren } from "react";
import { View } from "react-native";
import { Copy as SharedCopy } from "../../components/copy";
import { eventPlace, eventTimeLabel, fallbackEventColor } from "./logic";
import { rememberOccurrence } from "./opened-occurrence";

export type CalendarsById = ReadonlyMap<string, Calendar>;

export function eventColor(event: CalendarEvent, calendars: CalendarsById) {
  return calendars.get(event.calendarId)?.color ?? fallbackEventColor;
}

/** The line that marks the present moment in a day. */
export const nowColor = "#d4005a";

export function openEvent(event: CalendarEvent) {
  rememberOccurrence(event);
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

export { Card } from "../../components/card";

export function Copy({ children }: PropsWithChildren) {
  return <SharedCopy secondary>{children}</SharedCopy>;
}

export { SectionTitle } from "../../components/copy";
