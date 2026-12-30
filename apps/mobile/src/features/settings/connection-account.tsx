import type { CalendarAccount } from "@personal-os/api-client";
import { type ConnectionProblemWorkspace, connectionProblemGap } from "@personal-os/domain";
import { Pressable, Text, View } from "react-native";
import { connectionLook } from "../../components/connection-look";
import { SectionFootnote, SectionNote } from "../../components/forms/section-content";
import { relativeTime } from "../../components/when";
import { spacing, touchTarget, useTheme } from "../../theme";
import { useShownTimeZone } from "../calendar/shown-zone";
import { Section } from "../tasks/ui";
import { SettingsDetailRow } from "./settings-row";

type Service = Extract<ConnectionProblemWorkspace, "mail" | "calendar">;

const signsOut: Partial<Record<CalendarAccount["provider"], { title: string; why: string }>> = {
  google: {
    title: "Google signed nohmi out",
    why: "This can follow a password change, or a new rule from whoever runs a work account.",
  },
  icloud: {
    title: "Apple signed nohmi out",
    why: "This follows an Apple Account password change. nohmi needs a new app-specific password.",
  },
  imap: {
    title: "The mail server signed nohmi out",
    why: "This usually follows a password change.",
  },
};

/** What its sign-in is called: a page in the browser, or a password typed here. */
export function repairLabel({ provider }: Pick<CalendarAccount, "provider">): string | null {
  if (provider === "google") return "Reconnect in browser";
  if (provider === "icloud") return "Update iCloud password";
  return provider === "imap" ? "Update mailbox password" : null;
}

const services = (account: CalendarAccount): Service[] => [
  ...(account.mailEnabled ? (["mail"] as const) : []),
  ...(account.calendarEnabled ? (["calendar"] as const) : []),
];
const stateOf = (account: CalendarAccount, service: Service) =>
  account.capabilities?.[service]?.health.state ?? account.health.state;
const lowerFirst = (text: string) => `${text[0]?.toLowerCase()}${text.slice(1)}`;

/** What is wrong with this account and the one button that fixes it. Nothing while it works. */
export function ConnectionRepair({
  account,
  inBrowser,
  disabled,
  onReconnect,
}: {
  account: CalendarAccount;
  /** The sign-in is open in the browser. */
  inBrowser: boolean;
  disabled: boolean;
  onReconnect: () => void;
}) {
  const t = useTheme();
  const zone = useShownTimeZone();
  const { state, message } = account.health;
  if (state === "ready" || state === "syncing") return null;
  const urgent = state === "reconnect";
  const look = connectionLook(t, urgent);
  const label = urgent ? repairLabel(account) : null;
  const known = urgent ? signsOut[account.provider] : undefined;
  const broken = services(account).filter((service) => stateOf(account, service) === state);
  const gap = broken.length
    ? connectionProblemGap(
        { workspaces: broken, lastWorkedAt: account.lastSyncedAt },
        zone,
        new Date(),
      )
    : null;
  const missing =
    gap &&
    (account.lastSyncedAt ? `${gap.missing} ${lowerFirst(gap.since)}.` : `${gap.missing} yet.`);
  // A permission left out is not a sign-out, and only the server's own words say which it is.
  const permission = Object.values(account.capabilities ?? {}).some(
    (part) => part?.errorCode === "google_permission_missing",
  );
  const title = permission
    ? "Google needs one more permission"
    : (known?.title ?? (urgent ? "This account needs you" : "nohmi can’t get through right now"));
  const why = inBrowser
    ? `Choose ${account.email ?? "this account"} in your browser and allow what it asks. This page updates by itself.`
    : permission || !known
      ? message
      : known.why;
  return (
    <View
      accessibilityRole="alert"
      style={{
        backgroundColor: look.ground,
        borderRadius: 20,
        borderCurve: "continuous",
        padding: spacing.lg,
        gap: spacing.md,
        marginBottom: spacing.xl,
      }}
    >
      <View style={{ gap: spacing.xs }}>
        <Text
          accessibilityRole="header"
          style={{ color: look.ink, fontSize: 18, lineHeight: 23, fontWeight: "700" }}
        >
          {inBrowser ? "Finish in your browser" : title}
        </Text>
        {!inBrowser && missing && (
          <Text style={{ color: look.ink, fontSize: 15, lineHeight: 21, fontWeight: "600" }}>
            {missing}
          </Text>
        )}
        {!!why && <Text style={{ color: look.quiet, fontSize: 15, lineHeight: 21 }}>{why}</Text>}
      </View>
      {label && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={inBrowser ? "Open the browser again" : label}
          accessibilityState={{ disabled }}
          disabled={disabled}
          onPress={onReconnect}
          style={({ pressed }) => ({
            minHeight: touchTarget,
            borderRadius: touchTarget / 2,
            paddingHorizontal: 20,
            alignItems: "center",
            justifyContent: "center",
            alignSelf: "flex-end",
            backgroundColor: look.fill,
            opacity: disabled ? 0.6 : pressed ? 0.75 : 1,
          })}
        >
          <Text style={{ color: look.onFill, fontSize: 16, fontWeight: "700" }}>
            {inBrowser ? "Open the browser again" : label}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

const words: Record<CalendarAccount["health"]["state"], string> = {
  ready: "Up to date",
  syncing: "Checking now",
  retrying: "Trying again",
  reconnect: "Paused",
  service_attention: "Trying again",
};

/** Each service once, in the same quiet color: only the card above asks for anything. */
export function ConnectionServices({ account }: { account: CalendarAccount }) {
  const enabled = services(account);
  const row = (service: Service, label: string) => (
    <SettingsDetailRow
      label={label}
      icon={service}
      value={enabled.includes(service) ? words[stateOf(account, service)] : "Off"}
    />
  );
  return (
    <>
      <Section title="What nohmi brings in">
        {row("mail", "Mail")}
        {row("calendar", "Calendar")}
        {!enabled.length && <SectionNote>No services enabled</SectionNote>}
      </Section>
      <SectionFootnote>
        {account.lastSyncedAt
          ? `Last updated ${relativeTime(account.lastSyncedAt)}.`
          : "Nothing has come in yet."}
      </SectionFootnote>
    </>
  );
}
