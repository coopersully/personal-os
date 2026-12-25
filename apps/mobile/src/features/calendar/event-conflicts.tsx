import type { Calendar, CalendarEvent } from "@personal-os/domain";
import { onlineManager, useQuery, useQueryClient } from "@tanstack/react-query";
import { useContext, useRef, useState, useSyncExternalStore } from "react";
import { View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { Action } from "../../components/forms/form-rows";
import { SectionNote } from "../../components/forms/section-content";
import { Icon } from "../../components/icons";
import { holdReadFeedback } from "../../components/read-feedback-scope";
import { RecordRow } from "../../components/record-row";
import { spacing, useTheme } from "../../theme";
import { useCalendarScope, useCalendars, useEventsDuring, useNow } from "./data";
import { overlapping, timeCanConflict } from "./event-blocks";
import { eventWhenLabel } from "./logic";
import { CalendarEventNavigation, Card, Copy, SectionTitle } from "./ui";

/** Both checks follow the Calendar review's rule, and say what that rule leaves out. */
const unchecked = " Repeating and all-day events aren’t checked.";

/**
 * The events that overlap this one, by the Calendar review's rule. The section appears only
 * when there is something to see or the check itself failed.
 */
export function EventConflicts({
  event,
  timeZone,
  calendars,
  copies = [],
}: {
  event: CalendarEvent;
  timeZone: string;
  calendars: readonly Calendar[] | undefined;
  /** Other records of this same event, which can't run into it. */
  copies?: readonly CalendarEvent[];
}) {
  const openEvent = useContext(CalendarEventNavigation);
  const t = useTheme();
  const read = useEventsDuring(
    timeCanConflict(event) ? { startsAt: event.startsAt, endsAt: event.endsAt } : null,
  );
  const found = overlapping(event, read.data ?? [], event).filter(
    (other) => !copies.some(({ id }) => id === other.id),
  );
  if (!read.isError && !found.length) return null;
  const warning = <Icon name="attention" color={t.warning} />;
  return (
    <View style={{ gap: spacing.sm }}>
      <SectionTitle>Conflicts</SectionTitle>
      <Card rows>
        {read.isError ? (
          <RecordRow
            title="Couldn’t check for conflicts"
            subtitle="Retry"
            leading={warning}
            onPress={() => void read.refetch()}
          />
        ) : (
          found.map((other) => (
            <RecordRow
              key={other.id}
              title={other.title}
              subtitle={[
                eventWhenLabel(other, timeZone),
                calendars?.find((calendar) => calendar.id === other.calendarId)?.name,
              ]
                .filter(Boolean)
                .join(" · ")}
              leading={warning}
              accessibilityHint="Opens the conflicting event"
              onPress={() => openEvent(other)}
            />
          ))
        )}
      </Card>
      {!read.isError && (
        <Copy>{`Compared with one-off timed events on the calendars you show.${unchecked}`}</Copy>
      )}
    </View>
  );
}

const subscribeOnline = (changed: () => void) => onlineManager.subscribe(changed);

/** Cache identity includes owner, span, source selection and zone; old checks never stand in for a new input. */
export function useEditorTimeCheck(
  span: { startsAt: string; endsAt: string } | null,
  self: CalendarEvent | undefined,
  timeZone: string,
) {
  const { api, owner, epoch } = useCalendarScope();
  const calendars = useCalendars();
  const cache = useQueryClient();
  const now = useNow(1000);
  const online = useSyncExternalStore(
    subscribeOnline,
    () => onlineManager.isOnline(),
    () => true,
  );
  const keyFor = (records: typeof calendars.data) => [
    "calendar",
    owner,
    epoch,
    "editor-time-check",
    span,
    self?.id,
    self?.updatedAt,
    timeZone,
    records?.map((calendar) => [
      calendar.id,
      calendar.isSelected,
      calendar.lastSyncedAt,
      calendar.source?.health?.state,
    ]),
  ];
  const identity = JSON.stringify([
    owner,
    epoch,
    span,
    self?.id,
    self?.updatedAt,
    timeZone,
    calendars.data?.map((calendar) => [calendar.id, calendar.isSelected]),
  ]);
  const latest = useRef(identity);
  latest.current = identity;
  const load = ({ signal }: { signal: AbortSignal }) =>
    api.checkCalendarTime(
      { ...(span as NonNullable<typeof span>), ...(self && { excludeEventId: self.id }) },
      signal,
    );
  const read = useQuery({
    queryKey: keyFor(calendars.data),
    enabled:
      !!span &&
      !!owner &&
      !!calendars.data &&
      online &&
      !calendars.isError &&
      !calendars.isFetching,
    queryFn: load,
    retry: false,
    meta: { scopedReadFeedback: true },
    staleTime: 0,
    refetchInterval: 30_000,
  });
  const current =
    online &&
    !calendars.isError &&
    !calendars.isFetching &&
    !read.isError &&
    read.fetchStatus === "idle" &&
    !read.isPlaceholderData &&
    now.getTime() - read.dataUpdatedAt < 30_000;
  const state =
    current && (read.data?.state === "busy" || read.data?.state === "free")
      ? read.data.state
      : "unknown";
  return {
    ...read,
    online,
    state,
    async retry() {
      if (!onlineManager.isOnline() || !span) throw new Error("Availability is unconfirmed");
      const requested = latest.current;
      const release = holdReadFeedback(
        cache
          .getQueryCache()
          .findAll({ queryKey: ["settings", owner, epoch, "calendar-sources"], exact: true }),
      );
      try {
        const confirmed = await calendars.refetch();
        if (
          confirmed.isError ||
          !confirmed.data ||
          latest.current !== requested ||
          !onlineManager.isOnline()
        )
          throw new Error("Sources changed or unavailable");
        const checked = await cache.fetchQuery({
          queryKey: keyFor(confirmed.data),
          queryFn: load,
          staleTime: 0,
          retry: false,
          meta: { scopedReadFeedback: true },
        });
        if (latest.current !== requested || !onlineManager.isOnline())
          throw new Error("Time check changed");
        return checked;
      } finally {
        release();
      }
    },
  };
}

/**
 * Coarse authorized occupancy for the proposed instant range, independent of shown calendars.
 * Detailed conflict navigation stays in EventConflicts; invalid drafts have no span.
 */
export function TimeCheck({
  span,
  allDay,
  self,
  timeZone,
}: {
  span: { startsAt: string; endsAt: string } | null;
  allDay: boolean;
  /** The event being edited, which never conflicts with itself. */
  self?: CalendarEvent;
  timeZone: string;
}) {
  const occupancy = useEditorTimeCheck(allDay ? null : span, self, timeZone);
  const retryLock = useRef(false);
  const [retrying, setRetrying] = useState(false);
  if (allDay) return <SectionNote>All-day events aren’t compared with other events.</SectionNote>;
  if (!span) return null;
  return (
    <>
      <SectionNote warning={occupancy.state === "busy"}>
        {occupancy.state === "unknown"
          ? "Availability hasn’t been confirmed."
          : occupancy.state === "busy"
            ? "This time overlaps another commitment."
            : "No busy time was found in the latest check."}
      </SectionNote>
      {occupancy.state === "unknown" && (
        <Action
          label="Check this time again"
          disabled={retrying || !occupancy.online || occupancy.fetchStatus !== "idle"}
          onPress={() => {
            if (retryLock.current) return;
            if (!occupancy.online) {
              actionToast("Go online to check time.").error();
              return;
            }
            retryLock.current = true;
            setRetrying(true);
            const id = actionToast("Checking time…").loading();
            let timer: ReturnType<typeof setTimeout>;
            const deadline = new Promise<never>((_, reject) => {
              timer = setTimeout(() => reject(new Error("Time check expired")), 15_000);
            });
            void Promise.race([occupancy.retry(), deadline])
              .then((checked) => {
                if (checked.state !== "free" && checked.state !== "busy")
                  actionToast("Availability is unconfirmed.").error({ id });
                else actionToast("Time check finished").success({ id });
              })
              .catch(() => actionToast("Couldn’t check this time.").error({ id }))
              .finally(() => {
                clearTimeout(timer);
                retryLock.current = false;
                setRetrying(false);
              });
          }}
        />
      )}
    </>
  );
}
