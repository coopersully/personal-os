import { StyleSheet, View } from "react-native";
import { blurSolidFrom, fadeColors, fadeLocations } from "./page-bar-fade";

/** The browser draws the same fade and masked blur with CSS. */
export function PageBarBackdrop({ color }: { color: string; dark: boolean; overlap?: number }) {
  const stops = fadeColors(color)
    .map((stop, i) => `${stop} ${Math.round(fadeLocations[i] * 100)}%`)
    .join(", ");
  const mask = `linear-gradient(to bottom, transparent, black ${Math.round(blurSolidFrom * 100)}%)`;
  return (
    <View
      pointerEvents="none"
      testID="page-bar-backdrop"
      style={[
        StyleSheet.absoluteFill,
        {
          backgroundImage: `linear-gradient(to bottom, ${stops})`,
          backdropFilter: "blur(14px)",
          WebkitBackdropFilter: "blur(14px)",
          maskImage: mask,
          WebkitMaskImage: mask,
        } as object,
      ]}
    />
  );
}
