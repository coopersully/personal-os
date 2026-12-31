import { useContext } from "react";
import { Pressable, Text } from "react-native";
import { spacing, useTheme, withAlpha } from "../theme";
import { InGroup } from "./forms/in-group";
import { Icon, type IconName } from "./icons";

/** Compact reversible filters; selection is conveyed by tint, weight and check. */
export function FilterChip({
  label,
  icon,
  selected,
  color,
  onPress,
  disabled = false,
}: {
  label: string;
  icon?: IconName;
  selected: boolean;
  color: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  const t = useTheme();
  // On a group's own surface a chip of the same color would read as loose, indented words.
  const rest = useContext(InGroup) ? withAlpha(t.ink, t.dark ? 0.12 : 0.07) : t.surface;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{
        minHeight: 44,
        borderRadius: 22,
        paddingHorizontal: 14,
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.sm,
        backgroundColor: selected ? `${color}22` : rest,
        opacity: disabled ? 0.4 : 1,
      }}
    >
      {icon && (
        <Icon name={icon} filled={selected} size={18} color={selected ? color : t.secondary} />
      )}
      <Text
        maxFontSizeMultiplier={2}
        style={{
          color: selected ? color : t.ink,
          fontSize: 14,
          fontWeight: selected ? "600" : "400",
        }}
      >
        {label}
      </Text>
      {selected && <Icon name="save" size={14} color={color} />}
    </Pressable>
  );
}
