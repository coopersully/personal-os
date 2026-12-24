import { type PropsWithChildren, useEffect, useRef } from "react";
import { Animated } from "react-native";
import { useReduceMotion } from "../theme";

/** A slow shared fade that says a placeholder is waiting. Still under Reduce Motion. */
export function Pulse({ children }: PropsWithChildren) {
  const reduced = useReduceMotion();
  const opacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (reduced) return;
    const fade = (toValue: number) =>
      Animated.timing(opacity, {
        toValue,
        duration: 700,
        useNativeDriver: true,
        isInteraction: false,
      });
    const pulse = Animated.loop(Animated.sequence([fade(0.5), fade(1)]));
    pulse.start();
    return () => {
      pulse.stop();
      opacity.setValue(1);
    };
  }, [opacity, reduced]);
  return <Animated.View style={{ opacity }}>{children}</Animated.View>;
}
