import { Stack } from "expo-router";
import { type PropsWithChildren, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppToaster } from "../../components/app-toaster";
import { Chevron } from "../../components/chevron";
import { FootButton, FootButtons, footSpace } from "../../components/forms/foot-buttons";
import { formSaveGap, useFormKeyboardOffset } from "../../components/forms/form-save";
import { Icon } from "../../components/icons";
import { dragDismissMode } from "../../components/keyboard-dismiss";
import { KeyboardScrollView } from "../../components/keyboard-scroll-view";
import { useTheme } from "../../theme";
import { CreateHeader } from "../tasks/create-page";

/** A new money record on iPhone: its title, the X, the form and one green button. */
export function MoneyCreatePage({
  title,
  onClose,
  action,
  sheet = false,
  children,
}: PropsWithChildren<{
  title: string;
  onClose: () => void;
  action: { label: string; disabled: boolean; onPress: () => void };
  /** Inside a modal of its own, which has no stack header to hide. */
  sheet?: boolean;
}>) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const keyboard = useFormKeyboardOffset();
  return (
    <View style={{ flex: 1, backgroundColor: t.canvas }}>
      {!sheet && <Stack.Screen options={{ title, headerShown: false }} />}
      <View
        style={{
          paddingHorizontal: 18,
          // Pushed over the whole screen it keeps clear of the status bar itself.
          paddingTop: sheet ? 20 : Math.max(20, insets.top),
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
          paddingHorizontal: 18,
          paddingTop: 8,
          paddingBottom: (keyboard ? keyboard + formSaveGap : insets.bottom) + footSpace,
          gap: 14,
        }}
      >
        {children}
      </KeyboardScrollView>
      <FootButtons>
        <FootButton {...action} color={t.finances} />
      </FootButtons>
      <AppToaster editor />
    </View>
  );
}

/** The same page before its form can be shown: what it waits for, and still the way out. */
export function MoneyCreateWaiting({
  title,
  onClose,
  children,
}: PropsWithChildren<{ title: string; onClose: () => void }>) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: t.canvas,
        paddingHorizontal: 18,
        paddingTop: Math.max(20, insets.top),
        gap: 14,
      }}
    >
      <Stack.Screen options={{ title, headerShown: false }} />
      <CreateHeader title={title} onClose={onClose} />
      {children}
    </View>
  );
}

/** The amount under a finger that is `x` points along a bar `width` wide. */
export const amountAt = (x: number, width: number, max: number, step: number) =>
  Math.max(0, Math.min(max, Math.round(((x / Math.max(1, width)) * max) / step) * step));

/** A surface that a finger drags to an amount. VoiceOver steps it up and down. */
export function AmountDrag({
  label,
  value,
  words,
  max,
  step = 10,
  disabled = false,
  onChange,
  onDone,
  children,
}: PropsWithChildren<{
  label: string;
  /** Whole dollars, like `max` and `step`. */
  value: number;
  words: string;
  max: number;
  step?: number;
  disabled?: boolean;
  onChange: (value: number) => void;
  /** The finger lifted. */
  onDone?: () => void;
}>) {
  const [width, setWidth] = useState(0);
  const touch = useRef({ x: 0, y: 0 });
  const before = useRef(value);
  const move = (x: number) => {
    const next = amountAt(x, width, max, step);
    if (width && !disabled && next !== value) onChange(next);
  };
  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ text: words }}
      accessibilityState={{ disabled }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={({ nativeEvent }) => {
        const change = nativeEvent.actionName === "increment" ? step : -step;
        if (!disabled) onChange(Math.max(0, Math.min(max, value + change)));
      }}
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
      // Only a sideways move is a drag, so the page still scrolls under the finger.
      onTouchStart={({ nativeEvent: { pageX, pageY } }) => {
        touch.current = { x: pageX, y: pageY };
      }}
      onMoveShouldSetResponder={({ nativeEvent: { pageX, pageY } }) => {
        const across = Math.abs(pageX - touch.current.x);
        return !disabled && across > 8 && across > Math.abs(pageY - touch.current.y);
      }}
      onResponderGrant={() => {
        before.current = value;
      }}
      onResponderTerminationRequest={() => true}
      // The page took the finger to scroll, so nothing was chosen.
      onResponderTerminate={() => {
        if (value !== before.current) onChange(before.current);
        onDone?.();
      }}
      onResponderMove={({ nativeEvent }) => move(nativeEvent.locationX)}
      onResponderRelease={onDone}
      hitSlop={{ top: 8, bottom: 8 }}
    >
      {/* A child that took the touch itself would measure it from its own edge. */}
      <View pointerEvents="none">{children}</View>
    </View>
  );
}

/** One quiet line that opens the part of the form it names. */
export function DiscloseLine({ label, onPress }: { label: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ expanded: false }}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 44,
        flexDirection: "row",
        alignItems: "center",
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <Text style={{ flex: 1, color: t.secondary, fontSize: 16 }}>{label}</Text>
      <Chevron direction="down" />
    </Pressable>
  );
}

/** − or + beside an amount. */
export function StepButton({
  icon,
  label,
  disabled,
  onPress,
}: {
  icon: "minus" | "add";
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        width: 44,
        height: 44,
        borderRadius: 22,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: t.surface,
        opacity: disabled ? 0.4 : pressed ? 0.6 : 1,
      })}
    >
      {icon === "add" ? (
        <Icon name="add" size={18} color={t.ink} />
      ) : (
        <View style={{ width: 13, height: 2, borderRadius: 1, backgroundColor: t.ink }} />
      )}
    </Pressable>
  );
}
