import { useState } from "react";
import { Image, type ImageSourcePropType, Pressable, Text, View } from "react-native";

export function SetupIllustration({
  source,
  label,
  ratio,
  highlights,
  focusBottom = false,
}: {
  source: ImageSourcePropType;
  label: string;
  ratio: number;
  focusBottom?: boolean;
  highlights: { top: number; height: number }[];
}) {
  const [expanded, setExpanded] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={expanded ? "Collapse screenshot" : "Expand full screenshot"}
      accessibilityState={{ expanded }}
      onPress={() => setExpanded(!expanded)}
      style={{
        marginHorizontal: 12,
        marginBottom: 4,
        borderRadius: 14,
        overflow: "hidden",
        aspectRatio: expanded ? ratio : 2.5,
        backgroundColor: "#faf9f6",
      }}
    >
      <View
        style={{
          width: "100%",
          aspectRatio: ratio,
          ...(!expanded && focusBottom ? { position: "absolute" as const, bottom: 0 } : {}),
        }}
      >
        <Image
          accessible={false}
          source={source}
          resizeMode="contain"
          style={{ width: "100%", height: "100%" }}
        />
        {highlights.map((box) => (
          <View
            key={box.top}
            pointerEvents="none"
            style={{
              position: "absolute",
              left: "1.6%",
              right: "2.5%",
              top: `${box.top}%`,
              height: `${box.height}%`,
              borderRadius: 6,
              borderColor: "#0064c8",
              borderWidth: 2,
            }}
          />
        ))}
      </View>
      <Text
        accessible={false}
        style={{
          position: "absolute",
          top: 6,
          right: 8,
          color: "#273642",
          backgroundColor: "#eef1f5",
          borderRadius: 7,
          overflow: "hidden",
          paddingHorizontal: 7,
          paddingVertical: 3,
          fontSize: 11,
          fontWeight: "600",
        }}
      >
        {expanded ? "collapse" : "enlarge"}
      </Text>
    </Pressable>
  );
}
