import { Pressable, Text, View } from "react-native";
import { ritualSheet } from "./ritual-palette";

export type RitualButton = {
  label: string;
  onPress: () => void;
  disabled?: boolean;
};

/** One bottom button. Quiet ones sit left of the main one, which is always bottom right. */
export function RitualAction({
  button: { label, onPress, disabled = false },
  main = false,
  fill = main ? ritualSheet.ink : ritualSheet.back,
  color = main ? ritualSheet.onInk : ritualSheet.ink,
  grow,
}: {
  button: RitualButton;
  main?: boolean;
  fill?: string;
  color?: string;
  grow?: number;
}) {
  const off = main && disabled;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        ...(grow ? { flex: grow } : {}),
        minHeight: 54,
        borderRadius: 27,
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: grow ? 12 : 26,
        backgroundColor: off ? ritualSheet.off : fill,
        opacity: pressed || (disabled && !main) ? 0.6 : 1,
      })}
    >
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        maxFontSizeMultiplier={1.4}
        style={{ color: off ? ritualSheet.onOff : color, fontSize: 17, fontWeight: "600" }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function RitualButtons({ quiet, main }: { quiet: RitualButton[]; main: RitualButton }) {
  return (
    <View style={{ flexDirection: "row", gap: 10 }}>
      {quiet.map((button) => (
        <RitualAction key={button.label} button={button} grow={1} />
      ))}
      <RitualAction button={main} main grow={quiet.length > 1 ? 1.2 : 1.7} />
    </View>
  );
}
