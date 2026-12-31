import type { CalendarEvent, LocalDate, TaskWorkspaceItem } from "@personal-os/domain";
import { localDateAt, localDateToIso, sameLocalDate } from "@personal-os/domain";
import { router } from "expo-router";
import {
  type ComponentRef,
  type RefObject,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import { tick } from "../../components/haptics";
import { motionIsStill } from "../../components/motion";
import {
  PageRefreshIndicator,
  PageRefreshMark,
  usePageRefresh,
} from "../../components/page-refresh";
import { useSteadyPress } from "../../components/steady-press";
import { WorkspaceClearance } from "../../components/workspace-clearance";
import { useTheme, withAlpha } from "../../theme";
import { allDayItems } from "./agenda-day";
import { AllDayStrip } from "./agenda-timeline";
import { useAnsweredEvents, useCalendarEvents, useEventCopies, useNow } from "./data";
import { hourWord, leastEventMinutes, minuteWord } from "./day-timeline";
import { clockParam, type PendingMove, withPendingMove } from "./grid-logic";
import { EventPressable } from "./held-event";
import {
  dayEvents,
  formatDay,
  localMinuteAt,
  occurrenceKey,
  overlapsAnother,
  type WeekStart,
  weekDays,
} from "./logic";
import { Pager } from "./pager";
import { holdMs, PhoneEventBlock } from "./phone-event-block";
import { drawnTime, firstOfPage, pageOf, tappedMinute, weekSpans } from "./phone-grid";
import { WeekHead } from "./phone-week-head";
import { DayTaskItems } from "./task-items";
import { CalendarEventNavigation, type CalendarsById, eventColor, nowColor } from "./ui";

const hourHeight = 60;
const largestText = 1.4;
/** Room over midnight's line for its label. */
const headroom = 10;
const rails = { Day: 48, Week: 34 };
const edges = { Day: 14, Week: 4 };
/** All-day bars a week shows before "+2" takes the last line. */
const allDayLanes = 3;

export type HoursScope = {
  view: "Day" | "Week";
  day: LocalDate;
  today: LocalDate;
  weekStart: WeekStart;
  timeZone: string;
  calendars: CalendarsById;
  pending: PendingMove | null;
  canAdd: boolean;
  /** The usual length of a new event, in minutes. */
  usual: number;
  onDay: (day: LocalDate) => void;
  onOpenDay: (day: LocalDate) => void;
  onMove: (event: CalendarEvent, days: number, minutes: number) => void;
};

/** The events of some days as the person has answered, with a move drawn where it was dropped. */
export function useGridEvents(from: LocalDate, days: number, pending: PendingMove | null) {
  const read = useCalendarEvents(from, days);
  const copies = useEventCopies(from, days);
  const answered = useAnsweredEvents(read.data, copies.data);
  return {
    events: withPendingMove(answered.events ?? [], pending, read.dataUpdatedAt),
    groups: answered.groups,
    /** False while these are another range's events, or none have been read. */
    known: !!read.data && !read.isPlaceholderData,
  };
}

/**
 * Day and Week on iPhone: the same 24 hours, for one day or seven. The hours stay put while days
 * slide past them. A tap adds an event at that half hour, and holding and dragging draws one.
 */
export function PhoneHours({
  due,
  scrolled,
  showNow,
  onRefresh,
  ...scope
}: HoursScope & {
  /** What is due on the day in Day. It lasts no time, so it sits with all day. */
  due: readonly TaskWorkspaceItem[];
  /** Where the hours were left, kept while another view is open. Null opens at now, or at 8 AM. */
  scrolled: RefObject<number | null>;
  /** Changes when the person asks for today, which brings now into view. */
  showNow: number;
  onRefresh: () => Promise<unknown>;
}) {
  const { view, day, today, weekStart, timeZone, onDay, onOpenDay } = scope;
  const t = useTheme();
  const { fontScale } = useWindowDimensions();
  const perHour = hourHeight * Math.min(Math.max(fontScale, 1), largestText);
  const now = useNow();
  const minuteNow = localMinuteAt(now, timeZone);
  const page = pageOf(view, day, weekStart);
  const week = weekDays(day, weekStart);
  const showsToday =
    view === "Day"
      ? sameLocalDate(day, today)
      : week.some((candidate) => sameLocalDate(candidate, today));
  const clearance = useContext(WorkspaceClearance);
  const refresh = usePageRefresh(undefined, onRefresh);
  const [dragging, setDragging] = useState(false);
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const nowOffset = Math.max(0, ((minuteNow - 90) / 60) * perHour);
  const [opening] = useState(
    () => scrolled.current ?? (showsToday ? nowOffset : 8 * perHour - headroom),
  );
  const placed = useRef(false);
  const latest = useRef(nowOffset);
  latest.current = nowOffset;
  const asked = useRef(showNow);
  useEffect(() => {
    if (asked.current === showNow) return;
    asked.current = showNow;
    scroller.current?.scrollTo({ y: latest.current, animated: !motionIsStill() });
  }, [showNow]);
  const rail = rails[view];
  return (
    <View style={{ flex: 1 }}>
      <Pager
        testID="calendar-week-head"
        index={pageOf("Week", day, weekStart)}
        onIndex={(next) => {
          const from = pageOf("Week", day, weekStart);
          const first = firstOfPage("Week", next, weekStart);
          const at = week.findIndex((candidate) => sameLocalDate(candidate, day));
          if (next !== from) onDay(weekDays(first, weekStart)[at] ?? first);
        }}
        style={{
          height: (view === "Day" ? 64 : 56) * Math.min(Math.max(fontScale, 1), 1.2),
          marginLeft: view === "Day" ? edges.Day : rail,
          marginRight: edges[view],
        }}
      >
        {(at) => (
          <HeadPage
            first={firstOfPage("Week", at, weekStart)}
            day={view === "Day" ? day : null}
            today={today}
            timeZone={timeZone}
            onPick={view === "Day" ? onDay : onOpenDay}
          />
        )}
      </Pager>
      {view === "Day" ? (
        <DayAllDay key={localDateToIso(day)} {...scope} first={week[0] as LocalDate} due={due} />
      ) : (
        <WeekAllDay {...scope} days={week} />
      )}
      <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.line }} />
      <ScrollView
        ref={scroller}
        testID="calendar-hours"
        style={{ flex: 1 }}
        scrollEnabled={!dragging}
        contentOffset={{ x: 0, y: opening }}
        scrollEventThrottle={32}
        onContentSizeChange={() => {
          if (placed.current) return;
          placed.current = true;
          scroller.current?.scrollTo({ y: opening, animated: false });
        }}
        onScroll={({ nativeEvent }) => {
          scrolled.current = nativeEvent.contentOffset.y;
        }}
        refreshControl={<PageRefreshIndicator refresh={refresh} />}
        // The last hour clears the bar and the round button.
        contentContainerStyle={{ paddingBottom: Math.max(clearance, 20) + 60 }}
      >
        <PageRefreshMark refreshing={refresh.refreshing} top={0} />
        <View style={{ height: 24 * perHour + headroom, paddingTop: headroom }}>
          {Array.from({ length: 24 }, (_, hour) => hour).map((hour) => (
            <View
              key={hour}
              pointerEvents="none"
              aria-hidden
              style={{ height: perHour, flexDirection: "row" }}
            >
              <Text
                maxFontSizeMultiplier={1.2}
                style={{
                  width: rail,
                  marginTop: -8,
                  paddingRight: 6,
                  textAlign: "right",
                  color: t.secondary,
                  fontSize: view === "Day" ? 13 : 11,
                }}
              >
                {/* The time now takes the place of an hour it would print over. */}
                {showsToday && (Math.abs(hour * 60 - minuteNow) / 60) * perHour < 15
                  ? ""
                  : view === "Week" && hour === 12
                    ? "12"
                    : hourWord(hour)}
              </Text>
              <View
                style={{
                  flex: 1,
                  height: StyleSheet.hairlineWidth,
                  backgroundColor: withAlpha(t.ink, 0.16),
                }}
              />
            </View>
          ))}
          {showsToday && (
            <Text
              aria-hidden
              maxFontSizeMultiplier={1.2}
              style={{
                position: "absolute",
                top: headroom + (minuteNow / 60) * perHour - 8,
                width: rail,
                paddingRight: 6,
                textAlign: "right",
                color: nowColor,
                fontSize: view === "Day" ? 13 : 11,
                fontWeight: "700",
              }}
            >
              {minuteWord(minuteNow)}
            </Text>
          )}
          <Pager
            testID="calendar-hours-pages"
            index={page}
            locked={dragging}
            onIndex={(next) =>
              onDay(
                view === "Day"
                  ? firstOfPage("Day", next, weekStart)
                  : (weekDays(firstOfPage("Week", next, weekStart), weekStart)[
                      week.findIndex((candidate) => sameLocalDate(candidate, day))
                    ] as LocalDate),
              )
            }
            style={{ position: "absolute", top: headroom, bottom: 0, left: rail, right: 0 }}
          >
            {(at, width) => (
              <HoursPage
                {...scope}
                first={firstOfPage(view, at, weekStart)}
                width={width - edges[view]}
                perHour={perHour}
                now={now}
                onDragging={setDragging}
              />
            )}
          </Pager>
        </View>
      </ScrollView>
    </View>
  );
}

function HeadPage({
  first,
  ...head
}: { first: LocalDate } & Pick<
  Parameters<typeof WeekHead>[0],
  "day" | "today" | "timeZone" | "onPick"
>) {
  const { events, known } = useGridEvents(first, 7, null);
  // The first day of a page is already the first of its week.
  const week = useMemo(
    () =>
      Array.from({ length: 7 }, (_, index) =>
        firstOfPage("Day", pageOf("Day", first, "sunday") + index, "sunday"),
      ),
    [first],
  );
  return <WeekHead {...head} week={week} events={known ? events : undefined} />;
}

/** Day's own lane: what is due, then what lasts all day. */
function DayAllDay({
  day,
  first,
  due,
  timeZone,
  calendars,
  pending,
}: HoursScope & { first: LocalDate; due: readonly TaskWorkspaceItem[] }) {
  const t = useTheme();
  const { events } = useGridEvents(first, 7, pending);
  const [listing, setListing] = useState(false);
  const { allDay } = dayEvents(events, day, timeZone);
  if (!allDay.length && !due.length) return null;
  const tasks = due.filter(({ kind }) => kind === "task").length;
  const noun = !tasks ? "reminder" : tasks === due.length ? "task" : null;
  const name = noun
    ? `${due.length} ${noun}${due.length === 1 ? "" : "s"} due`
    : `${due.length} tasks and reminders due`;
  return (
    <ScrollView
      style={{ flexGrow: 0, maxHeight: listing ? 260 : 124 }}
      contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 2, paddingBottom: 10, gap: 8 }}
    >
      {due.length > 0 && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${listing ? "Hide" : "Show"} ${name}`}
          accessibilityState={{ expanded: listing }}
          onPress={() => setListing(!listing)}
          hitSlop={{ top: 6, bottom: 6 }}
          style={({ pressed }) => ({
            alignSelf: "flex-start",
            minHeight: 32,
            justifyContent: "center",
            paddingHorizontal: 12,
            borderRadius: 16,
            backgroundColor: t.surface,
            opacity: pressed ? 0.6 : 1,
          })}
        >
          <Text maxFontSizeMultiplier={1.4} style={{ color: t.ink, fontSize: 15 }}>
            {name}
          </Text>
        </Pressable>
      )}
      {listing && <DayTaskItems items={due} title={null} />}
      <AllDayStrip items={allDayItems(allDay, day, timeZone)} calendars={calendars} />
    </ScrollView>
  );
}

/** Week's lane: a bar over every day an event lasts. */
function WeekAllDay({
  days,
  timeZone,
  calendars,
  pending,
  onOpenDay,
}: HoursScope & { days: readonly LocalDate[] }) {
  const t = useTheme();
  const open = useContext(CalendarEventNavigation);
  const [width, setWidth] = useState(0);
  const { events } = useGridEvents(days[0] as LocalDate, 7, pending);
  const spans = weekSpans(events, days, timeZone);
  if (!spans.length) return null;
  const lanes = Math.max(...spans.map(({ lane }) => lane)) + 1;
  // One lane too many takes the last line, which then says how many more a day has.
  const shown = lanes > allDayLanes ? allDayLanes - 1 : lanes;
  const column = width / 7;
  const row = 20;
  return (
    <View
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
      style={{
        height: Math.min(lanes, allDayLanes) * row + 6,
        marginLeft: rails.Week,
        marginRight: edges.Week,
      }}
    >
      {spans
        .filter(({ lane }) => lane < shown)
        .map(({ event, from, to, lane }) => (
          <EventPressable
            key={occurrenceKey(event)}
            event={event}
            accessibilityRole="button"
            accessibilityLabel={[
              event.title,
              "All day",
              from === to
                ? formatDay(days[from] as LocalDate, "short")
                : `${formatDay(days[from] as LocalDate, "short")} to ${formatDay(days[to] as LocalDate, "short")}`,
              calendars.get(event.calendarId)?.name,
            ]
              .filter(Boolean)
              .join(", ")}
            onPress={() => open(event)}
            style={({ pressed }) => ({
              position: "absolute",
              top: lane * row,
              left: from * column,
              width: Math.max(0, (to - from + 1) * column - 2),
              height: row - 2,
              justifyContent: "center",
              overflow: "hidden",
              borderRadius: 5,
              paddingHorizontal: 4,
              backgroundColor: withAlpha(eventColor(event, calendars), 0.24),
              opacity: pressed || event.status === "cancelled" ? 0.6 : 1,
            })}
          >
            <Text
              numberOfLines={1}
              ellipsizeMode="clip"
              maxFontSizeMultiplier={1.1}
              style={{ color: t.ink, fontSize: 11, fontWeight: "600" }}
            >
              {event.title}
            </Text>
          </EventPressable>
        ))}
      {days.map((day, index) => {
        const more = spans.filter(
          ({ from, to, lane }) => lane >= shown && from <= index && to >= index,
        ).length;
        return (
          more > 0 && (
            <Pressable
              key={localDateToIso(day)}
              accessibilityRole="button"
              accessibilityLabel={`${more} more all day on ${formatDay(day)}`}
              hitSlop={{ top: 4, bottom: 8 }}
              onPress={() => onOpenDay(day)}
              style={{
                position: "absolute",
                top: shown * row,
                left: index * column,
                width: column,
                height: row - 2,
              }}
            >
              <Text
                maxFontSizeMultiplier={1.1}
                style={{ color: t.secondary, fontSize: 11, textAlign: "center" }}
              >
                +{more}
              </Text>
            </Pressable>
          )
        );
      })}
    </View>
  );
}

/** One day, or seven, of events over the hours. */
function HoursPage({
  first,
  width,
  perHour,
  now,
  onDragging,
  ...scope
}: HoursScope & {
  first: LocalDate;
  width: number;
  perHour: number;
  now: Date;
  onDragging: (dragging: boolean) => void;
}) {
  const { view, timeZone, calendars, pending, weekStart } = scope;
  const t = useTheme();
  const count = view === "Day" ? 1 : 7;
  // Day reads its whole week, which the strip over it already needs.
  const { events, groups, known } = useGridEvents(
    weekDays(first, weekStart)[0] as LocalDate,
    7,
    pending,
  );
  const days = Array.from({ length: count }, (_, index) =>
    firstOfPage("Day", pageOf("Day", first, weekStart) + index, weekStart),
  );
  const nowDay = localDateAt(now, timeZone);
  const column = width / count;
  /** The day whose event is lifted, drawn over the days beside it. */
  const [lifted, setLifted] = useState<number | null>(null);
  return (
    <View aria-busy={!known} style={{ flex: 1, flexDirection: "row" }}>
      {days.map((day, index) => {
        const isToday = sameLocalDate(day, nowDay);
        const { timed } = dayEvents(events, day, timeZone, leastEventMinutes);
        return (
          <View
            key={localDateToIso(day)}
            style={{
              width: column,
              zIndex: lifted === index ? 1 : 0,
              ...(count > 1 && {
                borderLeftWidth: StyleSheet.hairlineWidth,
                borderColor: withAlpha(t.ink, 0.12),
                ...(isToday && { backgroundColor: withAlpha(t.calendar, 0.07) }),
              }),
            }}
          >
            <NewEventSurface
              day={day}
              perHour={perHour}
              usual={scope.usual}
              canAdd={scope.canAdd}
              onDragging={onDragging}
            />
            {timed.map((layout) => (
              <PhoneEventBlock
                key={occurrenceKey(layout.event)}
                layout={layout}
                day={day}
                dayIndex={index}
                days={count}
                timeZone={timeZone}
                calendars={calendars}
                groups={groups}
                overlaps={overlapsAnother(layout.event, timed)}
                top={(layout.startMinute / 60) * perHour}
                perHour={perHour}
                columnWidth={column}
                onDragging={(dragging) => {
                  setLifted(dragging ? index : null);
                  onDragging(dragging);
                }}
                onMove={scope.onMove}
              />
            ))}
            {isToday && (
              <View
                testID="calendar-now-line"
                pointerEvents="none"
                aria-hidden
                style={{
                  position: "absolute",
                  zIndex: 2,
                  top: (localMinuteAt(now, timeZone) / 60) * perHour - 4,
                  left: -4,
                  right: 0,
                  flexDirection: "row",
                  alignItems: "center",
                }}
              >
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: nowColor }} />
                <View style={{ flex: 1, height: 1.5, backgroundColor: nowColor }} />
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

const addAt = (day: LocalDate, minute: number, minutes?: number) =>
  router.push({
    pathname: "/calendar-event-edit",
    params: {
      day: localDateToIso(day),
      time: clockParam(minute),
      ...(minutes && { minutes: String(minutes) }),
    },
  });

/** The empty hours of a day. */
function NewEventSurface({
  day,
  perHour,
  usual,
  canAdd,
  onDragging,
}: {
  day: LocalDate;
  perHour: number;
  usual: number;
  canAdd: boolean;
  onDragging: (dragging: boolean) => void;
}) {
  const t = useTheme();
  const [drawn, setDrawn] = useState<{ start: number; end: number } | null>(null);
  const from = useRef(0);
  /** Letting go of a drawn event is not also a tap on the hour under it. */
  const drew = useRef(false);
  const pan = usePanGesture({
    enabled: canAdd,
    activateAfterLongPress: holdMs,
    runOnJS: true,
    disableReanimated: true,
    onActivate: ({ y }) => {
      tick();
      from.current = y;
      drew.current = true;
      onDragging(true);
      setDrawn(drawnTime(y, y, perHour, usual));
    },
    onUpdate: ({ y }) => setDrawn(drawnTime(from.current, y, perHour, usual)),
    onDeactivate: ({ y, canceled }) => {
      onDragging(false);
      setDrawn(null);
      setTimeout(() => {
        drew.current = false;
      }, 50);
      if (canceled) return;
      const { start, end } = drawnTime(from.current, y, perHour, usual);
      addAt(day, start, end - start);
    },
  });
  const steady = useSteadyPress((event) => {
    if (!drew.current)
      addAt(day, tappedMinute(event?.nativeEvent?.locationY ?? 9 * perHour, perHour));
  });
  return (
    <>
      <GestureDetector gesture={pan}>
        <Pressable
          {...steady}
          collapsable={false}
          disabled={!canAdd}
          accessibilityRole="button"
          accessibilityLabel={`Add an event on ${formatDay(day)}`}
          accessibilityHint="Tap an hour, or hold and drag to choose how long."
          style={StyleSheet.absoluteFill}
        />
      </GestureDetector>
      {drawn && (
        <View
          pointerEvents="none"
          testID="calendar-drawn-event"
          style={{
            position: "absolute",
            zIndex: 3,
            left: 0,
            right: 1,
            top: (drawn.start / 60) * perHour,
            height: ((drawn.end - drawn.start) / 60) * perHour,
            overflow: "hidden",
            paddingHorizontal: 4,
            paddingVertical: 2,
            borderRadius: 8,
            backgroundColor: t.calendar,
          }}
        >
          <Text
            maxFontSizeMultiplier={1.1}
            style={{ color: t.white, fontSize: 12, fontWeight: "600" }}
          >
            {`${minuteWord(drawn.start)} to ${minuteWord(drawn.end)}`}
          </Text>
        </View>
      )}
    </>
  );
}
