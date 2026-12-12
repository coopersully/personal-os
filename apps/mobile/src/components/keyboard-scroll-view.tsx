import { type ComponentRef, useCallback, useEffect, useRef } from "react";
import { Keyboard, Platform, ScrollView, type ScrollViewProps, TextInput } from "react-native";

/** Native form scrolling, with a second visibility check when focus changes under an open keyboard. */
export function KeyboardScrollView({
  automaticallyAdjustKeyboardInsets = true,
  onContentSizeChange,
  onScroll,
  onLayout,
  onFocus,
  onBlur,
  ...props
}: ScrollViewProps) {
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const focused = useRef<ReturnType<typeof TextInput.State.currentlyFocusedInput>>(null);
  const offset = useRef(0);
  const measured = useRef(0);

  const revealFocusedInput = useCallback(() => {
    const request = ++measured.current;
    const view = scroll.current;
    const input = focused.current;
    if (!view || !input) return;
    const keyboard = Keyboard.metrics();
    if (!keyboard) return;
    view.getNativeScrollRef()?.measureInWindow((_x, top, _width, height) => {
      input.measureInWindow((_inputX, inputTop, _inputWidth, inputHeight) => {
        if (
          measured.current !== request ||
          scroll.current !== view ||
          focused.current !== input ||
          !height ||
          !inputHeight ||
          Keyboard.metrics()?.screenY !== keyboard.screenY
        )
          return;
        const bottom = Math.min(top + height, keyboard.screenY);
        // Leave enough room to read a large adjacent label and the caret
        // above a fixed footer. Shrink the margin on compact keyboards.
        const margin = Math.max(0, Math.min(24, (bottom - top - inputHeight) / 2));
        const overflow = inputTop + inputHeight + margin - bottom;
        const above = inputTop - top - margin;
        const delta = above < 0 ? above : overflow;
        if (above < 0 || overflow > 0) {
          view.scrollTo({ y: Math.max(0, offset.current + delta), animated: true });
        }
      });
    });
  }, []);

  useEffect(() => {
    // A keyboard-avoiding parent provides the inset for pages with a fixed footer.
    if (Platform.OS !== "android" && (Platform.OS !== "ios" || automaticallyAdjustKeyboardInsets))
      return;
    const show = Keyboard.addListener("keyboardDidShow", revealFocusedInput);
    return () => show.remove();
  }, [automaticallyAdjustKeyboardInsets, revealFocusedInput]);

  return (
    <ScrollView
      keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
      keyboardShouldPersistTaps="handled"
      scrollEventThrottle={16}
      {...props}
      ref={scroll}
      automaticallyAdjustKeyboardInsets={automaticallyAdjustKeyboardInsets}
      onScroll={(event) => {
        offset.current = event.nativeEvent.contentOffset.y;
        onScroll?.(event);
      }}
      onContentSizeChange={(width, height) => {
        revealFocusedInput();
        onContentSizeChange?.(width, height);
      }}
      onLayout={(event) => {
        revealFocusedInput();
        onLayout?.(event);
      }}
      onFocus={(event) => {
        if (Platform.OS === "ios" || Platform.OS === "android")
          focused.current = TextInput.State.currentlyFocusedInput();
        // Native insets handle the initial keyboard transition. Moving between fields can
        // leave the keyboard frame unchanged, so it also needs a focus-driven check.
        revealFocusedInput();
        onFocus?.(event);
      }}
      onBlur={(event) => {
        focused.current = null;
        onBlur?.(event);
      }}
    />
  );
}
