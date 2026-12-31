import type { LocalDate, TaskWorkspaceItem } from "@personal-os/domain";
import { localDateToIso, sameLocalDate } from "@personal-os/domain";
import { useContext } from "react";
import { Pressable, ScrollView, Text, useWindowDimensions, View } from "react-native";
import { Chevron } from "../../components/chevron";
import {
  PageRefreshIndicator,
  PageRefreshMark,
  usePageRefresh,
} from "../../components/page-refresh";
import { WorkspaceClearance } from "../../components/workspace-clearance";
import { useTheme } from "../../theme";
import { AgendaDays } from "./agenda-days";
import type { PendingMove } from "./grid-logic";
import { dayEvents, dayTitle, formatDay, monthDays, type WeekStart, weekDays } from "./logic";
import { Pager } from "./pager";
import { dayOnPage, firstOfPage, pageOf } from "./phone-grid";
import { useGridEvents } from "./phone-hours";
import { type CalendarsById, eventColor } from "./ui";

const maximumDots = 4;
const gridHeight = 300;

type MonthScope = {
  day: LocalDate;
  today: LocalDate;
  weekStart: WeekStart;
  timeZone: string;
  calendars: CalendarsById;
  pending: PendingMove | null;
  onDay: (day: LocalDate) => void;
  onOpenDay: (day: LocalDate) => void;
};

/** Month on iPhone: every day with its events as dots, and the chosen day's agenda below. */
export function PhoneMonth({
  items,
  onRefresh,
  ...scope
}: MonthScope & { items: readonly TaskWorkspaceItem[]; onRefresh: () => Promise<unknown> }) {
  const { day, today, weekStart, timeZone, calendars, pending, onDay, onOpenDay } = scope;
  const t = useTheme();
  const { fontScale } = useWindowDimensions();
  const clearance = useContext(WorkspaceClearance);
  const refresh = usePageRefresh(undefined, onRefresh);
  const grid = monthDays(day, weekStart);
  const { events, known } = useGridEvents(grid[0] as LocalDate, grid.length, pending);
  return (
    <View style={{ flex: 1 }}>
      <View style={{ flexDirection: "row", paddingHorizontal: 14 }}>
        {weekDays(day, weekStart).map((date) => (
          <Text
            key={formatDay(date, "weekday")}
            aria-hidden
            maxFontSizeMultiplier={1.2}
            style={{ flex: 1, textAlign: "center", color: t.secondary, fontSize: 12 }}
          >
            {formatDay(date, "weekday")}
          </Text>
        ))}
      </View>
      <Pager
        testID="calendar-months"
        index={pageOf("Month", day, weekStart)}
        onIndex={(page) => onDay(dayOnPage("Month", page, day, today, weekStart))}
        style={{ height: gridHeight * Math.min(Math.max(fontScale, 1), 1.2), marginHorizontal: 14 }}
      >
        {(page) => <MonthPage {...scope} month={firstOfPage("Month", page, weekStart)} />}
      </Pager>
      <ScrollView
        style={{ flex: 1 }}
        refreshControl={<PageRefreshIndicator refresh={refresh} />}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: 8,
          paddingBottom: Math.max(clearance, 20) + 60,
          gap: 8,
        }}
      >
        <PageRefreshMark refreshing={refresh.refreshing} top={0} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Open ${formatDay(day)}`}
          onPress={() => onOpenDay(day)}
          style={({ pressed }) => ({
            minHeight: 44,
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            opacity: pressed ? 0.6 : 1,
          })}
        >
          <Text style={{ color: t.ink, fontSize: 20, fontWeight: "700" }}>
            {dayTitle(day, today)}
          </Text>
          <Text style={{ flex: 1, color: t.secondary, fontSize: 15 }}>
            {formatDay(day, "short", today).replace(/^\w+, /, "")}
          </Text>
          <Chevron size="text" color={t.secondary} />
        </Pressable>
        <AgendaDays
          key={localDateToIso(day)}
          events={events}
          items={items}
          from={day}
          days={1}
          today={today}
          timeZone={timeZone}
          calendars={calendars}
          loading={!known}
          dayInTitle
        />
      </ScrollView>
    </View>
  );
}

function MonthPage({
  month,
  day,
  today,
  weekStart,
  timeZone,
  calendars,
  pending,
  onDay,
  onOpenDay,
}: MonthScope & { month: LocalDate }) {
  const t = useTheme();
  const days = monthDays(month, weekStart);
  const { events } = useGridEvents(days[0] as LocalDate, days.length, pending);
  return (
    <View style={{ flex: 1 }}>
      {Array.from({ length: days.length / 7 }, (_, week) => days.slice(week * 7, week * 7 + 7)).map(
        (week) => (
          <View
            key={localDateToIso(week[0] as LocalDate)}
            style={{ flex: 1, flexDirection: "row", borderTopWidth: 0.5, borderColor: t.line }}
          >
            {week.map((date) => {
              const selected = sameLocalDate(date, day);
              const current = sameLocalDate(date, today);
              const inMonth = date.month === month.month;
              const { allDay, timed } = dayEvents(events, date, timeZone);
              const on = [...allDay, ...timed.map(({ event }) => event)];
              const ink = selected
                ? current
                  ? t.white
                  : t.canvas
                : current
                  ? t.calendar
                  : inMonth
                    ? t.ink
                    : t.secondary;
              return (
                <Pressable
                  key={localDateToIso(date)}
                  accessibilityRole="button"
                  accessibilityLabel={[
                    formatDay(date),
                    current ? "today" : null,
                    on.length ? `${on.length} event${on.length === 1 ? "" : "s"}` : null,
                  ]
                    .filter(Boolean)
                    .join(", ")}
                  accessibilityHint={selected ? "Opens the day" : undefined}
                  accessibilityState={{ selected }}
                  // The first tap shows the day below, and the next one opens it.
                  onPress={() => (selected ? onOpenDay(date) : onDay(date))}
                  style={{ flex: 1, alignItems: "center", paddingTop: 3, gap: 1 }}
                >
                  <View
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: 17,
                      alignItems: "center",
                      justifyContent: "center",
                      borderWidth: 2,
                      borderColor: current ? t.calendar : "transparent",
                      backgroundColor: selected ? (current ? t.calendar : t.ink) : "transparent",
                    }}
                  >
                    <Text
                      maxFontSizeMultiplier={1.2}
                      style={{
                        color: ink,
                        fontSize: 17,
                        fontWeight: selected || current ? "700" : "400",
                      }}
                    >
                      {date.day}
                    </Text>
                  </View>
                  <View style={{ flexDirection: "row", gap: 2, height: 5 }}>
                    {on.slice(0, maximumDots).map((event, index) => (
                      <View
                        // biome-ignore lint/suspicious/noArrayIndexKey: a dot has no life of its own.
                        key={index}
                        style={{
                          width: 5,
                          height: 5,
                          borderRadius: 2.5,
                          backgroundColor: eventColor(event, calendars),
                          opacity: inMonth ? 1 : 0.5,
                        }}
                      />
                    ))}
                  </View>
                </Pressable>
              );
            })}
          </View>
        ),
      )}
    </View>
  );
}
