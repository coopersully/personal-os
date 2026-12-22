import { type PropsWithChildren, useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  type StyleProp,
  View,
  type ViewInstance,
  type ViewStyle,
} from "react-native";

/**
 * Lifts a page's fixed footer above the iPhone keyboard. React Native compares the page's position
 * within its parent with the keyboard's position on screen, so a page under a header stops short by
 * that header's height. Measuring where the page really starts closes the gap under any chrome.
 */
export function KeyboardAvoidingPage({
  style,
  children,
}: PropsWithChildren<{ style?: StyleProp<ViewStyle> }>) {
  const page = useRef<ViewInstance>(null);
  const [top, setTop] = useState(0);
  const ios = Platform.OS === "ios";
  return (
    <View
      ref={page}
      style={{ flex: 1, minWidth: 0, minHeight: 0 }}
      {...(ios
        ? { onLayout: () => page.current?.measureInWindow((_x, y) => setTop(Math.max(0, y))) }
        : {})}
    >
      <KeyboardAvoidingView
        behavior={ios ? "padding" : undefined}
        keyboardVerticalOffset={top}
        style={style}
      >
        {children}
      </KeyboardAvoidingView>
    </View>
  );
}
