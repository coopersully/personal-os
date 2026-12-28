import { Platform } from "react-native";
import { useTheme, withAlpha } from "../theme";

/**
 * A switch's colors, with `on` as its track when it is on. The iPhone draws the rest itself. A
 * browser would otherwise draw no track when off and a teal knob when on.
 */
export function useSwitchColors(on: string) {
  const t = useTheme();
  if (Platform.OS !== "web") return { trackColor: { true: on } };
  return {
    trackColor: { false: withAlpha(t.ink, 0.3), true: on },
    thumbColor: t.white,
    // Only React Native Web knows this one.
    activeThumbColor: t.white,
  };
}
