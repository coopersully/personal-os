import { router } from "expo-router";
import { Platform } from "react-native";
import { BackLink } from "../../components/back-link";

/** Habits and Goals open from Browse on iPhone. The browser lists them in its sidebar. */
export function BackToBrowse() {
  if (Platform.OS !== "ios") return null;
  return (
    <BackLink
      label="Browse"
      accessibilityLabel="Back to Browse"
      onPress={() => router.navigate("/tasks/views")}
    />
  );
}
