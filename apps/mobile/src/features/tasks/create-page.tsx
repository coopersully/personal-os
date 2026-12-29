import { router, Stack } from "expo-router";
import type { PropsWithChildren, ReactNode } from "react";
import { Pressable, ScrollView, Text, TextInput, type TextInputProps, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppToaster } from "../../components/app-toaster";
import { Chevron } from "../../components/chevron";
import { FormFeedback, usePressFeedback } from "../../components/feedback-places";
import { answering } from "../../components/feedback-store";
import { formSaveGap, useFormKeyboardOffset } from "../../components/forms/form-save";
import { HeaderCircle, headerTone } from "../../components/header-circle";
import { dragDismissMode } from "../../components/keyboard-dismiss";
import { KeyboardScrollView } from "../../components/keyboard-scroll-view";
import { useTheme } from "../../theme";
import { pageSide } from "./page-parts";

/** The name of what is being made, and the way out. */
export function CreateHeader({ title, onClose }: { title: string; onClose: () => void }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
      <Text
        accessibilityRole="header"
        maxFontSizeMultiplier={1.6}
        style={{ flex: 1, color: t.ink, fontSize: 20, fontWeight: "700" }}
      >
        {title}
      </Text>
      <HeaderCircle icon="cancel" label="Close" tone={headerTone(t, null)} onPress={onClose} />
    </View>
  );
}

/** The one button that makes the record, in the workspace's color. */
export function CreateButton({
  label,
  disabled,
  onPress,
}: {
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  const feedback = usePressFeedback(label);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled || feedback.busy, busy: feedback.busy }}
      aria-busy={feedback.busy}
      disabled={disabled || feedback.busy}
      onPress={feedback.press(onPress)}
      style={({ pressed }) => ({
        alignSelf: "flex-end",
        minHeight: 52,
        borderRadius: 26,
        paddingHorizontal: 24,
        justifyContent: "center",
        backgroundColor: t.tasks,
        opacity: disabled || feedback.busy ? 0.4 : pressed ? 0.8 : 1,
      })}
    >
      <Text maxFontSizeMultiplier={1.6} style={{ color: t.white, fontSize: 17, fontWeight: "600" }}>
        {feedback.label}
      </Text>
    </Pressable>
  );
}

/** A new record's page on iPhone: its title, the X, the form and one button. */
export function CreatePage({
  title,
  onClose,
  action,
  children,
}: PropsWithChildren<{
  title: string;
  onClose: () => void;
  action: { label: string; disabled: boolean; onPress: () => void };
}>) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const keyboard = useFormKeyboardOffset();
  const bottom = keyboard ? keyboard + formSaveGap : Math.max(insets.bottom, 20);
  return (
    <View style={{ flex: 1, backgroundColor: t.canvas }}>
      {/* `newRecordOptions` hides the bar: hiding it from in here would mount the sheet again. */}
      <Stack.Screen options={{ title }} />
      <View
        style={{
          paddingHorizontal: pageSide,
          // A link that opens it first has no sheet: it fills the screen, under the clock.
          paddingTop: router.canGoBack() ? 20 : Math.max(20, insets.top),
          paddingBottom: 6,
        }}
      >
        <CreateHeader title={title} onClose={onClose} />
      </View>
      <KeyboardScrollView
        automaticallyAdjustKeyboardInsets={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={dragDismissMode()}
        contentContainerStyle={{
          paddingHorizontal: pageSide,
          paddingTop: 8,
          paddingBottom: bottom + 52 + 24,
          gap: 14,
        }}
      >
        {children}
      </KeyboardScrollView>
      <View
        pointerEvents="box-none"
        style={{
          position: "absolute",
          left: 18,
          right: 18,
          bottom,
          alignItems: "flex-end",
        }}
      >
        <FormFeedback solid>
          {/* A button that waits is faint: the form under it must not show through. */}
          <View style={{ borderRadius: 26, backgroundColor: t.canvas }}>
            <CreateButton {...action} />
          </View>
        </FormFeedback>
      </View>
      <AppToaster editor />
    </View>
  );
}

export function FieldLabel({ label }: { label: string }) {
  const t = useTheme();
  return <Text style={{ color: t.secondary, fontSize: 14, fontWeight: "500" }}>{label}</Text>;
}

/** The first thing asked: large, with nothing around it. */
export function BigInput({ label, ...props }: TextInputProps & { label: string }) {
  const t = useTheme();
  return (
    <TextInput
      accessibilityLabel={label}
      placeholderTextColor={t.secondary}
      autoFocus
      multiline
      submitBehavior="blurAndSubmit"
      scrollEnabled={false}
      maxFontSizeMultiplier={1.6}
      {...props}
      onChangeText={answering(props.onChangeText)}
      style={{
        color: t.ink,
        fontSize: 28,
        fontWeight: "700",
        letterSpacing: -0.6,
        padding: 0,
        flexGrow: 1,
        flexShrink: 1,
      }}
    />
  );
}

/** A labelled line of text on its own surface. */
export function SurfaceInput({ label, ...props }: TextInputProps & { label: string }) {
  const t = useTheme();
  return (
    <View style={{ gap: 8 }}>
      <FieldLabel label={label} />
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={t.secondary}
        multiline
        scrollEnabled={false}
        {...props}
        style={{
          color: t.ink,
          fontSize: 16,
          minHeight: 46,
          paddingHorizontal: 16,
          paddingVertical: 13,
          borderRadius: 18,
          borderCurve: "continuous",
          backgroundColor: t.surface,
        }}
      />
    </View>
  );
}

/** Everything rare, closed until asked for. */
export function MoreLine({ onPress }: { onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="More options"
      accessibilityState={{ expanded: false }}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 44,
        flexDirection: "row",
        alignItems: "center",
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <Text style={{ flex: 1, color: t.secondary, fontSize: 16 }}>More options</Text>
      <Chevron direction="down" />
    </Pressable>
  );
}

/** Chips that run past the edge instead of growing the form. */
export function ChipStrip({ children }: { children: ReactNode }) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ gap: 8 }}
    >
      {children}
    </ScrollView>
  );
}
