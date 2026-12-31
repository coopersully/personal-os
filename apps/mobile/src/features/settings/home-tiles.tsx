import { type Href, router } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { RowTile, rowTone } from "../../components/forms/row-look";
import type { IconName } from "../../components/icons";
import { mixed, spacing, useTheme, workspaces } from "../../theme";
import { useFinancePush } from "../notifications/finance-push-provider";
import { useDueAlerts } from "../notifications/provider";
import { findSettingsDestination, type SettingsDestinationId, settingsPath } from "./navigation";

function HomeHeading({ title }: { title: string }) {
  const t = useTheme();
  return (
    <Text
      accessibilityRole="header"
      style={{ color: t.ink, fontSize: 17, fontWeight: "700", marginTop: spacing.sm }}
    >
      {title}
    </Text>
  );
}

const small = { maxFontSizeMultiplier: 1.4, numberOfLines: 1 } as const;

/** What may alert this iPhone, one tap each: in color when it may, gray when it may not. */
export function AlertTiles({ tasks }: { tasks: boolean }) {
  const t = useTheme();
  const push = useFinancePush();
  const due = useDueAlerts();
  const tiles = [
    push && {
      label: "Mail",
      icon: "mail" as const,
      color: t.mail,
      on: push.mailEnabled,
      busy: push.pending,
      change: (on: boolean) => push.change(on, "mail"),
    },
    push && {
      label: "Finances",
      icon: "finances" as const,
      color: t.finances,
      on: push.enabled,
      busy: push.pending,
      change: (on: boolean) => push.change(on),
    },
    tasks &&
      due && {
        label: "Tasks",
        icon: "tasks" as const,
        color: t.tasks,
        on: due.enabled,
        busy: due.pending,
        change: due.setEnabled,
      },
  ].filter((tile) => !!tile);
  if (!tiles.length) return null;
  return (
    <View style={{ gap: spacing.sm }}>
      <HomeHeading title="Can alert you" />
      <View style={{ flexDirection: "row", gap: spacing.sm }}>
        {tiles.map(({ label, icon, color, on, busy, change }) => (
          <Pressable
            key={label}
            accessibilityRole="switch"
            accessibilityLabel={`${label} alerts`}
            accessibilityState={{ checked: on, disabled: busy }}
            aria-checked={on}
            disabled={busy}
            onPress={() => change(!on)}
            style={({ pressed }) => ({
              flex: 1,
              alignItems: "center",
              gap: 6,
              paddingVertical: spacing.md,
              borderRadius: 20,
              borderCurve: "continuous",
              backgroundColor: on ? mixed(t.surface, color, t.dark ? 0.24 : 0.14) : t.surface,
              opacity: pressed ? 0.6 : 1,
            })}
          >
            <RowTile icon={icon} color={on ? color : rowTone.gray} />
            <Text {...small} style={{ color: t.ink, fontSize: 15, fontWeight: "500" }}>
              {label}
            </Text>
            <Text {...small} style={{ color: t.secondary, fontSize: 13 }}>
              {on ? "On" : "Off"}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

/** Each workspace's own settings, as a tile in its color. One without a settings page has no tile. */
export function WorkspaceTiles({ includes }: { includes: (id: string) => boolean }) {
  const t = useTheme();
  const tiles = workspaces.filter(({ id }) => includes(id) && findSettingsDestination(id));
  if (!tiles.length) return null;
  return (
    <View style={{ gap: spacing.sm }}>
      <HomeHeading title="Workspaces" />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
        {tiles.map(({ id, label, icon }) => {
          const color = t[id as "mail" | "tasks" | "calendar" | "finances"];
          return (
            <Pressable
              key={id}
              accessibilityRole="button"
              accessibilityLabel={label}
              onPress={() => router.push(settingsPath(id as SettingsDestinationId) as Href)}
              style={({ pressed }) => ({
                flexBasis: "45%",
                flexGrow: 1,
                minHeight: 96,
                padding: spacing.lg,
                justifyContent: "space-between",
                gap: spacing.md,
                borderRadius: 20,
                borderCurve: "continuous",
                backgroundColor: mixed(t.surface, color, t.dark ? 0.24 : 0.14),
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <RowTile icon={icon as IconName} color={color} />
              <Text
                numberOfLines={1}
                maxFontSizeMultiplier={1.6}
                style={{ color: t.ink, fontSize: 16, fontWeight: "600" }}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
