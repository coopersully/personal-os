import { type PropsWithChildren, useEffect, useRef } from "react";
import { Animated } from "react-native";
import { motion, useReduceMotion } from "../theme";

/**
 * What a placeholder is drawn in. It stays out of sight for a moment, so a quick load never flashes
 * one, then fades in and breathes slowly while it waits. Under Reduce Motion it appears and is still.
 */
export function Pulse({ children }: PropsWithChildren) {
  const reduced = useReduceMotion();
  const opacity = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const fade = (toValue: number, duration: number, delay = 0) =>
      Animated.timing(opacity, {
        toValue,
        duration,
        delay,
        useNativeDriver: true,
        isInteraction: false,
      });
    let breath: Animated.CompositeAnimation | undefined;
    const appear = fade(1, reduced ? 0 : motion.wait, motion.patience);
    appear.start(({ finished }) => {
      if (!finished || reduced) return;
      breath = Animated.loop(Animated.sequence([fade(0.55, 900), fade(1, 900)]));
      breath.start();
    });
    return () => {
      appear.stop();
      breath?.stop();
    };
  }, [opacity, reduced]);
  return <Animated.View style={{ opacity }}>{children}</Animated.View>;
}
