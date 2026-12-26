import Constants from "expo-constants";
import type { Href } from "expo-router";
import { router } from "expo-router";
import { useState } from "react";
import { Platform, ScrollView, Text, View } from "react-native";
import { useHeaderRoom } from "../../components/header-room";
import type { SettingsWorkspace } from "../../components/settings-accent";
import { useWorkspaceAccess } from "../../navigation/access";
import { opensTour } from "../../navigation/tour-access";
import { useTheme } from "../../theme";
import {
  opensSettings,
  type SettingsDestinationId,
  searchSettings,
  settingsGroups,
  settingsPath,
} from "./navigation";
import { SettingsRow } from "./settings-row";
import { settingsScreens } from "./settings-screen";
import { SettingsSearch } from "./settings-search";
export function SettingsHome() {
  const t = useTheme();
  const room = useHeaderRoom();
  const access = useWorkspaceAccess();
  const [query, setQuery] = useState("");
  const available = [...Object.keys(settingsScreens), "tour"] as SettingsDestinationId[];
  const destinations = searchSettings(
    query,
    available.filter(
      (id) =>
        (opensSettings(access, id) || opensTour(settingsPath(id))) &&
        // The browser's Notifications page covers Mail and reminders; the iPhone's covers its alerts.
        (access.full || Platform.OS !== "web" || id !== "notifications"),
    ),
  );
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentInsetAdjustmentBehavior="automatic"
      style={{ flex: 1, backgroundColor: t.canvas, ...room.up, ...room.clear }}
      contentContainerStyle={{ padding: 20, paddingTop: room.top + 20, paddingBottom: 40, gap: 24 }}
    >
      <SettingsSearch value={query} onChangeText={setQuery} />
      {settingsGroups.map((group) => {
        const rows = destinations.filter((destination) => destination.group === group);
        return rows.length ? (
          <View key={group} style={{ gap: 8 }}>
            <Text
              accessibilityRole="header"
              style={{ color: t.secondary, fontSize: 14, paddingHorizontal: 16 }}
            >
              {group}
            </Text>
            <View style={{ backgroundColor: t.surface, borderRadius: 16, overflow: "hidden" }}>
              {rows.map((destination, index) => (
                <View key={destination.id}>
                  {index > 0 && (
                    <View style={{ height: 0.5, marginLeft: 50, backgroundColor: t.line }} />
                  )}
                  <SettingsRow
                    label={destination.label}
                    icon={destination.icon}
                    workspace={
                      destination.group === "Workspaces"
                        ? (destination.id as SettingsWorkspace)
                        : undefined
                    }
                    onPress={() => router.push(settingsPath(destination.id) as Href)}
                  />
                </View>
              ))}
            </View>
          </View>
        ) : null;
      })}
      <Text selectable style={{ color: t.secondary, textAlign: "center", fontSize: 13 }}>
        nohmi {Constants.nativeAppVersion ?? Constants.expoConfig?.version ?? "Development"} · Build{" "}
        {Constants.nativeBuildVersion ?? Constants.expoConfig?.ios?.buildNumber ?? "Development"}
      </Text>
      {destinations.length === 0 && (
        <Text style={{ color: t.secondary, textAlign: "center" }}>No settings found</Text>
      )}
    </ScrollView>
  );
}
