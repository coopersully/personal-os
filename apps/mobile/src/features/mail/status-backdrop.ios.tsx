import { Host, Mask, Rectangle } from "@expo/ui/swift-ui";
import { foregroundStyle } from "@expo/ui/swift-ui/modifiers";
import { useId } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { useTheme } from "../../theme";

export function StatusBackdrop() {
  const t = useTheme();
  const tint = useId().replace(/:/g, "");
  const { width } = useWindowDimensions();
  return (
    <View
      pointerEvents="none"
      accessible={false}
      style={[StyleSheet.absoluteFill, { top: -12, bottom: -18 }]}
    >
      <Host colorScheme={t.dark ? "dark" : "light"} ignoreSafeArea="all" style={{ flex: 1 }}>
        <Mask>
          <Mask>
            <Rectangle modifiers={[foregroundStyle({ type: "material", material: "thick" })]} />
            <Mask.Content>
              <Rectangle
                modifiers={[
                  foregroundStyle({
                    type: "radialGradient",
                    center: { x: 0.45, y: 0 },
                    colors: ["#ffffffff", "#ffffffff", "#ffffff00"],
                    startRadius: 0,
                    endRadius: width * 0.67,
                  }),
                ]}
              />
            </Mask.Content>
          </Mask>
          <Mask.Content>
            <Rectangle
              modifiers={[
                foregroundStyle({
                  type: "linearGradient",
                  colors: ["#ffffff", "#ffffff", "#ffffff", "#ffffff", "#ffffff00"],
                  startPoint: { x: 0.5, y: 0 },
                  endPoint: { x: 0.5, y: 1 },
                }),
              ]}
            />
          </Mask.Content>
        </Mask>
      </Host>
      <Svg
        width="100%"
        height="100%"
        style={StyleSheet.absoluteFill}
        preserveAspectRatio="none"
        viewBox="0 0 1 1"
      >
        <Defs>
          <LinearGradient id={tint} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={t.canvas} stopOpacity={0.97} />
            <Stop offset="0.74" stopColor={t.canvas} stopOpacity={0.95} />
            <Stop offset="0.87" stopColor={t.canvas} stopOpacity={0.86} />
            <Stop offset="1" stopColor={t.canvas} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Rect width="1" height="1" fill={`url(#${tint})`} />
      </Svg>
    </View>
  );
}
