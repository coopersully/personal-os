import { useEffect, useRef, useState } from "react";
import { Animated, View } from "react-native";
import Svg, {
  Circle,
  Defs,
  G,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
} from "react-native-svg";
import { motionIsStill, playMotion, settle } from "../../components/motion";
import { motion } from "../../theme";
import { moonPath, sceneHills, scenePage, starLine, stars, sunHeight } from "./ritual-geometry";
import { type RitualPhase, ritualPalette, ritualSheet } from "./ritual-palette";

/** Moves to a new amount when it changes, and starts at the amount it is first given. */
export function useGlide(target: number) {
  const [at, setAt] = useState(target);
  const shown = useRef(target);
  useEffect(() => {
    const move = (value: number) => {
      shown.current = value;
      setAt(value);
    };
    if (shown.current === target) return;
    if (motionIsStill()) return move(target);
    const value = new Animated.Value(shown.current);
    const listener = value.addListener((state) => move(state.value));
    const stop = playMotion(
      Animated.timing(value, {
        toValue: target,
        duration: motion.fill,
        easing: settle,
        // The drawing is made again for each frame, so the value has to be read here.
        useNativeDriver: false,
      }),
      () => move(target),
    );
    return () => {
      value.removeListener(listener);
      stop();
    };
  }, [target]);
  return at;
}

const faint = [
  [24, 76, 1],
  [70, 238, 1.2],
  [118, 60, 1],
  [168, 96, 1.3],
  [40, 266, 1],
  [140, 240, 1],
  [366, 96, 1.1],
  [206, 58, 1],
  [290, 64, 1.2],
] as const;

/**
 * The hills an opened ritual happens on. In the morning the sun rises with how much is done, not
 * with which step comes next. In the evening each finished step lights a star. The words beside it
 * always say the same, so it has no label.
 */
export function RitualScene({
  phase,
  done,
  total,
  width,
  height,
  card = false,
}: {
  phase: RitualPhase;
  done: number;
  total: number;
  width: number;
  height: number;
  /** The low, wide crop on Today's card. */
  card?: boolean;
}) {
  const p = ritualPalette(phase);
  const lit = useGlide(done);
  // The card shows the band around the horizon, so its sun and stars sit lower.
  const top = card ? 130 : 0;
  const band = card ? 178 : scenePage.height;
  const sx = width / scenePage.width;
  const sy = height / band;
  const px = (x: number) => x * sx;
  const py = (y: number) => (y - top) * sy;
  const sunY = card ? 262 - 74 * (total ? lit / total : 0) : sunHeight(total ? lit / total : 0);
  const starY = (y: number) => (card ? 138 + (y - 100) * 0.5 : y);
  // The card's title is wide, so its stars keep to the right third.
  const starX = card ? 0.7 : 1;
  const starPx = (x: number) => px(card ? 113 + x * starX : x);
  const id = card ? "ritual-card" : "ritual";
  const radius = card ? 27 : 38;
  const reached = Math.floor(lit);
  return (
    <View
      pointerEvents="none"
      style={{ position: "absolute", top: 0, left: 0, width, height, overflow: "hidden" }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Svg width={width} height={height}>
        <Defs>
          <LinearGradient id={`${id}-sky`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={p.top} />
            <Stop offset={card ? 0.35 : 0.2} stopColor={p.middle} />
            <Stop offset={card ? 0.8 : 0.42} stopColor={p.bottom} />
          </LinearGradient>
          <LinearGradient id={`${id}-ground`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={p.hills[2]} />
            <Stop offset="1" stopColor={p.ground} />
          </LinearGradient>
          <RadialGradient id={`${id}-glow`}>
            <Stop offset="0" stopColor={p.light} stopOpacity={0.95} />
            <Stop offset="0.35" stopColor={p.glow} stopOpacity={0.45} />
            <Stop offset="1" stopColor={p.glow} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width={width} height={height} fill={`url(#${id}-sky)`} />
        {phase === "morning" ? (
          <>
            <Circle
              cx={px(card ? 314 : 300)}
              cy={py(sunY)}
              r={radius * 3}
              fill={`url(#${id}-glow)`}
            />
            <Circle cx={px(card ? 314 : 300)} cy={py(sunY)} r={radius} fill={p.light} />
          </>
        ) : (
          <>
            {!card &&
              faint.map(([x, y, r]) => (
                <Circle key={`${x}-${y}`} cx={px(x)} cy={py(y)} r={r} fill={p.ink} opacity={0.45} />
              ))}
            {reached > 1 && (
              <G
                transform={`translate(${starPx(0)} ${py(starY(0))}) scale(${sx * starX} ${sy * (card ? 0.5 : 1)})`}
              >
                <Path
                  d={starLine(reached)}
                  fill="none"
                  stroke={p.light}
                  strokeWidth={1.3}
                  opacity={0.6}
                />
              </G>
            )}
            {stars.slice(0, total).map(({ x, y }, index) => {
              const on = Math.min(1, Math.max(0, lit - index));
              return (
                <G key={`${x}-${y}`} opacity={0.55 + 0.45 * on}>
                  {on > 0 && (
                    <Circle
                      cx={starPx(x)}
                      cy={py(starY(y))}
                      r={22 * on}
                      fill={`url(#${id}-glow)`}
                    />
                  )}
                  <Circle cx={starPx(x)} cy={py(starY(y))} r={2.2 + 2.3 * on} fill={p.light} />
                </G>
              );
            })}
          </>
        )}
        <G transform={`translate(0 ${-top * sy}) scale(${sx} ${sy})`}>
          {card ? (
            <>
              <Path d="M0 262C60 236 112 262 168 250S286 218 390 244V844H0Z" fill={p.hills[1]} />
              <Path d="M0 284C54 262 150 274 214 264S330 258 390 274V844H0Z" fill={p.hills[2]} />
            </>
          ) : (
            sceneHills.map((path, index) => (
              <Path key={path} d={path} fill={index < 2 ? p.hills[index] : `url(#${id}-ground)`} />
            ))
          )}
        </G>
      </Svg>
    </View>
  );
}

/** A moon as full as the rating, from 1 to 5. The word under it says the same. */
export const RatingMoon = ({ rating }: { rating: number }) => (
  <Svg width={44} height={44}>
    <Circle cx={22} cy={22} r={20} fill={ritualSheet.moonShade} />
    <Path d={moonPath(rating)} fill={ritualSheet.moon} />
  </Svg>
);
