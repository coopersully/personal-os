import { useEffect, useRef } from "react";
import { Text, TextInput, View } from "react-native";
import { spacing, useTheme } from "../../theme";
export type PlanningPickerProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  mode: "date" | "time";
  timeZone: string;
  optional?: boolean;
  disabled?: boolean;
  error?: string | undefined;
};
/** Web fallback; iOS resolves the native implementation. */
export function PlanningPicker({
  label,
  value,
  onChange,
  mode,
  disabled = false,
  error,
}: PlanningPickerProps) {
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;
  const t = useTheme();
  const field = useRef<React.ComponentRef<typeof TextInput>>(null);
  useEffect(() => {
    if (error) field.current?.focus();
  }, [error]);
  return (
    <View style={{ paddingHorizontal: spacing.lg, paddingVertical: spacing.md }}>
      <Text style={{ color: t.secondary }}>{label}</Text>
      <TextInput
        ref={field}
        accessibilityLabel={label}
        value={value}
        editable={!disabled}
        onChangeText={(next) => {
          if (!disabledRef.current) onChange(next);
        }}
        placeholder={mode === "date" ? "YYYY-MM-DD" : "HH:mm"}
        style={{ minHeight: 44, color: t.ink }}
      />
      {error && (
        <Text accessibilityRole="alert" style={{ color: t.destructive }}>
          {error}
        </Text>
      )}
    </View>
  );
}
