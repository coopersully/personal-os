import { useRef, useState } from "react";
import { Animated, Text, View } from "react-native";
import { useStablePan } from "../navigation/use-stable-pan";
import { useTheme } from "../theme";
import { Icon } from "./icons";
import { anyModalOpen } from "./open-modals";
import type { SwipeRowProps } from "./swipe-row";

export function SwipeRow({ left, right, children }: SwipeRowProps) {
  const t = useTheme();
  const offset = useRef(new Animated.Value(0)).current;
  const [direction, setDirection] = useState(0);
  const actionFor = (dx: number) => {
    const action = dx > 0 ? right : left;
    return action?.disabled ? undefined : action;
  };
  function reset() {
    Animated.spring(offset, { toValue: 0, useNativeDriver: false, overshootClamping: true }).start(
      ({ finished }) => {
        if (finished) setDirection(0);
      },
    );
  }
  const pan = useStablePan({
    onMoveShouldSetPanResponderCapture: (_, g) =>
      // A finger that held the row until its menu opened is still down; moving it is not a swipe.
      !anyModalOpen() &&
      Math.abs(g.dx) > 12 &&
      Math.abs(g.dx) > Math.abs(g.dy) * 1.5 &&
      !!actionFor(g.dx),
    onPanResponderGrant: () => offset.stopAnimation(),
    onPanResponderMove: (_, g) => {
      const dx = actionFor(g.dx) ? g.dx : 0;
      setDirection(Math.sign(dx));
      offset.setValue(Math.max(-120, Math.min(120, dx)));
    },
    onPanResponderRelease: (_, g) => {
      if (Math.abs(g.dx) >= 72 && Math.abs(g.dx) > Math.abs(g.dy)) actionFor(g.dx)?.onPress();
      reset();
    },
    onPanResponderTerminate: reset,
  });
  const action = direction ? actionFor(direction) : undefined;
  // The destructive role contrasts with canvas in both schemes, including light red in dark mode.
  const foreground = action?.destructive ? t.canvas : t.onPrimary;
  return (
    <View style={{ overflow: "hidden" }} {...pan.panHandlers}>
      {action && (
        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{
            position: "absolute",
            top: 0,
            bottom: 0,
            ...(direction > 0 ? { left: 0 } : { right: 0 }),
            width: offset.interpolate({
              inputRange: [-120, 0, 120],
              outputRange: direction > 0 ? [0, 0, 120] : [120, 0, 0],
              extrapolate: "clamp",
            }),
            overflow: "hidden",
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: action.destructive ? t.destructive : t.primary,
          }}
        >
          <Icon name={action.icon} color={foreground} size={22} />
          <Text
            numberOfLines={1}
            style={{
              color: foreground,
              fontSize: 12,
              fontWeight: "600",
              textAlign: "center",
            }}
          >
            {action.label}
          </Text>
        </Animated.View>
      )}
      <Animated.View style={{ transform: [{ translateX: offset }] }}>{children}</Animated.View>
    </View>
  );
}
