import { useEffect, useState } from "react";
import { Animated } from "react-native";
import { motion } from "../theme";
import { motionIsStill, playMotion } from "./motion";

/**
 * How much of a drawing is there, 0 to 1. It draws itself once, when it first appears, and a refresh
 * only changes its shapes. At 1 the drawing must be exactly the still one.
 */
export function useDrawing() {
  const [progress, setProgress] = useState(() => (motionIsStill() ? 1 : 0));
  useEffect(() => {
    if (motionIsStill()) return setProgress(1);
    const value = new Animated.Value(0);
    const listener = value.addListener((state) => setProgress(state.value));
    const stop = playMotion(
      Animated.timing(value, {
        toValue: 1,
        duration: motion.draw,
        easing: (value: number) => value,
        // The shapes are recomputed for every frame, so the value has to be read here.
        useNativeDriver: false,
      }),
      () => setProgress(1),
    );
    return () => {
      value.removeListener(listener);
      stop();
    };
  }, []);
  return progress;
}
