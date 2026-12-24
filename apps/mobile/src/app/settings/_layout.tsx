import { Stack, useGlobalSearchParams, usePathname } from "expo-router";
import { stackChromeOptions } from "../../components/editor-header";
import { RowTiles } from "../../components/forms/row-look";
import {
  SettingsAccentProvider,
  settingsWorkspaceForRoute,
} from "../../components/settings-accent";
import { grantedScreens } from "../../navigation/access";
import { useTheme } from "../../theme";
export const unstable_settings = { anchor: "index" };
const screenLayout = grantedScreens("/settings");
export default function SettingsLayout() {
  const t = useTheme();
  const path = usePathname();
  const params = useGlobalSearchParams<{ workspace?: string; domain?: string }>();
  const workspace = settingsWorkspaceForRoute(path, params);
  return (
    <RowTiles.Provider value>
      <SettingsAccentProvider workspace={workspace}>
        <Stack screenLayout={screenLayout} screenOptions={stackChromeOptions(t)}>
          {/* The page draws its own title and Close. */}
          <Stack.Screen name="index" options={{ headerShown: false }} />
          <Stack.Screen name="activity-log" options={{ title: "Full log" }} />
        </Stack>
      </SettingsAccentProvider>
    </RowTiles.Provider>
  );
}
