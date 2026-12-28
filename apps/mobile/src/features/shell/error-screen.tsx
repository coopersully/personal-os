import type { ErrorBoundaryProps } from "expo-router";
import { Platform, StyleSheet, Text, View } from "react-native";
import { spacing, useTheme } from "../../theme";
import { FootButton } from "../auth/setup-buttons";

/**
 * What the app shows when a page fails to draw or its code fails to download. Without it a
 * browser or Mac window goes blank and the iPhone app closes. A browser needs a new document:
 * after an update the files this one still asks for are gone, so drawing again would fail again.
 */
export function ErrorScreen({ retry }: Pick<ErrorBoundaryProps, "retry">) {
  const t = useTheme();
  const web = Platform.OS === "web";
  return (
    <View
      accessibilityRole="alert"
      style={[StyleSheet.absoluteFill, styles.page, { backgroundColor: t.canvas }]}
    >
      <View style={styles.content}>
        <Text accessibilityRole="header" style={[styles.title, { color: t.ink }]}>
          This page couldn’t open
        </Text>
        <Text style={[styles.text, { color: t.secondary }]}>
          {web
            ? "Check your connection, then reload."
            : "Try again. If it keeps happening, close nohmi and open it again."}
        </Text>
        <FootButton
          primary
          label={web ? "Reload" : "Try again"}
          onPress={() => (web ? window.location.reload() : void retry())}
        />
        {/* A page that can never draw needs a way to leave it. */}
        {web ? (
          <FootButton label="Open Today" onPress={() => window.location.assign("/today")} />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: {
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.xl,
  },
  content: { width: "100%", maxWidth: 420, gap: spacing.md },
  title: { fontSize: 22, fontWeight: "600" },
  text: { fontSize: 16, marginBottom: spacing.md },
});
