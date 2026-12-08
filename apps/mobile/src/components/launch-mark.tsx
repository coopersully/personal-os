import { useEffect, useRef } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import { useTheme } from "../theme";
import { NohmiMark } from "./nohmi-mark";

const TILE = 88;
// The launch mark zooms into the exact center of the tile, which falls in the open counter of the
// n: about 7% of the tile from the nearest stroke. 150 times covers any phone or tablet screen.
const COVER_SCALE = 150;
// Relative scales of the zoom-blur copies.
const SMEAR = [0.82, 0.9, 1.1, 1.2];

/**
 * The launch mark, drawn in the opposite theme: an ink screen with a canvas tile and an ink n.
 * While the session is checked only the mark moves: a slow pulse. Once `ready`, it dips, then
 * zooms into the exact center of the tile until the tile's canvas color fills the screen, which
 * is the app's own background, so the app appears without a cut. The ink screen fades in from the
 * system launch screen rather than snapping. Reduce Motion skips the pulse and the zoom.
 */
export function LaunchMark({ ready, onDone }: { ready: boolean; onDone: () => void }) {
  const t = useTheme();
  const reduced = useReducedMotion();
  const scale = useRef(new Animated.Value(1)).current;
  const opacity = useRef(new Animated.Value(1)).current;
  const backdrop = useRef(new Animated.Value(0)).current;
  const done = useRef(onDone);
  done.current = onDone;

  // The system launch screen is the canvas color; ease into the ink screen instead of flashing.
  useEffect(() => {
    if (reduced) return void backdrop.setValue(1);
    const appear = Animated.timing(backdrop, {
      toValue: 1,
      duration: 260,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    });
    appear.start();
    return () => appear.stop();
  }, [reduced, backdrop]);

  useEffect(() => {
    if (ready || reduced) return;
    const pulse = (toValue: number) =>
      Animated.timing(scale, {
        toValue,
        duration: 560,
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
      duration: 200,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    });
    const exit = reduced
      ? fade
      : Animated.sequence([
          Animated.timing(scale, {
            toValue: 0.9,
            duration: 110,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.timing(scale, {
            toValue: COVER_SCALE,
            duration: 380,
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
        style={[StyleSheet.absoluteFill, { backgroundColor: t.ink, opacity: backdrop }]}
      />
      {/* A zoom blur: copies a little ahead of and behind the mark, which show only as it nears
          the screen, so the mark smears outward more the closer it gets. */}
      {reduced
        ? null
        : SMEAR.map((step) => (
            <Animated.View
              key={step}
              pointerEvents="none"
              style={{
                position: "absolute",
                width: TILE,
                height: TILE,
                opacity: scale.interpolate({
                  inputRange: [1.2, 6, COVER_SCALE],
                  outputRange: [0, 0.32, 0.4],
                  extrapolate: "clamp",
                }),
                transform: [{ scale: Animated.multiply(scale, step) }],
              }}
            >
              <NohmiMark size={TILE} inverted />
            </Animated.View>
          ))}
      <Animated.View
        accessibilityRole="progressbar"
        accessibilityLabel="Loading nohmi"
        style={{
          width: TILE,
          height: TILE,
          transform: [{ scale }],
          opacity: scale.interpolate({
            inputRange: [1.2, 6],
            outputRange: [1, 0.55],
            extrapolate: "clamp",
          }),
        }}
      >
        <NohmiMark size={TILE} inverted />
      </Animated.View>
    </Animated.View>
  );
}

/** The mark at rest, for screens that wait on the person, such as a failed session check. */
export function LaunchMarkStill() {
  return (
    <View accessibilityLabel="nohmi" style={{ width: TILE, height: TILE }}>
      <NohmiMark size={TILE} />
    </View>
  );
}
