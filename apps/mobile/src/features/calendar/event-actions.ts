import type { CalendarEvent } from "@personal-os/domain";
import { router } from "expo-router";
import { hasPictures } from "../../components/picture-chrome";
import type { RowAction } from "../../components/row-action-button";
import { confirm } from "../tasks/ui";
import { useAttendance } from "./attendance";
import { useCalendars, useEventWrites } from "./data";
import { blockTargets, canBlockEvent } from "./event-blocks";
import { canChangeEvent, canRestoreFaithfully } from "./event-draft";

export const openEventBlocks = (event: CalendarEvent) =>
  router.push({ pathname: "/calendar-event-blocks", params: { id: event.id } });

/** Whether another calendar can take a block for this event, even when it is read only. */
export const canOfferBlock = (
  event: CalendarEvent,
  calendars: Parameters<typeof blockTargets>[1],
) => canBlockEvent(event) && blockTargets(event, calendars).length > 0;

/**
 * Block time, Edit and Delete, wherever the person may use them: the same on an event's own page
 * and on its row.
 */
export function useEventMenu(
  event: CalendarEvent | undefined,
  {
    confirmed = true,
    removed,
  }: {
    /** False while the event on screen may be older than the saved one. */
    confirmed?: boolean;
    /** The event is gone, so its own page closes. */
    removed?: () => void;
  } = {},
): RowAction[] {
  const calendars = useCalendars(false);
  const writes = useEventWrites();
  if (!event || !confirmed) return [];
  const calendar = calendars.data?.find((candidate) => candidate.id === event.calendarId);
  const remove = () =>
    confirm(
      "Delete event?",
      [
        `“${event.title}” will be removed from ${calendar?.name}.`,
        event.recurrence.length ? "Every occurrence of this repeating event is deleted." : null,
        canRestoreFaithfully(event)
          ? "You can undo this right after deleting."
          : "This can’t be undone from nohmi.",
      ]
        .filter(Boolean)
        .join(" "),
      () =>
        void writes.remove(event).then((result) => {
          if (result.ok) removed?.();
        }),
      true,
    );
  return [
    ...(canOfferBlock(event, calendars.data ?? [])
      ? [
          {
            id: "block",
            label: "Block time",
            icon: "calendar" as const,
            menuOnly: hasPictures,
            disabled: writes.pending,
            onPress: () => openEventBlocks(event),
          },
        ]
      : []),
    ...(canChangeEvent(event, calendar)
      ? [
          {
            id: "edit",
            label: "Edit",
            icon: "edit" as const,
            disabled: writes.pending,
            onPress: () =>
              router.push({ pathname: "/calendar-event-edit", params: { id: event.id } }),
          },
          {
            id: "delete",
            label: "Delete",
            icon: "trash" as const,
            destructive: true,
            disabled: writes.pending,
            onPress: remove,
          },
        ]
      : []),
  ];
}

/** What holding an event does: join or go to it first, then its own page's actions. */
export function useEventHold(event: CalendarEvent): RowAction[] {
  const { join, directions, open } = useAttendance(event);
  const menu = useEventMenu(event);
  return [
    ...(join
      ? [
          {
            id: "join",
            label: "Join call",
            icon: "people" as const,
            onPress: () => open("join"),
          },
        ]
      : []),
    ...(directions
      ? [
          {
            id: "directions",
            label: "Directions",
            icon: "location" as const,
            onPress: () => open("directions"),
          },
        ]
      : []),
    ...menu,
  ];
}
