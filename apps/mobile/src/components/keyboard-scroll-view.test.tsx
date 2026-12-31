// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import type { PropsWithChildren, Ref } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { KeyboardScrollView } from "./keyboard-scroll-view";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  props: {} as Record<string, unknown>,
  platform: { OS: "ios" },
  descendant: false,
  keyboardTop: 500,
  viewportBottom: 700,
  inputTop: 480,
  scrollTo: vi.fn(),
  addListener: vi.fn(),
  remove: vi.fn(),
  reveal: undefined as (() => void) | undefined,
}));
vi.mock("react-native", async () => {
  const { useImperativeHandle } = await import("react");
  const measure =
    (top: number, height: number) =>
    (callback: (x: number, y: number, width: number, height: number) => void) =>
      callback(0, top, 300, height);
  const viewportTop = 100;
  return {
    Platform: h.platform,
    Keyboard: {
      metrics: () => (h.keyboardTop ? { screenY: h.keyboardTop } : undefined),
      addListener: h.addListener,
    },
    TextInput: {
      State: {
        currentlyFocusedInput: () => ({
          measureInWindow: measure(h.inputTop, 44),
        }),
      },
    },
    ScrollView: ({
      children,
      ref,
      ...props
    }: PropsWithChildren<
      Record<string, unknown> & {
        ref?: Ref<unknown>;
      }
    >) => {
      h.props = props;
      useImperativeHandle(ref, () => ({
        getNativeScrollRef: () => ({
          contains: () => h.descendant,
          measureInWindow: measure(viewportTop, h.viewportBottom - viewportTop),
        }),
        scrollTo: h.scrollTo,
      }));
      return <div>{children}</div>;
    },
  };
});

const dispatch = (name: string, event = {}) => {
  (h.props[name] as (value: unknown) => void)(event);
};

beforeEach(() => {
  vi.clearAllMocks();
  h.descendant = false;
  h.platform.OS = "ios";
  h.keyboardTop = 500;
  h.viewportBottom = 700;
  h.inputTop = 480;
  h.addListener.mockImplementation((_event, reveal) => {
    h.reveal = reveal;
    return { remove: h.remove };
  });
});
afterEach(cleanup);

it("reveals the next field when focus moves without changing the keyboard frame", () => {
  const onScroll = vi.fn();
  render(<KeyboardScrollView onScroll={onScroll} />);
  expect(h.props.automaticallyAdjustKeyboardInsets).toBe(true);
  expect(h.props.keyboardShouldPersistTaps).toBe("handled");
  const event = { nativeEvent: { contentOffset: { y: 80 } } };
  dispatch("onScroll", event);
  dispatch("onFocus");
  expect(onScroll).toHaveBeenCalledWith(event);
  expect(h.scrollTo).toHaveBeenCalledWith({ y: 128, animated: true });

  h.inputTop = 200;
  dispatch("onFocus");
  expect(h.scrollTo).toHaveBeenCalledTimes(1);
});

it("brings a field out from under the header that lies over the page", () => {
  h.inputTop = 180;
  const { rerender } = render(<KeyboardScrollView />);
  dispatch("onScroll", { nativeEvent: { contentOffset: { y: 300 } } });
  dispatch("onFocus");
  expect(h.scrollTo).not.toHaveBeenCalled();
  rerender(<KeyboardScrollView scrollIndicatorInsets={{ top: 116 }} />);
  dispatch("onFocus");
  // The header ends at 216, and the field rests 24 below it.
  expect(h.scrollTo).toHaveBeenCalledExactlyOnceWith({ y: 240, animated: true });
});

it("reveals the focused input above the resized viewport without adding a second keyboard inset", () => {
  h.keyboardTop = 0;
  h.inputTop = 400;
  render(<KeyboardScrollView automaticallyAdjustKeyboardInsets={false} />);
  expect(h.props.automaticallyAdjustKeyboardInsets).toBe(false);
  expect(h.addListener).toHaveBeenCalledWith("keyboardDidShow", expect.any(Function));
  dispatch("onFocus");
  expect(h.scrollTo).not.toHaveBeenCalled();

  h.keyboardTop = 500;
  h.viewportBottom = 420;
  h.reveal?.();
  expect(h.scrollTo).toHaveBeenCalledWith({ y: 48, animated: true });

  dispatch("onBlur");
  dispatch("onLayout");
  expect(h.scrollTo).toHaveBeenCalledTimes(1);
  cleanup();
  expect(h.remove).toHaveBeenCalledOnce();
});

it("keeps the Android numeric field above the resized footer and rechecks the next focused input", () => {
  h.platform.OS = "android";
  h.keyboardTop = 0;
  render(<KeyboardScrollView automaticallyAdjustKeyboardInsets={false} />);
  dispatch("onFocus");
  h.keyboardTop = 470;
  h.viewportBottom = 394;
  h.reveal?.();
  expect(h.scrollTo).toHaveBeenCalledWith({ y: 154, animated: true });
  dispatch("onScroll", { nativeEvent: { contentOffset: { y: 130 } } });
  h.inputTop = 72;
  dispatch("onFocus");
  expect(h.scrollTo).toHaveBeenLastCalledWith({ y: 78, animated: true });
  dispatch("onBlur");
  dispatch("onContentSizeChange");
  expect(h.scrollTo).toHaveBeenCalledTimes(2);
});

it("rechecks the focused descendant after the native layout settles and respects manual scrolling", () => {
  vi.useFakeTimers();
  try {
    render(<KeyboardScrollView />);
    h.reveal?.();
    vi.advanceTimersByTime(200);
    expect(h.scrollTo).not.toHaveBeenCalled();
    h.descendant = true;
    h.inputTop = 396;
    h.reveal?.();
    expect(h.scrollTo).not.toHaveBeenCalled();
    h.viewportBottom = 420;
    vi.advanceTimersByTime(200);
    expect(h.scrollTo).toHaveBeenCalledWith({ y: 44, animated: true });
    h.reveal?.();
    dispatch("onScrollBeginDrag");
    vi.advanceTimersByTime(200);
    expect(h.scrollTo).toHaveBeenCalledTimes(2);
  } finally {
    cleanup();
    vi.useRealTimers();
  }
});

it("goes to its top and stays there while something lies over it", () => {
  const { rerender } = render(<KeyboardScrollView />);
  expect(h.props.scrollEnabled).toBeUndefined();
  dispatch("onScroll", { nativeEvent: { contentOffset: { y: 80 } } });
  rerender(<KeyboardScrollView held />);
  expect(h.scrollTo).toHaveBeenCalledWith({ y: 0, animated: false });
  expect(h.props.scrollEnabled).toBe(false);
  rerender(<KeyboardScrollView />);
  expect(h.props.scrollEnabled).toBeUndefined();
});

it.each([
  ["ios", "interactive"],
  ["android", "on-drag"],
  ["web", "none"],
])(
  "preserves browser input focus during automatic scroll and native dismissal on %s",
  (platform, mode) => {
    h.platform.OS = platform;
    render(
      <KeyboardScrollView>
        <span />
      </KeyboardScrollView>,
    );
    expect(h.props.keyboardDismissMode).toBe(mode);
  },
);

it("starts a new page at its top, and goes there while something lies over it", () => {
  const { rerender } = render(<KeyboardScrollView page="name" />);
  rerender(<KeyboardScrollView page="email" />);
  // Already there, so nothing moves.
  expect(h.scrollTo).not.toHaveBeenCalled();
  dispatch("onScroll", { nativeEvent: { contentOffset: { y: 90 } } });
  rerender(<KeyboardScrollView page="email" />);
  expect(h.scrollTo).not.toHaveBeenCalled();
  rerender(<KeyboardScrollView page="phone" />);
  expect(h.scrollTo).toHaveBeenCalledExactlyOnceWith({ y: 0, animated: false });
  rerender(<KeyboardScrollView page="phone" held />);
  expect(h.scrollTo).toHaveBeenCalledTimes(2);
  expect(h.props.scrollEnabled).toBe(false);
});
