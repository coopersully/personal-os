import { calendarGridDays, calendarGridStep } from "@personal-os/client-features/calendar";
import type { CalendarDestination } from "@personal-os/client-features/navigation";
import type { CalendarEvent, LocalDate } from "@personal-os/domain";
import { localDateToIso, sameLocalDate } from "@personal-os/domain";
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
import { useTheme, workspaceColor } from "../../theme";
import {
  type BrowserCalendarChange,
  browserCalendarDay,
  browserCalendarHref,
} from "./browser-route";
import { CalendarPicker } from "./calendar-picker";
import {
  type EventWriteResult,
  useCalendarEvents,
  useCalendarLayoutPreferences,
  useCalendarScope,
  useCalendars,
  useEventWrites,
  useToday,
  useWeekStart,
} from "./data";
import {
  canMoveOnGrid,
  clockParam,
  gridTitle,
  type PendingMove,
  withPendingMove,
} from "./grid-logic";
import { type GridTheme, gridFont, pill, reset } from "./grid-style.web";
import { calendarFreshness } from "./logic";
import { MonthGrid } from "./month-grid.web";
import type { CalendarsById } from "./ui";
import { WeekGrid } from "./week-grid.web";

const views = ["Day", "Agenda", "Next", "Week", "Month"] as const;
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
 * The browser week and month grids (inventory I-4). The address is the state: view, date,
 * `weekends` and `follow` come from the shared Calendar destination, and every control writes
 * a new address through `navigate`, so reload, back and links reopen the same grid. Events open
 * in place through `CalendarEventNavigation`; moves go through the NOH-150 write path with one
 * Sonner toast and Undo.
 */
export function BrowserCalendarGrid({
  view,
  destination,
  includeWeekends,
  navigate,
}: {
  view: "Week" | "Month";
  destination: CalendarDestination;
  includeWeekends: boolean;
  navigate: (href: string) => void;
}) {
  const base = useTheme();
  const t: GridTheme = { ...base, tint: workspaceColor(base, "calendar") };
  const { timeZone, owner, epoch } = useCalendarScope();
  const toolbar = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  const today = useToday(timeZone);
  const weekStart = useWeekStart();
  const layout = useCalendarLayoutPreferences();
  const anchor = browserCalendarDay(destination) ?? today;
  const days = useMemo(
    () =>
      anchor && weekStart
        ? calendarGridDays(view === "Week" ? "week" : "month", anchor, includeWeekends, weekStart)
        : [],
    [anchor, includeWeekends, view, weekStart],
  );
  const events = useCalendarEvents(days[0] ?? null, days.length);
  const ready = !!(timeZone && anchor && today && days.length && layout.ready);
  useLayoutEffect(() => {
    const pane = toolbar.current?.parentElement;
    if (!ready || !pane) return;
    const measure = () =>
      setCompact(
        (pane.clientWidth > 0 && pane.clientWidth < 620) ||
          (pane.clientHeight > 0 && pane.clientHeight < 470),
      );
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(pane);
    return () => observer.disconnect();
  }, [ready]);
  const calendars = useCalendars();
  const { problems } = useConnectionProblems("calendar");
  const writes = useEventWrites();
  const [pending, setPending] = useState<PendingMove | null>(null);
  const writeInFlight = useRef(false);
  const [choosing, setChoosing] = useState(false);
  const calendarsById: CalendarsById = useMemo(
    () => new Map((calendars.data ?? []).map((calendar) => [calendar.id, calendar])),
    [calendars.data],
  );
  const go = (change: BrowserCalendarChange) => {
    focusNextGrid = change.view !== "day" && change.view !== "agenda";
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
  if (!anchor || !today || !days.length || !layout.ready)
    return (
      <Frame t={t}>
        <p role="progressbar" aria-label="Loading calendar" style={{ color: t.secondary }}>
          Loading calendar…
        </p>
      </Frame>
    );
  const scope = JSON.stringify([owner, epoch, view, timeZone, days.map(localDateToIso)]);
  const period = view === "Week" ? "week" : "month";
  const step = (direction: -1 | 1) => go({ day: calendarGridStep(period, anchor, direction) });
  const includesToday = days.some((day) => sameLocalDate(day, today));
  const shown = calendars.data?.filter((calendar) => calendar.isSelected) ?? [];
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
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable) return;
    // Keys inside a dialog, such as the Calendars picker or a "+N" list, belong to it.
    if (target.closest?.('dialog, [role="dialog"], [aria-modal="true"]')) return;
    const next = viewKeys[event.key];
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      step(event.key === "ArrowLeft" ? -1 : 1);
    } else if (event.key === "t") {
      event.preventDefault();
      go({ day: null });
    } else if (next && next !== view) {
      event.preventDefault();
      go({ view: next.toLowerCase() as "day" | "agenda" | "week" | "month" });
    }
  };
  return (
    <Frame t={t} compact={compact} onKeyDown={onKeyDown}>
      <div
        ref={toolbar}
        role="toolbar"
        aria-label={`Calendar ${period} navigation`}
        style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: compact ? 4 : 8 }}
      >
        <div
          style={{
            display: "flex",
            flex: "1 1 300px",
            minWidth: 0,
            alignItems: "center",
            gap: compact ? 0 : 8,
          }}
        >
          <h1
            style={{
              flex: 1,
              minWidth: 0,
              margin: 0,
              color: t.ink,
              fontSize: compact ? 16 : 28,
              fontWeight: 700,
            }}
          >
            {gridTitle(view, days, anchor, compact)}
          </h1>
          <button
            type="button"
            aria-label={`Previous ${period}`}
            style={iconButton(t)}
            onClick={() => step(-1)}
          >
            <Chevron direction="left" size="button" color={t.ink} />
          </button>
          <button
            type="button"
            aria-label={`Next ${period}`}
            style={iconButton(t)}
            onClick={() => step(1)}
          >
            <Chevron size="button" color={t.ink} />
          </button>
        </div>
        <div
          style={{ display: "flex", alignItems: "center", gap: compact ? 4 : 8, flexWrap: "wrap" }}
        >
          <button
            type="button"
            aria-label="Go to today"
            aria-disabled={includesToday && !destination.date ? true : undefined}
            style={pill(t)}
            onClick={() => go({ day: null })}
          >
            Today
          </button>
          <button
            type="button"
            aria-label="Choose calendars"
            style={pill(t)}
            onClick={() => setChoosing(true)}
          >
            {compact ? "Calendars" : "Choose calendars"}
          </button>
          {canAdd && (
            <button
              type="button"
              style={{ ...pill(t), backgroundColor: t.tint, color: t.canvas }}
              onClick={() => create(includesToday ? today : anchor)}
            >
              New event
            </button>
          )}
        </div>
      </div>
      <div
        style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: compact ? 4 : 8 }}
      >
        <fieldset
          aria-label="Calendar view"
          style={{
            display: "flex",
            minWidth: 0,
            maxWidth: "100%",
            margin: 0,
            padding: 2,
            border: 0,
            borderRadius: 10,
            backgroundColor: t.surface,
          }}
        >
          {views.map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={option === view}
              onClick={() => go({ view: option.toLowerCase() as Lowercase<typeof option> })}
              style={{
                ...reset,
                minHeight: 32,
                padding: compact ? "0 7px" : "0 14px",
                borderRadius: 8,
                color: option === view ? t.canvas : t.ink,
                backgroundColor: option === view ? t.tint : "transparent",
                fontWeight: 600,
              }}
            >
              {option}
            </button>
          ))}
        </fieldset>
        {view === "Week" && (
          <button type="button" style={pill(t)} onClick={() => go({ weekends: !includeWeekends })}>
            {includeWeekends ? "Hide weekends" : "Show weekends"}
          </button>
        )}
        {!!calendars.data && shown.length < calendars.data.length && (
          <span style={{ color: t.secondary, fontSize: 14 }}>
            {shown.length} of {calendars.data.length} calendars shown
          </span>
        )}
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
      </div>
      <PageProblems />
      <ConnectionAlert workspace="calendar" />
      {events.isPending ? (
        <p role="progressbar" aria-label="Loading calendar" style={{ color: t.secondary }}>
          Loading calendar…
        </p>
      ) : !events.data ? (
        <button type="button" style={pill(t)} onClick={() => void events.refetch()}>
          Retry loading
        </button>
      ) : calendars.data && !shown.length ? (
        <p style={{ color: t.secondary }}>
          {calendars.data.length
            ? "Every calendar is hidden. Choose calendars to see their events."
            : "No calendars yet. Connect or create one in Settings."}
        </p>
      ) : view === "Week" ? (
        <WeekGrid
          scope={scope}
          compact={compact}
          t={t}
          days={days}
          today={today}
          anchor={anchor}
          events={drawn}
          loading={events.isPlaceholderData}
          timeZone={timeZone}
          calendars={calendarsById}
          follow={destination.follow ?? layout.autoFollowToday}
          showDay={(day) => go({ view: "day", day })}
          create={create}
          move={move}
        />
      ) : (
        <MonthGrid
          scope={scope}
          t={t}
          days={days}
          today={today}
          anchor={anchor}
          events={drawn}
          timeZone={timeZone}
          calendars={calendarsById}
          showDay={(day) => go({ view: "day", day })}
        />
      )}
      {choosing && <CalendarPicker onClose={() => setChoosing(false)} />}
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
        padding: compact ? "4px 8px" : "8px 16px 16px",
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
