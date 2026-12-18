import type { Calendar, CalendarEvent } from "@personal-os/domain";
import { onlineManager } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { Linking, Platform } from "react-native";
import { actionToast } from "../../components/action-toast";
import { Icon } from "../../components/icons";
import { RecordRow } from "../../components/record-row";
import { useTheme } from "../../theme";
import { useCalendarScope } from "./data";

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
  // Locations may retain private Mail access instructions. Prefer no shortcut over disclosing
  // ambiguous code/credential text to a maps provider; normal address text stays readable.
  const instructions = location?.replace(/([a-z])([A-Z])/g, "$1 $2");
  const hasAccessInstructions =
    !!instructions &&
    /(?:\b(?:code|access|pin|password|pwd|pass[\s_-]*(?:code|word)|lock[\s_-]*box|key[\s_-]*(?:box|pad)|door|gate|entry|instructions?)(?![a-z])|(?:access|door|gate|entry|lockbox|pass)[\s_-]*(?:code|pin|word)|(?:code|pin)\d)/i.test(
      instructions,
    );
  // A URL, including an unsupported scheme, is never treated as a street address.
  const physical =
    location &&
    !hasAccessInstructions &&
    !/(?:\/\/|www\.|\b[a-z][a-z\d+.-]*:|\b(?:pwd|password|token|passcode|meeting\s*id|access(?:[_ -]?code)?|(?:door|gate|entry)[_ -]?(?:code|pin)|instructions?|dial|pin)\b|[\r\n])/i.test(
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

export function attendanceSourceReady(calendar: Calendar | undefined) {
  if (!calendar) return false;
  if (calendar.provider === "local") return true;
  const age = Date.now() - Date.parse(calendar.lastSyncedAt ?? "");
  return (
    calendar.source?.health?.state === "ready" &&
    calendar.source.syncStatus === "idle" &&
    Number.isFinite(age) &&
    age >= 0 &&
    age < 6 * 3_600_000
  );
}

async function handoff(
  event: CalendarEvent,
  url: string,
  kind: "meeting link" | "directions",
  api: ReturnType<typeof useCalendarScope>["api"],
) {
  const id = actionToast("Checking event…").loading();
  let tab: Window | null = null;
  try {
    if (Platform.OS === "web") {
      // Reserve a tab during the user gesture; a blocked popup must not be reported as success.
      tab = window.open("about:blank", "_blank");
      if (!tab) {
        actionToast("Allow popups to open this link.").error({
          id,
          description: "Keep this event open, allow popups, then try again.",
        });
        return;
      }
      tab.opener = null;
    }
    const [fresh, calendars] = await Promise.all([api.getEvent(event.id), api.listCalendars()]);
    const source = calendars.find((candidate) => candidate.id === fresh.calendarId);
    const keys = [
      "id",
      "calendarId",
      "updatedAt",
      "startsAt",
      "endsAt",
      "conferenceUrl",
      "conferenceStatus",
      "location",
      "status",
    ] as const;
    const freshLinks = attendanceLinks(fresh);
    if (
      !attendanceSourceReady(source) ||
      keys.some((key) => fresh[key] !== event[key]) ||
      (kind === "meeting link" ? freshLinks.join : freshLinks.directions) !== url
    )
      throw new Error("Event or source changed");
    if (tab) {
      tab.location.replace(url);
      actionToast("Link requested").success({ id, description: "Check the opened browser tab." });
    } else {
      const accepted = await Linking.openURL(url);
      if (accepted === false) throw new Error("Handoff refused");
      actionToast("Link handed off").success({
        id,
        description: `Your device accepted the ${kind}.`,
      });
    }
  } catch {
    tab?.close();
    actionToast(`Couldn’t open ${kind}.`).error({
      id,
      description: "Refresh the event and its calendar, then try again.",
    });
  }
}

/** Navigation only: no event mutation, guest message or attendance inference. */
const subscribeOnline = (changed: () => void) => onlineManager.subscribe(changed);

export function AttendanceActions({
  event,
  enabled = true,
  calendar,
}: {
  event: CalendarEvent;
  enabled?: boolean;
  calendar?: Calendar;
}) {
  const t = useTheme();
  const { api } = useCalendarScope();
  const online = useSyncExternalStore(
    subscribeOnline,
    () => onlineManager.isOnline(),
    () => true,
  );
  const { join, directions } = attendanceLinks(event);
  if (!enabled || !online || !attendanceSourceReady(calendar)) return null;
  return (
    <>
      {join && (
        <RecordRow
          title="Join video call"
          subtitle={new URL(join).hostname}
          accessibilityHint="Opens the meeting link"
          leading={<Icon name="people" color={t.secondary} />}
          onPress={() => void handoff(event, join, "meeting link", api)}
        />
      )}
      {directions && (
        <RecordRow
          title="Directions · Google Maps"
          accessibilityHint="Opens directions to the event location"
          leading={<Icon name="location" color={t.secondary} />}
          onPress={() => void handoff(event, directions, "directions", api)}
        />
      )}
    </>
  );
}
