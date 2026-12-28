import { StyleSheet, View } from "react-native";
import type { PageBarBackdropProps } from "./page-bar-backdrop";
import { barSolidFrom, blurSolidFrom, fadeColors, fadeLocations } from "./page-bar-fade";

/** The browser draws the same fade and masked blur with CSS. */
export function PageBarBackdrop({
  color,
  edge = "bottom",
  solidFrom = barSolidFrom,
}: PageBarBackdropProps) {
  const locations = fadeLocations(solidFrom);
  const stops = fadeColors(color)
    .map((stop, i) => `${stop} ${Math.round(locations[i] * 100)}%`)
    .join(", ");
  const mask = `linear-gradient(to ${edge}, transparent, black ${Math.round(blurSolidFrom(solidFrom) * 100)}%)`;
  return (
    <View
      pointerEvents="none"
      testID="page-bar-backdrop"
      style={[
        StyleSheet.absoluteFill,
        {
          backgroundImage: `linear-gradient(to ${edge}, ${stops})`,
          backdropFilter: "blur(20px)",
          WebkitBackdropFilter: "blur(20px)",
          maskImage: mask,
          WebkitMaskImage: mask,
        } as object,
      ]}
    />
  );
}
