import { router, Stack, useGlobalSearchParams, usePathname } from "expo-router";
import { editorDismissOptions, stackChromeOptions } from "../../components/editor-header";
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
    <SettingsAccentProvider workspace={workspace}>
      <Stack screenLayout={screenLayout} screenOptions={stackChromeOptions(t)}>
        <Stack.Screen
          name="index"
          options={{
            title: "Settings",
            ...editorDismissOptions({
              label: "Back",
              onPress: () => (router.canGoBack() ? router.back() : router.replace("/")),
            }),
          }}
        />
      </Stack>
    </SettingsAccentProvider>
  );
}
