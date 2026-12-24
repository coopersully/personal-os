import type { CalendarEvent, LocalDate, TaskWorkspaceItem } from "@personal-os/domain";
import { addLocalDays, localDateAt, localDateToIso, sameLocalDate } from "@personal-os/domain";
import { router } from "expo-router";
import { useContext, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Icon } from "../../components/icons";
import { hasPictures } from "../../components/picture-screen";
import { Placeholder } from "../../components/placeholder";
import { RecordRow } from "../../components/record-row";
import { Screen } from "../../components/screen";
import { radius, spacing, touchTarget, useTheme, workspaceColor } from "../../theme";
import { calendarOpeningView } from "./browser-route";
import { CalendarPicker } from "./calendar-picker";
import {
  useCalendarEvents,
  useCalendarRefresh,
  useCalendarScope,
  useCalendars,
  useCalendarTaskItems,
  useCalendarToday,
  useNow,
  useTasksInCalendar,
  useToday,
  useWeekStart,
} from "./data";
import {
  agendaDayCount,
  agendaSections,
  calendarFreshness,
  type DayEventLayout,
  dayEvents,
  dayTitle,
  eventOccursOnDay,
  eventTimeLabel,
  formatDay,
  formatHour,
  itemsDueOnDay,
  localMinuteAt,
  timelineHours,
  timelineTitleLines,
  weekDays,
} from "./logic";
import { MonthPicker } from "./month-picker";
import { DayTaskItems } from "./task-items";
import { TodayPage } from "./today-page";
import { TodayView } from "./today-view";
import {
  AddEventButton,
  CalendarEventNavigation,
  type CalendarsById,
  Card,
  Copy,
  EventRow,
  eventColor,
  SectionTitle,
  Segments,
} from "./ui";

const views = ["Next", "Day", "Agenda"] as const;
const hourHeight = 56;
const gutter = 52;
/** Tasks and reminders Day lists above the timeline before they fold into one row. */
const dueRowLimit = 2;

/** Calendar on iPhone: one day's timeline or a rolling agenda, never the web week grid. */
export function CalendarScreen({
  browser,
}: {
  browser?: {
    day: LocalDate | null;
    view: "Day" | "Agenda" | "Next";
    setDay: (day: LocalDate | null) => void;
    setView: (view: "Day" | "Agenda" | "Next" | "Week" | "Month") => void;
  };
} = {}) {
  const t = useTheme();
  const tint = workspaceColor(t, "calendar");
  const { timeZone } = useCalendarScope();
  const today = useToday(timeZone);
  const [nativePicked, setNativePicked] = useState<LocalDate | null>(null);
  const [nativeView, setNativeView] = useState<(typeof views)[number]>(calendarOpeningView);
  const [choosing, setChoosing] = useState(false);
  const [jumping, setJumping] = useState(false);
  const picked = browser ? browser.day : nativePicked;
  const setPicked = browser?.setDay ?? setNativePicked;
  const view = browser?.view ?? nativeView;
  const day = picked ?? today;
  const weekStart = useWeekStart();
  const week = useMemo(() => (day && weekStart ? weekDays(day, weekStart) : []), [day, weekStart]);
  // Next reads its own answer; the events behind Day and Agenda are read only when shown.
  // Next always answers for today, so it has no date of its own to move through.
  const next = view === "Next";
  // Except on iPhone, whose drawing of today also shows the events that have ended.
  const sky = next && hasPictures;
  const events = useCalendarEvents(
    sky ? today : view === "Day" ? (week[0] ?? null) : day,
    sky ? 1 : view === "Day" ? 7 : agendaDayCount,
    !next || sky,
  );
  const todayAnswer = useCalendarToday(next);
  const calendars = useCalendars();
  const tasksInCalendar = useTasksInCalendar();
  const taskItems = useCalendarTaskItems(
    day,
    view === "Day" ? 1 : agendaDayCount,
    tasksInCalendar.shown && !next,
  );
  const refresh = useCalendarRefresh(
    sky ? [todayAnswer, events, calendars] : next ? [todayAnswer, calendars] : [events, calendars],
  );
  const dueItems = tasksInCalendar.shown ? (taskItems.data ?? []) : [];
  const calendarsById: CalendarsById = useMemo(
    () => new Map((calendars.data ?? []).map((calendar) => [calendar.id, calendar])),
    [calendars.data],
  );
  if (!day || !today || !timeZone)
    return (
      <Screen chrome>
        <RecordRow
          title="Set your timezone"
          subtitle="Choose your account timezone to see your calendar."
          leading={<Icon name="settings" color={tint} />}
          onPress={() => router.navigate("/settings")}
        />
      </Screen>
    );
  const shown = calendars.data?.filter((calendar) => calendar.isSelected) ?? [];
  const stale = shown.filter((calendar) => calendarFreshness(calendar, timeZone).attention);
  const isToday = sameLocalDate(day, today);
  // Until calendars are known the button stays; the editor explains when none can be written to.
  const canAdd = !calendars.data || calendars.data.some((calendar) => calendar.isWritable);
  const chooser = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Choose calendars"
      accessibilityHint="Show or hide calendars"
      onPress={() => setChoosing(true)}
      style={styles.iconButton}
    >
      <Icon name="calendar" color={tint} />
    </Pressable>
  );
  const notices = (
    <>
      {!!calendars.data && shown.length < calendars.data.length && (
        <Copy>
          {shown.length} of {calendars.data.length} calendars shown
        </Copy>
      )}
      {!!stale.length && (
        <Pressable
          accessibilityRole="button"
          accessibilityHint="Shows each calendar and when it was last updated"
          onPress={() => setChoosing(true)}
          style={{
            minHeight: touchTarget,
            flexDirection: "row",
            alignItems: "center",
            gap: spacing.sm,
          }}
        >
          <Icon name="attention" size={18} color={t.secondary} />
          <Text style={{ flex: 1, color: t.warning, fontSize: 15 }}>
            {stale.length === 1
              ? `${stale[0]?.name} may be out of date`
              : `${stale.length} calendars may be out of date`}
          </Text>
        </Pressable>
      )}
    </>
  );
  const add = canAdd && (
    <AddEventButton
      onPress={() =>
        // Next always answers for today, whatever day was last picked in another view.
        router.push({
          pathname: "/calendar-event-edit",
          params: { day: localDateToIso(next ? today : day) },
        })
      }
    />
  );
  const picker = choosing && <CalendarPicker onClose={() => setChoosing(false)} />;
  if (sky)
    return (
      <View style={{ flex: 1 }}>
        <TodayPage
          read={todayAnswer}
          // Events kept from another range can't say what has ended today.
          events={events.isPlaceholderData ? undefined : events.data}
          eventsFailed={events.isError}
          calendars={calendarsById}
          shown={calendars.data && shown}
          controls={
            <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.xs }}>
              <Segments value={view} options={views} onChange={setNativeView} />
              {chooser}
            </View>
          }
          notices={notices}
          onRefresh={refresh}
        >
          {/* Keeps the last event clear of the floating add button. */}
          {canAdd && <View style={{ height: 72 }} />}
          {picker}
        </TodayPage>
        {add}
      </View>
    );
  return (
    <View style={{ flex: 1 }}>
      <Screen chrome onRefresh={refresh}>
        <View style={{ gap: spacing.lg, paddingTop: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.xs }}>
            <Pressable
              accessible={false}
              disabled={next}
              onPress={() => setJumping(true)}
              style={{ flex: 1 }}
            >
              <Text
                accessibilityRole="header"
                accessibilityLabel={next ? `Today, ${formatDay(today)}` : formatDay(day)}
                maxFontSizeMultiplier={1.6}
                style={{ color: t.ink, fontSize: 28, fontWeight: "700" }}
              >
                {next ? "Today" : dayTitle(day, today)}
              </Text>
              {!next && (
                <Text
                  accessible={false}
                  importantForAccessibility="no"
                  style={{ color: t.secondary, fontSize: 15 }}
                >
                  {formatDay(day, "short")}
                </Text>
              )}
            </Pressable>
            {!next && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Choose a date"
                onPress={() => setJumping(true)}
                style={[styles.iconButton, { transform: [{ rotate: "90deg" }] }]}
              >
                <Icon name="chevron" color={tint} />
              </Pressable>
            )}
            {!next && (
              <>
                <IconButton
                  label="Previous day"
                  flipped
                  onPress={() => setPicked(addLocalDays(day, -1))}
                />
                <IconButton label="Next day" onPress={() => setPicked(addLocalDays(day, 1))} />
              </>
            )}
            {!next && (
              <Pressable
                accessibilityRole="switch"
                accessibilityLabel="Show tasks and reminders"
                accessibilityState={{
                  checked: tasksInCalendar.shown,
                  disabled: !tasksInCalendar.ready,
                }}
                disabled={!tasksInCalendar.ready}
                onPress={() => void tasksInCalendar.toggle()}
                style={styles.iconButton}
              >
                <Icon
                  name="tasks"
                  filled={tasksInCalendar.shown}
                  color={tasksInCalendar.shown ? tint : t.secondary}
                />
              </Pressable>
            )}
            {chooser}
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
            {browser ? (
              <Segments
                value={view}
                options={["Day", "Agenda", "Next", "Week", "Month"] as const}
                onChange={browser.setView}
              />
            ) : (
              <Segments value={view} options={views} onChange={setNativeView} />
            )}
            {!isToday && !next && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Go to today"
                onPress={() => setPicked(null)}
                style={{
                  minHeight: touchTarget,
                  paddingHorizontal: spacing.lg,
                  justifyContent: "center",
                  borderRadius: radius.panel,
                  backgroundColor: t.surface,
                }}
              >
                <Text
                  maxFontSizeMultiplier={1.3}
                  style={{ color: tint, fontSize: 15, fontWeight: "600" }}
                >
                  Today
                </Text>
              </Pressable>
            )}
          </View>
          {view === "Day" && (
            <View style={{ flexDirection: "row" }}>
              {week.map((date) => {
                const selected = sameLocalDate(date, day);
                const current = sameLocalDate(date, today);
                // Kept events belong to the previous range, so they cannot mark this week's days.
                const busy =
                  !events.isPlaceholderData &&
                  events.data?.some((event) => eventOccursOnDay(event, date, timeZone));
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
                    onPress={() => setPicked(date)}
                    style={{ flex: 1, minHeight: 60, alignItems: "center", gap: spacing.xs }}
                  >
                    <Text maxFontSizeMultiplier={1.3} style={{ color: t.secondary, fontSize: 12 }}>
                      {formatDay(date, "weekday")}
                    </Text>
                    <View
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: 16,
                        alignItems: "center",
                        justifyContent: "center",
                        backgroundColor: selected ? tint : "transparent",
                      }}
                    >
                      <Text
                        maxFontSizeMultiplier={1.3}
                        style={{
                          color: selected ? t.canvas : current ? tint : t.ink,
                          fontSize: 16,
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
          )}
          {notices}
          {calendars.data && !shown.length ? (
            <Card>
              <Copy>
                {calendars.data.length
                  ? "Every calendar is hidden. Choose calendars to see their events."
                  : "No calendars yet. Connect or create one in Settings."}
              </Copy>
            </Card>
          ) : next ? (
            <TodayView calendars={calendarsById} />
          ) : events.isPending ? (
            <Placeholder label="Loading calendar" />
          ) : !events.data ? (
            <RecordRow
              title="Retry loading"
              leading={<Icon name="disconnected" color={tint} />}
              onPress={() => void events.refetch()}
            />
          ) : view === "Day" ? (
            <DayView
              events={events.data}
              items={dueItems}
              day={day}
              timeZone={timeZone}
              calendars={calendarsById}
              loading={events.isPlaceholderData}
            />
          ) : (
            <AgendaView
              events={events.data}
              items={dueItems}
              from={day}
              today={today}
              timeZone={timeZone}
              calendars={calendarsById}
              loading={events.isPlaceholderData}
            />
          )}
        </View>
        {/* Keeps the last event clear of the floating add button. */}
        {canAdd && <View style={{ height: 72 }} />}
        {picker}
        {jumping && (
          <MonthPicker
            day={day}
            today={today}
            timeZone={timeZone}
            onPick={(date) => {
              setPicked(date);
              setJumping(false);
            }}
            onClose={() => setJumping(false)}
          />
        )}
      </Screen>
      {add}
    </View>
  );
}

function IconButton({
  label,
  flipped = false,
  onPress,
}: {
  label: string;
  flipped?: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={[styles.iconButton, flipped && { transform: [{ rotate: "180deg" }] }]}
    >
      <Icon name="chevron" color={t.ink} />
    </Pressable>
  );
}

type ViewProps = {
  events: CalendarEvent[];
  /** Dated tasks and reminders to show beside events; empty when they are turned off. */
  items: readonly TaskWorkspaceItem[];
  timeZone: string;
  calendars: CalendarsById;
  /** The events are the previous range's, kept on screen while this range loads. */
  loading: boolean;
};

/** Kept events cannot prove a day is empty; say it is loading instead. */
function Empty({ loading, children }: { loading: boolean; children: string }) {
  if (loading) return <Placeholder label="Loading calendar" />;
  return (
    <Card>
      <Copy>{children}</Copy>
    </Card>
  );
}

function DayView({
  events,
  items,
  day,
  timeZone,
  calendars,
  loading,
}: ViewProps & { day: LocalDate }) {
  const t = useTheme();
  const { allDay, timed } = useMemo(
    () => dayEvents(events, day, timeZone),
    [events, day, timeZone],
  );
  const due = useMemo(() => itemsDueOnDay(items, day, timeZone), [items, day, timeZone]);
  const [listing, setListing] = useState(false);
  if (!allDay.length && !timed.length && !due.length)
    return <Empty loading={loading}>Nothing scheduled.</Empty>;
  return (
    <>
      {/* A long list would push the day itself off the first screen. */}
      {due.length > dueRowLimit && (
        <Card rows>
          <RecordRow
            title={`${due.length} due`}
            subtitle={listing ? "Hide tasks and reminders" : "Show tasks and reminders"}
            leading={<Icon name="tasks" color={t.secondary} />}
            onPress={() => setListing(!listing)}
          />
        </Card>
      )}
      {(listing || due.length <= dueRowLimit) && (
        <DayTaskItems items={due} {...(due.length > dueRowLimit && { title: null })} />
      )}
      {!!allDay.length && (
        <View style={{ gap: spacing.sm }}>
          <SectionTitle>All day</SectionTitle>
          <Card rows>
            {allDay.map((event) => (
              <EventRow
                key={event.id}
                event={event}
                day={day}
                timeZone={timeZone}
                calendars={calendars}
              />
            ))}
          </Card>
        </View>
      )}
      {timed.length ? (
        <Timeline layouts={timed} day={day} timeZone={timeZone} calendars={calendars} />
      ) : (
        <Copy>No timed events.</Copy>
      )}
    </>
  );
}

function Timeline({
  layouts,
  day,
  timeZone,
  calendars,
}: {
  layouts: DayEventLayout[];
  day: LocalDate;
  timeZone: string;
  calendars: CalendarsById;
}) {
  const t = useTheme();
  const openEvent = useContext(CalendarEventNavigation);
  const { startHour, endHour } = timelineHours(layouts);
  const now = useNow();
  const minuteNow = sameLocalDate(localDateAt(now, timeZone), day)
    ? localMinuteAt(now, timeZone)
    : null;
  const nowTop =
    minuteNow !== null && minuteNow >= startHour * 60 && minuteNow <= endHour * 60
      ? (minuteNow / 60 - startHour) * hourHeight
      : null;
  const [eventsWidth, setEventsWidth] = useState(0);
  const hours = Array.from({ length: endHour - startHour }, (_, index) => startHour + index);
  return (
    <View style={{ height: hours.length * hourHeight }}>
      {hours.map((hour, index) => (
        <View
          key={hour}
          accessible={false}
          importantForAccessibility="no-hide-descendants"
          style={[styles.hour, { top: index * hourHeight }]}
        >
          <Text style={{ width: gutter, color: t.secondary, fontSize: 12, marginTop: -8 }}>
            {formatHour(hour)}
          </Text>
          <View style={{ flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: t.line }} />
        </View>
      ))}
      <View
        style={styles.events}
        onLayout={(event) => setEventsWidth(event.nativeEvent.layout.width)}
      >
        {layouts.map(({ event, startMinute, endMinute, column, columns }) => {
          const color = eventColor(event, calendars);
          const height = Math.max(28, ((endMinute - startMinute) / 60) * hourHeight - 2);
          const time = eventTimeLabel(event, day, timeZone);
          // Three or more side-by-side blocks are too narrow for one line; let the title wrap
          // between words through the block's height, or ellipsize one line when a word cannot
          // fit. The accessible label always carries the whole event.
          const narrow = columns > 2;
          const padding = narrow ? spacing.xs : spacing.sm;
          // Block width less its 2pt gap, 3pt calendar stripe and horizontal padding.
          const textWidth = eventsWidth / columns - 2 - 3 - padding * 2;
          return (
            <Pressable
              key={event.id}
              testID="calendar-timeline-event"
              accessibilityRole="button"
              accessibilityLabel={[
                event.title,
                time,
                calendars.get(event.calendarId)?.name,
                columns > 1 ? "overlaps another event" : null,
              ]
                .filter(Boolean)
                .join(", ")}
              accessibilityHint="Opens event details"
              hitSlop={{ top: 8, bottom: 8 }}
              onPress={() => openEvent(event)}
              style={{
                position: "absolute",
                top: (startMinute / 60 - startHour) * hourHeight,
                left: `${(column / columns) * 100}%`,
                width: `${100 / columns}%`,
                height,
                paddingRight: 2,
              }}
            >
              <View
                style={{
                  flex: 1,
                  overflow: "hidden",
                  borderRadius: radius.control,
                  backgroundColor: `${color}33`,
                  paddingHorizontal: padding,
                  paddingVertical: 4,
                  opacity: event.status === "cancelled" ? 0.6 : 1,
                }}
              >
                <Text
                  numberOfLines={narrow ? timelineTitleLines(event.title, textWidth, height) : 1}
                  ellipsizeMode="tail"
                  style={{
                    color: t.ink,
                    fontSize: narrow ? 12 : 14,
                    lineHeight: narrow ? 16 : undefined,
                    fontWeight: "600",
                  }}
                >
                  {event.title}
                </Text>
                {height >= 44 && !narrow && (
                  <Text numberOfLines={1} style={{ color: t.secondary, fontSize: 12 }}>
                    {[time, event.location].filter(Boolean).join(" · ")}
                  </Text>
                )}
              </View>
            </Pressable>
          );
        })}
        {nowTop !== null && (
          <View
            testID="calendar-now-line"
            pointerEvents="none"
            accessible={false}
            importantForAccessibility="no-hide-descendants"
            style={{
              position: "absolute",
              top: nowTop - 1,
              left: -4,
              right: 0,
              flexDirection: "row",
              alignItems: "center",
            }}
          >
            <View
              style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: t.destructive }}
            />
            <View style={{ flex: 1, height: 2, backgroundColor: t.destructive }} />
          </View>
        )}
      </View>
    </View>
  );
}

function AgendaView({
  events,
  items,
  from,
  today,
  timeZone,
  calendars,
  loading,
}: ViewProps & { from: LocalDate; today: LocalDate }) {
  const sections = useMemo(() => {
    const eventDays = agendaSections(events, from, agendaDayCount, timeZone);
    // A day with only tasks or reminders due still gets a section.
    return Array.from({ length: agendaDayCount }, (_, index) => addLocalDays(from, index))
      .map((day) => ({
        day,
        allDay: [] as CalendarEvent[],
        timed: [] as CalendarEvent[],
        ...eventDays.find((section) => sameLocalDate(section.day, day)),
        due: itemsDueOnDay(items, day, timeZone),
      }))
      .filter((section) => section.allDay.length + section.timed.length + section.due.length);
  }, [events, items, from, timeZone]);
  if (!sections.length)
    return <Empty loading={loading}>{`Nothing scheduled in these ${agendaDayCount} days.`}</Empty>;
  return (
    <>
      {sections.map(({ day, allDay, timed, due }) => (
        <View key={`${day.month}-${day.day}`} style={{ gap: spacing.sm }}>
          <SectionTitle>
            {sameLocalDate(day, today) ? `Today · ${formatDay(day, "short")}` : formatDay(day)}
          </SectionTitle>
          {!!due.length && <DayTaskItems items={due} title={null} />}
          {allDay.length + timed.length > 0 && (
            <Card rows>
              {[...allDay, ...timed].map((event) => (
                <EventRow
                  key={event.id}
                  event={event}
                  day={day}
                  timeZone={timeZone}
                  calendars={calendars}
                />
              ))}
            </Card>
          )}
        </View>
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  iconButton: {
    width: touchTarget,
    height: touchTarget,
    alignItems: "center",
    justifyContent: "center",
  },
  hour: { position: "absolute", left: 0, right: 0, flexDirection: "row", alignItems: "flex-start" },
  events: { position: "absolute", top: 0, bottom: 0, left: gutter, right: 0 },
});
