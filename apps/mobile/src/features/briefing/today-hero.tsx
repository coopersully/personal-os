import { useId } from "react";
import { Platform, StyleSheet, View } from "react-native";
import Svg, { Circle, Defs, LinearGradient, RadialGradient, Rect, Stop } from "react-native-svg";
import { useTodaySky } from "./sky-context";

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

/** x, y, radius and opacity on a 390-wide sky. */
const stars = [
  [40, 30, 1.6, 0.8],
  [96, 64, 1.2, 0.6],
  [150, 22, 1.8, 0.9],
  [214, 52, 1.2, 0.6],
  [268, 18, 1.6, 0.8],
  [322, 70, 1.4, 0.7],
  [360, 34, 1.2, 0.6],
  [18, 96, 1.2, 0.5],
  [236, 100, 1.4, 0.6],
] as const;

/** Still stars over the iPhone's header, only at night and only when the sky is not covered. */
function Stars() {
  return (
    <Svg width="100%" height={120} viewBox="0 0 390 120" style={{ position: "absolute", top: 0 }}>
      {stars.map(([x, y, r, opacity]) => (
        <Circle key={x} cx={x} cy={y} r={r} fill="#ffffff" opacity={opacity} />
      ))}
    </Svg>
  );
}

/** Smooth, resolution-independent atmospheric color, with a few still stars on a clear night. */
export function TodayHeroBackdrop() {
  const { sky } = useTodaySky();
  const id = useId().replace(/:/g, "");
  const starry =
    Platform.OS !== "web" &&
    sky.phase === "night" &&
    (sky.condition === "clear" || sky.condition === "cloudy");
  return (
    <>
      <SkyAbove color={sky.topColor} />
      <View
        pointerEvents="none"
        accessible={false}
        importantForAccessibility="no-hide-descendants"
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
        {starry && (
          <View testID="stars">
            <Stars />
          </View>
        )}
      </View>
    </>
  );
}
