// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { type PropsWithChildren, type Ref, useImperativeHandle } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { KeyboardAvoidingPage } from "./keyboard-avoiding-page";

type Measure = (done: (x: number, y: number, width: number, height: number) => void) => void;
const h = vi.hoisted(() => ({
  platform: { OS: "ios" },
  layout: undefined as (() => void) | undefined,
  frame: { y: 116, height: 758 },
  withTiming: vi.fn(
    (to: number, _curve: { duration: number; easing: (x: number) => number }) => to,
  ),
  listeners: new Map<string, (event: object) => void>(),
}));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", () => ({
  Platform: h.platform,
  StyleSheet: { flatten: (style: object) => style },
  Keyboard: {
    addListener: (name: string, listener: (event: object) => void) => {
      h.listeners.set(name, listener);
      return { remove: () => h.listeners.delete(name) };
    },
  },
  View: ({
    ref,
    onLayout,
    children,
  }: PropsWithChildren<{
    ref?: Ref<{ measureInWindow: Measure }>;
    onLayout?: () => void;
  }>) => {
    useImperativeHandle(ref, () => ({
      measureInWindow: (done) => done(0, h.frame.y, 402, h.frame.height),
    }));
    if (ref) h.layout = onLayout;
    return <div>{children}</div>;
  },
}));
vi.mock("react-native-reanimated", async () => {
  const { useState } = await import("react");
  return {
    default: {
      View: ({ style, children }: PropsWithChildren<{ style: { paddingBottom?: number }[] }>) => (
        <div data-testid="content" data-bottom={style.at(-1)?.paddingBottom}>
          {children}
        </div>
      ),
    },
    useSharedValue: (initial: number) => {
      const [value, set] = useState(initial);
      return (
        useState(() => ({
          current: initial,
          get value() {
            return this.current;
          },
          set value(next: number) {
            this.current = next;
            set(next);
          },
        }))[0] ?? value
      );
    },
    useAnimatedStyle: (style: () => object) => style(),
    withTiming: h.withTiming,
  };
});
const keyboard = (name: string, screenY: number) =>
  act(() => h.listeners.get(name)?.({ duration: 250, endCoordinates: { screenY } }));
const bottom = () => screen.getByTestId("content").dataset.bottom;
afterEach(() => {
  cleanup();
  h.withTiming.mockClear();
  h.platform.OS = "ios";
  h.frame = { y: 116, height: 758 };
});

it("counts the header above the page, so the keyboard cannot cover its footer", () => {
  render(<KeyboardAvoidingPage style={{ paddingBottom: 12 }}>Message box</KeyboardAvoidingPage>);
  expect(bottom()).toBe("12");
  keyboard("keyboardWillShow", 538);
  expect(bottom()).toBe("336");
  keyboard("keyboardWillHide", 874);
  expect(bottom()).toBe("12");
});

it("keeps the asked gap above the keyboard only while it is open", () => {
  render(<KeyboardAvoidingPage gap={10}>Message box</KeyboardAvoidingPage>);
  expect(bottom()).toBe("0");
  keyboard("keyboardWillShow", 538);
  expect(bottom()).toBe("346");
  keyboard("keyboardWillHide", 874);
  expect(bottom()).toBe("0");
});

it("follows a rotation whichever of the page and the keyboard settles last", () => {
  render(<KeyboardAvoidingPage>Message box</KeyboardAvoidingPage>);
  keyboard("keyboardWillShow", 538);
  h.frame = { y: 60, height: 342 };
  act(() => h.layout?.());
  // The keyboard still reports its portrait position, below the landscape page.
  expect(bottom()).toBe("0");
  keyboard("keyboardDidShow", 178);
  expect(bottom()).toBe("224");
  h.frame = { y: 116, height: 758 };
  keyboard("keyboardWillShow", 538);
  act(() => h.layout?.());
  expect(bottom()).toBe("336");
});

it("ignores the placeholder position iOS reports with cross-fade transitions", () => {
  render(<KeyboardAvoidingPage>Message box</KeyboardAvoidingPage>);
  keyboard("keyboardWillShow", 0);
  expect(bottom()).toBe("0");
});

it("leaves the browser and Android to resize the page themselves", () => {
  h.platform.OS = "web";
  render(<KeyboardAvoidingPage>Message box</KeyboardAvoidingPage>);
  expect(h.layout).toBeUndefined();
  expect(h.listeners.size).toBe(0);
});

it("moves on the keyboard's own curve and does not restart once the keyboard has shown", () => {
  render(<KeyboardAvoidingPage>Message box</KeyboardAvoidingPage>);
  keyboard("keyboardWillShow", 538);
  keyboard("keyboardDidShow", 538);
  keyboard("keyboardWillHide", 874);
  expect(h.withTiming.mock.calls.map(([to]) => to)).toEqual([336, 0]);
  for (const [, { easing }] of h.withTiming.mock.calls) {
    expect(easing(0)).toBe(0);
    expect(easing(1)).toBe(1);
    // Most of the distance is covered early, unlike a constant speed.
    expect(easing(0.25)).toBeGreaterThan(0.6);
  }
});
