import { Pressable, Text, View } from "react-native";
import { useTheme, withAlpha } from "../../theme";
import { answering } from "../feedback-store";
import { Icon } from "../icons";
import { SettingLabel } from "../settings-row-content";
import { type EnumChoiceProps, fieldIcon } from "./enum-choice-label";
import { formRow } from "./form-row";

/** A row with two fixed values, both in sight, so one tap changes it. */
export function PairChoice({
  label,
  accessibilityLabel = label,
  value,
  options,
  onChange,
  disabled = false,
  icon,
}: EnumChoiceProps) {
  const t = useTheme();
  const glyph = fieldIcon(label, icon);
  return (
    // Long words or large text move the choice under its label.
    <View style={{ ...formRow, flexWrap: "wrap", rowGap: 8 }}>
      <View style={{ flexGrow: 1, flexDirection: "row", alignItems: "center", gap: formRow.gap }}>
        {glyph && <Icon name={glyph} color={t.secondary} size={22} />}
        <SettingLabel style={{ flexBasis: "auto" }}>{label}</SettingLabel>
      </View>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={accessibilityLabel}
        style={{
          flexDirection: "row",
          // On a line of its own it still ends where every other row's value ends.
          marginLeft: "auto",
          padding: 3,
          borderRadius: 11,
          borderCurve: "continuous",
          backgroundColor: withAlpha(t.ink, t.dark ? 0.12 : 0.07),
          opacity: disabled ? 0.4 : 1,
        }}
      >
        {options.map((option) => {
          const checked = option.value === value;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="radio"
              accessibilityLabel={option.label}
              accessibilityState={{ checked, disabled }}
              disabled={disabled}
              hitSlop={{ top: 9, bottom: 9 }}
              onPress={() => {
                if (!checked) answering(onChange)(option.value);
              }}
              style={({ pressed }) => ({
                minHeight: 28,
                paddingHorizontal: 12,
                justifyContent: "center",
                borderRadius: 8,
                borderCurve: "continuous",
                opacity: pressed && !checked ? 0.6 : 1,
                ...(checked && {
                  backgroundColor: t.dark ? withAlpha(t.ink, 0.2) : t.canvas,
                  boxShadow: "0px 1px 3px rgba(0,0,0,0.14)",
                }),
              })}
            >
              <Text
                maxFontSizeMultiplier={1.6}
                style={{
                  color: checked ? t.ink : t.secondary,
                  fontSize: 14,
                  fontWeight: "600",
                }}
              >
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
