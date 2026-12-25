import { useContext } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme, workspaceColor } from "../theme";
import { useHoldMenu } from "./hold-menu";
import { Icon, type IconName } from "./icons";
import type { RowAction } from "./row-action-button";
import { captureGap, captureSize, WorkspaceClearance } from "./workspace-clearance";

/**
 * The one round button at the bottom right: add something, or ask nohmi. It is the workspace's own
 * color, or ink where there is no workspace, and rests just above the bar or by the bottom edge.
 */
export function RoundButton({
  icon,
  label,
  hint,
  workspace,
  badge,
  disabled = false,
  onPress,
  hold,
}: {
  icon: IconName;
  label: string;
  hint?: string;
  workspace: string;
  /** A count drawn on the button. The label says it in words. */
  badge?: string | undefined;
  disabled?: boolean;
  onPress: () => void;
  /** The other things it can add, for a finger that stays down. */
  hold?: readonly RowAction[] | undefined;
}) {
  const theme = useTheme();
  const { props: holding, menu, held } = useHoldMenu(label, disabled ? undefined : hold);
  const insets = useSafeAreaInsets();
  const clearance = useContext(WorkspaceClearance);
  const { fill, ink } = roundButtonTone(theme, workspace);
  return (
    <View
      style={[
        styles.floating,
        {
          bottom: !clearance
            ? Math.max(insets.bottom, 18)
            : // The browser paints the dock's fade over the page, so the button rests above it.
              Platform.OS === "web"
              ? clearance
              : insets.bottom + captureGap,
        },
      ]}
    >
      <Pressable
        {...holding}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={hint}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => [
          styles.button,
          { backgroundColor: fill, opacity: disabled ? 0.4 : pressed || held ? 0.8 : 1 },
        ]}
      >
        <Icon name={icon} size={24} color={ink} />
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
      {menu}
    </View>
  );
}
/** A solid circle: the workspace's color with white on it, or ink outside the workspaces. */
export function roundButtonTone(theme: ReturnType<typeof useTheme>, workspace: string) {
  return workspace === "tasks" ||
    workspace === "mail" ||
    workspace === "calendar" ||
    workspace === "finances" ||
    workspace === "notes"
    ? { fill: theme[workspace], ink: theme.white }
    : { fill: theme.ink, ink: theme.canvas };
}
const styles = StyleSheet.create({
  floating: {
    position: "absolute",
    // Above the dock fade, below the workspace header.
    zIndex: 1,
    right: 18,
    width: captureSize,
    height: captureSize,
    borderRadius: captureSize / 2,
    boxShadow: "0px 10px 24px -10px rgba(0,0,0,0.5)",
  },
  badge: {
    position: "absolute",
    top: 4,
    right: 4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 5,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: { fontSize: 11, fontWeight: "600", fontVariant: ["tabular-nums"] },
  button: {
    flex: 1,
    borderRadius: captureSize / 2,
    alignItems: "center",
    justifyContent: "center",
  },
});
