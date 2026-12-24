import { TextInput } from "react-native";
import { useTheme } from "../../theme";
export type DraftInputProps = {
  value: string;
  enabled: boolean;
  change(value: string): void;
  submit(): void;
  /** Who gets the message, on a page that names them. */
  name?: string | undefined;
};
export function DraftInput({ value, enabled, change, name }: DraftInputProps) {
  const t = useTheme();
  return (
    <TextInput
      accessibilityLabel={name ? `Message ${name}` : "Reply to your agent"}
      placeholder={name ? `Message ${name}` : "Reply to your agent…"}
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
        ...(name ? { fontSize: 16, lineHeight: 21 } : {}),
        paddingHorizontal: 8,
        paddingVertical: name ? 11 : 10,
      }}
    />
  );
}
