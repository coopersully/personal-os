import Constants from "expo-constants";
import { Text } from "react-native";
import { useTheme } from "../../theme";

/** The installed version and build, selectable so a person can copy it into a report. */
export function AppVersion() {
  const t = useTheme();
  const config = Constants.expoConfig;
  return (
    <Text selectable style={{ color: t.secondary, textAlign: "center", fontSize: 13 }}>
      nohmi {Constants.nativeAppVersion ?? config?.version ?? "Development"} · Build{" "}
      {Constants.nativeBuildVersion ?? config?.ios?.buildNumber ?? "Development"}
    </Text>
  );
}
