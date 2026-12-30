import { useLayoutEffect, useState } from "react";
import { Animated, Easing } from "react-native";
import { motionIsStill, playMotion } from "../../components/motion";
import { motion } from "../../theme";

type Place = Readonly<Record<string, number>>;
type Flight<P extends Place> = {
  value: Animated.Value;
  /** How far along it is, 0 to 1, for a change that comes before it has landed. */
  at: number;
  from: P;
  to: P;
};

const settling = Easing.out(Easing.back(0.9));

export function between<P extends Place>(from: P, to: P, at: number): P {
  const place: Record<string, number> = {};
  for (const key of Object.keys(to))
    place[key] = (from[key] ?? 0) + ((to[key] ?? 0) - (from[key] ?? 0)) * at;
  return place as P;
}

/**
 * Moves a piece of the scene from where it is to where the next question puts it. It keeps its
 * values for as long as it is on screen, so it can't use the native driver (`FadeIn` in
 * components/motion.tsx says why). With Reduce Motion it is simply there.
 */
export function useGlide<P extends Place>(to: P) {
  const [flight, setFlight] = useState<Flight<P>>(() => ({
    value: new Animated.Value(1),
    at: 1,
    from: to,
    to,
  }));
  let now = flight;
  if (Object.keys(to).some((key) => to[key] !== flight.to[key])) {
    const still = motionIsStill();
    now = {
      value: new Animated.Value(still ? 1 : 0),
      at: still ? 1 : 0,
      from: between(flight.from, flight.to, flight.at),
      to,
    };
    setFlight(now);
  }
  useLayoutEffect(() => {
    if (flight.at === 1) return;
    const listener = flight.value.addListener(({ value }) => {
      flight.at = value;
    });
    const stop = playMotion(
      Animated.timing(flight.value, {
        toValue: 1,
        duration: motion.scene,
        easing: settling,
        useNativeDriver: false,
      }),
      () => {
        flight.at = 1;
        flight.value.setValue(1);
      },
    );
    return () => {
      flight.value.removeListener(listener);
      stop();
    };
  }, [flight]);
  return (key: keyof P & string) =>
    now.value.interpolate({ inputRange: [0, 1], outputRange: [now.from[key] ?? 0, to[key] ?? 0] });
}
