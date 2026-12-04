import { Stack } from "expo-router";
import type { PropsWithChildren } from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import orb from "../../assets/welcome-orb.png";
import { useTheme } from "../theme";
import { GlassButton } from "./glass-button";
export function GuidedSetupPage({
  children,
  title,
  back,
  backLabel = "Back",
  secondary,
  secondaryLabel,
  next,
  nextLabel,
  disabled = false,
  accent = "#56baff",
  primaryColor = "#005be6",
  hideHeader = false,
}: PropsWithChildren<{
  title: string;
  back?: (() => void) | undefined;
  backLabel?: string;
  secondary: () => void;
  secondaryLabel: string;
  next: () => void;
  nextLabel: string;
  disabled?: boolean;
  accent?: string;
  primaryColor?: string;
  hideHeader?: boolean;
}>) {
  const t = useTheme(),
    insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: accent, paddingTop: insets.top }}>
      <Stack.Screen
        options={{ statusBarStyle: "dark", ...(hideHeader ? { headerShown: false } : {}) }}
      />
      <View
        testID="tour-header"
        style={[s.header, { paddingLeft: 20 + insets.left, paddingRight: 20 + insets.right }]}
      >
        <Image accessible={false} source={orb} style={s.orb} />
        {back && (
          <GlassButton
            label={backLabel}
            icon="chevron"
            style={{ transform: [{ rotate: "180deg" }] }}
            onPress={back}
          />
        )}
        <View style={{ flex: 1 }}>
          <Text style={s.brand}>nohmi</Text>
          <Text accessibilityRole="header" style={s.title}>
            {title}
          </Text>
        </View>
      </View>
      <View style={[s.panel, { backgroundColor: t.canvas }]}>
        <ScrollView
          key={title}
          testID="tour-content"
          contentContainerStyle={{
            paddingTop: 20,
            paddingBottom: 20,
            paddingLeft: 20 + insets.left,
            paddingRight: 20 + insets.right,
          }}
        >
          {children}
        </ScrollView>
        <View
          testID="tour-footer"
          style={[
            s.footer,
            {
              borderTopColor: t.line,
              paddingLeft: 20 + insets.left,
              paddingRight: 20 + insets.right,
              paddingBottom: Math.max(insets.bottom, 14),
            },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            onPress={secondary}
            style={[s.control, { backgroundColor: t.surface }]}
          >
            <Text style={[s.label, { color: t.ink }]}>{secondaryLabel}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={next}
            disabled={disabled}
            accessibilityState={{ disabled }}
            style={[s.control, { backgroundColor: primaryColor, opacity: disabled ? 0.5 : 1 }]}
          >
            <Text style={[s.label, { color: "white" }]}>{nextLabel}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}
const s = StyleSheet.create({
  header: {
    paddingVertical: 18,
    paddingHorizontal: 20,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    overflow: "hidden",
  },
  orb: { position: "absolute", right: 0, bottom: -40, width: 110, height: 110 },
  brand: { color: "#244760", fontSize: 14, fontWeight: "700" },
  title: { fontSize: 26, color: "#102d46", fontWeight: "700", letterSpacing: -0.8 },
  panel: { flex: 1, borderTopLeftRadius: 28, borderTopRightRadius: 28, overflow: "hidden" },
  footer: {
    paddingHorizontal: 20,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 12,
  },
  control: {
    flex: 1,
    minHeight: 50,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 26,
    padding: 8,
  },
  label: { fontSize: 16, fontWeight: "600", textAlign: "center" },
});
