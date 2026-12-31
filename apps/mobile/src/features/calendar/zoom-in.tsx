import { type PropsWithChildren, useLayoutEffect, useRef, useState } from "react";
import { Animated, Easing } from "react-native";
import { motionIsStill, playMotion } from "../../components/motion";
import { motion } from "../../theme";

/**
 * A closer view grows into place and a wider one draws back, so a pinch and the page agree. It
 * plays once, when the view opens; `toward` is 0 for a view that was not reached by zooming.
 */
export function ZoomIn({ toward, children }: PropsWithChildren<{ toward: -1 | 0 | 1 }>) {
  const moves = useRef(toward !== 0 && !motionIsStill()).current;
  const [value] = useState(() => new Animated.Value(moves ? 0 : 1));
  useLayoutEffect(() => {
    if (!moves) return;
    return playMotion(
      Animated.timing(value, {
        toValue: 1,
        duration: motion.fade,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }),
      () => value.setValue(1),
    );
  }, [moves, value]);
  return (
    <Animated.View
      style={{
        flex: 1,
        opacity: value,
        transform: [
          { scale: value.interpolate({ inputRange: [0, 1], outputRange: [1 - toward * 0.08, 1] }) },
        ],
      }}
    >
      {children}
    </Animated.View>
  );
}
