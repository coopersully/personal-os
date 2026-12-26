import { Stack, useGlobalSearchParams, usePathname } from "expo-router";
import { Platform } from "react-native";
import { editorDismissOptions, stackChromeOptions } from "../../components/editor-header";
import { RowTiles } from "../../components/forms/row-look";
import { systemHeaderBackground } from "../../components/header-backdrop";
import { belowSystemHeader } from "../../components/header-room";
import {
  SettingsAccentProvider,
  settingsWorkspaceForRoute,
} from "../../components/settings-accent";
import { grantedScreens } from "../../navigation/access";
import { leaveTo } from "../../navigation/leave-to";
import { sideSwipes } from "../../navigation/own-header";
import { useTheme } from "../../theme";
export const unstable_settings = { anchor: "index" };
const screenLayout = belowSystemHeader(grantedScreens("/settings"));
export default function SettingsLayout() {
  const t = useTheme();
  const path = usePathname();
  const params = useGlobalSearchParams<{ workspace?: string; domain?: string }>();
  const workspace = settingsWorkspaceForRoute(path, params);
  return (
    <RowTiles.Provider value>
      <SettingsAccentProvider workspace={workspace}>
        <Stack
          screenLayout={screenLayout}
          screenOptions={({ navigation, route }) => ({
            ...stackChromeOptions(t),
            ...systemHeaderBackground,
            // Opened from elsewhere, such as Browse, a page is the first in this stack, so iOS
            // draws no way back.
            ...(Platform.OS !== "web" &&
              navigation.getState().routes[0]?.key === route.key &&
              editorDismissOptions({ label: "Back", onPress: () => leaveTo("/settings") })),
          })}
        >
          {/* The page draws its own title and Close. */}
          <Stack.Screen name="index" options={{ headerShown: false }} />
          {/* Computers and Storage ask their decisions here. */}
          <Stack.Screen name="[section]" options={sideSwipes} />
          <Stack.Screen name="activity-log" options={{ title: "Full log" }} />
        </Stack>
      </SettingsAccentProvider>
    </RowTiles.Provider>
  );
}
