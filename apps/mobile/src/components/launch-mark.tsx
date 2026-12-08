import { useEffect, useRef } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import Svg, { G, Path, Rect } from "react-native-svg";
import { useTheme } from "../theme";

// The app mark from apps/web/public/icon.svg: a tile with the italic n. Light mode draws an ink
// tile with a canvas-colored n; dark mode inverts it, because both colors are theme roles.
const GLYPH =
  "M375.54 14Q328.95 14 316.53 -19.18Q304.12 -52.35 325.59 -116.18L403.29 -345.7Q414.29 -379.7 405.24 -399.2Q396.18 -418.7 368.77 -418.7Q345.65 -418.7 318.86 -404.73Q292.06 -390.76 266.42 -366.94Q240.77 -343.11 220.74 -313.5Q200.72 -283.88 189.72 -252.29L106.19 0H12.7L127.41 -342.82Q141.41 -384.12 133.41 -399.47Q125.41 -414.82 89.41 -414.82H68.41L76.59 -441.77L244.48 -444.77L204.89 -306.59L200.83 -323.53Q242.24 -386.77 297.95 -421.27Q353.66 -455.77 413.42 -455.77Q472.25 -455.77 491.34 -421.26Q510.43 -386.76 488.37 -321.58L409.67 -87.06Q399.67 -57.89 402.49 -42.27Q405.31 -26.65 418.02 -26.65Q433.13 -26.65 451.96 -43.65Q470.78 -60.65 487.37 -91.65L508.72 -78.18Q457.61 14 375.54 14Z";
// Where icon.svg places the glyph on its 512 tile: its 497 by 470 box, fitted to 292 by 238 at
// (110, 137) and centered.
const GLYPH_PLACEMENT = "translate(130.16 137) scale(0.50638) translate(-12 456)";
const TILE = 88;
// A point inside the n's right stem, as a fraction of the tile. Scaling the mark about this point
// makes the stem, which is the canvas color, cover the whole screen.
const FOCUS = "64.8% 49.1%";
const COVER_SCALE = 150;

/**
 * The launch mark. While the session is checked only the mark moves: a slow pulse. Once
 * `ready`, it dips, then jumps at the screen until the n fills it with the canvas color, and the
 * app underneath fades in as this overlay fades out. Reduce Motion skips the pulse and the jump.
 */
export function LaunchMark({ ready, onDone }: { ready: boolean; onDone: () => void }) {
  const t = useTheme();
  const reduced = useReducedMotion();
  const scale = useRef(new Animated.Value(1)).current;
  const opacity = useRef(new Animated.Value(1)).current;
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    if (ready || reduced) return;
    const pulse = (toValue: number) =>
      Animated.timing(scale, {
        toValue,
        duration: 760,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: true,
        isInteraction: false,
      });
    const loop = Animated.loop(Animated.sequence([pulse(1.07), pulse(1)]));
    loop.start();
    return () => loop.stop();
  }, [ready, reduced, scale]);

  useEffect(() => {
    if (!ready) return;
    const fade = Animated.timing(opacity, {
      toValue: 0,
      duration: reduced ? 220 : 380,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    });
    const exit = reduced
      ? fade
      : Animated.sequence([
          Animated.timing(scale, {
            toValue: 0.86,
            duration: 180,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.timing(scale, {
            toValue: COVER_SCALE,
            duration: 560,
            easing: Easing.in(Easing.cubic),
            useNativeDriver: true,
          }),
          fade,
        ]);
    exit.start(({ finished }) => {
      if (finished) done.current();
    });
    return () => exit.stop();
  }, [ready, reduced, opacity, scale]);

  return (
    <Animated.View
      pointerEvents={ready ? "none" : "auto"}
      style={[
        StyleSheet.absoluteFill,
        {
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: t.canvas,
          opacity,
        },
      ]}
    >
      <Animated.View
        accessibilityRole="progressbar"
        accessibilityLabel="Loading nohmi"
        style={{ width: TILE, height: TILE, transformOrigin: FOCUS, transform: [{ scale }] }}
      >
        <MarkArt />
      </Animated.View>
    </Animated.View>
  );
}

/** The mark at rest, for screens that wait on the person, such as a failed session check. */
export function LaunchMarkStill() {
  return (
    <View accessibilityLabel="nohmi" style={{ width: TILE, height: TILE }}>
      <MarkArt />
    </View>
  );
}

function MarkArt() {
  const t = useTheme();
  return (
    <Svg width={TILE} height={TILE} viewBox="0 0 512 512">
      <Rect width={512} height={512} rx={116} fill={t.ink} />
      <G transform={GLYPH_PLACEMENT}>
        <Path d={GLYPH} fill={t.canvas} />
      </G>
    </Svg>
  );
}
