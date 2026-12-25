import { useState } from "react";
import { Pressable, ScrollView, Text, useWindowDimensions, View } from "react-native";
import { radius, spacing, touchTarget, useTheme } from "../../theme";

export function SegmentedControl({
  label,
  options,
  value,
  disabled,
  onChange,
}: {
  label: string;
  options: readonly { id: string; label: string }[];
  value: string;
  disabled: boolean;
  onChange: (id: string) => void;
}) {
  const t = useTheme();
  const [width, setWidth] = useState(0);
  const { fontScale } = useWindowDimensions();
  const tabWidth =
    width && options.length <= 3 && options.every((option) => option.label.length <= 32)
      ? Math.max(76 * Math.min(fontScale, 1.6), (width - 2 * spacing.xs) / options.length)
      : undefined;
  return (
    <View
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={{ backgroundColor: t.canvas, borderRadius: radius.menu, overflow: "hidden" }}
    >
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ flexGrow: 1, padding: spacing.xs }}
      >
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel={label}
          style={{ flexGrow: 1, flexDirection: "row", alignItems: "stretch" }}
        >
          {options.map((option) => {
            const checked = option.id === value;
            return (
              <Pressable
                key={option.id}
                accessibilityRole="radio"
                accessibilityLabel={option.label}
                accessibilityState={{ checked, disabled }}
                disabled={disabled}
                onPress={() => onChange(option.id)}
                style={{
                  width: tabWidth,
                  flexGrow: 1,
                  justifyContent: "center",
                  alignItems: "center",
                  minHeight: touchTarget,
                  paddingHorizontal: spacing.xs,
                  borderRadius: radius.control,
                  backgroundColor: checked ? t.surface : t.canvas,
                }}
              >
                <Text
                  maxFontSizeMultiplier={1.6}
                  style={{
                    textAlign: "center",
                    fontSize: 14,
                    fontWeight: "600",
                    color: checked ? t.ink : t.secondary,
                  }}
                >
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}
