import MaskedViewClass, { type MaskedViewProps } from "@react-native-masked-view/masked-view";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import { type ComponentType, useEffect, useState } from "react";
import { AccessibilityInfo, Platform, StyleSheet, View } from "react-native";
import { blurSolidFrom, fadeColors, fadeLocations } from "./page-bar-fade";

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

/**
 * The page itself behind a bottom bar: its color fades out going up, over a blur of
 * whatever scrolls underneath. No material, border or capsule. Android draws the fade
 * without a blur, since its blur needs a fixed target view.
 */
export function PageBarBackdrop({
  color,
  dark,
  overlap = 0,
}: {
  color: string;
  dark: boolean;
  overlap?: number;
}) {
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
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <MaskedView
        style={StyleSheet.absoluteFill}
        maskElement={
          <LinearGradient
            colors={["transparent", "black"]}
            locations={[0, blurSolidFrom]}
            style={StyleSheet.absoluteFill}
          />
        }
      >
        <BlurView intensity={24} tint={dark ? "dark" : "light"} style={StyleSheet.absoluteFill} />
      </MaskedView>
      <LinearGradient
        colors={fadeColors(color)}
        locations={fadeLocations}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}
