import type { PropsWithChildren } from "react";
import { Pressable, Text } from "react-native";
import { usePressFeedback } from "../../components/feedback-places";
import { useTheme } from "../../theme";

export function PressableFade({
  label,
  height,
  disabled = false,
  onPress,
  children,
}: PropsWithChildren<{
  label: string;
  height: number;
  disabled?: boolean;
  onPress: () => void;
}>) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: height,
        paddingHorizontal: 12,
        alignItems: "center",
        justifyContent: "center",
        opacity: disabled ? 0.5 : pressed ? 0.6 : 1,
      })}
    >
      {children}
    </Pressable>
  );
}

/** A button at the foot of a setup page: ink for the way on, the page's surface for the other. */
export function FootButton({
  label,
  primary = false,
  disabled = false,
  onPress,
}: {
  label: string;
  primary?: boolean;
  disabled?: boolean;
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
        minHeight: 52,
        borderRadius: 26,
        paddingHorizontal: 24,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: primary ? t.ink : t.surface,
        opacity: disabled || feedback.busy ? 0.5 : pressed ? 0.6 : 1,
      })}
    >
      <Text
        maxFontSizeMultiplier={1.4}
        style={{ color: primary ? t.canvas : t.ink, fontSize: 17, fontWeight: "600" }}
      >
        {feedback.label}
      </Text>
    </Pressable>
  );
}
