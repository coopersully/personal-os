import { requireNativeView } from "expo";
import { useId } from "react";
import { StyleSheet, View, type ViewProps } from "react-native";
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from "react-native-svg";
import { useTheme, workspaceColor } from "../../theme";

const Blur = requireNativeView<ViewProps>("MailPresentation", "MailStatusBlurView");

export function StatusBackdrop() {
  const t = useTheme();
  const tint = useId().replace(/:/g, "");
  const accent = workspaceColor(t, "mail");
  return (
    <View
      pointerEvents="none"
      accessible={false}
      style={[StyleSheet.absoluteFill, { top: 0, bottom: -46 }]}
    >
      <Blur style={StyleSheet.absoluteFill} />
      <Svg
        width="100%"
        height="100%"
        style={StyleSheet.absoluteFill}
        preserveAspectRatio="none"
        viewBox="0 0 1 1"
      >
        <Defs>
          <LinearGradient id={tint} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={t.canvas} stopOpacity={0.32} />
            <Stop offset="0.75" stopColor={t.canvas} stopOpacity={0.29} />
            <Stop offset="0.91" stopColor={t.canvas} stopOpacity={0.09} />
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
