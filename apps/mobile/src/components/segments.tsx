import { Pressable, Text, View } from "react-native";
import { radius, spacing, textStyle, touchTarget, useTheme } from "../theme";

/**
 * The one inline view switcher for workspace pages (Day, Week, Month; This month, Last month).
 * Selection is shown by the raised segment and ink text, never a workspace color.
 */
export function Segments<T extends string>({
  value,
  options,
  onChange,
  stretch = false,
}: {
  value: T;
  options: readonly T[];
  onChange: (value: T) => void;
  /** Fill the row's remaining width on one line instead of wrapping. */
  stretch?: boolean;
}) {
  const t = useTheme();
  return (
    <View
      style={{
        ...(stretch ? { flex: 1 } : { flexWrap: "wrap" }),
        flexDirection: "row",
        backgroundColor: t.surface,
        borderRadius: radius.panel,
        padding: spacing.xs,
        gap: spacing.xs,
      }}
    >
      {options.map((option) => {
        const selected = option === value;
        return (
          <Pressable
            key={option}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            aria-selected={selected}
            onPress={() => onChange(option)}
            style={{
              ...(stretch ? { flex: 1 } : { flexGrow: 1, paddingHorizontal: spacing.md }),
              minHeight: touchTarget,
              justifyContent: "center",
              alignItems: "center",
              borderRadius: radius.menu,
              backgroundColor: selected ? t.canvas : "transparent",
            }}
          >
            <Text
              // Names share one line of fixed width, so they stop growing before a word breaks.
              numberOfLines={1}
              maxFontSizeMultiplier={1.3}
              style={{
                ...textStyle.subheadline,
                fontWeight: "600",
                color: selected ? t.ink : t.secondary,
              }}
            >
              {option}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
