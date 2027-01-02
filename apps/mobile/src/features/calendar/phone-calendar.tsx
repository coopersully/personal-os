import type { CalendarEvent, LocalDate } from "@personal-os/domain";
import { addLocalDays, localDateToIso, sameLocalDate } from "@personal-os/domain";
import { router, Stack } from "expo-router";
import { type PropsWithChildren, type ReactNode, useMemo, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { GestureDetector, usePinchGesture } from "react-native-gesture-handler";
import { ConnectionAlert } from "../../components/connection-alert";
import { useConnectionProblems } from "../../components/connection-problems";
import { PageProblems } from "../../components/feedback-places";
import { useWorkspaceHeader } from "../../components/header-page";
import { Placeholder } from "../../components/placeholder";
import { RoundButton } from "../../components/round-button";
import type { RowAction } from "../../components/row-action-button";
import { Screen } from "../../components/screen";
import { useWorkspaceHeaderInset } from "../../components/workspace-header-inset";
import { useTheme } from "../../theme";
import { progressAction } from "../progress/data";
import { AgendaDays } from "./agenda-days";
import { calendarOpeningView } from "./browser-route";
import {
  useAnsweredEvents,
  useCalendarAnswers,
  useCalendarEvents,
  useCalendarRefresh,
  useCalendarScope,
  useCalendars,
  useCalendarTaskItems,
  useCalendarToday,
  useEventCopies,
  useEventDefaults,
  useTasksInCalendar,
  useToday,
  useWeekStart,
} from "./data";
import { useEventMove } from "./event-move";
import { gridTitle, shiftedEventTimes } from "./grid-logic";
import {
  agendaDayCount,
  calendarFreshness,
  dayTitle,
  formatDay,
  itemsDueOnDay,
  monthDays,
  weekDays,
} from "./logic";
import { MonthPicker } from "./month-picker";
import { dayOnPage, gridViews, isGridView, pageOf, zoomedView } from "./phone-grid";
import { PhoneHours } from "./phone-hours";
import { PhoneMonth } from "./phone-month";
import {
  PageRow,
  PageTitle,
  Patch,
  pageSide,
  Quiet,
  quietColor,
  RowButton,
  RowGroup,
  ViewSegments,
} from "./phone-parts";
import { TodayPage } from "./today-page";
import type { CalendarsById } from "./ui";
import { ZoomIn } from "./zoom-in";

const views = ["Next", "Agenda", ...gridViews] as const;
type CalendarView = (typeof views)[number];
/** What the menu moves by, for a person who can't swipe. */
const periods = { Agenda: "Two weeks", Day: "Day", Week: "Week", Month: "Month" } as const;
const openCalendars = () => router.push("/settings/calendar");

/** Calendar on iPhone: Next, the coming two weeks, or a day, a week or a month to move around in. */
export function PhoneCalendar() {
  const { timeZone } = useCalendarScope();
  const today = useToday(timeZone);
  const [picked, setPicked] = useState<LocalDate | null>(null);
  const [{ view, toward }, setShown] = useState<{ view: CalendarView; toward: -1 | 0 | 1 }>({
    view: calendarOpeningView,
    toward: 0,
  });
  const [jumping, setJumping] = useState(false);
  /** Where the hours were left, shared by Day and Week, and a count of the asks for today. */
  const scrolled = useRef<number | null>(null);
  const [showNow, setShowNow] = useState(0);
  const next = view === "Next";
  const grid = isGridView(view) ? view : null;
  // Next always answers for today, whatever day was last picked in another view.
  const day = next ? today : (picked ?? today);
  const savedStart = useWeekStart();
  const weekStart = savedStart ?? "sunday";
  // A grid reads whole weeks, so each page of it is read once.
  const range = useMemo(() => {
    if (!day || !savedStart) return [];
    return view === "Month" ? monthDays(day, savedStart) : weekDays(day, savedStart);
  }, [day, savedStart, view]);
  const from = grid ? (range[0] ?? null) : day;
  const days = grid ? range.length || 7 : agendaDayCount;
  const read = useCalendarEvents(from, days);
  const copies = useEventCopies(from, days);
  const answered = useAnsweredEvents(read.data, copies.data);
  const { save } = useCalendarAnswers();
  const answer = useCalendarToday(next);
  const calendars = useCalendars();
  const defaults = useEventDefaults();
  const { problems } = useConnectionProblems("calendar");
  const tasksInCalendar = useTasksInCalendar();
  const withTasks = !next && view !== "Week";
  const taskItems = useCalendarTaskItems(
    day,
    grid ? 1 : agendaDayCount,
    tasksInCalendar.shown && withTasks,
  );
  const refresh = useCalendarRefresh(
    next
      ? [answer, read, calendars]
      : [read, calendars, ...(tasksInCalendar.shown && withTasks ? [taskItems] : [])],
  );
  const byId: CalendarsById = useMemo(
    () => new Map((calendars.data ?? []).map((calendar) => [calendar.id, calendar])),
    [calendars.data],
  );
  const { pending, move } = useEventMove(byId);
  const show = (to: CalendarView, at?: LocalDate) => {
    if (at) setPicked(at);
    if (to === view) return;
    const by = grid && isGridView(to) ? gridViews.indexOf(grid) - gridViews.indexOf(to) : 0;
    setShown({ view: to, toward: Math.sign(by) as -1 | 0 | 1 });
  };
  const pinch = usePinchGesture({
    enabled: !!grid,
    runOnJS: true,
    disableReanimated: true,
    onDeactivate: ({ scale, canceled }) => {
      if (grid && !canceled) show(zoomedView(grid, scale));
    },
  });
  const goToday = () => {
    setPicked(null);
    setShowNow((count) => count + 1);
  };
  const step = (by: 1 | -1) => {
    if (!day || !today) return;
    setPicked(
      grid
        ? dayOnPage(grid, pageOf(grid, day, weekStart) + by, day, today, weekStart)
        : addLocalDays(day, by * agendaDayCount),
    );
  };
  // Until calendars are known the button stays; the editor explains when none can be written to.
  const canAdd = !calendars.data || calendars.data.some((calendar) => calendar.isWritable);
  const add = () =>
    router.push({
      pathname: "/calendar-event-edit",
      params: { day: localDateToIso(day as LocalDate) },
    });
  const period = next ? "" : periods[view];
  const menu: RowAction[] = [
    ...(next && canAdd && day
      ? [{ id: "calendar-new", label: "New event", icon: "add" as const, onPress: add }]
      : []),
    ...(!next && day && today
      ? [
          {
            id: "calendar-jump",
            label: "Choose a date",
            short: "Date",
            icon: "calendar" as const,
            onPress: () => setJumping(true),
          },
          {
            id: "calendar-back",
            label: `${period} before`,
            icon: "history" as const,
            onPress: () => step(-1),
          },
          {
            id: "calendar-forward",
            label: `${period} after`,
            icon: "chevron" as const,
            onPress: () => step(1),
          },
          ...(withTasks
            ? [
                {
                  id: "calendar-tasks",
                  label: tasksInCalendar.shown
                    ? "Hide tasks and reminders"
                    : "Show tasks and reminders",
                  icon: "tasks" as const,
                  disabled: !tasksInCalendar.ready,
                  onPress: () => void tasksInCalendar.toggle(),
                },
              ]
            : []),
        ]
      : []),
    ...(answered.hidden.length
      ? [
          {
            id: "calendar-unhide",
            label: "Show what you hid while away",
            icon: "showPassword" as const,
            onPress: () =>
              void save((answers) => ({
                ...answers,
                away: answers.away && { ...answers.away, hide: null },
              })),
          },
        ]
      : []),
    progressAction("calendar"),
  ];
  if (!day || !today || !timeZone) return <NoTimeZone menu={menu} />;
  const shown = calendars.data?.filter((calendar) => calendar.isSelected);
  const stale =
    // The alert already speaks for every calendar behind a broken connection.
    shown?.filter(
      (calendar) =>
        calendarFreshness(calendar, timeZone).attention &&
        !problems.some(({ id }) => id === calendar.accountId),
    ) ?? [];
  const segments = <ViewSegments value={view} options={views} onChange={(to) => show(to)} />;
  const staleRow = stale.length > 0 && (
    <RowGroup>
      <PageRow
        title={
          stale.length === 1
            ? `${stale[0]?.name} may be out of date`
            : `${stale.length} calendars may be out of date`
        }
        detail="See when each one was last updated"
        leading={<Patch icon="attention" color={quietColor} />}
        onPress={openCalendars}
      />
    </RowGroup>
  );
  const notices = (problems.length > 0 || staleRow) && (
    <>
      <ConnectionAlert workspace="calendar" />
      {staleRow}
    </>
  );
  if (next)
    return (
      <TodayPage
        read={answer}
        // Events kept from another range can't say what has ended today.
        events={read.isPlaceholderData ? { ...answered, events: undefined } : answered}
        eventsFailed={read.isError}
        calendars={byId}
        shown={shown}
        segments={segments}
        notices={notices}
        menu={menu}
        onRefresh={refresh}
      />
    );
  const items = tasksInCalendar.shown && withTasks ? (taskItems.data ?? []) : [];
  const title = (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 }}>
      <DayTitle view={view} day={day} today={today} week={range} onPress={() => setJumping(true)} />
      {!sameLocalDate(day, today) && (
        <RowButton label="Today" accessibilityLabel="Go to today" onPress={goToday} />
      )}
    </View>
  );
  const hiddenHome = !!answered.hidden.length && (
    <Quiet words="Some events at home are hidden while you’re away." />
  );
  const empty =
    shown && !shown.length ? (
      <RowGroup>
        <PageRow
          title={calendars.data?.length ? "Every calendar is hidden" : "No calendars yet"}
          detail={
            calendars.data?.length
              ? "Choose calendars to see their events"
              : "Connect or create one"
          }
          leading={<Patch icon="calendar" color={quietColor} />}
          onPress={openCalendars}
        />
      </RowGroup>
    ) : !read.isPending && !read.data ? (
      <RowGroup>
        <PageRow
          title="Try again"
          detail="Your calendar couldn’t be loaded"
          leading={<Patch icon="disconnected" color={quietColor} />}
          onPress={() => void read.refetch()}
        />
      </RowGroup>
    ) : null;
  const picker = jumping && (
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
  );
  const addButton = canAdd && (
    <RoundButton icon="add" workspace="calendar" label="New event" onPress={add} />
  );
  if (grid) {
    const scope = {
      day,
      today,
      weekStart,
      timeZone,
      calendars: byId,
      pending,
      onDay: setPicked,
      onOpenDay: (date: LocalDate) => show("Day", date),
      onRefresh: refresh,
    };
    return (
      <GridFrame
        head={
          <>
            {title}
            {segments}
            {notices}
            {empty}
            {hiddenHome}
          </>
        }
        menu={menu}
      >
        <GestureDetector gesture={pinch}>
          <View collapsable={false} style={{ flex: 1 }}>
            <ZoomIn key={grid} toward={toward}>
              {/* The week's first day decides every page, so nothing is drawn until it is known. */}
              {!savedStart ? null : grid === "Month" ? (
                <PhoneMonth {...scope} items={items} />
              ) : (
                <PhoneHours
                  {...scope}
                  view={grid}
                  canAdd={canAdd}
                  usual={defaults.durationMinutes}
                  due={itemsDueOnDay(items, day, timeZone)}
                  scrolled={scrolled}
                  showNow={showNow}
                  onMove={(event: CalendarEvent, days: number, minutes: number) => {
                    const times = shiftedEventTimes(event, timeZone, days, minutes);
                    // A time the clocks skip or repeat is chosen in the editor, which explains it.
                    if ("review" in times)
                      router.push({ pathname: "/calendar-event-edit", params: { id: event.id } });
                    else void move(event, times);
                  }}
                />
              )}
            </ZoomIn>
          </View>
        </GestureDetector>
        {addButton}
        {picker}
      </GridFrame>
    );
  }
  return (
    <View style={{ flex: 1 }}>
      <HeaderMenu menu={menu} />
      <Screen chrome onRefresh={refresh}>
        <View style={{ gap: 12, paddingBottom: canAdd ? 84 : 0 }}>
          {title}
          {segments}
          {notices}
          {empty ??
            (read.isPending ? (
              <Placeholder label="Loading calendar" shape="card" />
            ) : (
              <AgendaDays
                events={answered.events ?? []}
                items={items}
                from={day}
                today={today}
                timeZone={timeZone}
                calendars={byId}
                loading={read.isPlaceholderData}
              />
            ))}
          {hiddenHome}
        </View>
        {picker}
      </Screen>
      {addButton}
    </View>
  );
}

/** A page that stays still while its hours or its month move under the title and the views. */
function GridFrame({
  head,
  menu,
  children,
}: PropsWithChildren<{ head: ReactNode; menu: readonly RowAction[] }>) {
  const t = useTheme();
  const inset = useWorkspaceHeaderInset();
  return (
    <View style={{ flex: 1, backgroundColor: t.canvas, paddingTop: inset + 4 }}>
      <HeaderMenu menu={menu} />
      <View style={{ gap: 10, paddingHorizontal: pageSide, paddingBottom: 10 }}>
        <PageProblems />
        {head}
      </View>
      <View style={{ flex: 1, overflow: "hidden" }}>{children}</View>
    </View>
  );
}

/**
 * Adds a plain view's rows to the header above it, and gives the clock back to the app's colors: a
 * screen keeps the options Next's sky set last.
 */
function HeaderMenu({ menu }: { menu: readonly RowAction[] }) {
  const t = useTheme();
  useWorkspaceHeader({ menu });
  return (
    <Stack.Screen
      options={{
        statusBarStyle: t.dark ? "light" : "dark",
        scrollEdgeEffects: { top: "hidden" },
      }}
    />
  );
}

/** What is on screen in a few large words. Tapping them opens the month to jump anywhere. */
function DayTitle({
  view,
  day,
  today,
  week,
  onPress,
}: {
  view: CalendarView;
  day: LocalDate;
  today: LocalDate;
  week: LocalDate[];
  onPress: () => void;
}) {
  const t = useTheme();
  // The strip under Day already names the weekday, and one line keeps the page still as days turn.
  const away = (day.year - today.year) * 12 + day.month - today.month;
  const date = (
    view === "Day"
      ? formatDay(day, "short", Math.abs(away) < 6 ? undefined : today)
      : formatDay(day, "long", today)
  ).replace(/^\w+, /, "");
  const [title, detail] =
    view === "Month"
      ? gridTitle("Month", [], day).split(" ")
      : view === "Week"
        ? gridTitle("Week", week, day, today).split(/, (?=\d{4}$)/)
        : [view === "Day" ? dayTitle(day, today) : "Coming up", date];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${view === "Week" || view === "Month" ? [title, detail].filter(Boolean).join(" ") : formatDay(day)}, choose a date`}
      onPress={onPress}
      style={{
        flex: 1,
        flexDirection: "row",
        alignItems: "baseline",
        columnGap: 8,
      }}
    >
      <PageTitle title={title ?? ""} />
      {!!detail && (
        <Text
          numberOfLines={1}
          maxFontSizeMultiplier={1.6}
          style={{ flexShrink: 1, color: t.secondary, fontSize: 17 }}
        >
          {detail}
        </Text>
      )}
    </Pressable>
  );
}

function NoTimeZone({ menu }: { menu: readonly RowAction[] }) {
  return (
    <Screen chrome>
      <HeaderMenu menu={menu} />
      <RowGroup>
        <PageRow
          title="Set your time zone"
          detail="Calendar needs it to show your day"
          leading={<Patch icon="clock" color={quietColor} />}
          onPress={() => router.navigate("/settings")}
        />
      </RowGroup>
    </Screen>
  );
}
