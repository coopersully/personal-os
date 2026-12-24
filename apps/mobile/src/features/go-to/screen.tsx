import { defaultNotificationPreferences, type NotificationPreferences } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { LinearGradient } from "expo-linear-gradient";
import { type Href, router } from "expo-router";
import { Pressable, StyleSheet, Switch, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Chevron } from "../../components/chevron";
import { HeaderCircle, headerTone } from "../../components/header-circle";
import { openWorkspace } from "../../components/header-page";
import { Icon, type IconName } from "../../components/icons";
import { Screen } from "../../components/screen";
import { headerPlaces } from "../../components/workspace-bar";
import { useWorkspaceStatuses } from "../../components/workspace-status";
import { useWorkspaceAccess } from "../../navigation/access";
import { leaveTo } from "../../navigation/leave-to";
import { useTheme, workspaces } from "../../theme";
import { useAuth } from "../auth/context";
import { useSettingsAction, useSettingsResource } from "../settings/data";

const white = "#ffffff";
/** The start and end of each card, from the same skies as the pages behind them. */
const cards = {
  index: { from: "#adabe6", to: "#fedab5", ink: "#202024" },
  mail: { from: "#8a0541", to: "#d4386f", ink: white },
  tasks: { from: "#2b1069", to: "#6a35cf", ink: white },
  calendar: { from: "#08214f", to: "#2c67b8", ink: white },
  finances: { from: "#0c3626", to: "#23784f", ink: white },
  memory: { from: "#0e0b26", to: "#3a2c86", ink: white },
  agents: { from: "#15161c", to: "#3d4256", ink: white },
} as const;

function Card({
  look,
  icon,
  label,
  status,
  half = false,
  onPress,
}: {
  look: (typeof cards)[keyof typeof cards];
  icon: IconName;
  label: string;
  status?: string | undefined;
  /** One of two side by side. */
  half?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={status ? `${label}, ${status}` : label}
      onPress={onPress}
      style={({ pressed }) => [half && { flex: 1 }, { opacity: pressed ? 0.8 : 1 }]}
    >
      <LinearGradient
        colors={[look.from, look.to]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.card, half && styles.half]}
      >
        <Icon name={icon} size={half ? 22 : 26} color={look.ink} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={1.4}
            style={{ color: look.ink, fontSize: half ? 17 : 20, fontWeight: "700" }}
          >
            {label}
          </Text>
          {!!status && (
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={1.4}
              style={{ color: look.ink, fontSize: 15, lineHeight: 20 }}
            >
              {status}
            </Text>
          )}
        </View>
        {!half && <Chevron color={look.ink} />}
      </LinearGradient>
    </Pressable>
  );
}

const clock = (minute: number) =>
  new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC" }).format(
    minute * 60_000,
  );
/** "10:00 PM to 8:00 AM", the hours notifications wait. */
export const quietHours = (preferences: NotificationPreferences) =>
  `${clock(preferences.quietStartMinute)} to ${clock(preferences.quietEndMinute)}`;

/** The one switch for the quiet hours set in Settings. Hidden until they are known. */
function QuietRow() {
  const t = useTheme();
  const client = useQueryClient();
  const { full } = useWorkspaceAccess();
  const action = useSettingsAction();
  const status = useSettingsResource(
    "notification-policy",
    (api) => api.getNotificationStatus(),
    full,
    true,
  );
  if (!status.data) return null;
  const saved = status.data.preferences.find(({ scope }) => scope === "global");
  const preferences = saved?.preferences ?? defaultNotificationPreferences;
  const hours = quietHours(preferences);
  const change = async (on: boolean) => {
    await action.run(
      (api) =>
        api.saveNotificationPreferences("global", {
          expectedRevision: saved?.revision ?? null,
          preferences: { ...preferences, quietMode: on ? "window" : "any_time" },
        }),
      on ? "Quiet hours are on" : "Quiet hours are off",
      "Saving…",
    );
    await client.invalidateQueries({ queryKey: ["settings"] });
  };
  return (
    <View style={[styles.row, styles.divided, { borderTopColor: t.line }]}>
      <View style={[styles.mark, { backgroundColor: "#31416e" }]}>
        <Icon name="moon" size={20} color={white} />
      </View>
      <RowText title="Quiet hours" detail={`Notifications wait, ${hours}`} />
      <Switch
        accessibilityLabel="Quiet hours"
        accessibilityHint={`Notifications wait, ${hours}`}
        value={preferences.quietMode === "window"}
        disabled={action.pending}
        onValueChange={(on) => void change(on)}
        trackColor={{ true: "#23784f" }}
      />
    </View>
  );
}

function RowText({ title, detail }: { title: string; detail: string }) {
  const t = useTheme();
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text maxFontSizeMultiplier={1.6} style={{ color: t.ink, fontSize: 16, fontWeight: "500" }}>
        {title}
      </Text>
      <Text maxFontSizeMultiplier={1.6} style={{ color: t.secondary, fontSize: 13, marginTop: 1 }}>
        {detail}
      </Text>
    </View>
  );
}

/** Every place in nohmi: the workspaces with how each is doing, then Memory, Agents and the account. */
export function GoToScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const access = useWorkspaceAccess();
  const { state } = useAuth();
  const statuses = useWorkspaceStatuses(true);
  const name = state.user?.displayName.trim() || "Account";
  const places = (["memory", "agents"] as const).filter((id) =>
    access.opens(headerPlaces[id].path),
  );
  // Go to gives way to the page it opens, so Back there returns to where the person was.
  const open = (path: Href) => router.replace(path);
  return (
    <View style={{ flex: 1, backgroundColor: t.canvas, paddingTop: insets.top + 10 }}>
      <View style={styles.top}>
        <Text
          accessibilityRole="header"
          maxFontSizeMultiplier={1.4}
          style={{ flex: 1, color: t.ink, fontSize: 20, fontWeight: "700" }}
        >
          Go to
        </Text>
        <HeaderCircle
          icon="cancel"
          label="Close"
          tone={headerTone(t, null)}
          onPress={() => leaveTo("/")}
        />
      </View>
      <Screen edgeToEdge refreshScope={["today", "settings"]}>
        <View style={styles.page}>
          {workspaces
            .filter(({ id }) => access.includes(id))
            .map(({ id, icon, label }) => (
              <Card
                key={id}
                look={cards[id]}
                icon={icon}
                label={label}
                status={statuses[id]}
                onPress={() => openWorkspace(id)}
              />
            ))}
          {places.length > 0 && (
            <View style={{ flexDirection: "row", gap: 12 }}>
              {places.map((id) => (
                <Card
                  key={id}
                  half
                  look={cards[id]}
                  icon={headerPlaces[id].icon}
                  label={headerPlaces[id].label}
                  onPress={() => open(headerPlaces[id].path)}
                />
              ))}
            </View>
          )}
          <View style={[styles.group, { backgroundColor: t.surface }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${name}, Settings and account`}
              onPress={() => open("/settings")}
              style={({ pressed }) => [styles.row, pressed && { backgroundColor: t.pressed }]}
            >
              <View style={[styles.mark, styles.round, { backgroundColor: t.ink }]}>
                <Text
                  maxFontSizeMultiplier={1.3}
                  style={{ color: t.canvas, fontSize: 13, fontWeight: "600" }}
                >
                  {name.slice(0, 1).toUpperCase()}
                </Text>
              </View>
              <RowText title={name} detail="Settings and account" />
            </Pressable>
            <QuietRow />
          </View>
        </View>
      </Screen>
    </View>
  );
}
const styles = StyleSheet.create({
  page: { paddingHorizontal: 18, paddingTop: 12, paddingBottom: 18, gap: 12 },
  top: { flexDirection: "row", alignItems: "center", paddingHorizontal: 18 },
  card: {
    minHeight: 84,
    borderRadius: 24,
    paddingHorizontal: 18,
    paddingVertical: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  half: { minHeight: 60, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 10, gap: 10 },
  group: { borderRadius: 20, overflow: "hidden" },
  row: {
    minHeight: 62,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  divided: { borderTopWidth: StyleSheet.hairlineWidth },
  mark: { width: 36, height: 36, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  round: { borderRadius: 18 },
});
