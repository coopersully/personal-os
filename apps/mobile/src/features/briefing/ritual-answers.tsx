import { Pressable, Text, View } from "react-native";
import { GlassSurface } from "../../components/glass-surface";
import type { RitualPalette } from "./ritual-palette";

export type RitualAnswerOption = { id: string; title: string; detail?: string | null };

/** Answers as full-width glass rows; the chosen one is solid. */
export function RitualAnswerList({
  palette,
  options,
  chosen,
  onChoose,
}: {
  palette: RitualPalette;
  options: readonly RitualAnswerOption[];
  chosen: string | null;
  onChoose: (id: string) => void;
}) {
  return (
    <View accessibilityRole="radiogroup" style={{ gap: 8 }}>
      {options.map(({ id, title, detail }) => {
        const on = id === chosen;
        const row = (
          <Pressable
            key={id}
            accessibilityRole="radio"
            accessibilityLabel={[title, detail].filter(Boolean).join(", ")}
            accessibilityState={{ checked: on }}
            onPress={() => onChoose(id)}
            style={{
              minHeight: detail ? 74 : 58,
              justifyContent: "center",
              paddingHorizontal: 20,
              paddingVertical: 12,
            }}
          >
            <Text
              style={{
                color: on ? palette.onButton : palette.ink,
                fontSize: 19,
                fontWeight: "600",
              }}
            >
              {title}
            </Text>
            {!!detail && (
              <Text style={{ color: on ? palette.onButton : palette.secondary, fontSize: 15 }}>
                {detail}
              </Text>
            )}
          </Pressable>
        );
        const shape = { borderRadius: 24, overflow: "hidden" } as const;
        return on ? (
          <View key={id} style={{ ...shape, backgroundColor: palette.button }}>
            {row}
          </View>
        ) : (
          <GlassSurface onSky key={id} colorScheme={palette.dark ? "dark" : "light"} style={shape}>
            {row}
          </GlassSurface>
        );
      })}
    </View>
  );
}
