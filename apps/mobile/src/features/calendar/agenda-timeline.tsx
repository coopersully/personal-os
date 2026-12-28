import type { LocalDate } from "@personal-os/domain";
import { type ReactNode, useContext, useState } from "react";
import { Pressable, Text, useWindowDimensions, View } from "react-native";
import { Chevron } from "../../components/chevron";
import { Icon } from "../../components/icons";
import { tabular, textStyle, touchTarget, useTheme, withAlpha } from "../../theme";
import type { AgendaRow, AllDayItem } from "./agenda-day";
import { EventPressable } from "./held-event";
import {
  CalendarEventNavigation,
  type CalendarsById,
  eventColor,
  eventSummary,
  nowColor,
} from "./ui";

const timeWidth = 70;
const railWidth = 16;
const rowPadding = 10;
const largestText = 1.4;

/** What lasts all day, as chips above the timeline: a fact about the day, not a time in it. */
export function AllDayStrip({
  items,
  calendars,
}: {
  items: readonly AllDayItem[];
  calendars: CalendarsById;
}) {
  const t = useTheme();
  const open = useContext(CalendarEventNavigation);
  if (!items.length) return null;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {items.map(({ key, event, count }) => {
        const facts = [count, event.status === "tentative" ? "Tentative" : null]
          .filter(Boolean)
          .join(" · ");
        return (
          <EventPressable
            key={key}
            event={event}
            accessibilityRole="button"
            accessibilityLabel={[
              event.title,
              "All day",
              count,
              event.status === "tentative" ? "Tentative" : null,
              event.status === "cancelled" ? "Cancelled" : null,
              calendars.get(event.calendarId)?.name,
            ]
              .filter(Boolean)
              .join(", ")}
            accessibilityHint="Opens event details"
            hitSlop={{ top: 4, bottom: 4 }}
            onPress={() => open(event)}
            style={({ pressed }) => ({
              minHeight: 36,
              maxWidth: "100%",
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
              paddingHorizontal: 12,
              paddingVertical: 6,
              borderRadius: 18,
              backgroundColor: withAlpha(eventColor(event, calendars), 0.17),
              opacity: pressed || event.status === "cancelled" ? 0.6 : 1,
            })}
          >
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={largestText}
              style={{ ...textStyle.subheadline, flexShrink: 1, color: t.ink, fontWeight: "600" }}
            >
              {event.title}
            </Text>
            {!!facts && (
              <Text
                maxFontSizeMultiplier={largestText}
                style={{ ...textStyle.footnote, color: t.ink }}
              >
                {facts}
              </Text>
            )}
          </EventPressable>
        );
      })}
    </View>
  );
}

/** One line of the day: its time, its mark on the rail, and what happens. */
function Line({
  time,
  mark,
  first,
  last,
  strong = false,
  children,
}: {
  time: string | null;
  mark: ReactNode;
  first: boolean;
  last: boolean;
  strong?: boolean;
  children: ReactNode;
}) {
  const t = useTheme();
  const { fontScale } = useWindowDimensions();
  const scale = Math.min(Math.max(fontScale, 1), largestText);
  const middle = rowPadding + (textStyle.headline.lineHeight / 2) * scale;
  return (
    <View style={{ flexDirection: "row", gap: 10 }}>
      <Text
        numberOfLines={1}
        maxFontSizeMultiplier={largestText}
        style={{
          ...textStyle.footnote,
          ...tabular,
          width: timeWidth * scale,
          paddingTop: rowPadding,
          lineHeight: textStyle.headline.lineHeight,
          textAlign: "right",
          color: strong ? t.ink : t.secondary,
          fontWeight: strong ? "600" : "400",
        }}
      >
        {time ?? ""}
      </Text>
      <View style={{ width: railWidth }}>
        {!(first && last) && (
          <View
            style={{
              position: "absolute",
              left: railWidth / 2 - 1,
              width: 2,
              top: first ? middle : 0,
              ...(last ? { height: middle } : { bottom: 0 }),
              backgroundColor: t.line,
            }}
          />
        )}
        <View
          style={{
            position: "absolute",
            top: middle - railWidth / 2,
            width: railWidth,
            height: railWidth,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {mark}
        </View>
      </View>
      <View style={{ flex: 1, paddingVertical: rowPadding }}>{children}</View>
    </View>
  );
}

function Dot({ size, color }: { size: number; color: string }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />
  );
}

/** A day from top to bottom: one rail, each event at its time, and what is over folded away. */
export function AgendaTimeline({
  rows,
  earlier = [],
  day,
  timeZone,
  calendars,
}: {
  rows: readonly AgendaRow[];
  earlier?: readonly AgendaRow[];
  day: LocalDate;
  timeZone: string;
  calendars: CalendarsById;
}) {
  const t = useTheme();
  const open = useContext(CalendarEventNavigation);
  const [showEarlier, setShowEarlier] = useState(false);
  const shown = showEarlier ? [...earlier, ...rows] : rows;
  const quiet = { ...textStyle.subheadline, lineHeight: 22, color: t.secondary };
  return (
    <View>
      {earlier.length > 0 && (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: showEarlier }}
          onPress={() => setShowEarlier(!showEarlier)}
          style={{ minHeight: touchTarget, flexDirection: "row", alignItems: "center", gap: 6 }}
        >
          <Text maxFontSizeMultiplier={largestText} style={quiet}>
            {`Earlier today, ${earlier.length} event${earlier.length === 1 ? "" : "s"}`}
          </Text>
          <Chevron direction={showEarlier ? "up" : "down"} size="text" color={t.secondary} />
        </Pressable>
      )}
      {shown.map((row, index) => {
        const place = { time: row.time, first: index === 0, last: index === shown.length - 1 };
        if (row.kind === "now")
          return (
            <Line key={row.key} {...place} strong mark={<Dot size={12} color={nowColor} />}>
              <View
                testID="agenda-now"
                accessible
                accessibilityLabel={`Now, ${row.clock}`}
                style={{ height: textStyle.headline.lineHeight, justifyContent: "center" }}
              >
                <View style={{ height: 2, borderRadius: 1, backgroundColor: nowColor }} />
              </View>
            </Line>
          );
        if (row.kind === "free")
          return (
            <Line key={row.key} {...place} mark={<Dot size={6} color={t.secondary} />}>
              <Text maxFontSizeMultiplier={largestText} style={quiet}>
                {row.words}
              </Text>
            </Line>
          );
        if (row.kind === "note")
          return (
            <Line
              key={row.key}
              {...place}
              mark={
                <View style={{ backgroundColor: t.canvas }}>
                  <Icon
                    name={row.note.kind === "meal" ? "categoryDining" : "attention"}
                    size={16}
                    color={t.secondary}
                  />
                </View>
              }
            >
              <Text maxFontSizeMultiplier={largestText} style={quiet}>
                {`${row.note.title}, ${row.note.when}.`}
              </Text>
            </Line>
          );
        const { event } = row;
        const cancelled = event.status === "cancelled";
        const over = index < shown.length - rows.length;
        return (
          <EventPressable
            key={row.key}
            event={event}
            testID="agenda-event"
            accessibilityRole="button"
            accessibilityLabel={[
              event.title,
              row.running ? "Happening now" : null,
              eventSummary(event, day, timeZone, calendars).replaceAll(" · ", ", "),
            ]
              .filter(Boolean)
              .join(", ")}
            accessibilityHint="Opens event details"
            onPress={() => open(event)}
            style={({ pressed }) => ({ opacity: pressed || over ? 0.6 : 1 })}
          >
            <Line
              {...place}
              strong={row.running}
              mark={<Dot size={12} color={eventColor(event, calendars)} />}
            >
              <Text
                numberOfLines={2}
                maxFontSizeMultiplier={largestText}
                style={{
                  ...textStyle.headline,
                  color: cancelled ? t.secondary : t.ink,
                  ...(cancelled && { textDecorationLine: "line-through" as const }),
                }}
              >
                {event.title}
              </Text>
              {!!row.detail && (
                <Text
                  numberOfLines={2}
                  maxFontSizeMultiplier={largestText}
                  style={{ ...textStyle.subheadline, color: t.secondary }}
                >
                  {row.detail}
                </Text>
              )}
            </Line>
          </EventPressable>
        );
      })}
    </View>
  );
}
