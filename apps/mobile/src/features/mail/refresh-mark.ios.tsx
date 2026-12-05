import { useEffect, useRef } from "react";
import { Animated } from "react-native";
import { useReducedMotion } from "react-native-reanimated";

import orb from "../../../assets/welcome-orb.png";

export function MailRefreshMark() {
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
    return () => {
      pulse.stop();
      opacity.setValue(1);
    };
  }, [opacity, reduced]);
  return (
    <Animated.Image
      accessible={false}
      source={orb}
      style={{ width: 32, height: 32, alignSelf: "center", marginVertical: 4, opacity }}
    />
  );
}
