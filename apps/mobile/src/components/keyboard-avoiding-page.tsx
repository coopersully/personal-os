import { type PropsWithChildren, useCallback, useEffect, useRef } from "react";
import {
  Keyboard,
  type KeyboardEvent,
  Platform,
  type StyleProp,
  StyleSheet,
  View,
  type ViewInstance,
  type ViewStyle,
} from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";

// iOS moves the keyboard on a private spring. React Native's "keyboard" layout animation is linear
// on the new architecture, so these use the curves Reanimated fitted to the real keyboard in
// REAKeyboardEventObserver.mm, with the durations they were fitted over.
const opening = {
  duration: 480,
  easing: (x: number) => {
    "worklet";
    return 1 - (1 - x) ** 4.62 - 2.44 * x * (1 - x) ** 9.82 - 0.22 * x ** 2 * (1 - x) ** 2.09;
  },
};
const closing = {
  duration: 496,
  easing: (x: number) => {
    "worklet";
    return 1 - (1 - x) ** 5.65 - 2.74 * x * (1 - x) ** 8.38 - 0.93 * x ** 2 * (1 - x) ** 3.29;
  },
};

/**
 * Lifts a page's fixed footer above the iPhone keyboard. React Native's KeyboardAvoidingView
 * compares the page's position within its parent with the keyboard's position on screen, so a page
 * under a header stops short by that header's height. This measures the page on screen each time
 * the keyboard or the page moves, so it holds under any chrome and through rotation.
 */
export function KeyboardAvoidingPage({
  style,
  gap = 0,
  children,
}: PropsWithChildren<{
  style?: StyleProp<ViewStyle>;
  /** Space kept between the footer and an open keyboard. */
  gap?: number;
}>) {
  const page = useRef<ViewInstance>(null);
  const keyboardTop = useRef<number | null>(null);
  const target = useRef(0);
  const covered = useSharedValue(0);
  const { padding, paddingBottom = padding } = StyleSheet.flatten(style) ?? {};
  const resting = typeof paddingBottom === "number" ? paddingBottom : 0;
  const lifted = useAnimatedStyle(() => ({ paddingBottom: Math.max(resting, covered.value) }));
  const ios = Platform.OS === "ios";
  const settle = useCallback(
    (event?: KeyboardEvent) => {
      page.current?.measureInWindow((_x, y, _width, height) => {
        const top = keyboardTop.current;
        const under = top === null ? 0 : Math.max(0, y + height - top);
        const next = under && under + gap;
        // The keyboard reports the same position again once shown; leave a running move alone.
        if (next === target.current) return;
        const curve = next > target.current ? opening : closing;
        target.current = next;
        covered.value = event?.duration ? withTiming(next, curve) : next;
      });
    },
    [covered, gap],
  );
  useEffect(() => {
    if (!ios) return;
    const show = (event: KeyboardEvent) => {
      // With cross-fade transitions iOS reports the keyboard at 0, which is not a real position.
      keyboardTop.current = event.endCoordinates.screenY || null;
      settle(event);
    };
    const subscriptions = [
      Keyboard.addListener("keyboardWillShow", show),
      // A rotation during the opening animation settles only once the keyboard has shown.
      Keyboard.addListener("keyboardDidShow", show),
      Keyboard.addListener("keyboardWillHide", (event) => {
        keyboardTop.current = null;
        settle(event);
      }),
    ];
    return () => {
      for (const subscription of subscriptions) subscription.remove();
    };
  }, [ios, settle]);
  return (
    <View
      ref={page}
      style={{ flex: 1, minWidth: 0, minHeight: 0 }}
      {...(ios ? { onLayout: () => settle() } : {})}
    >
      <Animated.View style={[style, lifted]}>{children}</Animated.View>
    </View>
  );
}
