import { Image } from "react-native";
// Generated from the canonical outlined Baskervville Italic wordmark by `pnpm wordmark`.
import source from "../../assets/brand/wordmark.png";
import { useTheme } from "../theme";

const ASPECT = 133 / 36;

/**
 * The nohmi wordmark, tinted to the theme's ink and announced as the product name. A masthead
 * passes `header` so VoiceOver's heading navigation lands on it.
 */
export function Wordmark({ height = 36, header = false }: { height?: number; header?: boolean }) {
  const t = useTheme();
  return (
    <Image
      accessible
      accessibilityRole={header ? "header" : "image"}
      accessibilityLabel="nohmi"
      source={source}
      resizeMode="contain"
      style={{ height, width: height * ASPECT, tintColor: t.ink }}
    />
  );
}
