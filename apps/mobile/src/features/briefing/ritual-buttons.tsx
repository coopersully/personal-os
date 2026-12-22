import { Pressable, Text, View } from "react-native";
import { GlassSurface } from "../../components/glass-surface";
import type { RitualPalette } from "./ritual-palette";

const HEIGHT = 54;

export type RitualButton = {
  label: string;
  onPress: () => void;
  disabled?: boolean;
};

function Label({ button, color }: { button: RitualButton; color: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={button.label}
      accessibilityState={{ disabled: !!button.disabled }}
      disabled={!!button.disabled}
      onPress={button.onPress}
      style={({ pressed }) => ({
        height: HEIGHT,
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: 12,
        opacity: button.disabled ? 0.45 : pressed ? 0.6 : 1,
      })}
    >
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        maxFontSizeMultiplier={1.4}
        style={{ color, fontSize: 17, fontWeight: "600" }}
      >
        {button.label}
      </Text>
    </Pressable>
  );
}

/** The bottom bar of an opened ritual: the quiet way out on the left, the next step on the right. */
export function RitualButtons({
  palette,
  secondary,
  primary,
}: {
  palette: RitualPalette;
  secondary?: RitualButton | undefined;
  primary: RitualButton;
}) {
  return (
    <View style={{ flexDirection: "row", gap: 10 }}>
      {secondary && (
        <GlassSurface
          onSky
          isInteractive
          colorScheme={palette.dark ? "dark" : "light"}
          style={{ flex: 1, height: HEIGHT, borderRadius: HEIGHT / 2, overflow: "hidden" }}
        >
          <Label button={secondary} color={palette.ink} />
        </GlassSurface>
      )}
      <View
        style={{
          flex: secondary ? 1.7 : 1,
          height: HEIGHT,
          borderRadius: HEIGHT / 2,
          backgroundColor: palette.button,
          overflow: "hidden",
        }}
      >
        <Label button={primary} color={palette.onButton} />
      </View>
    </View>
  );
}
