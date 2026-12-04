import { Host, Mask, Rectangle } from "@expo/ui/swift-ui";
import { foregroundStyle } from "@expo/ui/swift-ui/modifiers";
import { useId } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from "react-native-svg";
import { useTheme, workspaceColor } from "../../theme";

export function StatusBackdrop() {
  const t = useTheme();
  const tint = useId().replace(/:/g, "");
  const accent = workspaceColor(t, "mail");
  const { width } = useWindowDimensions();
  return (
    <View
      pointerEvents="none"
      accessible={false}
      style={[StyleSheet.absoluteFill, { top: 0, bottom: -32 }]}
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
            <Stop offset="0" stopColor={t.canvas} stopOpacity={0.88} />
            <Stop offset="0.58" stopColor={t.canvas} stopOpacity={0.84} />
            <Stop offset="0.80" stopColor={t.canvas} stopOpacity={0.53} />
            <Stop offset="1" stopColor={t.canvas} stopOpacity={0} />
          </LinearGradient>
          <RadialGradient id={`${tint}-wash`} cx="32%" cy="36%" rx="75%" ry="64%">
            <Stop offset="0" stopColor={accent} stopOpacity={t.dark ? 0.17 : 0.12} />
            <Stop offset="0.55" stopColor={accent} stopOpacity={0.06} />
            <Stop offset="1" stopColor={accent} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width="1" height="1" fill={`url(#${tint})`} />
        <Rect width="1" height="1" fill={`url(#${tint}-wash)`} />
      </Svg>
    </View>
  );
}
