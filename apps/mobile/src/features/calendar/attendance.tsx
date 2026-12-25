import type { CalendarEvent } from "@personal-os/domain";
import { Linking, Platform, Pressable, Text, View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { Icon } from "../../components/icons";
import { RecordRow } from "../../components/record-row";
import { useTheme, workspaceColor } from "../../theme";
import { isDesktopHost } from "../shell/desktop-host";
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

// Locations can include private Mail notes. Recognize a complete destination, never extract
// a guessed address. Unrecognized formats stay visible in Calendar without a Maps shortcut.
const unit =
  /^(?:room|apt|apartment|suite|unit|floor|level|building|terminal)\.? +#?[a-z]?\d{1,5}[a-z]?$/i;
const street =
  /^(?:\d{1,6}[a-z]?(?:-\d+)? +)?(?:(?:\p{L}[\p{L}.’'-]*|\d{1,3}(?:st|nd|rd|th)) +){1,5}(?:st|street|ave|avenue|rd|road|ln|lane|dr|drive|blvd|boulevard|way|ct|court|pl|place|sq|square|pkwy|parkway|hwy|highway|terrace|crescent|circle|parade)\.?(?: +[nsew]{1,2})?$/iu;

function isMapDestination(location: string): boolean {
  if (location.length > 240) return false;
  const text = location.normalize("NFKC");
  if (
    /[\r\n\u2028\u2029]|\p{Cf}/u.test(text) ||
    /\b(?:code|access|pin|password|pwd|token|passphrase|passcode|lockbox|keypad|door|gate|entry|instructions?|use|enter|dial|press|buzz|unlock|punch|intercom|call|knock|spare)\b/i.test(
      text.replace(/([a-z])([A-Z])/g, "$1 $2"),
    )
  )
    return false;

  const parts = text.split(/,| +& +/).map((part) => part.trim());
  // A room can be the entire destination, or precede the street in a hybrid event.
  if (unit.test(parts[0] ?? "")) {
    if (parts.length === 1) return true;
    parts.shift();
  }
  if (!street.test(parts.shift() ?? "")) return false;
  if (unit.test(parts[0] ?? "")) parts.shift();
  if (parts.length === 0) return true;

  // A free-text suffix is not a city. Require a region or postal ending as well.
  const postal = parts.pop() ?? "";
  if (
    parts.length > 1 ||
    (parts.length && !/^\p{Lu}[\p{L}.’'-]*(?: +\p{Lu}[\p{L}.’'-]*){0,3}$/u.test(parts[0] ?? ""))
  )
    return false;
  return (
    /^[A-Z]{2} +(?:\d{5}(?:-\d{4})?|[A-Z]\d[A-Z] +\d[A-Z]\d)$/.test(postal) ||
    /^(?:\p{Lu}[\p{L}.’'-]* +){0,4}(?:[A-Z]{1,2}\d[\dA-Z]? +\d[A-Z]{2}|(?:NSW|QLD|VIC|WA|SA|TAS|ACT|NT) +\d{4})$/u.test(
      postal,
    )
  );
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

/** How long a tap waits for the event's latest link before using the one on screen. */
const freshLinkWaitMs = 2_500;

/**
 * The link to open: the event's latest one when nohmi can read it quickly, otherwise the one the
 * person tapped. Joining late is worse than a link that may have changed, so a slow, offline or
 * out-of-date read never stands in the way. Null when the event no longer has this link.
 */
async function currentLink(
  event: CalendarEvent,
  shown: string,
  kind: "join" | "directions",
  api: ReturnType<typeof useCalendarScope>["api"],
): Promise<string | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const fresh = await Promise.race([
      api.getEvent(event.id),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), freshLinkWaitMs);
      }),
    ]);
    return fresh ? attendanceLinks(fresh)[kind] : shown;
  } catch {
    return shown;
  } finally {
    clearTimeout(timer);
  }
}

async function handoff(
  event: CalendarEvent,
  shown: string,
  kind: "join" | "directions",
  api: ReturnType<typeof useCalendarScope>["api"],
) {
  const noun = kind === "join" ? "the call" : "directions";
  let tab: Window | null = null;
  try {
    if (Platform.OS === "web" && !isDesktopHost()) {
      // Reserve a tab during the user gesture; a blocked popup must not be reported as success.
      tab = window.open("about:blank", "_blank");
      if (!tab) {
        actionToast("Allow popups to open this link.").error("Then try again.");
        return;
      }
      tab.opener = null;
    }
    const url = await currentLink(event, shown, kind, api);
    if (!url) {
      tab?.close();
      actionToast(`Couldn’t open ${noun}.`).error("This event changed. Refresh Calendar.");
      return;
    }
    if (tab) tab.location.replace(url);
    else {
      // React Native types this as void, but a native bridge can resolve an explicit refusal.
      const accepted: unknown = await Linking.openURL(url);
      if (accepted === false) throw new Error("Handoff refused");
    }
  } catch {
    tab?.close();
    actionToast(`Couldn’t open ${noun}.`).error("Try again.");
  }
}

/** The links an event has, and what opens each of them. */
export function useAttendance(event: CalendarEvent) {
  const { api } = useCalendarScope();
  const links = attendanceLinks(event);
  return {
    ...links,
    open: (kind: "join" | "directions") => {
      const url = links[kind];
      if (url) void handoff(event, url, kind, api);
    },
  };
}

/**
 * Join and Directions, whenever the event has them. Opening the other app is its own confirmation,
 * so only a failure is reported. No event mutation, guest message or attendance inference.
 */
export function AttendanceActions({ event }: { event: CalendarEvent }) {
  const t = useTheme();
  const { join, directions, open } = useAttendance(event);
  return (
    <>
      {join && (
        <RecordRow
          title="Join video call"
          subtitle={new URL(join).hostname}
          accessibilityHint="Opens the meeting link"
          leading={<Icon name="people" color={workspaceColor(t, "calendar")} />}
          onPress={() => open("join")}
        />
      )}
      {directions && (
        <RecordRow
          title="Directions · Google Maps"
          accessibilityHint="Opens directions to the event location"
          leading={<Icon name="location" color={t.secondary} />}
          onPress={() => open("directions")}
        />
      )}
    </>
  );
}

/** The same two links as buttons on the sky; nothing when the event has neither. */
export function AttendanceButtons({ event }: { event: CalendarEvent }) {
  const links = useAttendance(event);
  const buttons = [
    { kind: "directions", label: "Directions", url: links.directions, primary: !links.join },
    { kind: "join", label: "Join call", url: links.join, primary: true },
  ] as const;
  if (!links.join && !links.directions) return null;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 14 }}>
      {buttons.map(
        ({ kind, label, url, primary }) =>
          url && (
            <Pressable
              key={kind}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityHint={
                kind === "join"
                  ? "Opens the meeting link"
                  : "Opens directions to the event location in Google Maps"
              }
              onPress={() => links.open(kind)}
              hitSlop={{ top: 2, bottom: 2 }}
              style={({ pressed }) => ({
                minHeight: 42,
                justifyContent: "center",
                paddingHorizontal: 18,
                borderRadius: 21,
                backgroundColor: primary ? "#ffffff" : "rgba(255,255,255,0.18)",
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <Text
                style={{
                  color: primary ? "#202024" : "#ffffff",
                  fontSize: 15,
                  fontWeight: "600",
                }}
              >
                {label}
              </Text>
            </Pressable>
          ),
      )}
    </View>
  );
}
