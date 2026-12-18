import type { CalendarEvent } from "@personal-os/domain";
import { onlineManager } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { Linking } from "react-native";
import { actionToast } from "../../components/action-toast";
import { Icon } from "../../components/icons";
import { RecordRow } from "../../components/record-row";
import { useTheme } from "../../theme";

/** Match Calendar's join-link policy even when a cached/older client payload is used. */
function meetingLink(raw: string | null | undefined): string | null {
  const value = raw?.trim();
  if (!value || /\s/.test(value)) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname && !url.username && !url.password
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

export function attendanceLinks(
  event: Pick<CalendarEvent, "conferenceUrl" | "location" | "status" | "conferenceStatus">,
) {
  if (event.status === "cancelled") return { join: null, directions: null };
  const join =
    meetingLink(
      event.conferenceStatus === "pending" || event.conferenceStatus === "failure"
        ? null
        : event.conferenceUrl,
    ) ?? meetingLink(event.location);
  const location = event.location?.trim();
  // A URL, including an unsupported scheme, is never treated as a street address.
  const physical =
    location &&
    !/(?:\/\/|www\.|\b[a-z][a-z\d+.-]*:|\b(?:pwd|password|token|passcode|access[_ -]?code)\s*[:=])/i.test(
      location,
    );
  return {
    join,
    // Use the existing Calendar web directions destination encoding, without location access.
    directions: physical
      ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(location)}`
      : null,
  };
}

async function handoff(url: string, kind: "meeting link" | "directions") {
  const id = actionToast("Opening link…").loading();
  try {
    const accepted = await Linking.openURL(url);
    if (accepted === false) throw new Error("Handoff refused");
    actionToast("Link handed off").success({
      id,
      description: `Your device accepted the ${kind}.`,
    });
  } catch {
    actionToast(`Couldn’t open ${kind}.`).error({ id });
  }
}

/** Navigation only: no event mutation, guest message or attendance inference. */
const subscribeOnline = (changed: () => void) => onlineManager.subscribe(changed);

export function AttendanceActions({
  event,
  enabled = true,
}: {
  event: CalendarEvent;
  enabled?: boolean;
}) {
  const t = useTheme();
  const online = useSyncExternalStore(
    subscribeOnline,
    () => onlineManager.isOnline(),
    () => true,
  );
  const { join, directions } = attendanceLinks(event);
  if (!enabled || !online) return null;
  return (
    <>
      {join && (
        <RecordRow
          title="Join video call"
          subtitle={new URL(join).hostname}
          accessibilityHint="Opens the meeting link"
          leading={<Icon name="people" color={t.secondary} />}
          onPress={() => void handoff(join, "meeting link")}
        />
      )}
      {directions && (
        <RecordRow
          title="Directions · Google Maps"
          subtitle={event.location ?? undefined}
          accessibilityHint="Opens directions to the event location"
          leading={<Icon name="location" color={t.secondary} />}
          onPress={() => void handoff(directions, "directions")}
        />
      )}
    </>
  );
}
