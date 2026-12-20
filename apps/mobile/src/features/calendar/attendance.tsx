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

// A location can include private Mail instructions. Check the complete field, never extract
// a guessed address. Only the unmodified location can be sent to Maps.
function isMapDestination(location: string): boolean {
  const text = location.normalize("NFKC").replace(/([a-z])([A-Z])/g, "$1 $2");
  // Reject URLs, credentials, multiline notes and common instructions even without a number.
  if (/(?:\/\/|www\.|\b[a-z][a-z\d+.-]*:|[\r\n\u2028\u2029]|\p{Cf})/iu.test(text)) return false;
  if (
    /(?:\b(?:code|access|pin|password|pwd|token|meeting\s*id|pass[\s_-]*(?:code|word)|lock[\s_-]*box|key[\s_-]*(?:box|pad)|door|gate|entry|instructions?)(?![a-z])|(?:access|door|gate|entry|lockbox|pass)[\s_-]*(?:code|pin|word)|(?:code|pin)\d)/i.test(
      text,
    ) ||
    /\b(?:use|enter|dial|press|buzz|buzzer|ring|unlock|punch|type|intercom|call|text|knock|ask|key|keys|check[\s-]?in|get in|let yourself in)(?![a-z])/i.test(
      text,
    )
  )
    return false;

  // Reject unexplained numbers, including a bare credential after an otherwise valid street.
  // These substitutions are for classification only, never for building the destination.
  const unclassified = text
    .replace(/^(?:room\s+\d+[a-z]?,\s*)?\d+[a-z]?(?:-\d+)?\s+(?=\p{L}|\d+(?:st|nd|rd|th)\b)/iu, " ")
    .replace(/\b\d+(?:st|nd|rd|th)\b/gi, " ")
    .replace(
      /\b(?:room|apt|apartment|suite|unit|floor|level|building|terminal|route|highway)\.?\s*#?\d+[a-z]?\b/gi,
      " ",
    )
    .replace(/\b[A-Z]{2}\s+\d{5}(?:-\d{4})?\b/g, " ")
    .replace(/\b(?:NSW|QLD|VIC|WA|SA|TAS|ACT|NT)\s+\d{4}\b/gi, " ")
    .replace(/\b(?:[A-Z]{1,2}\d[\dA-Z]?\s+\d[A-Z]{2}|[A-Z]\d[A-Z]\s+\d[A-Z]\d)\b/gi, " ");
  return !/\p{N}/u.test(unclassified);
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
  return {
    join,
    // Use the existing Calendar web directions destination encoding, without location access.
    directions:
      location && isMapDestination(location)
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
