import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import Svg, { Rect } from "react-native-svg";

const AnimatedRect = Animated.createAnimatedComponent(Rect);

/** One lap of the glint, then a rest, so it catches the eye without pulling at it. */
const LAP = 2600;
const REST = 2200;
const STROKE = 1.5;

/**
 * The border every decision wears: a steady line in its workspace's color, with a short bright
 * glint that travels around it now and then. Place it as the last child of a card that has
 * the same corner radius; it draws over the card's edge and never takes touches.
 * Reduce Motion keeps the line and drops the glint.
 */
export function DecisionGlint({ color, radius }: { color: string; radius: number }) {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const reduced = useReducedMotion();
  const travel = useSharedValue(0);
  const width = size ? Math.max(0, size.width - STROKE) : 0;
  const height = size ? Math.max(0, size.height - STROKE) : 0;
  const corner = Math.min(radius, width / 2, height / 2);
  // A rounded rectangle's perimeter: straight sides plus one full circle of corner.
  const perimeter = 2 * (width + height - 4 * corner) + 2 * Math.PI * corner;
  const glint = Math.min(90, perimeter / 5);
  useEffect(() => {
    if (reduced || !perimeter) return;
    travel.value = 0;
    travel.value = withRepeat(
      withDelay(REST, withTiming(1, { duration: LAP, easing: Easing.inOut(Easing.quad) })),
      -1,
      false,
    );
  }, [reduced, perimeter, travel]);
  const glintProps = useAnimatedProps(() => ({
    strokeDashoffset: -travel.value * perimeter,
    // Fade in and out at the ends of the lap, so the glint never pops at the start corner.
    strokeOpacity: Math.min(1, travel.value * 6, (1 - travel.value) * 6),
  }));
  return (
    <View
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      onLayout={(event) => {
        const { width: w, height: h } = event.nativeEvent.layout;
        setSize((current) =>
          current && current.width === w && current.height === h
            ? current
            : { width: w, height: h },
        );
      }}
    >
      {size && (
        <Svg width={size.width} height={size.height}>
          <Rect
            x={STROKE / 2}
            y={STROKE / 2}
            width={width}
            height={height}
            rx={corner}
            fill="none"
            stroke={color}
            strokeOpacity={0.55}
            strokeWidth={STROKE}
          />
          {!reduced && (
            <AnimatedRect
              x={STROKE / 2}
              y={STROKE / 2}
              width={width}
              height={height}
              rx={corner}
              fill="none"
              stroke={color}
              strokeWidth={STROKE + 1}
              strokeLinecap="round"
              strokeDasharray={[glint, perimeter]}
              animatedProps={glintProps}
            />
          )}
        </Svg>
      )}
    </View>
  );
}
