import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import { useTheme } from "../theme";

/** Strips that step the card into the page: a fade with no gradient dependency. */
const fadeSteps = 12;

/**
 * A decision wherever it is not open: the real card, cropped to `height` and fading into the
 * page, so it reads as a glimpse rather than something to answer in place. The whole glimpse is
 * one button that opens the decision where it can be answered.
 */
export function DecisionPeek({
  label,
  hint,
  height,
  onPress,
  children,
}: {
  label: string;
  hint: string;
  height: number;
  onPress: () => void;
  children: ReactNode;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      onPress={onPress}
      style={{ height, overflow: "hidden" }}
    >
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {children}
      </View>
      <View
        pointerEvents="none"
        style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: fadeSteps * 6 }}
      >
        {Array.from({ length: fadeSteps }, (_, step) => (
          <View
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed strips that never reorder
            key={step}
            style={{
              height: 6,
              backgroundColor: t.canvas,
              opacity: ((step + 1) / fadeSteps) ** 1.6,
            }}
          />
        ))}
      </View>
    </Pressable>
  );
}
