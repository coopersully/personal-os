import { TextInput } from "react-native";
import { useTheme } from "../../theme";
export type DraftInputProps = {
  value: string;
  enabled: boolean;
  change(value: string): void;
  submit(): void;
};
export function DraftInput({ value, enabled, change }: DraftInputProps) {
  const t = useTheme();
  return (
    <TextInput
      accessibilityLabel="Reply to your agent"
      placeholder="Reply to your agent…"
      placeholderTextColor={t.secondary}
      multiline
      maxLength={1600}
      editable={enabled}
      value={value}
      onChangeText={change}
      style={{
        flex: 1,
        minWidth: 0,
        minHeight: 44,
        maxHeight: 128,
        color: t.ink,
        paddingHorizontal: 8,
        paddingVertical: 10,
      }}
    />
  );
}
