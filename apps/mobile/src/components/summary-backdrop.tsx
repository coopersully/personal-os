import { Platform, StyleSheet, View } from "react-native";
import { useTheme } from "../theme";

/** Hides a page behind its summary. The browser blurs it; Android, which can't, covers it. */
export function SummaryBackdrop() {
  const t = useTheme();
  return (
    <View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        Platform.OS === "web"
          ? ({
              backgroundColor: `${t.canvas}99`,
              backdropFilter: "blur(24px)",
              WebkitBackdropFilter: "blur(24px)",
            } as object)
          : { backgroundColor: t.canvas },
      ]}
    />
  );
}
