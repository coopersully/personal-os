import { Pressable, StyleSheet } from "react-native";
import { type useTheme, withAlpha } from "../theme";
import { Chevron } from "./chevron";
import { Icon, type IconName } from "./icons";

/** The sky behind a header, which does not follow the app's light or dark theme. */
export type HeaderSky = "dark" | "light" | null;
export const headerSize = 44;

/** Buttons in a header are see-through on a sky and take the page's surface everywhere else. */
export function headerTone(theme: ReturnType<typeof useTheme>, sky: HeaderSky) {
  if (sky === "dark") return { ink: theme.white, fill: withAlpha(theme.white, 0.17) };
  // Dark ink is the light theme's; a pale sky stays pale in dark mode.
  if (sky === "light") return { ink: "#202024", fill: withAlpha(theme.white, 0.46) };
  return { ink: theme.ink, fill: theme.surface };
}

/** The round header button: Back, search, Close. */
export function HeaderCircle({
  icon,
  label,
  tone,
  back = false,
  onPress,
}: {
  icon: IconName;
  label: string;
  tone: { ink: string; fill: string };
  /** Draws the way back in place of the icon. */
  back?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [
        headerStyles.circle,
        { backgroundColor: tone.fill, opacity: pressed ? 0.6 : 1 },
      ]}
    >
      {back ? (
        <Chevron direction="left" size="button" color={tone.ink} />
      ) : (
        <Icon name={icon} size={20} color={tone.ink} />
      )}
    </Pressable>
  );
}
export const headerStyles = StyleSheet.create({
  circle: {
    width: headerSize,
    height: headerSize,
    borderRadius: headerSize / 2,
    alignItems: "center",
    justifyContent: "center",
  },
});
