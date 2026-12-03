import { useRef, useState } from "react";
import { Animated, Text, View } from "react-native";
import { Icon } from "../../components/icons";
import { useStablePan } from "../../navigation/use-stable-pan";
import { useTheme } from "../../theme";
import type { SwipeConversationProps } from "./swipe-conversation";

export function SwipeConversation({ actions, selecting, children }: SwipeConversationProps) {
  const theme = useTheme();
  const offset = useRef(new Animated.Value(0)).current;
  const [direction, setDirection] = useState(0);
  const actionFor = (dx: number) =>
    actions.find((a) => a.id === (dx > 0 ? "unread" : "archive") && !a.disabled);
  function reset() {
    Animated.spring(offset, { toValue: 0, useNativeDriver: true, overshootClamping: true }).start(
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
    },
    onPanResponderRelease: (_, g) => {
      if (!selecting && Math.abs(g.dx) >= 72 && Math.abs(g.dx) > Math.abs(g.dy))
        actionFor(g.dx)?.onPress();
      reset();
    },
    onPanResponderTerminate: reset,
  });
  const action = direction ? actionFor(direction) : undefined;
  return (
    <View style={{ overflow: "hidden" }} {...pan.panHandlers}>
      {action && (
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{
            position: "absolute",
            inset: 0,
            alignItems: direction > 0 ? "flex-start" : "flex-end",
            justifyContent: "center",
            paddingHorizontal: 10,
            backgroundColor: theme.surface,
          }}
        >
          <Icon name={action.icon} color={theme.ink} size={22} />
          <Text style={{ color: theme.ink, fontSize: 12 }}>{action.label}</Text>
        </View>
      )}
      <Animated.View style={{ transform: [{ translateX: offset }] }}>{children}</Animated.View>
    </View>
  );
}
