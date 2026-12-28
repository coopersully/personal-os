import { createContext, useContext, useEffect, useRef, useState } from "react";
import { Animated } from "react-native";
import { useShown } from "../navigation/shown";
import { motion } from "../theme";
import { motionIsStill, playMotion } from "./motion";

/** The drawings that have drawn themselves since the app opened. */
const drawn = new Set<string>();

/** Goes before the names of the drawings inside it, so an example doesn't use up the real one. */
export const DrawingPlace = createContext("");

/**
 * How much of a drawing is there, 0 to 1. The drawing called `name` draws itself the first time it
 * is seen after the app opens, not when its page loads ahead of time. A refresh only changes its
 * shapes, and coming back to its page shows it finished. At 1 the drawing must be exactly the still one.
 */
export function useDrawing(name: string) {
  const key = useContext(DrawingPlace) + name;
  const [plays] = useState(() => !motionIsStill() && !drawn.has(key));
  const [progress, setProgress] = useState(plays ? 0 : 1);
  const shown = useShown();
  const begun = useRef(false);
  // A refresh can rename a drawing that is on screen. It has then been shown under both names.
  useEffect(() => {
    if (shown && !motionIsStill()) drawn.add(key);
  }, [key, shown]);
  useEffect(() => {
    if (!plays || motionIsStill()) return setProgress(1);
    // Leaving part way leaves it finished.
    if (begun.current) return setProgress(1);
    if (!shown) return;
    begun.current = true;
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
  }, [plays, shown]);
  return progress;
}
