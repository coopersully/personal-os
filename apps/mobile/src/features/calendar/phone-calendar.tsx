import type { LocalDate } from "@personal-os/domain";
import { addLocalDays, localDateToIso, sameLocalDate } from "@personal-os/domain";
import { router, Stack } from "expo-router";
import { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { ConnectionAlert } from "../../components/connection-alert";
import { useConnectionProblems } from "../../components/connection-problems";
import { useWorkspaceHeader } from "../../components/header-page";
import { Placeholder } from "../../components/placeholder";
import { RoundButton } from "../../components/round-button";
import type { RowAction } from "../../components/row-action-button";
import { Screen } from "../../components/screen";
import { useTheme } from "../../theme";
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
  useTasksInCalendar,
  useToday,
  useWeekStart,
} from "./data";
import { DayPage, WeekStrip } from "./day-page";
import { agendaDayCount, calendarFreshness, dayTitle, formatDay, weekDays } from "./logic";
import { MonthPicker } from "./month-picker";
import {
  PageRow,
  PageTitle,
  Patch,
  Quiet,
  quietColor,
  RowButton,
  RowGroup,
  ViewSegments,
} from "./phone-parts";
import { TodayPage } from "./today-page";
import type { CalendarsById } from "./ui";

const views = ["Next", "Day", "Agenda"] as const;
const openCalendars = () => router.push("/settings/calendar");

/** Calendar on iPhone: Next, one day's hours, or the coming two weeks. */
export function PhoneCalendar() {
  const { timeZone } = useCalendarScope();
  const today = useToday(timeZone);
  const [picked, setPicked] = useState<LocalDate | null>(null);
  const [view, setView] = useState<(typeof views)[number]>(calendarOpeningView);
  const [jumping, setJumping] = useState(false);
  const next = view === "Next";
  // Next always answers for today, whatever day was last picked in another view.
  const day = next ? today : (picked ?? today);
  const weekStart = useWeekStart();
  const week = useMemo(() => (day && weekStart ? weekDays(day, weekStart) : []), [day, weekStart]);
  const from = view === "Day" ? (week[0] ?? null) : day;
  const days = view === "Day" ? 7 : agendaDayCount;
  const read = useCalendarEvents(from, days);
  const copies = useEventCopies(from, days);
  const answered = useAnsweredEvents(read.data, copies.data);
  const { save } = useCalendarAnswers();
  const answer = useCalendarToday(next);
  const calendars = useCalendars();
  const { problems } = useConnectionProblems("calendar");
  const tasksInCalendar = useTasksInCalendar();
  const taskItems = useCalendarTaskItems(
    day,
    view === "Day" ? 1 : agendaDayCount,
    tasksInCalendar.shown && !next,
  );
  const refresh = useCalendarRefresh(
    next
      ? [answer, read, calendars]
      : [read, calendars, ...(tasksInCalendar.shown ? [taskItems] : [])],
  );
  const byId: CalendarsById = useMemo(
    () => new Map((calendars.data ?? []).map((calendar) => [calendar.id, calendar])),
    [calendars.data],
  );
  // Until calendars are known the button stays; the editor explains when none can be written to.
  const canAdd = !calendars.data || calendars.data.some((calendar) => calendar.isWritable);
  const add = () =>
    router.push({
      pathname: "/calendar-event-edit",
      params: { day: localDateToIso(day as LocalDate) },
    });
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
            label: "Week before",
            icon: "history" as const,
            onPress: () => setPicked(addLocalDays(day, -7)),
          },
          {
            id: "calendar-forward",
            label: "Week after",
            icon: "chevron" as const,
            onPress: () => setPicked(addLocalDays(day, 7)),
          },
          {
            id: "calendar-tasks",
            label: tasksInCalendar.shown ? "Hide tasks and reminders" : "Show tasks and reminders",
            icon: "tasks" as const,
            disabled: !tasksInCalendar.ready,
            onPress: () => void tasksInCalendar.toggle(),
          },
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
  const segments = <ViewSegments value={view} options={views} onChange={setView} />;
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
  const page = {
    events: answered.events ?? [],
    groups: answered.groups,
    items: tasksInCalendar.shown ? (taskItems.data ?? []) : [],
    timeZone,
    calendars: byId,
    loading: read.isPlaceholderData,
  };
  return (
    <View style={{ flex: 1 }}>
      <HeaderMenu menu={menu} />
      <Screen chrome onRefresh={refresh}>
        <View style={{ gap: 12, paddingBottom: canAdd ? 84 : 0 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 }}>
            <DayTitle
              title={view === "Day" ? dayTitle(day, today) : "Coming up"}
              day={day}
              onPress={() => setJumping(true)}
            />
            {!sameLocalDate(day, today) && (
              <RowButton
                label="Today"
                accessibilityLabel="Go to today"
                onPress={() => setPicked(null)}
              />
            )}
          </View>
          {segments}
          {view === "Day" && (
            <WeekStrip
              week={week}
              day={day}
              today={today}
              events={read.isPlaceholderData ? undefined : answered.events}
              timeZone={timeZone}
              onPick={setPicked}
            />
          )}
          {notices}
          {shown && !shown.length ? (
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
          ) : read.isPending ? (
            <Placeholder label="Loading calendar" shape="card" />
          ) : !read.data ? (
            <RowGroup>
              <PageRow
                title="Try again"
                detail="Your calendar couldn’t be loaded"
                leading={<Patch icon="disconnected" color={quietColor} />}
                onPress={() => void read.refetch()}
              />
            </RowGroup>
          ) : view === "Day" ? (
            <DayPage {...page} day={day} canAdd={canAdd} />
          ) : (
            <AgendaDays
              events={page.events}
              items={page.items}
              from={day}
              today={today}
              timeZone={timeZone}
              calendars={byId}
              loading={page.loading}
            />
          )}
          {!!answered.hidden.length && (
            <Quiet words="Some events at home are hidden while you’re away." />
          )}
        </View>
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
      {canAdd && <RoundButton icon="add" workspace="calendar" label="New event" onPress={add} />}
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

/** The page in one large word with its first day beside it. Tapping it opens the month. */
function DayTitle({ title, day, onPress }: { title: string; day: LocalDate; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${formatDay(day)}, choose a date`}
      onPress={onPress}
      style={{
        flex: 1,
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "baseline",
        columnGap: 8,
      }}
    >
      <PageTitle title={title} />
      <Text maxFontSizeMultiplier={1.6} style={{ color: t.secondary, fontSize: 17 }}>
        {formatDay(day).replace(/^\w+, /, "")}
      </Text>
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
