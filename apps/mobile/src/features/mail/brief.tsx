import type { MailBrief, MailBriefEvent, MailMessage } from "@personal-os/domain";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Icon } from "../../components/icons";
import { radius, spacing, touchTarget, useTheme } from "../../theme";
import { eventWhenLabel, formatClock } from "../calendar/logic";
import { senderName } from "./logic";

/** How long the reader waits for a summary before it shows the email itself. */
export const BRIEF_WAIT_MS = 1_500;

/**
 * Whether an open conversation starts on its summary or on the email. It is decided once, so what
 * the person is reading never swaps under them. A conversation that needs the person starts on its
 * first lines when nobody has summarized it and there is more to read.
 */
export function useSummaryFirst({
  brief,
  failed,
  needsYou,
  skip,
}: {
  brief: MailBrief | undefined;
  failed: boolean;
  /** Unknown in a view that has no reply list, where the brief's own next step answers. */
  needsYou: boolean | undefined;
  skip: boolean;
}) {
  const [view, setView] = useState<"deciding" | "summary" | "email">(skip ? "email" : "deciding");
  useEffect(() => {
    if (view !== "deciding") return;
    if (failed) return setView("email");
    if (brief)
      return setView(
        brief.summary || ((needsYou ?? brief.next === "reply") && brief.opening.endsWith("…"))
          ? "summary"
          : "email",
      );
    const timer = setTimeout(() => setView("email"), BRIEF_WAIT_MS);
    return () => clearTimeout(timer);
  }, [brief, failed, needsYou, view]);
  return { view, showEmail: () => setView("email") };
}

/** When a found event is, in the person's own timezone. */
export function briefEventWhen(event: MailBriefEvent, timeZone: string) {
  const endsAt =
    event.endsAt ??
    (event.allDay
      ? new Date(Date.parse(event.startsAt) + 86_400_000).toISOString()
      : event.startsAt);
  const when = eventWhenLabel({ ...event, endsAt, provider: "google" }, timeZone);
  // An email that names no end shows only when it starts.
  const known =
    event.endsAt || event.allDay
      ? when
      : when.replace(` – ${formatClock(event.startsAt, timeZone)}`, "");
  // The hours stay on one line: a narrow screen breaks after the day, not before "PM".
  const [day, hours] = known.split(" · ");
  return hours ? `${day} · ${hours.replaceAll(" ", "\u00a0")}` : known;
}

/** What the newest message says, in place of the email: its summary, or its own first lines. */
export function MailSummary({
  brief,
  message,
  showEmail,
}: {
  brief: MailBrief;
  message: MailMessage;
  showEmail: () => void;
}) {
  const t = useTheme();
  return (
    <View style={{ gap: spacing.md }}>
      <View style={{ gap: spacing.xs }}>
        <Text style={{ color: t.secondary, fontSize: 14 }}>
          {brief.summary
            ? `Summary of the email from ${senderName(message.from)}`
            : `${senderName(message.from)} wrote`}
        </Text>
        <Text selectable style={{ color: t.ink, fontSize: 19, lineHeight: 27 }}>
          {brief.summary ?? brief.opening}
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Show full email"
        onPress={showEmail}
        style={({ pressed }) => ({
          alignSelf: "flex-start",
          minHeight: touchTarget,
          justifyContent: "center",
          opacity: pressed ? 0.65 : 1,
        })}
      >
        <Text style={{ color: t.ink, fontSize: 15, fontWeight: "600" }}>Show full email</Text>
      </Pressable>
    </View>
  );
}

/** The event an email is about: when and where, and whether it is on the calendar yet. */
export function MailEventLine({
  event,
  saved,
  timeZone,
  add,
}: {
  event: MailBriefEvent;
  saved: boolean;
  timeZone: string;
  add: () => void;
}) {
  const t = useTheme();
  const when = briefEventWhen(event, timeZone);
  const state = saved ? "On your calendar" : "Not on your calendar";
  return (
    <Pressable
      accessibilityRole={saved ? "text" : "button"}
      accessibilityLabel={`${event.title}. ${when}. ${state}`}
      accessibilityHint={saved ? undefined : "Opens the event to check before it is added"}
      disabled={saved}
      onPress={add}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.md,
        minHeight: 60,
        padding: spacing.md,
        borderRadius: radius.menu,
        borderCurve: "continuous",
        backgroundColor: t.surface,
        opacity: pressed ? 0.65 : 1,
      })}
    >
      <Icon name={saved ? "check" : "calendar"} size={22} color={saved ? t.success : t.ink} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ color: t.ink, fontSize: 16, fontWeight: "600" }}>{when}</Text>
        {!!event.location && (
          <Text numberOfLines={2} style={{ color: t.secondary, fontSize: 14 }}>
            {event.location}
          </Text>
        )}
        <Text style={{ color: t.secondary, fontSize: 14 }}>{state}</Text>
      </View>
    </Pressable>
  );
}
