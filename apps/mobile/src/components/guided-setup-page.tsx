import { Stack } from "expo-router";
import type { PropsWithChildren } from "react";
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../theme";
import { GlassButton } from "./glass-button";
import { KeyboardScrollView } from "./keyboard-scroll-view";
import { SetupAvatar } from "./setup-avatar";
export function GuidedSetupPage({
  children,
  step,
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
  step: number;
  title: string;
  back?: (() => void) | undefined;
  backLabel?: string;
  /** The other way on, when there is one. */
  secondary?: () => void;
  secondaryLabel?: string;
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
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={{ flex: 1, backgroundColor: accent, paddingTop: insets.top }}
    >
      <Stack.Screen
        options={{ statusBarStyle: "dark", ...(hideHeader ? { headerShown: false } : {}) }}
      />
      <View
        testID="tour-header"
        style={[s.header, { paddingLeft: 20 + insets.left, paddingRight: 20 + insets.right }]}
      >
        {back && (
          <GlassButton
            label={backLabel}
            icon="chevron"
            style={{ transform: [{ rotate: "180deg" }] }}
            onPress={back}
          />
        )}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.brand}>nohmi</Text>
          <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit style={s.title}>
            {title}
          </Text>
        </View>
        <SetupAvatar step={step} />
      </View>
      <View style={[s.panel, { backgroundColor: t.canvas }]}>
        <KeyboardScrollView
          key={title}
          automaticallyAdjustKeyboardInsets={false}
          testID="tour-content"
          contentContainerStyle={{
            paddingTop: 20,
            paddingBottom: 20,
            paddingLeft: 20 + insets.left,
            paddingRight: 20 + insets.right,
          }}
        >
          {children}
        </KeyboardScrollView>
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
          {secondary && (
            <Pressable
              accessibilityRole="button"
              onPress={secondary}
              style={[s.control, { backgroundColor: t.surface }]}
            >
              <Text maxFontSizeMultiplier={1.6} style={[s.label, { color: t.ink }]}>
                {secondaryLabel}
              </Text>
            </Pressable>
          )}
          <Pressable
            accessibilityRole="button"
            onPress={next}
            disabled={disabled}
            accessibilityState={{ disabled }}
            style={[s.control, { backgroundColor: primaryColor, opacity: disabled ? 0.5 : 1 }]}
          >
            <Text maxFontSizeMultiplier={1.6} style={[s.label, { color: "white" }]}>
              {nextLabel}
            </Text>
          </Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}
const s = StyleSheet.create({
  header: {
    paddingVertical: 18,
    paddingHorizontal: 20,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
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
