import { calendarGridDays, calendarGridStep } from "@personal-os/client-features/calendar";
import type { CalendarDestination } from "@personal-os/client-features/navigation";
import type { CalendarEvent, LocalDate } from "@personal-os/domain";
import { addLocalDays, localDateToIso, sameLocalDate } from "@personal-os/domain";
import { router } from "expo-router";
import {
  type CSSProperties,
  type KeyboardEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Chevron } from "../../components/chevron";
import { ConnectionAlert } from "../../components/connection-alert";
import { useConnectionProblems } from "../../components/connection-problems";
import { PageProblems } from "../../components/feedback-places";
import { HeaderRoom } from "../../components/header-room";
import { Screen } from "../../components/screen";
import { useTheme, workspaceColor } from "../../theme";
import { AgendaDays } from "./agenda-days";
import {
  type BrowserCalendarChange,
  type BrowserCalendarLayout,
  browserCalendarDay,
  browserCalendarHref,
} from "./browser-route";
import { CalendarPicker } from "./calendar-picker";
import {
  type EventWriteResult,
  useCalendarEvents,
  useCalendarLayoutPreferences,
  useCalendarRefresh,
  useCalendarScope,
  useCalendars,
  useCalendarTaskItems,
  useCalendarToday,
  useEventWrites,
  useTasksInCalendar,
  useToday,
  useWeekStart,
} from "./data";
import {
  canMoveOnGrid,
  clockParam,
  gridTitle,
  type PendingMove,
  todayLine,
  withPendingMove,
} from "./grid-logic";
import { type GridTheme, gridFont, option, pill, reset } from "./grid-style.web";
import {
  agendaDayCount,
  calendarFreshness,
  formatDay,
  itemsDueOnDay,
  monthDays,
  weekDays,
} from "./logic";
import { MonthGrid } from "./month-grid.web";
import { MonthPicker } from "./month-picker";
import { DayTaskItems } from "./task-items";
import { TodayView } from "./today-view";
import type { CalendarsById } from "./ui";
import { WeekGrid } from "./week-grid.web";

const views = ["Day", "Agenda", "Next", "Week", "Month"] as const;
/** What the arrows move by. Next always answers for today, so it has none. */
const periods = { Day: "day", Agenda: "two weeks", Week: "week", Month: "month", Next: null };
const viewKeys: Record<string, (typeof views)[number]> = {
  d: "Day",
  a: "Agenda",
  w: "Week",
  m: "Month",
};

/**
 * Each address is a new screen, so paging replaces the grid and the control that had focus. The
 * next grid takes focus instead, which keeps the page keys working and the reading position here.
 */
let focusNextGrid = false;

/**
 * Calendar in the browser and on the Mac: five views in one frame. The title, the line that names
 * today, the arrows and the view switch stay in one place, and every view fills the same width
 * below them. The address is the state: view, date, `weekends` and `follow` come from the shared
 * Calendar destination, and every control writes a new address through `navigate`, so reload, back
 * and links reopen the same page. Events open in place through `CalendarEventNavigation`; moves go
 * through the NOH-150 write path with one Sonner toast and Undo.
 */
export function BrowserCalendarGrid({
  view,
  destination,
  includeWeekends,
  navigate,
}: {
  view: BrowserCalendarLayout;
  destination: CalendarDestination;
  includeWeekends: boolean;
  navigate: (href: string) => void;
}) {
  const base = useTheme();
  const t: GridTheme = { ...base, tint: workspaceColor(base, "calendar") };
  const { timeZone, owner, epoch } = useCalendarScope();
  const toolbar = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  // Beside an open chat the page is narrow enough that a full title would be cut short.
  const [narrow, setNarrow] = useState(false);
  const today = useToday(timeZone);
  const weekStart = useWeekStart();
  const layout = useCalendarLayoutPreferences();
  const next = view === "Next";
  const list = next || view === "Agenda";
  const anchor = next ? today : (browserCalendarDay(destination) ?? today);
  const days = useMemo(() => {
    if (!anchor || !weekStart) return [];
    if (view === "Agenda")
      return Array.from({ length: agendaDayCount }, (_, index) => addLocalDays(anchor, index));
    if (view === "Month") return monthDays(anchor, weekStart);
    return calendarGridDays(view === "Week" ? "week" : "day", anchor, includeWeekends, weekStart);
  }, [anchor, includeWeekends, view, weekStart]);
  // Day reads its whole week, so the strip above it can say which days have something.
  const week = useMemo(
    () => (view === "Day" && anchor && weekStart ? weekDays(anchor, weekStart) : undefined),
    [anchor, view, weekStart],
  );
  const read = week ?? days;
  const events = useCalendarEvents(read[0] ?? null, read.length, !next);
  const answer = useCalendarToday(next);
  const ready = !!(timeZone && anchor && today && days.length && (list || layout.ready));
  useLayoutEffect(() => {
    const pane = toolbar.current?.parentElement;
    if (!ready || !pane) return;
    const measure = () => {
      setNarrow(pane.clientWidth > 0 && pane.clientWidth < 800);
      setCompact(
        (pane.clientWidth > 0 && pane.clientWidth < 620) ||
          (pane.clientHeight > 0 && pane.clientHeight < 470),
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(pane);
    return () => observer.disconnect();
  }, [ready]);
  const calendars = useCalendars();
  const { problems } = useConnectionProblems("calendar");
  const withTasks = view === "Day" || view === "Agenda";
  const tasksInCalendar = useTasksInCalendar();
  const taskItems = useCalendarTaskItems(
    anchor,
    view === "Day" ? 1 : agendaDayCount,
    withTasks && tasksInCalendar.shown,
  );
  const items = withTasks && tasksInCalendar.shown ? (taskItems.data ?? []) : [];
  const refresh = useCalendarRefresh(
    next ? [answer, calendars] : [events, calendars, ...(tasksInCalendar.shown ? [taskItems] : [])],
  );
  const writes = useEventWrites();
  const [pending, setPending] = useState<PendingMove | null>(null);
  const writeInFlight = useRef(false);
  const [choosing, setChoosing] = useState(false);
  const [jumping, setJumping] = useState(false);
  const [listingDue, setListingDue] = useState(false);
  /** Where the grid puts its time zone choice, in line with the other options. */
  const [options, setOptions] = useState<HTMLElement | null>(null);
  const calendarsById: CalendarsById = useMemo(
    () => new Map((calendars.data ?? []).map((calendar) => [calendar.id, calendar])),
    [calendars.data],
  );
  const go = (change: BrowserCalendarChange) => {
    focusNextGrid = true;
    navigate(browserCalendarHref(destination, change));
  };
  if (!timeZone)
    return (
      <Frame t={t}>
        <p style={{ color: t.secondary }}>Choose your account timezone to see your calendar.</p>
        <button type="button" style={pill(t)} onClick={() => navigate("/settings")}>
          Open Settings
        </button>
      </Frame>
    );
  if (!ready || !anchor || !today)
    return (
      <Frame t={t}>
        <p role="progressbar" aria-label="Loading calendar" style={{ color: t.secondary }}>
          Loading calendar…
        </p>
      </Frame>
    );
  const scope = JSON.stringify([owner, epoch, view, timeZone, days.map(localDateToIso)]);
  const period = periods[view];
  const step = (direction: -1 | 1) => {
    if (next) return;
    go({
      day:
        view === "Agenda"
          ? addLocalDays(anchor, agendaDayCount * direction)
          : calendarGridStep(
              view === "Day" ? "day" : view === "Week" ? "week" : "month",
              anchor,
              direction,
            ),
    });
  };
  const includesToday = days.some((day) => sameLocalDate(day, today));
  const atToday = includesToday && !destination.date;
  const shown = calendars.data?.filter((calendar) => calendar.isSelected) ?? [];
  const noneShown = !!calendars.data && !shown.length;
  const stale =
    // The alert already speaks for every calendar behind a broken connection.
    shown.filter(
      (calendar) =>
        calendarFreshness(calendar, timeZone).attention &&
        !problems.some(({ id }) => id === calendar.accountId),
    );
  const canAdd = !calendars.data || calendars.data.some((calendar) => calendar.isWritable);
  const create = (day: LocalDate, minute?: number) =>
    router.push({
      pathname: "/calendar-event-edit",
      params: {
        day: localDateToIso(day),
        ...(minute !== undefined && { time: clockParam(minute) }),
      },
    });
  const move = async (event: CalendarEvent, times: Pick<CalendarEvent, "startsAt" | "endsAt">) => {
    if (
      writeInFlight.current ||
      writes.isBusy() ||
      !canMoveOnGrid(event, calendarsById.get(event.calendarId))
    )
      return;
    if (times.startsAt === event.startsAt && times.endsAt === event.endsAt) return;
    writeInFlight.current = true;
    setPending({ id: event.id, ...times });
    // A confirmed Undo draws the event back at its first time until the calendar is read
    // again, even when that read fails; an Undo that may or may not have landed draws what
    // the calendar has. A refused Undo changed nothing, so the move stays drawn.
    const undone = (result: EventWriteResult<CalendarEvent>) =>
      setPending((current) =>
        current?.id !== event.id
          ? current
          : result.ok
            ? {
                id: event.id,
                startsAt: event.startsAt,
                endsAt: event.endsAt,
                settledAt: Date.now(),
              }
            : result.reason === "rejected"
              ? current
              : null,
      );
    try {
      const result = await writes.move(event, times, undone);
      // A refused or unconfirmed move goes back to what the calendar has; a confirmed one stays
      // at its new time until the calendar is read again.
      setPending((current) =>
        current?.id !== event.id
          ? current
          : result.ok
            ? { ...current, settledAt: Date.now() }
            : null,
      );
    } finally {
      writeInFlight.current = false;
    }
  };
  const drawn = withPendingMove(events.data ?? [], pending, events.dataUpdatedAt);
  const loading = !next && (events.isPending || events.isPlaceholderData);
  const due = view === "Day" ? itemsDueOnDay(items, anchor, timeZone) : [];
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable) return;
    // Keys inside a dialog, such as the Calendars picker or a "+N" list, belong to it.
    if (target.closest?.('dialog, [role="dialog"], [aria-modal="true"]')) return;
    const chosen = viewKeys[event.key];
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      step(event.key === "ArrowLeft" ? -1 : 1);
    } else if (event.key === "t") {
      event.preventDefault();
      go({ day: null });
    } else if (chosen && chosen !== view) {
      event.preventDefault();
      go({ view: chosen.toLowerCase() as "day" | "agenda" | "week" | "month" });
    }
  };
  const title =
    view === "Day" || next
      ? formatDay(anchor, compact || narrow ? "short" : "long", today)
      : gridTitle(view, days, anchor, compact || narrow ? today : undefined);
  const navigation = (
    <div style={{ display: "flex", alignItems: "center", gap: compact ? 0 : 2 }}>
      {period && (
        <button
          type="button"
          aria-label={`Previous ${period}`}
          style={iconButton(t)}
          onClick={() => step(-1)}
        >
          <Chevron direction="left" size="button" color={t.ink} />
        </button>
      )}
      <button
        type="button"
        aria-label="Go to today"
        aria-disabled={atToday ? true : undefined}
        style={{ ...pill(t), ...(atToday && { color: t.secondary, cursor: "default" }) }}
        onClick={() => {
          if (!atToday) go({ day: null });
        }}
      >
        Today
      </button>
      {period && (
        <button
          type="button"
          aria-label={`Next ${period}`}
          style={iconButton(t)}
          onClick={() => step(1)}
        >
          <Chevron size="button" color={t.ink} />
        </button>
      )}
    </div>
  );
  const newEvent = canAdd && (
    <button
      type="button"
      style={{ ...pill(t), flexShrink: 0, backgroundColor: t.tint, color: t.canvas }}
      onClick={() => create(includesToday && view !== "Day" ? today : anchor)}
    >
      New event
    </button>
  );
  return (
    <Frame t={t} compact={compact} onKeyDown={onKeyDown}>
      <div
        ref={toolbar}
        role="toolbar"
        aria-label={`Calendar ${view === "Agenda" ? "agenda" : (period ?? "next")} navigation`}
        style={{ display: "flex", alignItems: "center", gap: compact ? 4 : 12 }}
      >
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
            <h1
              style={{
                minWidth: 0,
                margin: 0,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                color: t.ink,
                fontSize: compact ? 18 : 28,
                lineHeight: compact ? "24px" : "36px",
                fontWeight: 700,
              }}
            >
              {title}
            </h1>
            {!next && (
              <button
                type="button"
                aria-label="Choose a date"
                style={{ ...iconButton(t), flexShrink: 0, width: 32, height: compact ? 24 : 36 }}
                onClick={() => setJumping(true)}
              >
                <Chevron direction="down" size="button" color={t.tint} />
              </button>
            )}
          </div>
          <p
            data-calendar-today-line=""
            style={{
              margin: 0,
              color: t.secondary,
              fontSize: compact ? 13 : 15,
              lineHeight: "20px",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {todayLine(view === "Day" || next ? anchor : null, today)}
          </p>
        </div>
        {!compact && navigation}
        {!compact && newEvent}
        {compact && navigation}
      </div>
      <div
        style={{
          display: "flex",
          flexWrap: compact ? "wrap" : "nowrap",
          alignItems: "center",
          gap: compact ? 4 : 8,
        }}
      >
        <fieldset
          aria-label="Calendar view"
          style={{
            display: "flex",
            flex: compact ? "1 1 100%" : "none",
            minWidth: 0,
            maxWidth: "100%",
            margin: 0,
            padding: 2,
            border: 0,
            borderRadius: 10,
            backgroundColor: t.surface,
          }}
        >
          {views.map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={name === view}
              onClick={() => go({ view: name.toLowerCase() as Lowercase<typeof name> })}
              style={{
                ...reset,
                flex: compact ? 1 : undefined,
                minHeight: 32,
                padding: compact ? 0 : "0 12px",
                borderRadius: 8,
                textAlign: "center",
                color: name === view ? t.canvas : t.ink,
                backgroundColor: name === view ? t.tint : "transparent",
                fontWeight: 600,
              }}
            >
              {name}
            </button>
          ))}
        </fieldset>
        <div
          style={{
            display: "flex",
            flex: compact ? "1 1 100%" : 1,
            minWidth: 0,
            alignItems: "center",
            justifyContent: compact ? "flex-start" : "flex-end",
            gap: compact ? 4 : 8,
          }}
        >
          <div
            style={{
              display: "flex",
              // Compact panes put New event at the end of this row and let the options slide.
              flex: compact ? 1 : undefined,
              minWidth: 0,
              alignItems: "center",
              gap: compact ? 4 : 8,
              overflowX: "auto",
              scrollbarWidth: "none",
              whiteSpace: "nowrap",
            }}
          >
            <button
              type="button"
              aria-label="Choose calendars"
              style={option(t)}
              onClick={() => setChoosing(true)}
            >
              {calendars.data && shown.length < calendars.data.length
                ? `${shown.length} of ${calendars.data.length} calendars`
                : "Calendars"}
            </button>
            {withTasks && (
              <button
                type="button"
                role="switch"
                aria-label="Show tasks and reminders"
                aria-checked={tasksInCalendar.shown}
                disabled={!tasksInCalendar.ready}
                style={{
                  ...option(t),
                  color: tasksInCalendar.shown ? t.tint : t.secondary,
                }}
                onClick={() => void tasksInCalendar.toggle()}
              >
                {tasksInCalendar.shown ? "Tasks on" : "Tasks off"}
              </button>
            )}
            {view === "Week" && (
              <button
                type="button"
                style={option(t)}
                onClick={() => go({ weekends: !includeWeekends })}
              >
                {includeWeekends ? "Hide weekends" : "Show weekends"}
              </button>
            )}
            <div ref={setOptions} style={{ display: "contents" }} />
          </div>
          {compact && newEvent}
        </div>
      </div>
      {!!stale.length && (
        <button
          type="button"
          style={{ ...reset, color: t.warning, fontSize: 14 }}
          onClick={() => setChoosing(true)}
        >
          {stale.length === 1
            ? `${stale[0]?.name} may be out of date`
            : `${stale.length} calendars may be out of date`}
        </button>
      )}
      <PageProblems />
      <ConnectionAlert workspace="calendar" />
      {noneShown && (
        <p style={{ margin: 0, color: t.secondary }}>
          {calendars.data?.length
            ? "Every calendar is hidden. Choose calendars to see their events."
            : "No calendars yet. Connect or create one in Settings."}
        </p>
      )}
      {listingDue && due.length > 0 && (
        <div style={{ maxHeight: "40%", flexShrink: 0, overflowY: "auto" }}>
          <DayTaskItems items={due} title={null} />
        </div>
      )}
      {!next && !events.isPending && !events.data ? (
        <div>
          <p style={{ margin: "0 0 8px", color: t.secondary }}>Your calendar couldn’t be loaded.</p>
          <button type="button" style={pill(t)} onClick={() => void events.refetch()}>
            Retry loading
          </button>
        </div>
      ) : list ? (
        <div style={{ display: "flex", flex: 1, minHeight: 0 }}>
          {/* The toolbar lies between the app's header and this list, which stays below it. */}
          <HeaderRoom value={0}>
            <Screen edgeToEdge chrome onRefresh={refresh}>
              <div style={{ display: "flex", flexDirection: "column", gap: 16, paddingBottom: 24 }}>
                {noneShown ? null : next ? (
                  <TodayView calendars={calendarsById} />
                ) : (
                  <AgendaDays
                    events={drawn}
                    items={items}
                    from={anchor}
                    today={today}
                    timeZone={timeZone}
                    calendars={calendarsById}
                    loading={loading}
                  />
                )}
              </div>
            </Screen>
          </HeaderRoom>
        </div>
      ) : view === "Month" ? (
        <MonthGrid
          scope={scope}
          t={t}
          days={days}
          today={today}
          anchor={anchor}
          events={drawn}
          loading={loading}
          timeZone={timeZone}
          calendars={calendarsById}
          showDay={(day) => go({ view: "day", day })}
        />
      ) : (
        <WeekGrid
          scope={scope}
          compact={compact}
          t={t}
          days={days}
          strip={week}
          due={{ count: due.length, open: listingDue, toggle: () => setListingDue(!listingDue) }}
          options={options}
          today={today}
          anchor={anchor}
          events={drawn}
          loading={loading}
          timeZone={timeZone}
          calendars={calendarsById}
          follow={destination.follow ?? layout.autoFollowToday}
          showDay={(day) => go({ view: "day", day })}
          create={create}
          move={move}
        />
      )}
      {choosing && <CalendarPicker onClose={() => setChoosing(false)} />}
      {jumping && (
        <MonthPicker
          day={anchor}
          today={today}
          timeZone={timeZone}
          onPick={(day) => {
            setJumping(false);
            go({ day });
          }}
          onClose={() => setJumping(false)}
        />
      )}
    </Frame>
  );
}

function Frame({
  t,
  children,
  onKeyDown,
  compact = false,
}: {
  compact?: boolean;
  t: GridTheme;
  children: React.ReactNode;
  onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const ready = Boolean(onKeyDown);
  useEffect(() => {
    if (!ready || !focusNextGrid) return;
    focusNextGrid = false;
    root.current?.focus({ preventScroll: true });
  }, [ready]);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: page-level shortcuts bubble from the grid's own controls
    <div
      ref={root}
      tabIndex={-1}
      data-calendar-grid=""
      onKeyDown={onKeyDown}
      style={{
        outline: "none",
        display: "flex",
        flexDirection: "column",
        gap: compact ? 4 : 12,
        minWidth: 0,
        flex: 1,
        minHeight: 0,
        padding: compact ? "4px 12px" : "8px 16px 16px",
        fontFamily: gridFont,
        color: t.ink,
        backgroundColor: t.canvas,
      }}
    >
      {children}
    </div>
  );
}

const iconButton = (t: GridTheme): CSSProperties => ({
  ...reset,
  width: 36,
  height: 36,
  borderRadius: 10,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  color: t.ink,
});
