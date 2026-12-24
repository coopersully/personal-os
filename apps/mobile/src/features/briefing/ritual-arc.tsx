import { useEffect, useState } from "react";
import { Animated, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useReduceMotion } from "../../theme";
import { arcEdge, arcPath, arcPoints, haloOf, type RitualPoint } from "./ritual-geometry";
import type { RitualPalette } from "./ritual-palette";

/** The sun or moon marking the current step. It has no label: the step's name is beside it. */
export function RitualOrb({ palette, size }: { palette: RitualPalette; size: number }) {
  const halo = haloOf(size);
  return (
    <View
      style={{
        width: halo,
        height: halo,
        borderRadius: halo / 2,
        backgroundColor: palette.halo,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <View
        style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: palette.orb }}
      />
    </View>
  );
}

export function RitualDot({
  point,
  size,
  color,
}: {
  point: RitualPoint;
  size: number;
  color: string;
}) {
  return (
    <View
      style={{
        position: "absolute",
        left: point.x - size / 2,
        top: point.y - size / 2,
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: color,
      }}
    />
  );
}

/**
 * How far along the ritual is, drawn as the sun (or moon) crossing the sky: a dot per step, solid
 * once done, with the orb at the current one. Decorative; the count beside it says the same.
 */
export function RitualArc({
  height,
  count,
  done,
  palette,
  orb,
  dot,
}: {
  height: number;
  count: number;
  done: number;
  palette: RitualPalette;
  orb: number;
  dot: number;
}) {
  const [width, setWidth] = useState<number | null>(null);
  const edge = arcEdge(orb);
  const points = arcPoints(width ?? 0, height, count, edge);
  const finished = done >= count;
  const at = Math.min(done, count - 1);
  const reduceMotion = useReduceMotion();
  const [position] = useState(() => new Animated.Value(at));
  useEffect(() => {
    if (reduceMotion) return position.setValue(at);
    Animated.spring(position, {
      toValue: at,
      useNativeDriver: true,
      damping: 18,
      stiffness: 120,
      mass: 1,
    }).start();
  }, [at, position, reduceMotion]);
  const along = (axis: "x" | "y"): Animated.AnimatedInterpolation<number> | number => {
    const values = points.map((point) => point[axis]);
    return values.length > 1
      ? position.interpolate({ inputRange: values.map((_, index) => index), outputRange: values })
      : (values[0] ?? 0);
  };
  const halo = haloOf(orb);
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
      style={{ height, alignSelf: "stretch" }}
    >
      {width !== null && (
        <Svg width={width} height={height} style={{ position: "absolute", overflow: "visible" }}>
          <Path
            d={arcPath(width, height, edge)}
            stroke={palette.track}
            strokeWidth={2}
            fill="none"
          />
        </Svg>
      )}
      {(width === null ? [] : points).map((point, index) =>
        !finished && index === at ? null : (
          <RitualDot
            // Steps never reorder on the arc: it counts how many are done.
            key={`${count}-${point.x}`}
            point={point}
            size={dot}
            color={index < done ? palette.ink : palette.ahead}
          />
        ),
      )}
      {width !== null && !finished && (
        <Animated.View
          // The native driver keeps the positions it was first given, so a new width or step count
          // needs a new view, or the orb stays on the old arc.
          key={`${width}-${count}`}
          style={{
            position: "absolute",
            left: -halo / 2,
            top: -halo / 2,
            transform: [{ translateX: along("x") }, { translateY: along("y") }],
          }}
        >
          <RitualOrb palette={palette} size={orb} />
        </Animated.View>
      )}
    </View>
  );
}
