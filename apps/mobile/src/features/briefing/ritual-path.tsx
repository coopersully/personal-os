import type { RitualProgress, RitualStep } from "@personal-os/domain";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useReduceMotion } from "../../theme";
import { RitualDot, RitualOrb } from "./ritual-arc";
import { climbingPath } from "./ritual-geometry";
import type { RitualPalette } from "./ritual-palette";

const ORB = 34;
/** The screen's own side padding, taken back so the sun's glow is never cut off. */
const GUTTER = 22;

/**
 * A longer ritual shown whole: the sun climbs a winding path from the bottom, every step named and
 * tappable in any order. Tapping a finished step reopens it.
 */
export function RitualPath({
  steps,
  current,
  palette,
  onStep,
}: {
  steps: RitualProgress["steps"];
  current: RitualStep | null;
  palette: RitualPalette;
  onStep: (step: RitualStep, done: boolean) => void;
}) {
  const [viewport, setViewport] = useState(540);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const reduceMotion = useReduceMotion();
  const { height, line, points } = climbingPath(viewport, steps.length);
  const now = steps.findIndex(({ step }) => step.id === current?.id);
  const target = Math.max(0, (points[now]?.y ?? 0) - viewport * 0.6);
  const placed = useRef(false);
  useEffect(() => {
    // Open on the current step, then follow it up the path.
    scroll.current?.scrollTo?.({ y: target, animated: placed.current && !reduceMotion });
    placed.current = true;
  }, [target, reduceMotion]);
  return (
    <ScrollView
      ref={scroll}
      style={{ flex: 1, marginHorizontal: -GUTTER }}
      contentContainerStyle={{ height }}
      scrollEnabled={height > viewport}
      showsVerticalScrollIndicator={false}
      onLayout={({ nativeEvent }) => setViewport(nativeEvent.layout.height)}
    >
      <View
        pointerEvents="none"
        style={{ position: "absolute", top: 0, left: GUTTER, right: GUTTER, height }}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Svg width="100%" height={height}>
          <Path d={line} stroke={palette.track} strokeWidth={2.5} fill="none" />
        </Svg>
        {steps.map(({ step, done }, index) => {
          const point = points[index];
          if (!point) return null;
          if (index !== now)
            return (
              <RitualDot
                key={step.id}
                point={point}
                size={12}
                color={done ? palette.ink : palette.ahead}
              />
            );
          const halo = ORB * 1.45;
          return (
            <View
              key={step.id}
              style={{ position: "absolute", left: point.x - halo / 2, top: point.y - halo / 2 }}
            >
              <RitualOrb palette={palette} size={ORB} />
            </View>
          );
        })}
      </View>
      {steps.map(({ step, done }, index) => {
        const point = points[index];
        if (!point) return null;
        const active = index === now;
        return (
          <Pressable
            key={step.id}
            accessibilityRole="checkbox"
            accessibilityLabel={step.label}
            accessibilityState={{ checked: done, selected: active }}
            onPress={() => onStep(step, done)}
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              top: point.y - 26,
              height: 52,
              justifyContent: "center",
              paddingLeft: GUTTER + point.x + (active ? 38 : 24),
              paddingRight: GUTTER,
            }}
          >
            <Text
              numberOfLines={active ? 2 : 1}
              adjustsFontSizeToFit={active}
              maxFontSizeMultiplier={1.3}
              style={
                active
                  ? {
                      color: palette.ink,
                      fontSize: 28,
                      lineHeight: 31,
                      fontWeight: "700",
                      letterSpacing: -0.6,
                    }
                  : {
                      color: done ? palette.secondary : palette.ink,
                      fontSize: done ? 17 : 18,
                      fontWeight: done ? "400" : "500",
                    }
              }
            >
              {step.label}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
