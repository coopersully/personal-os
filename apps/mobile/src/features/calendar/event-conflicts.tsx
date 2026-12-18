import type { Calendar, CalendarEvent } from "@personal-os/domain";
import { onlineManager, useQuery } from "@tanstack/react-query";
import { useContext, useSyncExternalStore } from "react";
import { View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { Action } from "../../components/forms/form-rows";
import { SectionNote } from "../../components/forms/section-content";
import { Icon } from "../../components/icons";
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
}: {
  event: CalendarEvent;
  timeZone: string;
  calendars: readonly Calendar[] | undefined;
}) {
  const openEvent = useContext(CalendarEventNavigation);
  const t = useTheme();
  const read = useEventsDuring(
    timeCanConflict(event) ? { startsAt: event.startsAt, endsAt: event.endsAt } : null,
  );
  const found = overlapping(event, read.data ?? [], event);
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
  const now = useNow(1000);
  const online = useSyncExternalStore(
    subscribeOnline,
    () => onlineManager.isOnline(),
    () => true,
  );
  const sources = calendars.data?.map((calendar) => [
    calendar.id,
    calendar.isSelected,
    calendar.lastSyncedAt,
    calendar.source?.health?.state,
  ]);
  const read = useQuery({
    queryKey: [
      "calendar",
      owner,
      epoch,
      "editor-time-check",
      span,
      self?.id,
      self?.updatedAt,
      timeZone,
      sources,
    ],
    enabled:
      !!span &&
      !!owner &&
      !!calendars.data &&
      online &&
      !calendars.isError &&
      !calendars.isFetching,
    queryFn: ({ signal }) =>
      api.checkCalendarTime(
        { ...(span as NonNullable<typeof span>), ...(self && { excludeEventId: self.id }) },
        signal,
      ),
    retry: false,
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
    canShowDetails: online && !calendars.isError && !calendars.isFetching,
    selectedIds: new Set(
      calendars.data?.filter((calendar) => calendar.isSelected).map((calendar) => calendar.id) ??
        [],
    ),
  };
}

/**
 * Whether a proposed time is free, read before anything is saved. It reports what the shown
 * calendars hold for exactly the time on screen; `span` is null while the time is not valid.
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
  const read = useEventsDuring(allDay ? null : span);
  const occupancy = useEditorTimeCheck(allDay ? null : span, self, timeZone);
  if (allDay) return <SectionNote>All-day events aren’t compared with other events.</SectionNote>;
  if (!span) return null;
  const detailCurrent =
    occupancy.canShowDetails &&
    !read.isError &&
    !read.isFetching &&
    !read.isPlaceholderData &&
    !!read.data;
  const [first, ...rest] = detailCurrent
    ? overlapping(
        span,
        (read.data ?? []).filter((event) => occupancy.selectedIds.has(event.calendarId)),
        self,
      )
    : [];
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
          disabled={!occupancy.online || occupancy.fetchStatus !== "idle"}
          onPress={() => {
            if (!occupancy.online) {
              actionToast("Go online to check time.").error();
              return;
            }
            const id = actionToast("Checking time…").loading();
            let timer: ReturnType<typeof setTimeout>;
            const deadline = new Promise<never>((_, reject) => {
              timer = setTimeout(() => reject(new Error("Time check expired")), 15_000);
            });
            void Promise.race([Promise.all([read.refetch(), occupancy.refetch()]), deadline])
              .then(([details, checked]) => {
                if (
                  details.isError ||
                  checked.isError ||
                  !checked.data ||
                  (checked.data.state !== "free" && checked.data.state !== "busy")
                )
                  actionToast("Availability is unconfirmed.").error({ id });
                else actionToast("Time check finished").success({ id });
              })
              .catch(() => actionToast("Couldn’t check this time.").error({ id }))
              .finally(() => clearTimeout(timer));
          }}
        />
      )}
      {first && (
        <SectionNote
          warning
        >{`Overlaps ${first.title} (${eventWhenLabel(first, timeZone)})${rest.length ? ` and ${rest.length} more` : ""} on the calendars you show.${unchecked}`}</SectionNote>
      )}
    </>
  );
}
