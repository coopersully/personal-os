import type { PropsWithChildren } from "react";
import { Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../../theme";
import { FormFeedback, usePressFeedback } from "../feedback-places";
import { formSaveGap, useFormKeyboardOffset } from "./form-save";

/** Room a page keeps free at its end so its last row clears the buttons over it. */
export const footSpace = 84;

/**
 * An iPhone page's buttons, at the bottom right and above an open keyboard: the quiet one first,
 * the one that does it last.
 */
export function FootButtons({ children }: PropsWithChildren) {
  const insets = useSafeAreaInsets();
  const keyboard = useFormKeyboardOffset();
  return (
    <View
      pointerEvents="box-none"
      style={{
        position: "absolute",
        left: 18,
        right: 18,
        bottom: keyboard ? keyboard + formSaveGap : Math.max(insets.bottom, 18),
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "flex-end",
        gap: 10,
      }}
    >
      <FormFeedback solid>{children}</FormFeedback>
    </View>
  );
}

/** Solid in `color`, or quiet when it has none. */
export function FootButton({
  label,
  color,
  ink = "#ffffff",
  disabled = false,
  onPress,
}: {
  label: string;
  color?: string;
  /** The words on `color`. */
  ink?: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  const feedback = usePressFeedback(label);
  return (
    // Opaque, so the page can't be read through a button that waits, with an edge that shows the
    // quiet one over cards of its own color.
    <View
      style={{
        borderRadius: 26,
        backgroundColor: t.canvas,
        ...(!color && { boxShadow: `0px 0px 0px 4px ${t.canvas}` }),
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: disabled || feedback.busy, busy: feedback.busy }}
        aria-busy={feedback.busy}
        disabled={disabled || feedback.busy}
        onPress={feedback.press(onPress)}
        style={({ pressed }) => ({
          minHeight: 52,
          paddingHorizontal: 24,
          paddingVertical: 8,
          borderRadius: 26,
          justifyContent: "center",
          backgroundColor: color ?? t.surface,
          opacity: disabled || feedback.busy ? 0.4 : pressed ? 0.8 : 1,
        })}
      >
        <Text
          maxFontSizeMultiplier={1.4}
          style={{ color: color ? ink : t.ink, fontSize: 17, fontWeight: "600" }}
        >
          {feedback.label}
        </Text>
      </Pressable>
    </View>
  );
}
