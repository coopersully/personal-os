import { LinearGradient } from "expo-linear-gradient";
import { type PropsWithChildren, useId } from "react";
import { ScrollView, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Path } from "react-native-svg";
import { usePressFeedback } from "../../components/feedback-places";
import { GlassSurface } from "../../components/glass-surface";
import { PressableFade } from "./setup-buttons";

/** The two skies setup opens and ends in. They are the same in light and dark appearance. */
export const setupSky = {
  dawn: { colors: ["#adabe6", "#fedab5"], ink: "#202024", quiet: "#393c49", orb: "#ff8a2b" },
  day: { colors: ["#9bc8e5", "#c3dff0"], ink: "#202024", quiet: "#33424f", orb: "#ffb62e" },
} as const;
export type SetupSkyName = keyof typeof setupSky;

/** A full-screen sky with its words and buttons at the bottom. It scrolls when the words are large. */
export function SetupSky({ sky, children }: PropsWithChildren<{ sky: SetupSkyName }>) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const { colors } = setupSky[sky];
  return (
    <LinearGradient colors={[...colors]} style={{ flex: 1 }}>
      <ScrollView
        bounces={false}
        contentContainerStyle={{
          flexGrow: 1,
          paddingTop: Math.max(insets.top + 12, Math.min(90, height * 0.107)),
          paddingBottom: Math.max(insets.bottom, 34),
          paddingLeft: 22 + insets.left,
          paddingRight: 22 + insets.right,
        }}
      >
        {children}
      </ScrollView>
    </LinearGradient>
  );
}

/**
 * Each drawing's box holds its whole sun, halo included, because iOS cuts an svg off at its box
 * whatever `overflow` says.
 */
export const arcs = {
  /** The sun at the top, halfway through its day. */
  dawn: {
    top: -14,
    width: 346,
    height: 184,
    path: "M8 160 Q173 -83.5 338 160",
    dots: [
      { x: 21, y: 141 },
      { x: 97, y: 64 },
      { x: 249, y: 64, ahead: true },
      { x: 325, y: 141, ahead: true },
    ],
    sun: { x: 173, y: 38, r: 32, halo: 46 },
  },
  /** Every step behind it. */
  day: {
    top: 0,
    width: 346,
    height: 212,
    path: "M8 180 Q156 -94.5 304 180",
    dots: [
      { x: 20, y: 159 },
      { x: 111, y: 56 },
      { x: 201, y: 56 },
    ],
    sun: { x: 292, y: 159, r: 34, halo: 49 },
  },
} as const;

/** The sun crossing the sky. Decorative: the words under it say what matters. */
export function SetupArc({ sky }: { sky: SetupSkyName }) {
  const key = useId();
  const { top, width, height, path, dots, sun } = arcs[sky];
  const { ink, orb } = setupSky[sky];
  return (
    <View
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: "100%", maxWidth: width, aspectRatio: width / height, alignSelf: "center" }}
    >
      <Svg width="100%" height="100%" viewBox={`0 ${top} ${width} ${height}`}>
        <Path d={path} fill="none" stroke={ink} strokeOpacity={0.2} strokeWidth={2} />
        {dots.map((dot) => (
          <Circle
            key={`${key}-${dot.x}`}
            cx={dot.x}
            cy={dot.y}
            r={6}
            fill={ink}
            fillOpacity={"ahead" in dot ? 0.42 : 1}
          />
        ))}
        <Circle cx={sun.x} cy={sun.y} r={sun.halo} fill={orb} fillOpacity={0.28} />
        <Circle cx={sun.x} cy={sun.y} r={sun.r} fill={orb} />
      </Svg>
    </View>
  );
}

/** A button on a setup sky: solid ink for the way on, glass for the other one. */
export function SkyButton({
  label,
  glass = false,
  grow,
  onPress,
}: {
  label: string;
  glass?: boolean;
  /** Its share of a row. Left out, it takes the full width. */
  grow?: number;
  onPress: () => void;
}) {
  const feedback = usePressFeedback(label);
  const words = (
    <PressableFade
      label={label}
      disabled={feedback.busy}
      onPress={feedback.press(onPress)}
      height={54}
    >
      <Text
        maxFontSizeMultiplier={1.4}
        style={{
          color: glass ? "#202024" : "#ffffff",
          fontSize: 17,
          fontWeight: "600",
          textAlign: "center",
        }}
      >
        {feedback.label}
      </Text>
    </PressableFade>
  );
  const shape = {
    borderRadius: 27,
    overflow: "hidden" as const,
    ...(grow ? { flexGrow: grow, flexBasis: 0 } : {}),
  };
  return glass ? (
    <GlassSurface isInteractive onSky colorScheme="light" style={shape}>
      {words}
    </GlassSurface>
  ) : (
    <View style={{ ...shape, backgroundColor: "#202024" }}>{words}</View>
  );
}
