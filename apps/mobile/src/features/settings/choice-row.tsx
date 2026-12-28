import { Text, View } from "react-native";
import { RowPressable } from "../../components/row-pressable";
import { useTheme, withAlpha } from "../../theme";

/** One of a few answers that each need a sentence, with a round mark on the picked one. */
export function ChoiceRow({
  title,
  detail,
  checked,
  onPress,
}: {
  title: string;
  detail: string;
  checked: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <RowPressable
      accessibilityRole="radio"
      accessibilityLabel={title}
      accessibilityHint={detail}
      accessibilityState={{ checked }}
      aria-checked={checked}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: "row",
        gap: 12,
        paddingHorizontal: 16,
        paddingVertical: 14,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <View
        style={{
          width: 24,
          height: 24,
          borderRadius: 12,
          borderWidth: checked ? 7 : 2,
          borderColor: checked ? t.ink : withAlpha(t.ink, 0.22),
        }}
      />
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={{ color: t.ink, fontSize: 16, fontWeight: "600" }}>{title}</Text>
        <Text style={{ color: t.secondary, fontSize: 14, lineHeight: 19 }}>{detail}</Text>
      </View>
    </RowPressable>
  );
}
