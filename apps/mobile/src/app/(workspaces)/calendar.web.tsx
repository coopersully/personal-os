import { calendarDefaultView, compactCalendarWidth } from "@personal-os/client-features/calendar";
import { useRendererLocation, useRendererNavigate } from "@personal-os/web/renderer";
import { ActivityIndicator, Pressable, Text, useWindowDimensions, View } from "react-native";
import { HeaderRoom } from "../../components/header-room";
import {
  browserCalendarDay,
  browserCalendarDestination,
  browserCalendarEventHref,
  browserCalendarHref,
  browserCalendarView,
  calendarOpeningView,
} from "../../features/calendar/browser-route";
import { useCalendarLayoutPreferences } from "../../features/calendar/data";
import { CalendarEventRecord } from "../../features/calendar/event-detail";
import { BrowserCalendarGrid } from "../../features/calendar/grid.web";
import { rememberOccurrence } from "../../features/calendar/opened-occurrence";
import { CalendarEventNavigation } from "../../features/calendar/ui";
import { CalendarScreen } from "../../features/calendar/workspace";
import { useTheme } from "../../theme";

/**
 * Calendar in the browser. Every view is Expo-owned (inventory I-4): day and agenda use the
 * iPhone screen, week and month the DOM grids. Bare `/calendar` opens the account's layout
 * preference, or week on a wide viewport and Next on a narrow one, without rewriting the address.
 */
export default function BrowserCalendar() {
  const { search } = useRendererLocation();
  const navigate = useRendererNavigate();
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const preferences = useCalendarLayoutPreferences();
  const destination = browserCalendarDestination(search);
  const eventId = destination.event;
  const close = () => navigate(browserCalendarHref(destination, { event: null }));
  // A written view needs no preference; bare Calendar waits for it so it opens only once. A
  // wide window opens the week grid; a narrow one opens Next (NOH-187) unless the account chose a
  // default grid or the address has a date, since Next is always today.
  const compact = width <= compactCalendarWidth;
  const layout = destination.view
    ? browserCalendarView(destination)
    : preferences.ready
      ? compact &&
        (!preferences.calendarView || preferences.calendarView === "auto") &&
        !destination.date
        ? calendarOpeningView
        : browserCalendarView(destination, calendarDefaultView(preferences.calendarView, compact))
      : null;
  const grid = layout === "Week" || layout === "Month" ? layout : null;
  // Likewise a grid without a written `weekends` waits for the account's choice.
  const waiting = !layout || (grid && destination.weekends === undefined && !preferences.ready);
  return (
    <CalendarEventNavigation.Provider
      value={(event) => {
        rememberOccurrence(event);
        navigate(browserCalendarEventHref(destination, event));
      }}
    >
      {eventId ? (
        <View style={{ flex: 1 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close event"
            onPress={close}
            style={{
              alignSelf: "flex-start",
              minHeight: 44,
              justifyContent: "center",
              padding: 12,
            }}
          >
            <Text style={{ color: theme.ink }}>Back to Calendar</Text>
          </Pressable>
          <HeaderRoom value={0}>
            <CalendarEventRecord key={eventId} id={eventId} close={close} />
          </HeaderRoom>
        </View>
      ) : waiting || !layout ? (
        <ActivityIndicator
          color={theme.secondary}
          accessibilityLabel="Loading calendar"
          style={{ padding: 24 }}
        />
      ) : grid ? (
        // Full width: the grids are the desktop layout, not the 620 px reading column of Screen.
        <View style={{ flex: 1, minHeight: 0 }}>
          <BrowserCalendarGrid
            view={grid}
            destination={destination}
            includeWeekends={destination.weekends ?? preferences.showWeekends}
            navigate={navigate}
          />
        </View>
      ) : (
        <CalendarScreen
          browser={{
            view: layout === "Agenda" || layout === "Next" ? layout : "Day",
            day: browserCalendarDay(destination),
            setDay: (day) => navigate(browserCalendarHref(destination, { day })),
            setView: (next) =>
              navigate(
                browserCalendarHref(destination, {
                  view: next.toLowerCase() as "day" | "agenda" | "next" | "week" | "month",
                }),
              ),
          }}
        />
      )}
    </CalendarEventNavigation.Provider>
  );
}
