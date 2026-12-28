import { Pressable, Text } from "react-native";
import { spacing, touchTarget, useTheme } from "../theme";
import { Chevron } from "./chevron";

/**
 * The in-page way back to a parent list that is shown in place rather than pushed on a stack
 * (a mailbox's conversations over the mailbox list). A pushed screen uses the native stack
 * back button instead. The chevron is the registry glyph mirrored, never a typed character,
 * so it scales, tints and aligns like every other icon.
 */
export function BackLink({
  label,
  accessibilityLabel,
  onPress,
  color,
}: {
  /** The parent's name, such as "Mailboxes". */
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
  /** For a link on a sky, which does not follow the app's light or dark theme. */
  color?: string | undefined;
}) {
  const t = useTheme();
  const tint = color ?? t.information;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: touchTarget,
        flexDirection: "row",
        alignItems: "center",
        alignSelf: "flex-start",
        gap: spacing.xs,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <Chevron testID="back-link-chevron" direction="left" color={tint} />
      <Text style={{ color: tint, fontSize: 17 }}>{label}</Text>
    </Pressable>
  );
}
