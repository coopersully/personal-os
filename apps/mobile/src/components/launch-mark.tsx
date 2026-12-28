import { useEffect, useRef, useState } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import { useTheme } from "../theme";
import { playMotion } from "./motion";
import { NohmiMark } from "./nohmi-mark";

const tile = 88;
// The mark zooms into the exact center of the tile, which falls in the open counter of the n:
// about 7% of the tile from the nearest stroke. 150 times covers any phone or tablet screen.
const coverScale = 150;

/** iOS shows this same mark on the same color while the app starts (`app.json`), so the first one
 * is already there. */
let appeared = false;

/**
 * The launch mark. While the session is checked it pulses slowly. Once `ready`, it dips and then
 * opens onto the app. On paper it is a light tile on an ink screen, and the zoom fills the screen
 * with the tile's color, which is the app's own background. In dark appearance that would flash,
 * so the screen stays dark throughout and the mark grows a little as it fades.
 */
export function LaunchMark({ ready, onDone }: { ready: boolean; onDone: () => void }) {
  const t = useTheme();
  const reduced = useReducedMotion();
  const scale = useRef(new Animated.Value(1)).current;
  const opacity = useRef(new Animated.Value(1)).current;
  const [first] = useState(() => !appeared);
  const backdrop = useRef(new Animated.Value(first ? 1 : 0)).current;
  const done = useRef(onDone);
  done.current = onDone;

  // When the session is checked again the page is on screen; ease into ink instead of flashing.
  useEffect(() => {
    appeared = true;
    if (t.dark || first) return;
    if (reduced) return void backdrop.setValue(1);
    const appear = Animated.timing(backdrop, {
      toValue: 1,
      duration: 260,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    });
    appear.start();
    return () => appear.stop();
  }, [first, reduced, backdrop, t.dark]);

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
    const grow = (toValue: number, duration: number, easing: (value: number) => number) =>
      Animated.timing(scale, { toValue, duration, easing, useNativeDriver: true });
    const fade = Animated.timing(opacity, {
      toValue: 0,
      duration: 200,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    });
    const dip = grow(0.9, 110, Easing.out(Easing.quad));
    const exit = reduced
      ? fade
      : t.dark
        ? Animated.sequence([
            dip,
            Animated.parallel([grow(1.6, 200, Easing.in(Easing.cubic)), fade]),
          ])
        : Animated.sequence([dip, grow(coverScale, 380, Easing.in(Easing.cubic)), fade]);
    return playMotion(exit, () => done.current());
  }, [ready, reduced, opacity, scale, t.dark]);

  return (
    <Animated.View
      pointerEvents={ready ? "none" : "auto"}
      style={[
        StyleSheet.absoluteFill,
        { alignItems: "center", justifyContent: "center", backgroundColor: t.canvas, opacity },
      ]}
    >
      {!t.dark && (
        <Animated.View
          style={[StyleSheet.absoluteFill, { backgroundColor: t.ink, opacity: backdrop }]}
        />
      )}
      <Animated.View
        accessibilityRole="progressbar"
        accessibilityLabel="Loading nohmi"
        style={{ width: tile, height: tile, transform: [{ scale }] }}
      >
        <NohmiMark size={tile} inverted={!t.dark} />
      </Animated.View>
    </Animated.View>
  );
}

/** The mark at rest, for a screen that waits on the person, such as a failed session check. */
export function LaunchMarkStill() {
  return (
    <View accessibilityLabel="nohmi" style={{ width: tile, height: tile }}>
      <NohmiMark size={tile} />
    </View>
  );
}
