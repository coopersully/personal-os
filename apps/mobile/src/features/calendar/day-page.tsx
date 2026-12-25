import type {
  CalendarEvent,
  CalendarEventCopies,
  LocalDate,
  TaskWorkspaceItem,
} from "@personal-os/domain";
import { addLocalDays, localDateAt, localDateToIso, sameLocalDate } from "@personal-os/domain";
import { router } from "expo-router";
import { useContext, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Placeholder } from "../../components/placeholder";
import { useTheme, withAlpha } from "../../theme";
import { useNow } from "./data";
import {
  freeGaps,
  hourWord,
  leastEventMinutes,
  minuteWord,
  phoneHours,
  placeEvents,
} from "./day-timeline";
import { EventPressable } from "./held-event";
import {
  agendaDayCount,
  agendaSections,
  type DayEventLayout,
  dayEvents,
  eventOccursOnDay,
  eventPlace,
  eventTimeLabel,
  formatClock,
  formatDay,
  itemsDueOnDay,
  localMinuteAt,
  timelineTitleLines,
} from "./logic";
import { EventLine, PageRow, Patch, Quiet, RowButton, RowGroup, SheetHeading } from "./phone-parts";
import { DayTaskItems } from "./task-items";
import { CalendarEventNavigation, type CalendarsById, eventColor } from "./ui";

const gutter = 44;
const nowColor = "#d4005a";

const maximumDots = 3;

type PageProps = {
  events: CalendarEvent[];
  groups: readonly CalendarEventCopies[];
  /** Dated tasks and reminders; empty when they are turned off. */
  items: readonly TaskWorkspaceItem[];
  timeZone: string;
  calendars: CalendarsById;
  /** The events are the previous range's, kept on screen while this range loads. */
  loading: boolean;
};

/** The week around the day, with up to three dots for how full each day is. */
export function WeekStrip({
  week,
  day,
  today,
  events,
  timeZone,
  onPick,
}: {
  week: readonly LocalDate[];
  day: LocalDate;
  today: LocalDate;
  /** Undefined until this week's own events are read. */
  events: readonly CalendarEvent[] | undefined;
  timeZone: string;
  onPick: (day: LocalDate) => void;
}) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
      {week.map((date) => {
        const selected = sameLocalDate(date, day);
        const current = sameLocalDate(date, today);
        const count = (events ?? []).filter((event) =>
          eventOccursOnDay(event, date, timeZone),
        ).length;
        const ink = selected ? t.white : t.ink;
        return (
          <Pressable
            key={date.day}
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
            style={{
              flex: 1,
              maxWidth: 48,
              minHeight: 64,
              alignItems: "center",
              paddingVertical: 8,
              borderRadius: 16,
              backgroundColor: selected ? t.calendar : "transparent",
            }}
          >
            <Text maxFontSizeMultiplier={1.2} style={{ color: ink, fontSize: 12 }}>
              {formatDay(date, "weekday")}
            </Text>
            <Text
              maxFontSizeMultiplier={1.2}
              style={{
                color: selected ? t.white : current ? t.calendar : t.ink,
                fontSize: 18,
                fontWeight: "700",
              }}
            >
              {date.day}
            </Text>
            <View style={{ flexDirection: "row", gap: 2, height: 4, marginTop: 4 }}>
              {Array.from({ length: Math.min(count, maximumDots) }, (_, dot) => (
                <View
                  // biome-ignore lint/suspicious/noArrayIndexKey: the dots are identical.
                  key={dot}
                  testID="busy-dot"
                  style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: ink }}
                />
              ))}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

/** What is due on the day, as one row that opens in place. */
function DueRow({ due, today }: { due: readonly TaskWorkspaceItem[]; today: boolean }) {
  const t = useTheme();
  const [listing, setListing] = useState(false);
  if (!due.length) return null;
  const noun = due.every(({ kind }) => kind === "reminder")
    ? "reminder"
    : due.some(({ kind }) => kind === "reminder")
      ? "task and reminder"
      : "task";
  const name =
    due.length === 1
      ? `1 ${noun} due`
      : `${due.length} ${noun === "task and reminder" ? "tasks and reminders" : `${noun}s`} due`;
  return (
    <>
      <RowGroup>
        <PageRow
          title={today ? `${name} today` : name}
          leading={<Patch icon="check" color={t.tasks} />}
          trailing={
            <RowButton
              label={listing ? "Hide" : "Show"}
              accessibilityLabel={`${listing ? "Hide" : "Show"} tasks and reminders`}
              onPress={() => setListing(!listing)}
            />
          }
        />
      </RowGroup>
      {listing && <DayTaskItems items={due} title={null} />}
    </>
  );
}

/** One day: what is due, what lasts all day, then its hours. A tap on an empty hour adds there. */
export function DayPage({
  events,
  groups,
  items,
  day,
  timeZone,
  calendars,
  loading,
  canAdd,
}: PageProps & { day: LocalDate; canAdd: boolean }) {
  const { allDay, timed } = useMemo(
    () => dayEvents(events, day, timeZone, leastEventMinutes),
    [events, day, timeZone],
  );
  const due = useMemo(() => itemsDueOnDay(items, day, timeZone), [items, day, timeZone]);
  const now = useNow();
  const minuteNow = sameLocalDate(localDateAt(now, timeZone), day)
    ? localMinuteAt(now, timeZone)
    : null;
  // Kept events cannot prove a day is empty; say it is loading instead.
  if (loading && !allDay.length && !timed.length)
    return <Placeholder label="Loading calendar" shape="card" />;
  return (
    <>
      <DueRow key={localDateToIso(day)} due={due} today={minuteNow !== null} />
      {allDay.length > 0 && (
        <RowGroup>
          {allDay.map((event) => (
            <EventLine
              key={event.id}
              event={event}
              calendars={calendars}
              detail={["All day", eventPlace(event)].filter(Boolean).join(" · ")}
            />
          ))}
        </RowGroup>
      )}
      <Timeline
        key={`hours-${localDateToIso(day)}`}
        layouts={timed}
        groups={groups}
        day={day}
        minuteNow={minuteNow}
        timeZone={timeZone}
        calendars={calendars}
        canAdd={canAdd}
      />
    </>
  );
}

function Timeline({
  layouts,
  groups,
  day,
  minuteNow,
  timeZone,
  calendars,
  canAdd,
}: {
  layouts: DayEventLayout[];
  groups: readonly CalendarEventCopies[];
  day: LocalDate;
  minuteNow: number | null;
  timeZone: string;
  calendars: CalendarsById;
  canAdd: boolean;
}) {
  const t = useTheme();
  const openEvent = useContext(CalendarEventNavigation);
  const [earlier, setEarlier] = useState(false);
  const [width, setWidth] = useState(0);
  const { startHour, endHour, folded } = phoneHours(layouts, minuteNow, earlier);
  const { fontScale } = useWindowDimensions();
  const { perHour, top, earlier: passed, placed } = placeEvents(layouts, startHour, fontScale);
  const hours = Array.from({ length: endHour - startHour }, (_, index) => startHour + index);
  const line = withAlpha(t.ink, 0.14);
  return (
    <View>
      {folded && (
        <Pressable
          accessibilityRole="button"
          onPress={() => setEarlier(true)}
          style={{ minHeight: 44, justifyContent: "center" }}
        >
          <Quiet
            words={
              passed ? `Earlier today, ${passed} event${passed === 1 ? "" : "s"}` : "Earlier today"
            }
          />
        </Pressable>
      )}
      <View style={{ height: hours.length * perHour, marginTop: 8 }}>
        {hours.map((hour) => (
          <Pressable
            key={hour}
            accessibilityRole="button"
            accessibilityLabel={`Add an event at ${formatHourLabel(hour)}`}
            disabled={!canAdd}
            onPress={() =>
              router.push({
                pathname: "/calendar-event-edit",
                params: { day: localDateToIso(day), time: `${String(hour).padStart(2, "0")}:00` },
              })
            }
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              top: top(hour * 60),
              height: perHour,
              flexDirection: "row",
            }}
          >
            <Text
              maxFontSizeMultiplier={1.2}
              style={{ width: gutter, marginTop: -8, color: t.secondary, fontSize: 13 }}
            >
              {hourWord(hour)}
            </Text>
            <View
              style={{ flex: 1, height: StyleSheet.hairlineWidth * 2, backgroundColor: line }}
            />
          </Pressable>
        ))}
        <View
          pointerEvents="box-none"
          onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
          style={{ position: "absolute", left: gutter, right: 0, top: 0, bottom: 0 }}
        >
          {freeGaps(layouts, minuteNow)
            .filter((gap) => gap.end > startHour * 60)
            .map((gap) => (
              <View
                key={gap.start}
                pointerEvents="none"
                style={{
                  position: "absolute",
                  left: 0,
                  right: 0,
                  top: top(gap.start) + 5,
                  height: top(gap.end) - top(gap.start) - 9,
                  alignItems: "center",
                  justifyContent: "center",
                  borderWidth: 1.5,
                  borderColor: line,
                  borderRadius: 13,
                }}
              >
                <Text
                  maxFontSizeMultiplier={1.4}
                  style={{ color: t.secondary, fontSize: 14, backgroundColor: t.canvas }}
                >
                  {`Free until ${minuteWord(gap.end)}`}
                </Text>
              </View>
            ))}
          {placed.map(({ event, startMinute, column, columns, top: from, height }) => {
            // Short events one after another sit side by side without being at the same time.
            const overlaps = layouts.some(
              (other) =>
                other.event !== event &&
                Date.parse(other.event.startsAt) < Date.parse(event.endsAt) &&
                Date.parse(other.event.endsAt) > Date.parse(event.startsAt),
            );
            const narrow = columns > 2;
            const textWidth = width / columns - (narrow ? 12 : 26);
            const others = copyNames(event, groups, calendars);
            const detail = [
              startMinute > 0 ? minuteWord(startMinute) : null,
              eventPlace(event),
              others && `also on ${others}`,
            ];
            return (
              <EventPressable
                key={event.id}
                event={event}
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
                accessibilityHint="Opens event details"
                hitSlop={{ top: 8, bottom: 8 }}
                onPress={() => openEvent(event)}
                style={({ pressed }) => ({
                  position: "absolute",
                  top: from,
                  left: `${(column / columns) * 100}%`,
                  width: `${100 / columns}%`,
                  height,
                  paddingRight: columns > 1 ? 3 : 0,
                  opacity: pressed || event.status === "cancelled" ? 0.6 : 1,
                })}
              >
                {/* An opaque base keeps the hour lines from showing through the event. */}
                <View style={{ flex: 1, borderRadius: 13, backgroundColor: t.canvas }}>
                  <View
                    style={{
                      flex: 1,
                      overflow: "hidden",
                      borderRadius: 13,
                      backgroundColor: `${eventColor(event, calendars)}2b`,
                      paddingHorizontal: narrow ? 5 : 12,
                      paddingVertical: height < 40 ? 4 : 7,
                    }}
                  >
                    <Text
                      numberOfLines={
                        narrow ? timelineTitleLines(event.title, textWidth, height) : 1
                      }
                      maxFontSizeMultiplier={1.4}
                      style={{ color: t.ink, fontSize: narrow ? 13 : 15, fontWeight: "600" }}
                    >
                      {event.title}
                    </Text>
                    {height >= 44 && !narrow && (
                      <Text
                        numberOfLines={1}
                        maxFontSizeMultiplier={1.4}
                        style={{ color: t.ink, fontSize: 13 }}
                      >
                        {detail.filter(Boolean).join(" · ")}
                      </Text>
                    )}
                  </View>
                </View>
              </EventPressable>
            );
          })}
          {minuteNow !== null && (
            <View
              testID="calendar-now-line"
              pointerEvents="none"
              accessible={false}
              importantForAccessibility="no-hide-descendants"
              style={{
                position: "absolute",
                top: top(minuteNow) - 6,
                left: -12,
                right: 0,
                flexDirection: "row",
                alignItems: "center",
              }}
            >
              <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: nowColor }} />
              <View style={{ flex: 1, height: 2, backgroundColor: nowColor }} />
            </View>
          )}
        </View>
      </View>
    </View>
  );
}
const formatHourLabel = (hour: number) =>
  formatClock(new Date(Date.UTC(2000, 0, 1, hour)).toISOString(), "UTC");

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

/** Two weeks of days that have something on them. */
export function AgendaPage({
  events,
  items,
  from,
  today,
  timeZone,
  calendars,
  loading,
}: PageProps & { from: LocalDate; today: LocalDate }) {
  const sections = useMemo(() => {
    const eventDays = agendaSections(events, from, agendaDayCount, timeZone);
    // A day with only tasks or reminders due still gets a section.
    return Array.from({ length: agendaDayCount }, (_, index) => addLocalDays(from, index))
      .map((day) => {
        const found = eventDays.find((section) => sameLocalDate(section.day, day));
        return {
          day,
          rows: [...(found?.allDay ?? []), ...(found?.timed ?? [])],
          due: itemsDueOnDay(items, day, timeZone),
        };
      })
      .filter((section) => section.rows.length + section.due.length);
  }, [events, items, from, timeZone]);
  if (!sections.length)
    return loading ? (
      <Placeholder label="Loading calendar" shape="card" />
    ) : (
      <Quiet words={`Nothing scheduled in these ${agendaDayCount} days.`} />
    );
  return (
    <>
      {sections.map(({ day, rows, due }) => (
        <View key={localDateToIso(day)} style={{ gap: 10 }}>
          <SheetHeading
            title={
              sameLocalDate(day, today)
                ? "Today"
                : sameLocalDate(day, addLocalDays(today, 1))
                  ? "Tomorrow"
                  : (formatDay(day).split(",")[0] as string)
            }
            fact={formatDay(day, "short").replace(/^\w+, /, "")}
          />
          {rows.length > 0 && (
            <RowGroup>
              {rows.map((event) => (
                <EventLine
                  key={event.id}
                  event={event}
                  calendars={calendars}
                  detail={[
                    eventTimeLabel(event, day, timeZone).replace(" – ", " to "),
                    eventPlace(event),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                />
              ))}
            </RowGroup>
          )}
          {due.length > 0 && <DayTaskItems items={due} title={null} />}
        </View>
      ))}
    </>
  );
}
