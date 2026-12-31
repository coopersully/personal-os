import type { CalendarEvent, LocalDate, TaskWorkspaceItem } from "@personal-os/domain";
import { localDateToIso } from "@personal-os/domain";
import { ScrollView } from "react-native";
import { AgendaDays } from "./agenda-days";
import { MonthDays } from "./month-picker";
import type { CalendarsById } from "./ui";

export const dayAsideWidth = 320;

/** Beside a wide Day: the month to jump around in, and the day again as its agenda. */
export function DayAside({
  day,
  onPick,
  ...agenda
}: {
  day: LocalDate;
  today: LocalDate;
  timeZone: string;
  events: readonly CalendarEvent[];
  items: readonly TaskWorkspaceItem[];
  calendars: CalendarsById;
  loading: boolean;
  onPick: (day: LocalDate) => void;
}) {
  return (
    <ScrollView
      testID="calendar-day-aside"
      style={{ flexGrow: 0, flexShrink: 0, width: dayAsideWidth }}
      contentContainerStyle={{ gap: 20, paddingBottom: 24 }}
    >
      <MonthDays
        // The month follows the day, and can still be paged away from it.
        key={localDateToIso(day)}
        small
        day={day}
        today={agenda.today}
        timeZone={agenda.timeZone}
        onPick={onPick}
      />
      <AgendaDays {...agenda} from={day} days={1} />
    </ScrollView>
  );
}
