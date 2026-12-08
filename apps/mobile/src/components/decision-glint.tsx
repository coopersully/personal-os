import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  Easing,
  type SharedValue,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import Svg, { Rect } from "react-native-svg";

const AnimatedRect = Animated.createAnimatedComponent(Rect);

/** One slow, unbroken lap around the card. */
const LAP = 7000;
const STROKE = 1.5;
/** The glow is built from short slices whose strength follows a soft curve, read as one gradient. */
const SLICES = 16;
/** How much of the border the glow covers at once. */
const SPAN = 0.55;

/** Strength of slice `index`: zero at both tails, full in the middle, eased between. */
function sliceStrength(index: number) {
  const t = (index + 0.5) / SLICES;
  return Math.sin(Math.PI * t) ** 2;
}

type Shape = { x: number; y: number; width: number; height: number; corner: number };

function GlowSlice({
  shape,
  color,
  index,
  slice,
  perimeter,
  travel,
}: {
  shape: Shape;
  color: string;
  index: number;
  slice: number;
  perimeter: number;
  travel: SharedValue<number>;
}) {
  const props = useAnimatedProps(() => ({
    strokeDashoffset: -(travel.value * perimeter + index * slice),
  }));
  return (
    <AnimatedRect
      x={shape.x}
      y={shape.y}
      width={shape.width}
      height={shape.height}
      rx={shape.corner}
      fill="none"
      stroke={color}
      strokeOpacity={sliceStrength(index)}
      strokeWidth={STROKE + 0.5}
      // A hair of overlap hides the seams between slices.
      strokeDasharray={[slice + 0.6, perimeter - slice - 0.6]}
      animatedProps={props}
    />
  );
}

/**
 * The border every decision wears: a soft line in its workspace's color with a long, gently
 * fading glow that drifts around it without stopping. Place it as the last child of a card
 * that has the same corner radius; it draws over the card's edge and never takes touches.
 * Reduce Motion keeps the line and drops the glow.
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
  const slice = (perimeter * SPAN) / SLICES;
  const shape = { x: STROKE / 2, y: STROKE / 2, width, height, corner };
  useEffect(() => {
    if (reduced || !perimeter) return;
    travel.value = 0;
    travel.value = withRepeat(withTiming(1, { duration: LAP, easing: Easing.linear }), -1, false);
  }, [reduced, perimeter, travel]);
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
            x={shape.x}
            y={shape.y}
            width={width}
            height={height}
            rx={corner}
            fill="none"
            stroke={color}
            strokeOpacity={0.3}
            strokeWidth={STROKE}
          />
          {!reduced &&
            perimeter > 0 &&
            Array.from({ length: SLICES }, (_, index) => (
              <GlowSlice
                // biome-ignore lint/suspicious/noArrayIndexKey: slices are a fixed, ordered set.
                key={index}
                shape={shape}
                color={color}
                index={index}
                slice={slice}
                perimeter={perimeter}
                travel={travel}
              />
            ))}
        </Svg>
      )}
    </View>
  );
}
