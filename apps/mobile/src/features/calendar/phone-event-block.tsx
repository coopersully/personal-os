import type { CalendarEvent, CalendarEventCopies, LocalDate } from "@personal-os/domain";

import { type ReactNode, useContext, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import { tick } from "../../components/haptics";
import { useHoldMenu } from "../../components/hold-menu";
import { useSteadyPress } from "../../components/steady-press";
import { useTheme, withAlpha } from "../../theme";
import { minuteWord } from "./day-timeline";
import { useEventHold } from "./event-actions";
import { canMoveOnGrid } from "./grid-logic";
import { type DayEventLayout, eventPlace, eventTimeLabel, timelineTitleLines } from "./logic";
import { draggedMinutes } from "./phone-grid";
import { CalendarEventNavigation, type CalendarsById, eventColor } from "./ui";

/** How long a finger rests before it lifts an event or starts to draw a new one. */
export const holdMs = 350;
/** A finger that moved less than this only held the event, which opens its menu. */
const still = 8;

/**
 * An event on the hours. A tap opens it. Holding lifts it: moved, it lands at the new time, and let
 * go in place, it opens the event's menu, as an app does on the Home Screen.
 */
export function PhoneEventBlock({
  layout,
  day,
  dayIndex,
  days,
  timeZone,
  calendars,
  groups,
  overlaps,
  top,
  perHour,
  columnWidth,
  onDragging,
  onMove,
}: {
  layout: DayEventLayout;
  day: LocalDate;
  dayIndex: number;
  days: number;
  timeZone: string;
  calendars: CalendarsById;
  groups: readonly CalendarEventCopies[];
  overlaps: boolean;
  top: number;
  perHour: number;
  columnWidth: number;
  onDragging: (dragging: boolean) => void;
  onMove: (event: CalendarEvent, days: number, minutes: number) => void;
}) {
  const t = useTheme();
  const open = useContext(CalendarEventNavigation);
  const { event, startMinute, endMinute, column, columns } = layout;
  const { props: holding, menu, held } = useHoldMenu(event.title, useEventHold(event));
  const movable = canMoveOnGrid(event, calendars.get(event.calendarId));
  const [drag, setDrag] = useState<{ days: number; minutes: number } | null>(null);
  const moved = (at: { translationX: number; translationY: number }) => ({
    days: Math.min(
      days - 1 - dayIndex,
      Math.max(-dayIndex, Math.round(at.translationX / columnWidth)),
    ),
    minutes: draggedMinutes(at.translationY, startMinute, perHour),
  });
  /** A drag can end on the block itself, which is not a tap. */
  const dragged = useRef(false);
  const pan = usePanGesture({
    enabled: movable,
    activateAfterLongPress: holdMs,
    runOnJS: true,
    disableReanimated: true,
    onActivate: () => {
      tick();
      dragged.current = true;
      onDragging(true);
      setDrag({ days: 0, minutes: 0 });
    },
    onUpdate: (at) => setDrag(moved(at)),
    onDeactivate: (at) => {
      onDragging(false);
      setDrag(null);
      setTimeout(() => {
        dragged.current = false;
      }, 50);
      if (at.canceled) return;
      if (Math.hypot(at.translationX, at.translationY) < still)
        holding.onLongPress?.({
          nativeEvent: { pageX: at.absoluteX, pageY: at.absoluteY },
        } as never);
      else {
        const to = moved(at);
        if (to.days || to.minutes) onMove(event, to.days, to.minutes);
      }
    },
  });
  const steady = useSteadyPress(() => {
    if (!dragged.current) open(event);
  });
  const { onLongPress, ...rest } = holding;
  const week = days > 1;
  const width = columnWidth / columns;
  const height = Math.max(week ? 18 : 26, ((endMinute - startMinute) / 60) * perHour - 2);
  const narrow = week || columns > 2;
  const padding = week ? 3 : narrow ? 6 : 10;
  const others = copyNames(event, groups, calendars);
  const color = eventColor(event, calendars);
  const from = startMinute + (drag?.minutes ?? 0);
  const detail = drag
    ? `${minuteWord(from)} to ${minuteWord(from + endMinute - startMinute)}`
    : [
        startMinute > 0 ? minuteWord(startMinute) : null,
        eventPlace(event),
        others && `also on ${others}`,
      ]
        .filter(Boolean)
        .join(" · ");
  const lines = week
    ? Math.max(1, Math.floor((height - 4) / 13))
    : narrow
      ? timelineTitleLines(event.title, width - 2 * padding, height)
      : 1;
  const block: ReactNode = (
    <Pressable
      {...rest}
      {...steady}
      {...(!movable && { onLongPress })}
      testID="calendar-timeline-event"
      accessibilityRole="button"
      accessibilityLabel={[
        event.title,
        eventTimeLabel(event, day, timeZone),
        calendars.get(event.calendarId)?.name,
        others && `also on ${others}`,
        overlaps ? "overlaps another event" : null,
      ]
        .filter(Boolean)
        .join(", ")}
      accessibilityHint={
        movable ? "Opens event details. Hold and drag to move it." : "Opens event details"
      }
      style={({ pressed }) => ({
        flex: 1,
        // An opaque base keeps the hour lines from showing through the event.
        borderRadius: week ? 5 : 10,
        backgroundColor: t.canvas,
        opacity: ((pressed || held) && !drag) || event.status === "cancelled" ? 0.6 : 1,
        ...(drag && { boxShadow: "0px 8px 20px -6px rgba(0,0,0,0.45)" }),
      })}
    >
      <View
        style={{
          flex: 1,
          overflow: "hidden",
          borderRadius: week ? 5 : 10,
          backgroundColor: withAlpha(color, drag ? 0.42 : 0.24),
          paddingHorizontal: padding,
          paddingVertical: week ? 2 : height < 48 ? 3 : 6,
        }}
      >
        {/* A sliver of a crowded week shows its color; the day has room for its name. */}
        {width >= 22 && (
          <Text
            numberOfLines={lines}
            ellipsizeMode={week ? "clip" : "tail"}
            maxFontSizeMultiplier={week ? 1.1 : 1.4}
            style={{
              color: t.ink,
              fontSize: week ? 11 : narrow ? 13 : 15,
              ...(week && { lineHeight: 13 }),
              fontWeight: "600",
              ...(event.status === "cancelled" && { textDecorationLine: "line-through" }),
            }}
          >
            {week && drag ? minuteWord(from) : event.title}
          </Text>
        )}
        {(height >= 40 || drag) && !narrow && !!detail && (
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={1.4}
            style={{ color: t.ink, fontSize: 13 }}
          >
            {detail}
          </Text>
        )}
      </View>
    </Pressable>
  );
  return (
    <View
      pointerEvents="box-none"
      style={{
        position: "absolute",
        zIndex: drag ? 10 : 1,
        top: top + 1,
        left: column * width,
        width,
        height,
        paddingRight: week ? 1 : columns > 1 ? 3 : 0,
        transform: [
          { translateX: (drag?.days ?? 0) * columnWidth },
          { translateY: ((drag?.minutes ?? 0) / 60) * perHour },
        ],
      }}
    >
      <GestureDetector gesture={pan}>
        <View collapsable={false} style={{ flex: 1 }}>
          {block}
        </View>
      </GestureDetector>
      {menu}
    </View>
  );
}

/** The other calendars an event is also on, for "also on Work". */
function copyNames(
  event: CalendarEvent,
  groups: readonly CalendarEventCopies[],
  calendars: CalendarsById,
) {
  const copies = groups.find(({ eventId }) => eventId === event.id)?.copies ?? [];
  return [
    ...new Set(
      copies.flatMap((copy) =>
        copy.calendarId === event.calendarId ? [] : (calendars.get(copy.calendarId)?.name ?? []),
      ),
    ),
  ].join(" and ");
}
