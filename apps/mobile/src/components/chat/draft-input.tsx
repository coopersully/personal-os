import { TextInput } from "react-native";
import { useTheme } from "../../theme";
export type DraftInputProps = {
  value: string;
  enabled: boolean;
  maxLength: number;
  /** Who gets the message, to a screen reader. */
  label: string;
  hint: string;
  change(value: string): void;
  submit(): void;
};
export function DraftInput({ value, enabled, maxLength, label, hint, change }: DraftInputProps) {
  const t = useTheme();
  return (
    <TextInput
      accessibilityLabel={label}
      placeholder={hint}
      placeholderTextColor={t.secondary}
      multiline
      maxLength={maxLength}
      editable={enabled}
      value={value}
      onChangeText={change}
      style={{
        flex: 1,
        minWidth: 0,
        minHeight: 44,
        maxHeight: 128,
        color: t.ink,
        fontSize: 16,
        lineHeight: 21,
        paddingHorizontal: 8,
        // A multiline field centers one line only through equal insets.
        paddingVertical: 11,
        textAlignVertical: "top",
      }}
    />
  );
}
