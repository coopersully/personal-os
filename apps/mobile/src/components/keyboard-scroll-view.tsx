import {
  type ComponentRef,
  type RefObject,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
} from "react";
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  type ScrollViewProps,
  TextInput,
} from "react-native";
import { dragDismissMode } from "./keyboard-dismiss";

/** Page sheets keep their header fixed while the form resizes above the keyboard. */
export function KeyboardSheetBody(props: ScrollViewProps) {
  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <KeyboardScrollView {...props} automaticallyAdjustKeyboardInsets={false} />
    </KeyboardAvoidingView>
  );
}

/** Native form scrolling, with a second visibility check when focus changes under an open keyboard. */
export function KeyboardScrollView({
  automaticallyAdjustKeyboardInsets = true,
  onContentSizeChange,
  onScroll,
  onLayout,
  onFocus,
  onBlur,
  held = false,
  page,
  scrollRef,
  ...props
}: ScrollViewProps & {
  /** Something lies over the page: it goes to its top and stays there. */
  held?: boolean;
  /** Names what the view holds. A new page starts at its top. */
  page?: string;
  /** Set to what goes to a place in the view. */
  scrollRef?: RefObject<((y: number) => void) | null>;
}) {
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const focused = useRef<ReturnType<typeof TextInput.State.currentlyFocusedInput>>(null);
  const offset = useRef(0);
  const measured = useRef(0);
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  useImperativeHandle(
    scrollRef,
    () => (y: number) => scroll.current?.scrollTo({ y: Math.max(0, y), animated: true }),
    [],
  );
  useEffect(() => {
    if (held && offset.current > 0) scroll.current?.scrollTo({ y: 0, animated: false });
  }, [held]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new page is what this waits for.
  useEffect(() => {
    if (offset.current > 0) scroll.current?.scrollTo({ y: 0, animated: false });
  }, [page]);

  // A header lying over the top of the page hides a field there as the keyboard does below.
  const covered = props.scrollIndicatorInsets?.top ?? 0;
  const revealFocusedInput = useCallback(() => {
    const request = ++measured.current;
    const view = scroll.current;
    const input = focused.current;
    if (!view || !input) return;
    const keyboard = Keyboard.metrics();
    if (!keyboard) return;
    view.getNativeScrollRef()?.measureInWindow((_x, viewTop, _width, height) => {
      const top = viewTop + covered;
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
        const bottom = Math.min(viewTop + height, keyboard.screenY);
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
  }, [covered]);

  const afterResize = useCallback(() => {
    if (!Keyboard.metrics()) return;
    // On iOS the native text selection can scroll again after the parent has
    // laid out its footer. Re-read the focused descendant after that animation.
    const native = scroll.current?.getNativeScrollRef();
    const input = TextInput.State.currentlyFocusedInput();
    if (
      input &&
      native &&
      "contains" in native &&
      typeof native.contains === "function" &&
      native.contains(input)
    )
      focused.current = input;
    revealFocusedInput();
    if (settle.current) clearTimeout(settle.current);
    settle.current = setTimeout(revealFocusedInput, 180);
  }, [revealFocusedInput]);
  useEffect(() => {
    if (Platform.OS !== "ios" && Platform.OS !== "android") return;
    const show = Keyboard.addListener("keyboardDidShow", afterResize);
    return () => {
      show.remove();
      if (settle.current) clearTimeout(settle.current);
    };
  }, [afterResize]);

  return (
    <ScrollView
      keyboardDismissMode={Platform.OS === "ios" ? "interactive" : dragDismissMode()}
      keyboardShouldPersistTaps="handled"
      scrollEventThrottle={16}
      {...props}
      {...(held && { scrollEnabled: false })}
      onScrollBeginDrag={(event) => {
        if (settle.current) clearTimeout(settle.current);
        measured.current++;
        props.onScrollBeginDrag?.(event);
      }}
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
        if (Platform.OS === "ios" || Platform.OS === "android") afterResize();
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
        if (settle.current) clearTimeout(settle.current);
        measured.current++;
        focused.current = null;
        onBlur?.(event);
      }}
    />
  );
}
