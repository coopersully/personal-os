import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme, workspaceColor } from "../theme";
import { GlassSurface } from "./glass-surface";
import { Icon, type IconName } from "./icons";
import { captureGap, captureSize } from "./workspace-clearance";

/** The one round button at the bottom right, just above the bar: add something, or ask nohmi. */
export function RoundButton({
  icon,
  label,
  hint,
  workspace,
  badge,
  disabled = false,
  onPress,
}: {
  icon: IconName;
  label: string;
  hint?: string;
  workspace: string;
  /** A count drawn on the button. The label says it in words. */
  badge?: string | undefined;
  disabled?: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <GlassSurface style={[styles.floating, { bottom: insets.bottom + captureGap }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={hint}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => [styles.button, { opacity: disabled ? 0.4 : pressed ? 0.6 : 1 }]}
      >
        <Icon name={icon} size={27} color={workspaceColor(theme, workspace)} />
        {badge && (
          <View
            pointerEvents="none"
            style={[styles.badge, { backgroundColor: workspaceColor(theme, workspace) }]}
          >
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={1.2}
              style={[styles.badgeText, { color: theme.white }]}
            >
              {badge}
            </Text>
          </View>
        )}
      </Pressable>
    </GlassSurface>
  );
}
const styles = StyleSheet.create({
  floating: {
    position: "absolute",
    // Above the dock fade, below the workspace header.
    zIndex: 1,
    right: 20,
    width: captureSize,
    height: captureSize,
    borderRadius: captureSize / 2,
    overflow: "hidden",
  },
  badge: {
    position: "absolute",
    top: 8,
    right: 8,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 5,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: { fontSize: 11, fontWeight: "600", fontVariant: ["tabular-nums"] },
  button: { flex: 1, alignItems: "center", justifyContent: "center" },
});
