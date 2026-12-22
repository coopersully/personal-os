import { type PropsWithChildren, useCallback, useEffect, useRef, useState } from "react";
import {
  Keyboard,
  type KeyboardEvent,
  LayoutAnimation,
  Platform,
  type StyleProp,
  StyleSheet,
  View,
  type ViewInstance,
  type ViewStyle,
} from "react-native";

/**
 * Lifts a page's fixed footer above the iPhone keyboard. React Native's KeyboardAvoidingView
 * compares the page's position within its parent with the keyboard's position on screen, so a page
 * under a header stops short by that header's height. This measures the page on screen each time
 * the keyboard or the page moves, so it holds under any chrome and through rotation.
 */
export function KeyboardAvoidingPage({
  style,
  children,
}: PropsWithChildren<{ style?: StyleProp<ViewStyle> }>) {
  const page = useRef<ViewInstance>(null);
  const keyboardTop = useRef<number | null>(null);
  const [covered, setCovered] = useState(0);
  const ios = Platform.OS === "ios";
  const settle = useCallback((event?: KeyboardEvent) => {
    page.current?.measureInWindow((_x, y, _width, height) => {
      const top = keyboardTop.current;
      if (event?.duration)
        LayoutAnimation.configureNext({
          duration: event.duration,
          update: { type: LayoutAnimation.Types.keyboard },
        });
      setCovered(top === null ? 0 : Math.max(0, y + height - top));
    });
  }, []);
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
      <View style={covered ? StyleSheet.compose(style, { paddingBottom: covered }) : style}>
        {children}
      </View>
    </View>
  );
}
