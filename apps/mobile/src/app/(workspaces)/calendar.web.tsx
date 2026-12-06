import { useRendererLocation, useRendererNavigate } from "@personal-os/web/expo-host";
import { Pressable, Text, View } from "react-native";
import {
  browserCalendarDay,
  browserCalendarDestination,
  browserCalendarEventHref,
  browserCalendarHref,
  browserCalendarView,
} from "../../features/calendar/browser-route";
import { CalendarEventRecord } from "../../features/calendar/event-detail";
import { CalendarEventNavigation } from "../../features/calendar/ui";
import { CalendarScreen } from "../../features/calendar/workspace";
import { useTheme } from "../../theme";

export default function BrowserCalendar() {
  const { search } = useRendererLocation();
  const navigate = useRendererNavigate();
  const theme = useTheme();
  const destination = browserCalendarDestination(search);
  const eventId = destination.event;
  const close = () => navigate(browserCalendarHref(destination, { event: null }));
  return (
    <CalendarEventNavigation.Provider
      value={(row) => navigate(browserCalendarEventHref(destination, row))}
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
          <CalendarEventRecord key={eventId} id={eventId} close={close} />
        </View>
      ) : (
        <CalendarScreen
          browser={{
            view: browserCalendarView(destination),
            day: browserCalendarDay(destination),
            setDay: (day) => navigate(browserCalendarHref(destination, { day })),
            setView: (view) =>
              navigate(
                browserCalendarHref(destination, {
                  view: view.toLowerCase() as "day" | "agenda" | "week" | "month",
                }),
              ),
          }}
        />
      )}
    </CalendarEventNavigation.Provider>
  );
}
