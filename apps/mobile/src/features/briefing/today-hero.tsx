import { useId, useState } from "react";
import { Platform, StyleSheet, useWindowDimensions, View } from "react-native";
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from "react-native-svg";
import { useTodaySky } from "./sky-context";
import { SkyScene } from "./sky-scene";

/** The sky above the page's top edge, so pulling the page down never uncovers the canvas. */
function SkyAbove({ color }: { color: string }) {
  if (Platform.OS === "web") return null;
  return (
    <View
      testID="today-sky-above"
      pointerEvents="none"
      style={{
        position: "absolute",
        top: -800,
        left: 0,
        right: 0,
        height: 801,
        backgroundColor: color,
      }}
    />
  );
}

/** The whole header's landscape, in the colors of the hour and with the weather outside. */
export function TodayHeroBackdrop({
  top = 0,
}: {
  /** Where the page's words begin. */ top?: number;
}) {
  const { sky } = useTodaySky();
  const id = useId().replace(/:/g, "");
  const window = useWindowDimensions();
  const [width, setWidth] = useState(window.width);
  return (
    <>
      <SkyAbove color={sky.topColor} />
      <View
        pointerEvents="none"
        accessible={false}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
        style={[StyleSheet.absoluteFill, { backgroundColor: sky.topColor, overflow: "hidden" }]}
      >
        <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 390 200">
          <Defs>
            <LinearGradient id={`${id}-sky`} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={sky.topColor} />
              <Stop offset="1" stopColor={sky.bottomColor} />
            </LinearGradient>
            <RadialGradient id={`${id}-haze`} cx="85%" cy="65%" rx="70%" ry="45%">
              <Stop offset="0" stopColor={sky.hazeColor} stopOpacity={sky.hazeOpacity} />
              <Stop offset="1" stopColor={sky.hazeColor} stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <Rect width="390" height="200" fill={`url(#${id}-sky)`} />
          <Rect width="390" height="200" fill={`url(#${id}-haze)`} />
        </Svg>
        <SkyScene sky={sky} width={width} top={top} />
      </View>
    </>
  );
}
