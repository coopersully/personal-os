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
  expect(h.scrollTo).toHaveBeenCalledWith({ y: 104, animated: true });

  h.inputTop = 200;
  dispatch("onFocus");
  expect(h.scrollTo).toHaveBeenCalledTimes(1);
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
  expect(h.scrollTo).toHaveBeenCalledWith({ y: 24, animated: true });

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
  expect(h.scrollTo).toHaveBeenCalledWith({ y: 130, animated: true });
  dispatch("onScroll", { nativeEvent: { contentOffset: { y: 130 } } });
  h.inputTop = 72;
  dispatch("onFocus");
  expect(h.scrollTo).toHaveBeenLastCalledWith({ y: 102, animated: true });
  dispatch("onBlur");
  dispatch("onContentSizeChange");
  expect(h.scrollTo).toHaveBeenCalledTimes(2);
});
