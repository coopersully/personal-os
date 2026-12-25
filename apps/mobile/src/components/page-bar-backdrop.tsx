import MaskedViewClass, { type MaskedViewProps } from "@react-native-masked-view/masked-view";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import { type ComponentType, useEffect, useState } from "react";
import { AccessibilityInfo, Platform, StyleSheet, View } from "react-native";
import { barSolidFrom, blurSolidFrom, fadeColors, fadeLocations } from "./page-bar-fade";

// The package still types its class against an older React; the component itself is current.
const MaskedView = MaskedViewClass as unknown as ComponentType<MaskedViewProps>;

function useReduceTransparency() {
  const [reduce, setReduce] = useState(Platform.OS === "ios");
  useEffect(() => {
    if (Platform.OS !== "ios") return;
    // Stay opaque until the initial read succeeds. A live change takes precedence.
    let pending = true;
    const subscription = AccessibilityInfo.addEventListener(
      "reduceTransparencyChanged",
      (value) => {
        pending = false;
        setReduce(value);
      },
    );
    void AccessibilityInfo.isReduceTransparencyEnabled()
      .then((value) => {
        if (pending) setReduce(value);
      })
      .catch(() => undefined);
    return () => {
      pending = false;
      subscription.remove();
    };
  }, []);
  return reduce;
}

/** Both run from the page to the edge of the screen the bar is on. */
const direction = {
  bottom: { start: { x: 0.5, y: 0 }, end: { x: 0.5, y: 1 } },
  top: { start: { x: 0.5, y: 1 }, end: { x: 0.5, y: 0 } },
};

export type PageBarBackdropProps = {
  color: string;
  dark: boolean;
  /** The part of a bottom bar that reaches over the page above its icons. */
  overlap?: number;
  edge?: "top" | "bottom";
  /** The share of the bar its fade takes. */
  solidFrom?: number;
};

/**
 * The page itself behind the header and the bottom bar: its color fades out toward the page, over
 * a blur of whatever scrolls underneath. Both bars use this one, so they always look the same. No
 * material, border or capsule. Android draws the fade without a blur, since its blur needs a fixed
 * target view.
 */
export function PageBarBackdrop({
  color,
  dark,
  overlap = 0,
  edge = "bottom",
  solidFrom = barSolidFrom,
}: PageBarBackdropProps) {
  if (useReduceTransparency()) {
    // Leave the fade's extra scroll area above the icon row unobstructed.
    return (
      <View
        testID="page-bar-backdrop"
        pointerEvents="none"
        style={{ ...StyleSheet.absoluteFill, top: overlap, backgroundColor: color }}
      />
    );
  }
  return (
    <View testID="page-bar-backdrop" pointerEvents="none" style={StyleSheet.absoluteFill}>
      <MaskedView
        style={StyleSheet.absoluteFill}
        maskElement={
          <LinearGradient
            colors={["transparent", "black"]}
            locations={[0, blurSolidFrom(solidFrom)]}
            {...direction[edge]}
            style={StyleSheet.absoluteFill}
          />
        }
      >
        <BlurView intensity={40} tint={dark ? "dark" : "light"} style={StyleSheet.absoluteFill} />
      </MaskedView>
      <LinearGradient
        colors={fadeColors(color)}
        locations={fadeLocations(solidFrom)}
        {...direction[edge]}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}
