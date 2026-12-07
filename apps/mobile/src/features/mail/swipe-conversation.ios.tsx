import { useRef, useState } from "react";
import { Animated, Text, View } from "react-native";
import { completionHaptic, thresholdHaptic } from "../../components/completion";
import { Icon } from "../../components/icons";
import { useStablePan } from "../../navigation/use-stable-pan";
import { useTheme } from "../../theme";
import type { SwipeConversationProps } from "./swipe-conversation";

export function SwipeConversation({ actions, selecting, children, swipe }: SwipeConversationProps) {
  const t = useTheme();
  const offset = useRef(new Animated.Value(0)).current;
  const [direction, setDirection] = useState(0);
  const armed = useRef(false);
  const actionFor = (dx: number) =>
    actions.find(
      (a) =>
        a.id === (dx > 0 ? (swipe?.right ?? "unread") : (swipe?.left ?? "archive")) && !a.disabled,
    );
  function reset() {
    Animated.spring(offset, { toValue: 0, useNativeDriver: false, overshootClamping: true }).start(
      ({ finished }) => {
        if (finished) setDirection(0);
      },
    );
  }
  const pan = useStablePan({
    onMoveShouldSetPanResponderCapture: (_, g) =>
      !selecting &&
      Math.abs(g.dx) > 12 &&
      Math.abs(g.dx) > Math.abs(g.dy) * 1.5 &&
      !!actionFor(g.dx),
    onPanResponderGrant: () => offset.stopAnimation(),
    onPanResponderMove: (_, g) => {
      const dx = actionFor(g.dx) ? g.dx : 0;
      setDirection(Math.sign(dx));
      offset.setValue(Math.max(-120, Math.min(120, dx)));
      const past = Math.abs(dx) >= 72;
      if (past !== armed.current) {
        armed.current = past;
        if (past) thresholdHaptic();
      }
    },
    onPanResponderRelease: (_, g) => {
      armed.current = false;
      const chosen =
        !selecting && Math.abs(g.dx) >= 72 && Math.abs(g.dx) > Math.abs(g.dy)
          ? actionFor(g.dx)
          : undefined;
      if (chosen) {
        // Clearing a conversation out of the inbox gets the same feel as checking off a task.
        if (chosen.id === "archive" || chosen.id === "done") completionHaptic();
        chosen.onPress();
      }
      reset();
    },
    onPanResponderTerminate: () => {
      armed.current = false;
      reset();
    },
  });
  const action = direction ? actionFor(direction) : undefined;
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
            // Red means delete; archive and the rest are safe, reversible actions.
            backgroundColor: action.destructive ? t.destructive : t.primary,
          }}
        >
          <Icon name={action.icon} color={action.destructive ? t.white : t.onPrimary} size={22} />
          <Text
            numberOfLines={1}
            style={{
              color: action.destructive ? t.white : t.onPrimary,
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
