import type { CalendarEvent, LocalDate } from "@personal-os/domain";
import { localDateToIso, sameLocalDate } from "@personal-os/domain";
import { Pressable, Text, View } from "react-native";
import { useTheme } from "../../theme";
import { eventOccursOnDay, formatDay } from "./logic";

const maximumDots = 3;

/**
 * The seven days over the hours. In Day it picks a day and says how full each one is; in Week each
 * day stands over its own column and opens that day.
 */
export function WeekHead({
  week,
  day,
  today,
  events,
  timeZone,
  onPick,
}: {
  week: readonly LocalDate[];
  /** The day on screen, or null when the whole week is. */
  day: LocalDate | null;
  today: LocalDate;
  /** Undefined until this week's own events are read. */
  events: readonly CalendarEvent[] | undefined;
  timeZone: string;
  onPick: (day: LocalDate) => void;
}) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: "row" }}>
      {week.map((date) => {
        const selected = !!day && sameLocalDate(date, day);
        const current = sameLocalDate(date, today);
        const count = (events ?? []).filter((event) =>
          eventOccursOnDay(event, date, timeZone),
        ).length;
        // Today is always blue, as a ring until it is the day on screen. The day on screen is filled.
        const filled = selected || (current && !day);
        const ink = filled ? (current ? t.white : t.canvas) : current ? t.calendar : t.ink;
        return (
          <Pressable
            key={localDateToIso(date)}
            accessibilityRole="button"
            accessibilityLabel={[
              formatDay(date),
              current ? "today" : null,
              count ? `${count} event${count === 1 ? "" : "s"}` : null,
            ]
              .filter(Boolean)
              .join(", ")}
            accessibilityState={{ selected }}
            onPress={() => onPick(date)}
            style={{ flex: 1, alignItems: "center", gap: 2, paddingBottom: 2 }}
          >
            <Text
              maxFontSizeMultiplier={1.2}
              style={{
                color: current ? t.calendar : t.secondary,
                fontSize: 12,
                fontWeight: current ? "700" : "400",
              }}
            >
              {formatDay(date, "weekday")}
            </Text>
            <View
              style={{
                width: 36,
                height: 36,
                borderRadius: 18,
                alignItems: "center",
                justifyContent: "center",
                borderWidth: 2,
                borderColor: current ? t.calendar : "transparent",
                backgroundColor: filled ? (current ? t.calendar : t.ink) : "transparent",
              }}
            >
              <Text
                maxFontSizeMultiplier={1.2}
                style={{ color: ink, fontSize: 18, fontWeight: filled || current ? "700" : "500" }}
              >
                {date.day}
              </Text>
            </View>
            {day && (
              <View style={{ flexDirection: "row", gap: 2, height: 4 }}>
                {Array.from({ length: Math.min(count, maximumDots) }, (_, dot) => (
                  <View
                    // biome-ignore lint/suspicious/noArrayIndexKey: the dots are identical.
                    key={dot}
                    testID="busy-dot"
                    style={{
                      width: 4,
                      height: 4,
                      borderRadius: 2,
                      backgroundColor: current ? t.calendar : t.secondary,
                    }}
                  />
                ))}
              </View>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}
