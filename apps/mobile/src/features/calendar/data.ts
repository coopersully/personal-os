import { ApiClientError } from "@personal-os/api-client";
import {
  type CalendarOccurrenceUpdateOutcome,
  calendarOccurrenceSavingTitle,
  calendarOccurrenceUpdateNotice,
  classifyCalendarWriteError,
} from "@personal-os/client-features/calendar";
import type {
  Calendar,
  CalendarEvent,
  CalendarEventCopies,
  CreateEventInput,
  EventBlockMode,
  LocalDate,
  TaskWorkspaceItem,
  UpdateEventInput,
} from "@personal-os/domain";
import {
  calendarShowsTasksAndRemindersByDefault,
  dateIn,
  getDefaultWorkspacePreferences,
  parseLocalDate,
} from "@personal-os/domain";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { AppState } from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { holdReadFeedback } from "../../components/read-feedback-scope";
import { useShown, useShownInterval } from "../../navigation/shown";
import { useAuth } from "../auth/context";
import { type SettingsApi, useSettingsAction, useSettingsResource } from "../settings/data";
import { errorMessage } from "../tasks/data";
import { type CalendarAnswers, readAnswers, writeAnswers } from "./answer-store";
import { allDayThere, awayTimeZone, deviceTimeZone, homeEvents } from "./away";
import {
  type BlockTarget,
  blockModeLabels,
  isUnlinkedCopy,
  looksLikeOccurrence,
} from "./event-blocks";
import { canRestoreFaithfully, eventRevision } from "./event-draft";
import { isStandaloneResizeEvent } from "./grid-logic";
import { calendarRange, occurrenceKey, type WeekStart } from "./logic";
import { applyAnswers } from "./same-event";

export function useCalendarScope() {
  const { session, state } = useAuth();
  const homeTimeZone = state.user?.planningTimezone;
  const away = awayTimeZone(homeTimeZone, deviceTimeZone(), new Date());
  return {
    api: session.api(),
    epoch: session.epoch(),
    owner: state.user?.id,
    /** The zone Calendar shows times in: the phone's while the person is away from home. */
    timeZone: away ?? homeTimeZone,
    /** Set while the phone keeps a different time from the saved home zone. */
    away: away && homeTimeZone ? { timeZone: away, home: homeTimeZone } : null,
  };
}

const answersKey = (owner: string | undefined) => ["calendar-answers", owner] as const;

/** The person's answers to Calendar's own questions, kept on this device. */
export function useCalendarAnswers() {
  const { owner } = useCalendarScope();
  const cache = useQueryClient();
  const read = useQuery({
    queryKey: answersKey(owner),
    queryFn: () => readAnswers(owner as string),
    enabled: !!owner,
    staleTime: Number.POSITIVE_INFINITY,
    // Unread answers only mean a question waits; nothing on the page is missing.
    meta: { scopedReadFeedback: true },
  });
  return {
    /** Undefined until read, so an answered question never flashes back. */
    answers: read.data,
    save: async (change: (answers: CalendarAnswers) => CalendarAnswers) => {
      if (!owner) throw new Error("Signed out");
      const latest = await readAnswers(owner);
      cache.setQueryData(answersKey(owner), await writeAnswers(owner, change(latest)));
    },
  };
}

/** The records folded into the events shown in `days` local days from `from`. */
export function useEventCopies(from: LocalDate | null, days: number, enabled = true) {
  const { timeZone } = useCalendarScope();
  return useCopiesDuring(from && timeZone ? calendarRange(from, days, timeZone) : null, enabled);
}

export function useCopiesDuring(range: { from: string; to: string } | null, enabled = true) {
  const { api, epoch, owner } = useCalendarScope();
  return useQuery({
    queryKey: ["calendar", owner, epoch, "copies", range?.from, range?.to],
    queryFn: async () => {
      try {
        return await api.listEventCopies(range as { from: string; to: string });
      } catch (error) {
        // A server from before copies could be listed.
        if (isNotFound(error) || (error instanceof ApiClientError && error.status === 400))
          return [];
        throw error;
      }
    },
    enabled: !!owner && !!range && enabled,
    // The events themselves are complete without this, so a failure needs no notice of its own.
    meta: { scopedReadFeedback: true },
  });
}

/**
 * Events as the person has answered: copies they joined are folded, ones they split are shown, and
 * events hidden while away are left out. `groups` holds every fold for the events shown.
 */
export function useAnsweredEvents(
  events: CalendarEvent[] | undefined,
  copies: CalendarEventCopies[] | undefined,
) {
  const { away } = useCalendarScope();
  const { answers } = useCalendarAnswers();
  const zone = away?.timeZone;
  return useMemo(() => {
    const applied = applyAnswers(events ?? [], copies ?? [], answers?.pairs ?? {});
    const rule = zone && answers?.away?.zone === zone ? answers.away.hide : null;
    const hidden = new Set(
      rule ? homeEvents(applied.events, rule, new Date()).map(occurrenceKey) : [],
    );
    const shown = applied.events.filter((event) => !hidden.has(occurrenceKey(event)));
    const left = new Set(shown.map(occurrenceKey));
    return {
      events: events && shown,
      groups: applied.groups,
      /** The occurrences, by key, that no longer have a place of their own. */
      gone: new Set((events ?? []).map(occurrenceKey).filter((key) => !left.has(key))),
      hidden: applied.events.filter((event) => hidden.has(occurrenceKey(event))),
    };
  }, [events, copies, answers, zone]);
}

/** Today in the account timezone, re-read at midnight and when the app returns to the foreground. */
export function useToday(timeZone: string | undefined): LocalDate | null {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!timeZone) return;
    const day = (at: Date) => dateIn(timeZone, at);
    // Read every minute, not timed for midnight: a timer stands still while a Mac sleeps.
    const timer = setInterval(
      () => setNow((read) => (day(read) === day(new Date()) ? read : new Date())),
      60_000,
    );
    return () => clearInterval(timer);
  }, [timeZone]);
  useEffect(() => {
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") setNow(new Date());
    });
    return () => listener.remove();
  }, []);
  const iso = timeZone ? dateIn(timeZone, now) : null;
  // A stable object per calendar date keeps dependent memos and query keys quiet.
  return useMemo(() => (iso ? parseLocalDate(iso) : null), [iso]);
}

/** Calendar sources share the Settings cache, so a change in either place is seen by both. */
export function useCalendars(
  /** False on a row, which uses what its screen read: a row that mounts must not read again. */
  read = true,
  quiet = false,
) {
  return useSettingsResource("calendar-sources", (api) => api.listCalendars(), read, quiet);
}

/**
 * The account's "Week starts on" choice, shared with Settings. Null until it is known, so the
 * week is not read twice; a failed read falls back to the product default after its notice.
 */
export function useWeekStart(): WeekStart | null {
  const settings = useSettingsResource("workspace-calendar", (api) =>
    api.getWorkspaceSettings("calendar"),
  );
  if (settings.isPending) return null;
  return settings.data?.preferences.weekStartsOn ?? "sunday";
}

/**
 * The account's grid choices, shared with Settings: the layout bare Calendar opens (`auto`
 * follows the viewport), whether weeks show weekends and whether a week with today opens on
 * the current time when the address does not say. Not ready until known, so the browser
 * grid does not open one layout and then switch; a failed read uses the product defaults.
 */
export function useCalendarLayoutPreferences() {
  const settings = useSettingsResource("workspace-calendar", (api) =>
    api.getWorkspaceSettings("calendar"),
  );
  const defaults = getDefaultWorkspacePreferences("calendar");
  const preferences = settings.data?.preferences;
  return {
    ready: !settings.isPending,
    calendarView: preferences?.calendarView ?? defaults.calendarView,
    showWeekends: preferences?.showWeekends ?? defaults.showWeekends,
    autoFollowToday: preferences?.autoFollowToday ?? defaults.autoFollowToday,
  };
}

/**
 * Whether Calendar shows dated tasks and reminders beside events (NOH-190): the account's saved
 * choice, shared with Settings, and one tap to flip it. The flip shows at once and is saved like
 * any preference; a refused save puts the old choice back with one Sonner error.
 */
export function useTasksInCalendar() {
  const { api, epoch, owner } = useCalendarScope();
  const cache = useQueryClient();
  const settings = useSettingsResource("workspace-calendar", (client) =>
    client.getWorkspaceSettings("calendar"),
  );
  const key = ["settings", owner, epoch, "workspace-calendar"];
  // Nothing shows until the saved choice is known, so an account that turned them off sees no flash.
  const shown =
    !!settings.data &&
    (settings.data.preferences.showTasksAndReminders ?? calendarShowsTasksAndRemindersByDefault);
  const busy = useRef(false);
  const toggle = async () => {
    const current = settings.data;
    if (!current || busy.current) return;
    busy.current = true;
    const next = !shown;
    cache.setQueryData(key, {
      ...current,
      preferences: { ...current.preferences, showTasksAndReminders: next },
    });
    try {
      cache.setQueryData(
        key,
        await api.updateWorkspaceSettings("calendar", {
          expectedRevision: current.revision,
          preferences: { showTasksAndReminders: next },
        }),
      );
    } catch (error) {
      cache.setQueryData(key, current);
      actionToast(
        next ? "Couldn’t show tasks and reminders" : "Couldn’t hide tasks and reminders",
      ).error(errorMessage(error));
    } finally {
      busy.current = false;
    }
  };
  return { ready: !!settings.data, shown, toggle };
}

/**
 * Open and completed tasks and reminders due within `days` local days from `from`. Tasks own
 * them; the read lives under the Tasks cache root, so any Tasks change rereads it.
 */
export function useCalendarTaskItems(from: LocalDate | null, days: number, enabled: boolean) {
  const { api, epoch, owner, timeZone } = useCalendarScope();
  const range = from && timeZone ? calendarRange(from, days, timeZone) : null;
  return useQuery({
    queryKey: ["tasks", "calendar", owner, epoch, range?.from, range?.to],
    queryFn: async () => {
      if (!range) throw new Error("Your account timezone is unavailable.");
      const items: TaskWorkspaceItem[] = [];
      let cursor: string | undefined;
      // A bounded range; five pages of 100 is far beyond one week of dated items.
      for (let page = 0; page < 5; page += 1) {
        const result = await api.listTaskWorkspace({
          view: "all",
          kind: "all",
          status: "open_and_completed",
          due: "dated",
          dueAfter: range.from,
          dueBefore: range.to,
          sort: "date",
          limit: 100,
          ...(cursor ? { cursor } : {}),
        });
        items.push(...result.items);
        if (!result.nextCursor) break;
        cursor = result.nextCursor;
      }
      return items;
    },
    enabled: !!owner && !!range && enabled,
    placeholderData: keepPreviousData,
  });
}

/** What a new event starts from: the account's event length and approved default calendar. */
export function useEventDefaults() {
  const settings = useSettingsResource("workspace-calendar", (api) =>
    api.getWorkspaceSettings("calendar"),
  );
  const guidance = useSettingsResource("guidance-calendar", (api) =>
    api.getDomainProfile("calendar"),
  );
  const preferred =
    guidance.data?.status === "active" ? guidance.data.preferences.defaultCalendarId : undefined;
  return {
    // A failed read falls back to the product defaults after its own notice.
    ready: !settings.isPending && !guidance.isPending,
    durationMinutes:
      settings.data?.preferences.defaultEventDurationMinutes ??
      getDefaultWorkspacePreferences("calendar").defaultEventDurationMinutes,
    calendarId: typeof preferred === "string" ? preferred : undefined,
  };
}

/** How a new block reads on the other calendar: the saved busy-block privacy, or Busy. */
export function useSavedBlockMode(): { ready: boolean; mode: EventBlockMode } {
  const guidance = useSettingsResource("guidance-calendar", (api) =>
    api.getDomainProfile("calendar"),
  );
  return {
    ready: !guidance.isPending,
    mode:
      guidance.data?.status === "active" && guidance.data.preferences.busyBlockPrivacy === "details"
        ? "details"
        : "busy",
  };
}

/**
 * The events on shown calendars around one span of time, for conflict checks. Nothing is kept
 * from an earlier span, so a result always belongs to the time on screen.
 */
export function useEventsDuring(span: { startsAt: string; endsAt: string } | null) {
  const { api, epoch, owner } = useCalendarScope();
  return useQuery({
    queryKey: ["calendar", owner, epoch, "events", span?.startsAt, span?.endsAt],
    queryFn: () => api.listEvents({ from: span?.startsAt as string, to: span?.endsAt as string }),
    enabled: !!owner && !!span,
    // The check's own retry control is its one failure notice.
    meta: { scopedReadFeedback: true },
  });
}

/**
 * An event with everything that bears on blocking it. One record carries only the blocks linked
 * to itself and its own calendar; when the same occurrence sits on several calendars, the list
 * read is what names those calendars and the blocks linked to the other copies.
 */
export function useEventOccurrence(event: CalendarEvent | undefined) {
  const read = useEventsDuring(event ? { startsAt: event.startsAt, endsAt: event.endsAt } : null);
  // The list shows one record per occurrence, which may be its copy on another calendar. A
  // record under another id is taken for this event only on proof: it carries a block linked
  // to this very event. A look-alike alone could be another meeting, whose blocks must never
  // be changed from here.
  const listed =
    event &&
    (read.data?.find((candidate) => candidate.id === event.id) ??
      read.data?.find(
        (candidate) =>
          looksLikeOccurrence(candidate, event) &&
          (candidate.blocks ?? []).some((block) => block.sourceEventId === event.id),
      ));
  const merged = useMemo(() => {
    if (!event || !listed) return event;
    // The record is the newer authority for its own blocks; the list adds the other copies'.
    const own = event.blocks ?? [];
    const others = (listed.blocks ?? []).filter(
      (block) =>
        block.sourceEventId &&
        block.sourceEventId !== event.id &&
        !own.some((mine) => mine.eventId === block.eventId),
    );
    return {
      ...event,
      blocks: [...own, ...others],
      sourceCalendarIds: listed.sourceCalendarIds ?? event.sourceCalendarIds,
    };
  }, [event, listed]);
  return { read, event: merged };
}

/**
 * Calendar's today answer: the next commitment, the rest of today, this week's deadlines and
 * free time, computed by the API from every shown calendar with repeating events expanded.
 */
function useDisplaySelectionRevision(enabled = true, quiet = false) {
  const calendars = useCalendars(enabled, quiet);
  return {
    selection:
      calendars.data
        ?.map(({ id, isSelected }) => `${id}:${isSelected}`)
        .sort()
        .join("|") ?? "unknown",
    sources: calendars,
  };
}

const todayPoll = 5 * 60_000;

export function useCalendarToday(
  enabled = true,
  /** The page tells a failed read in its own way. */
  quiet = false,
) {
  const { selection, sources } = useDisplaySelectionRevision(enabled, quiet);
  const { api, epoch, owner } = useCalendarScope();
  const queryKey = ["calendar", owner, epoch, "today", selection];
  const read = useQuery({
    queryKey,
    queryFn: () => api.getCalendarToday(),
    enabled: !!owner && enabled && selection !== "unknown",
    // The next commitment moves as the day does.
    refetchInterval: useShownInterval(todayPoll),
    meta: { scopedReadFeedback: quiet },
  });
  const invalidated = !!useQueryClient().getQueryState(queryKey)?.isInvalidated;
  const doubted = useRef(0);
  // Once in doubt, an answer stays so until a newer one replaces it.
  if (read.isRefetchError || read.fetchStatus === "paused" || invalidated)
    doubted.current = read.dataUpdatedAt;
  // A saved schedule must respect either denial, even while the other read is pending.
  const denial = [sources, read].find(
    ({ error }) =>
      error instanceof ApiClientError && (error.status === 401 || error.status === 403),
  );
  return {
    ...read,
    /** The routine check of a recent answer, which nothing has put in doubt. */
    rechecking:
      read.fetchStatus === "fetching" &&
      doubted.current !== read.dataUpdatedAt &&
      Date.now() - read.dataUpdatedAt < 2 * todayPoll,
    calendars: sources.data,
    denial: denial && { error: denial.error, at: denial.errorUpdatedAt },
    data: sources.isError ? undefined : read.data,
    isPending: read.isPending && !sources.isError,
    isError: read.isError || sources.isError,
    refetch: async (...args: Parameters<typeof read.refetch>) => {
      if (sources.isError) {
        const restored = await sources.refetch();
        if (restored.isError) return read;
      }
      return read.refetch(...args);
    },
  };
}

/**
 * Tick on wall-clock boundaries so Next rolls over at midnight, including after suspension. With
 * `rest`, the clock stops while the app is in the background. On a page nobody is looking at it always
 * does. It catches up on return.
 */
export function useNow(intervalMs = 30_000, rest = false) {
  const [now, setNow] = useState(() => new Date());
  const [resting, setResting] = useState(false);
  const shown = useShown();
  useEffect(() => {
    if (resting || !shown) return;
    const tick = () => setNow(new Date());
    const nextTick = now.getTime() + intervalMs - (now.getTime() % intervalMs);
    const timer = setTimeout(tick, Math.max(0, nextTick - Date.now()));
    return () => clearTimeout(timer);
  }, [intervalMs, now, resting, shown]);
  useEffect(() => {
    const listener = AppState.addEventListener("change", (state) => {
      if (rest) setResting(state === "background");
      if (state === "active") setNow(new Date());
    });
    return () => listener.remove();
  }, [rest]);
  return now;
}

/** One bounded read of `days` local days; the server returns only shown calendars. */
export function useCalendarEvents(from: LocalDate | null, days: number, enabled = true) {
  const { selection, sources } = useDisplaySelectionRevision();
  const { api, away, epoch, owner, timeZone } = useCalendarScope();
  const range = from && timeZone ? calendarRange(from, days, timeZone) : null;
  const read = useQuery({
    queryKey: ["calendar", owner, epoch, "events", range?.from, range?.to, selection],
    queryFn: () => {
      if (!range) throw new Error("Your account timezone is unavailable.");
      return api.listEvents(range);
    },
    select: (events) => (away ? events.map((event) => allDayThere(event, away)) : events),
    enabled: !!owner && !!range && enabled && selection !== "unknown",
    // Moving to another week or view keeps the last events on screen until the new ones arrive.
    placeholderData: (previous, query) =>
      query &&
      query.queryKey[1] === owner &&
      query.queryKey[2] === epoch &&
      query.queryKey.at(-1) === selection
        ? previous
        : undefined,
  });
  return {
    ...read,
    data: sources.isError ? undefined : read.data,
    isPending: read.isPending && !sources.isError,
    isError: read.isError || sources.isError,
    refetch: async (...args: Parameters<typeof read.refetch>) => {
      if (sources.isError) {
        const restored = await sources.refetch();
        if (restored.isError) return read;
      }
      return read.refetch(...args);
    },
  };
}

function timeZoneOf(user: { planningTimezone?: string | null } | null | undefined) {
  return user?.planningTimezone ?? "UTC";
}

export function isNotFound(error: unknown) {
  return error instanceof ApiClientError && error.status === 404;
}

/** Opens from the list's copy when present, then confirms against the record itself. */
export function useCalendarEvent(id: string | undefined) {
  const { api, epoch, owner } = useCalendarScope();
  const cache = useQueryClient();
  return useQuery({
    queryKey: ["calendar", owner, epoch, "event", id],
    queryFn: () => api.getEvent(id as string),
    enabled: !!owner && !!id,
    // The page itself says that the event is gone, and trying again can't bring it back.
    meta: { showsNotFound: true },
    // A deleted event will not come back; other failures keep the client's usual retries.
    retry: (failures, error) => {
      if (isNotFound(error)) return false;
      const usual = cache.getDefaultOptions().queries?.retry ?? 3;
      if (typeof usual === "function") return usual(failures, error);
      return typeof usual === "number" ? failures < usual : usual;
    },
    placeholderData: () =>
      cache
        .getQueriesData<CalendarEvent[]>({ queryKey: ["calendar", owner, epoch, "events"] })
        .flatMap(([, events]) => events ?? [])
        .find((event) => event.id === id),
  });
}

/** Pull-to-refresh owns one failure notice for every Calendar read on the page. */
export function useCalendarRefresh(reads: readonly { refetch: () => Promise<unknown> }[]) {
  const { epoch, owner } = useCalendarScope();
  const cache = useQueryClient();
  return async () => {
    const release = holdReadFeedback([
      ...cache.getQueryCache().findAll({ queryKey: ["calendar", owner, epoch] }),
      ...cache
        .getQueryCache()
        .findAll({ queryKey: ["settings", owner, epoch, "calendar-sources"] }),
      ...cache.getQueryCache().findAll({ queryKey: ["tasks", "calendar", owner, epoch] }),
    ]);
    try {
      const refetched = Promise.all(reads.map((read) => read.refetch()));
      // Agenda also shows today's free time, which moves with the events. Losing it says nothing.
      void cache.refetchQueries(
        { queryKey: ["calendar", owner, epoch, "today"], type: "active" },
        { cancelRefetch: false },
      );
      const results = await refetched;
      if (results.some((result) => (result as { isError?: boolean }).isError))
        throw new Error("Calendar refresh failed");
    } finally {
      release();
    }
  };
}

/** Showing or hiding a calendar is saved to the account, then events are re-read. */
export function useCalendarSelection() {
  const { epoch, owner } = useCalendarScope();
  const action = useSettingsAction();
  const cache = useQueryClient();
  const select = (calendar: Calendar, selected: boolean) =>
    action.run(async (api) => {
      const accepted = await api.setCalendarSelected(calendar.id, selected);
      const queryKey = ["settings", owner, epoch, "calendar-sources"];
      await cache.cancelQueries({ queryKey, exact: true });
      cache.setQueryData<Calendar[]>(queryKey, (records) =>
        records?.map((current) => (current.id === accepted.id ? accepted : current)),
      );
      await cache.invalidateQueries({ queryKey: ["calendar"] });
    });
  return { pending: action.pending, select };
}

/**
 * Why a write did not report success. "unchecked" means the calendar could not be read first, so
 * nothing was sent; "landed" means the provider has the new event although nohmi does not yet.
 */
export type EventWriteFailure =
  "rejected" | "conflict" | "gone" | "uncertain" | "unchecked" | "landed" | "partial";
export type EventWriteResult<T> = { ok: true; value: T } | { ok: false; reason: EventWriteFailure };

/**
 * Whether a failed write is known not to have happened, through the shared Calendar contract. A
 * refusal from the API is certain; a lost connection or a server or provider failure may have
 * changed the calendar anyway. Only an event update reports "landed" (every provider effect
 * done) or "partial" (some still pending); other writes keep reporting both as unconfirmed.
 */
export function eventWriteFailure(error: unknown, action?: "update"): EventWriteFailure {
  const failure = classifyCalendarWriteError(error, action ?? "update");
  return !action && (failure === "landed" || failure === "partial") ? "uncertain" : failure;
}

/**
 * The shared occurrence notice as one Expo toast line. Where the draft is locked for a reload,
 * the line keeps only the title: the editor's Recovery row carries the reload choice that the
 * web toast offers as an action.
 */
function occurrenceNotice(outcome: CalendarOccurrenceUpdateOutcome) {
  const notice = calendarOccurrenceUpdateNotice(outcome, { rejection: () => ({ title: "" }) });
  if (notice.action) return `${notice.title}. Your changes are still here.`;
  return [notice.title, notice.description].filter(Boolean).join(". ");
}

/** A failed create whose event the provider did accept; a second create would duplicate it. */
function createdAtProvider(error: unknown) {
  if (!(error instanceof ApiClientError)) return false;
  const details = (error.details ?? {}) as Record<string, unknown>;
  return (
    details.partialEffect === "provider_event_created" ||
    (Array.isArray(details.completedEffects) &&
      details.completedEffects.some(
        (effect) => (effect as { action?: unknown } | null)?.action === "create",
      ))
  );
}

/** A check before a repeat write stopped it, so nothing was sent; the message says why. */
class NothingSent extends Error {}
const unreadable = "Couldn’t check your calendar, so nothing was sent. Try again in a moment.";

type WriteCopy = {
  pending: string;
  done: string;
  unconfirmed: string;
  /** The provider has the new record although nohmi does not. */
  landed?: string;
  /** The record changed elsewhere; for writes that have no draft to keep. */
  conflict?: string;
  /** Some provider effects completed and others did not. */
  partial?: string;
};

/**
 * A block attempt whose result was never confirmed: what was sent, and when the destination
 * calendar had last synced. Until that calendar syncs again nohmi cannot see whether the
 * provider took the copy, so nothing is sent again before then.
 */
type UnsettledBlock = {
  mode: EventBlockMode;
  source: CalendarEvent;
  /** Undefined while the sync time at the attempt is not known; null for never synced. */
  syncedAt?: string | null;
};
/** Kept per cache, so per signed-in app, and keyed by owner, session, event and calendar. */
const unsettledBlocks = new WeakMap<object, Map<string, UnsettledBlock>>();

/**
 * Event writes change the person's real calendar, so each one is a single Sonner toast that
 * reports success only after the API confirms it. Anything short of a clear refusal re-reads
 * the calendar, so the page shows what is actually there before anyone tries again.
 */
export function useEventWrites() {
  const { state, session } = useAuth();
  const cache = useQueryClient();
  const scope = { owner: state.user?.id, epoch: session.epoch() };
  const live = useRef(scope);
  live.current = scope;
  const busy = useRef(false);
  /** Settles when the write in flight does. */
  const idle = useRef<Promise<void>>(Promise.resolve());
  const [pending, setPending] = useState(false);
  /**
   * An Undo or Try again pressed while another write is in flight waits for it instead of being
   * dropped: its toast is already gone, so the press is the person's only chance to ask.
   */
  const whenIdle = async <R>(task: () => Promise<R>) => {
    while (busy.current) await idle.current;
    return task();
  };
  type Scope = typeof scope;
  const current = (captured: Scope) =>
    captured.owner === live.current.owner && captured.epoch === session.epoch();
  /**
   * Re-reads the calendar without holding up the write's own result. A settled event's record
   * is only marked stale, so a closing page does not re-read it. The write's toast is the one
   * notice; a re-read that fails raises none of its own.
   */
  const refresh = ({ owner, epoch }: Scope, settled?: string) => {
    const queryKey = ["calendar", owner, epoch];
    const release = holdReadFeedback(cache.getQueryCache().findAll({ queryKey }));
    if (settled)
      void cache.invalidateQueries({
        queryKey: [...queryKey, "event", settled],
        refetchType: "none",
      });
    void cache
      .invalidateQueries({
        queryKey,
        predicate: (query) =>
          !settled || query.queryKey[3] !== "event" || query.queryKey[4] !== settled,
      })
      .finally(release);
  };
  async function run<T>(
    copy: WriteCopy,
    send: (api: SettingsApi) => Promise<T>,
    settle: (value: T, captured: Scope) => string,
    {
      undo,
      canUndo,
      retry,
      // Undo stays inside the session that made the change it reverses.
      captured = scope,
      action,
    }: {
      undo?: (value: T, captured: Scope) => Promise<unknown>;
      canUndo?: (value: T) => boolean;
      /** Offered on the error toast after a plain refusal; never after a conflict, a missing
       * record or an unconfirmed result. */
      retry?: (captured: Scope) => Promise<unknown>;
      captured?: Scope;
      /** An event update may report a change the provider applied but nohmi has not recorded. */
      action?: "update";
    } = {},
  ): Promise<EventWriteResult<T>> {
    if (busy.current || !captured.owner || !current(captured))
      return { ok: false, reason: "rejected" };
    busy.current = true;
    let markIdle = () => {};
    idle.current = new Promise<void>((resolve) => {
      markIdle = resolve;
    });
    setPending(true);
    const id = actionToast(copy.pending).loading();
    try {
      const value = await send(session.api());
      if (!current(captured)) {
        dismissToast(id);
        return { ok: false, reason: "rejected" };
      }
      refresh(captured, settle(value, captured));
      let used = false;
      actionToast(copy.done).success({
        id,
        ...(undo &&
          (!canUndo || canUndo(value)) && {
            action: {
              label: "Undo",
              onClick: () => {
                if (used) return;
                used = true;
                void whenIdle(() => undo(value, captured));
              },
            },
          }),
      });
      return { ok: true, value };
    } catch (error) {
      if (!current(captured)) {
        dismissToast(id);
        return { ok: false, reason: "rejected" };
      }
      if (error instanceof NothingSent) {
        actionToast(error.message).error({ id });
        return { ok: false, reason: "unchecked" };
      }
      const reason = eventWriteFailure(error, action);
      if (reason !== "rejected") refresh(captured);
      if (createdAtProvider(error)) {
        actionToast(
          copy.landed ??
            "Your calendar provider has this event, but nohmi couldn’t record it yet. It will appear after the next sync.",
        ).error({ id });
        return { ok: false, reason: "landed" };
      }
      if (reason === "landed" || reason === "partial") {
        actionToast((reason === "partial" ? copy.partial : copy.landed) ?? copy.unconfirmed).error({
          id,
        });
        return { ok: false, reason };
      }
      let used = false;
      const message =
        reason === "uncertain"
          ? copy.unconfirmed
          : (reason === "conflict" && copy.conflict) || errorMessage(error);
      actionToast(message).error({
        id,
        ...(retry &&
          reason === "rejected" && {
            action: {
              label: "Try again",
              onClick: () => {
                if (used) return;
                used = true;
                void whenIdle(() => retry(captured));
              },
            },
          }),
      });
      return { ok: false, reason };
    } finally {
      busy.current = false;
      setPending(false);
      markIdle();
    }
  }
  const keep = (event: CalendarEvent, { owner, epoch }: Scope) => {
    cache.setQueryData(["calendar", owner, epoch, "event", event.id], event);
    return event.id;
  };
  const restore = (
    event: CalendarEvent,
    revision: ReturnType<typeof eventRevision>,
    captured: Scope,
  ): Promise<unknown> =>
    run(
      {
        pending: "Restoring event…",
        done: "Event restored",
        unconfirmed: "Couldn’t confirm the event was restored. Check your calendar.",
      },
      (api) => api.restoreEvent(event.id, revision),
      keep,
      // A refused restore changed nothing, so the person can ask again; an unconfirmed one
      // may have re-created the event and is never repeated from here.
      { captured, retry: (within) => restore(event, revision, within) },
    );
  const unsettled = () => {
    const known = unsettledBlocks.get(cache) ?? new Map<string, UnsettledBlock>();
    unsettledBlocks.set(cache, known);
    return known;
  };
  /** The API's copy of the event is shown at once, then everything is read again. */
  const keepAndReread = (event: CalendarEvent, captured: Scope) => {
    keep(event, captured);
    return "";
  };
  /**
   * Changes every linked copy on one calendar. Once one of them has changed, a later failure
   * is reported as unconfirmed, because the calendar is no longer as it was.
   */
  async function eachBlock(
    event: CalendarEvent,
    blocks: BlockTarget["blocks"],
    change: (source: string, block: BlockTarget["blocks"][number]) => Promise<CalendarEvent>,
  ) {
    let latest = event;
    let changed = false;
    for (const block of blocks) {
      try {
        latest = await change(block.sourceEventId ?? event.id, block);
        changed = true;
      } catch (error) {
        throw changed ? new Error("Only part of the change was applied.") : error;
      }
    }
    return latest;
  }
  /** The event's revision is only known for the event on screen, not for its other copies. */
  const blockRevision = (
    event: CalendarEvent,
    source: string,
    block: BlockTarget["blocks"][number],
  ) => ({
    expectedBlockUpdatedAt: block.updatedAt,
    ...(source === event.id && { expectedUpdatedAt: event.updatedAt }),
  });
  const changedElsewhere =
    "This event or its blocks changed elsewhere, so nothing was sent. The latest is shown now.";
  const createCopy = {
    pending: "Creating event…",
    done: "Event created",
    unconfirmed: "Couldn’t confirm the event was created. Check your calendar before trying again.",
  };
  return {
    pending,
    isBusy: () => busy.current,
    create: (input: CreateEventInput) => run(createCopy, (api) => api.createEvent(input), keep),
    /**
     * A second attempt after an unconfirmed create. The calendar is read first: if the event is
     * already there the first attempt worked and nothing more is sent, and if the calendar
     * cannot be read nothing is sent either.
     */
    createAfterCheck: (input: CreateEventInput, isSame: (event: CalendarEvent) => boolean) =>
      run(
        createCopy,
        async (api) => {
          const calendars = await api.listCalendars().catch(() => {
            throw new NothingSent(unreadable);
          });
          if (
            !calendars.some(
              (calendar) =>
                calendar.id === input.calendarId && calendar.isSelected && calendar.isWritable,
            )
          )
            throw new NothingSent(unreadable);
          const day = 86_400_000;
          const existing = await api
            .listEvents({
              // A day either side covers all-day events, which providers date in UTC.
              from: new Date(new Date(input.startsAt).getTime() - day).toISOString(),
              to: new Date(new Date(input.endsAt).getTime() + day).toISOString(),
              calendarIds: [input.calendarId],
            })
            .catch(() => {
              throw new NothingSent(unreadable);
            });
          const candidates = existing.filter(
            (event) =>
              isSame(event) ||
              (event.calendarId === input.calendarId &&
                event.title.trim() === input.title.trim() &&
                event.allDay === (input.allDay ?? false) &&
                Date.parse(event.startsAt) === Date.parse(input.startsAt) &&
                Date.parse(event.endsAt) === Date.parse(input.endsAt)),
          );
          if (candidates.length) {
            if (candidates.length === 1 && isSame(candidates[0] as CalendarEvent))
              return candidates[0] as CalendarEvent;
            throw new NothingSent(
              "Couldn’t identify the earlier event safely. Your draft is still here. Review the calendar before trying again.",
            );
          }
          return api.createEvent(input);
        },
        keep,
      ),
    /**
     * Blocks the event's time on another calendar. After an attempt that was never confirmed,
     * the event and that calendar are read first: nothing is sent when the block is already
     * linked, when an unlinked copy would be duplicated, or when the calendar cannot be read.
     */
    block: async (event: CalendarEvent, { calendar }: BlockTarget, mode: EventBlockMode) => {
      const key = `${scope.owner}:${scope.epoch}:${event.id}:${calendar.id}`;
      const earlier = unsettled().get(key);
      let sent = event;
      const name = calendar.name;
      const result = await run(
        {
          pending: "Blocking time…",
          done: `Time blocked on ${name}`,
          unconfirmed:
            calendar.provider === "local"
              ? `Couldn’t confirm the time was blocked on ${name}. nohmi re-reads the event before blocking there again.`
              : `Couldn’t confirm the time was blocked on ${name}. nohmi re-reads the event, and ${name} once it has synced, before blocking there again.`,
          landed: `${name} has this time, but nohmi couldn’t link it to the event. Check ${name} after it next syncs.`,
          conflict: changedElsewhere,
        },
        async (api) => {
          let current = event;
          sent = event;
          if (earlier) {
            const unread = () => {
              throw new NothingSent(unreadable);
            };
            current = await api.getEvent(event.id).catch(unread);
            if (current.blocks.some((block) => block.calendarId === calendar.id)) return current;
            // A nohmi calendar has no provider that could hold a copy nohmi cannot see.
            if (calendar.provider !== "local") {
              // Events are read from shown calendars only, so a hidden one cannot be checked.
              if (!calendar.isSelected)
                throw new NothingSent(
                  `nohmi can’t check ${name} while it is hidden, so nothing was sent. Show it in Calendar, or check it in your calendar app.`,
                );
              const latest = (await api.listCalendars().catch(unread)).find(
                (candidate) => candidate.id === calendar.id,
              );
              // With no sync time from the attempt, this one becomes the mark to get past.
              const unknown = earlier.syncedAt === undefined;
              if (unknown) earlier.syncedAt = latest?.lastSyncedAt ?? null;
              if (unknown || !latest?.lastSyncedAt || latest.lastSyncedAt === earlier.syncedAt)
                throw new NothingSent(
                  `${name} hasn’t synced since the earlier attempt, so nothing was sent. Try again after it syncs.`,
                );
              const day = 86_400_000;
              const { source } = earlier;
              const copies = (
                await api
                  .listEvents({
                    // A day either side covers all-day events, which providers date in UTC.
                    from: new Date(new Date(source.startsAt).getTime() - day).toISOString(),
                    to: new Date(new Date(source.endsAt).getTime() + day).toISOString(),
                    calendarIds: [calendar.id],
                  })
                  .catch(unread)
              ).filter((found) =>
                // The copy is whatever the earlier attempt sent, not what is chosen now.
                isUnlinkedCopy(found, source, calendar.id, earlier.mode, timeZoneOf(state.user)),
              );
              // The API links exactly one unlinked Busy copy at the very same instants instead
              // of writing another. Any other copy would be left beside a second one.
              const [only] = copies;
              const linkable =
                mode === "busy" &&
                earlier.mode === "busy" &&
                copies.length === 1 &&
                only?.startsAt === current.startsAt &&
                only.endsAt === current.endsAt;
              if (copies.length && !linkable)
                throw new NothingSent(
                  `${name} already has this time from the earlier attempt, but it isn’t linked to the event. Remove it in your calendar app before blocking again.`,
                );
            }
          }
          sent = current;
          return api.createEventBlock(event.id, {
            calendarId: calendar.id,
            mode,
            expectedUpdatedAt: current.updatedAt,
          });
        },
        keepAndReread,
      );
      if (result.ok) unsettled().delete(key);
      else if (result.reason === "uncertain" || result.reason === "landed") {
        // Recorded at once, so no tap can slip through unchecked while the sync time is read.
        // What a copy would look like is what this attempt sent, which a check may have re-read.
        const attempt: UnsettledBlock = { mode, source: sent };
        unsettled().set(key, attempt);
        // The page's calendars may be minutes old, so only a fresh read counts as the sync
        // time at this attempt. Without one it stays unknown and the next attempt sets it.
        await session
          .api()
          .listCalendars()
          .then((all) => {
            const latest = all.find((candidate) => candidate.id === calendar.id);
            if (attempt.syncedAt === undefined) attempt.syncedAt = latest?.lastSyncedAt ?? null;
          })
          .catch(() => {});
      }
      return result;
    },
    /** Changes whether a block shows Busy or the event's details on its calendar. */
    setBlockMode: (event: CalendarEvent, { calendar, blocks }: BlockTarget, mode: EventBlockMode) =>
      run(
        {
          pending: "Changing block…",
          done: `${calendar.name} now shows ${blockModeLabels[mode]}`,
          unconfirmed: `Couldn’t confirm the change on ${calendar.name}. Check the block before trying again.`,
          conflict: changedElsewhere,
        },
        (api) =>
          eachBlock(
            event,
            blocks.filter((block) => block.mode !== mode),
            (source, block) =>
              api.updateEventBlock(source, block.eventId, {
                mode,
                ...blockRevision(event, source, block),
              }),
          ),
        keepAndReread,
      ),
    unblock: (event: CalendarEvent, { calendar, blocks }: BlockTarget) =>
      run(
        {
          pending: "Removing block…",
          done: `Block removed from ${calendar.name}`,
          unconfirmed: `Couldn’t confirm the block was removed from ${calendar.name}. Check the block before trying again.`,
          conflict: changedElsewhere,
        },
        (api) =>
          eachBlock(event, blocks, (source, block) =>
            api.deleteEventBlock(source, block.eventId, blockRevision(event, source, block)),
          ),
        keepAndReread,
      ),
    /** Saves on the revision the form opened with; the shared contract names each outcome. */
    update: (event: CalendarEvent, input: UpdateEventInput) =>
      run(
        {
          pending: calendarOccurrenceSavingTitle,
          done: "Event saved",
          unconfirmed: occurrenceNotice({ kind: "uncertain", error: null }),
          landed: occurrenceNotice({ kind: "landed", error: null }),
          partial: occurrenceNotice({ kind: "partial", error: null }),
          conflict: occurrenceNotice({ kind: "conflict", current: null }),
        },
        (api) => api.updateEvent(event.id, input),
        keep,
        { action: "update" },
      ),
    /**
     * Moves a timed event from the grid, conditioned on the revision it was dragged from, so a
     * change saved elsewhere refuses the move instead of being overwritten. The confirmed result
     * offers Undo, which moves it back on the revision the move produced.
     */
    /** `onUndone` hears how the Undo of this move settled, so a drawn move can follow it. */
    move: (
      event: CalendarEvent,
      times: Pick<CalendarEvent, "startsAt" | "endsAt">,
      onUndone?: (result: EventWriteResult<CalendarEvent>) => void,
    ) => {
      const resizing = times.startsAt === event.startsAt && times.endsAt !== event.endsAt;
      const copy = (pending: string, done: string) => ({
        pending,
        done,
        unconfirmed: resizing
          ? "Couldn’t confirm the duration changed. Check the event before resizing it again."
          : "Couldn’t confirm the event moved. Check your calendar before moving it again.",
        landed: occurrenceNotice({ kind: "landed", error: null }),
        partial: resizing
          ? "Only part of this duration change reached your calendars. Open the event to review it."
          : "Only part of this move reached your calendars. Open the event to see what each calendar has.",
        conflict: resizing
          ? "This event changed elsewhere, so its duration wasn’t changed."
          : "This event changed elsewhere, so it wasn’t moved.",
      });
      return run(
        copy(
          resizing ? "Changing duration…" : "Moving event…",
          resizing ? "Duration changed" : "Event moved",
        ),
        (api) => {
          if (resizing && !isStandaloneResizeEvent(event))
            throw new NothingSent(
              "Resize in the editor. Linked calendars and guests need explicit review.",
            );
          return api.updateEvent(event.id, { ...times, ...eventRevision(event) });
        },
        keepAndReread,
        {
          action: "update",
          ...(resizing && { canUndo: isStandaloneResizeEvent }),
          undo: async (moved, captured) => {
            const result = await run(
              copy(
                resizing ? "Restoring duration…" : "Moving event back…",
                resizing ? "Duration restored" : "Event moved back",
              ),
              (api) =>
                api.updateEvent(moved.id, {
                  startsAt: event.startsAt,
                  endsAt: event.endsAt,
                  ...eventRevision(moved),
                }),
              keepAndReread,
              { action: "update", captured },
            );
            onUndone?.(result);
            return result;
          },
        },
      );
    },
    /**
     * Deleting is recoverable: the confirmed result offers Undo, which restores the event,
     * unless restoring would bring back something different from what was deleted.
     */
    remove: (event: CalendarEvent) =>
      run(
        {
          pending: "Deleting event…",
          done: "Event deleted",
          unconfirmed: "Couldn’t confirm the event was deleted. Check your calendar.",
        },
        (api) => api.trashEvent(event.id, eventRevision(event)),
        () => event.id,
        {
          undo: canRestoreFaithfully(event)
            ? (revision, captured) =>
                restore(
                  event,
                  {
                    expectedUpdatedAt: revision.updatedAt,
                    expectedBlockUpdatedAtById: revision.blockUpdatedAtById,
                  },
                  captured,
                )
            : undefined,
        },
      ),
  };
}
