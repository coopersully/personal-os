import type { LocalDate } from "@personal-os/domain";
import { sameLocalDate } from "@personal-os/domain";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Chevron } from "../../components/chevron";
import { Modal } from "../../components/modal";
import { SheetHeader } from "../../components/sheet-header";
import { spacing, touchTarget, useTheme, workspaceColor } from "../../theme";
import { useCalendarEvents, useWeekStart } from "./data";
import { eventOccursOnDay, formatDay, monthDays, monthTitle } from "./logic";

/** Jump to any day: one month at a time, with a dot on the days that have something. */
export function MonthPicker({
  day,
  today,
  timeZone,
  onPick,
  onClose,
}: {
  day: LocalDate;
  today: LocalDate;
  timeZone: string;
  onPick: (day: LocalDate) => void;
  onClose: () => void;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: t.canvas }}>
        <SheetHeader title="Choose a date" label="Close" onClose={onClose} />
        <ScrollView
          contentContainerStyle={{
            gap: spacing.md,
            paddingHorizontal: spacing.page,
            paddingBottom: Math.max(insets.bottom, spacing.page),
          }}
        >
          <MonthDays day={day} today={today} timeZone={timeZone} onPick={onPick} />
        </ScrollView>
      </View>
    </Modal>
  );
}

/** One month of days to pick from. Beside Day it is `small`, and follows the day on screen. */
export function MonthDays({
  day,
  today,
  timeZone,
  small = false,
  onPick,
}: {
  day: LocalDate;
  today: LocalDate;
  timeZone: string;
  small?: boolean;
  onPick: (day: LocalDate) => void;
}) {
  const t = useTheme();
  const tint = workspaceColor(t, "calendar");
  const [month, setMonth] = useState<LocalDate>({ ...day, day: 1 });
  const days = monthDays(month, useWeekStart() ?? "sunday");
  const events = useCalendarEvents(days[0] ?? null, days.length);
  const weeks = Array.from({ length: days.length / 7 }, (_, week) =>
    days.slice(week * 7, week * 7 + 7),
  );
  const move = (by: 1 | -1) =>
    setMonth(({ year, month: current }) => {
      const next = new Date(Date.UTC(year, current - 1 + by, 1));
      return { year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: 1 };
    });
  return (
    <>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <Text
          accessibilityRole="header"
          style={{ flex: 1, color: t.ink, fontSize: small ? 15 : 22, fontWeight: "700" }}
        >
          {monthTitle(month)}
        </Text>
        {([-1, 1] as const).map((by) => (
          <Pressable
            key={by}
            accessibilityRole="button"
            accessibilityLabel={by < 0 ? "Previous month" : "Next month"}
            onPress={() => move(by)}
            style={{
              width: small ? 32 : touchTarget,
              height: small ? 32 : touchTarget,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Chevron direction={by < 0 ? "left" : "right"} size="button" color={t.ink} />
          </Pressable>
        ))}
      </View>
      <View style={{ flexDirection: "row" }}>
        {weeks[0]?.map((date) => (
          <Text
            key={date.day}
            accessible={false}
            importantForAccessibility="no"
            maxFontSizeMultiplier={1.3}
            style={{ flex: 1, textAlign: "center", color: t.secondary, fontSize: 12 }}
          >
            {formatDay(date, "weekday")}
          </Text>
        ))}
      </View>
      {weeks.map((week) => (
        <View key={`${week[0]?.month}-${week[0]?.day}`} style={{ flexDirection: "row" }}>
          {week.map((date) => {
            const inMonth = date.month === month.month;
            const selected = sameLocalDate(date, day);
            const current = sameLocalDate(date, today);
            // Kept events belong to the month before, so they cannot mark this one's days.
            const busy =
              inMonth &&
              !events.isPlaceholderData &&
              !!events.data?.some((event) => eventOccursOnDay(event, date, timeZone));
            if (!inMonth) return <View key={date.day} style={{ flex: 1 }} />;
            return (
              <Pressable
                key={date.day}
                accessibilityRole="button"
                accessibilityLabel={[
                  formatDay(date),
                  current ? "today" : null,
                  busy ? "has events" : null,
                ]
                  .filter(Boolean)
                  .join(", ")}
                accessibilityState={{ selected }}
                aria-selected={selected}
                onPress={() => onPick(date)}
                style={{ flex: 1, minHeight: small ? 36 : 52, alignItems: "center", gap: 2 }}
              >
                <View
                  style={{
                    width: small ? 28 : 36,
                    height: small ? 28 : 36,
                    borderRadius: 18,
                    alignItems: "center",
                    justifyContent: "center",
                    borderWidth: 2,
                    borderColor: current ? tint : "transparent",
                    backgroundColor: selected ? (current ? tint : t.ink) : "transparent",
                  }}
                >
                  <Text
                    style={{
                      color: selected ? t.canvas : current ? tint : t.ink,
                      fontSize: small ? 13 : 17,
                      fontWeight: selected || current ? "700" : "400",
                    }}
                  >
                    {date.day}
                  </Text>
                </View>
                <View
                  style={{
                    width: 4,
                    height: 4,
                    borderRadius: 2,
                    backgroundColor: busy ? t.secondary : "transparent",
                  }}
                />
              </Pressable>
            );
          })}
        </View>
      ))}
    </>
  );
}
