import { useEffect, useRef } from "react";
import { Animated, View } from "react-native";
import { useReducedMotion } from "react-native-reanimated";

import mark from "../../assets/icon.png";

/** How far above the content the mark starts: centered in the 60-point gap iOS holds open. */
const rise = 46;

/**
 * The nohmi mark, pulsing in the gap above the page while it refreshes. Render it inside the
 * scrolled content; `top` is where that content starts to show below any fixed header. It takes
 * no room, so nothing moves when it appears.
 */
export function PageRefreshMark({ refreshing, top = 0 }: { refreshing: boolean; top?: number }) {
  return (
    <View
      pointerEvents="none"
      style={{
        position: "absolute",
        top,
        left: 0,
        right: 0,
        height: 0,
        zIndex: 1,
        alignItems: "center",
      }}
    >
      {refreshing && <PulsingMark />}
    </View>
  );
}

function PulsingMark() {
  const reduced = useReducedMotion();
  const opacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (reduced) return;
    const fade = (toValue: number) =>
      Animated.timing(opacity, {
        toValue,
        duration: 550,
        useNativeDriver: true,
        isInteraction: false,
      });
    const pulse = Animated.loop(Animated.sequence([fade(0.45), fade(1)]));
    pulse.start();
    return () => pulse.stop();
  }, [opacity, reduced]);
  return (
    <Animated.Image
      accessible={false}
      source={mark}
      testID="refresh-mark"
      style={{ width: 32, height: 32, borderRadius: 7, marginTop: -rise, opacity }}
    />
  );
}
