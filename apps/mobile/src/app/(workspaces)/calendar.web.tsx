import { localDateToIso, parseLocalDate } from "@personal-os/domain";
import { useRendererLocation, useRendererNavigate } from "@personal-os/web/expo-host";
import { useEffect } from "react";
import { Pressable, Text, View } from "react-native";
import { useCalendarEvent } from "../../features/calendar/data";
import { CalendarEventRecord } from "../../features/calendar/event-detail";
import { CalendarEventNavigation } from "../../features/calendar/ui";
import { CalendarScreen } from "../../features/calendar/workspace";
import { useTheme } from "../../theme";

export default function BrowserCalendar() {
  const { search } = useRendererLocation();
  const navigate = useRendererNavigate();
  const theme = useTheme();
  const params = new URLSearchParams(search);
  const date = params.get("date");
  const eventId = params.get("event");
  const event = useCalendarEvent(eventId ?? undefined);
  const recurring = !!event.data?.recurrence.length;
  function target(changes: Record<string, string | null>) {
    const next = new URLSearchParams(search);
    for (const [name, value] of Object.entries(changes)) {
      if (value === null) next.delete(name);
      else next.set(name, value);
    }
    return `/calendar${next.size ? `?${next}` : ""}`;
  }
  const weekUrl = target({ view: "week" });
  useEffect(() => {
    if (eventId && recurring) navigate(weekUrl, { replace: true });
  }, [eventId, recurring, navigate, weekUrl]);
  const close = () => navigate(target({ event: null }));
  return (
    <CalendarEventNavigation.Provider
      value={(row) =>
        navigate(target({ event: row.id, ...(row.recurrence.length ? { view: "week" } : {}) }))
      }
    >
      {eventId ? (
        <View style={{ flex: 1 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close event"
            onPress={close}
            style={{ padding: 12 }}
          >
            <Text style={{ color: theme.ink }}>Close event</Text>
          </Pressable>
          {!recurring && <CalendarEventRecord key={eventId} id={eventId} close={close} />}
        </View>
      ) : (
        <CalendarScreen
          browser={{
            view: params.get("view") === "agenda" ? "Agenda" : "Day",
            day: date ? parseLocalDate(date) : null,
            setDay: (day) => navigate(target({ date: day ? localDateToIso(day) : null })),
            setView: (view) => navigate(target({ view: view.toLowerCase() })),
          }}
        />
      )}
    </CalendarEventNavigation.Provider>
  );
}
