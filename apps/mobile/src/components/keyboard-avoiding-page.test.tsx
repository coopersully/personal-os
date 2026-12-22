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
  listeners: new Map<string, (event: object) => void>(),
}));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", () => ({
  Platform: h.platform,
  StyleSheet: { compose: (a: object, b: object) => ({ ...a, ...b }) },
  LayoutAnimation: { configureNext: vi.fn(), Types: { keyboard: "keyboard" } },
  Keyboard: {
    addListener: (name: string, listener: (event: object) => void) => {
      h.listeners.set(name, listener);
      return { remove: () => h.listeners.delete(name) };
    },
  },
  View: ({
    ref,
    style,
    onLayout,
    children,
  }: PropsWithChildren<{
    ref?: Ref<{ measureInWindow: Measure }>;
    style?: { paddingBottom?: number };
    onLayout?: () => void;
  }>) => {
    useImperativeHandle(ref, () => ({
      measureInWindow: (done) => done(0, h.frame.y, 402, h.frame.height),
    }));
    if (ref) h.layout = onLayout;
    return (
      <div data-testid={ref ? "page" : "content"} data-bottom={style?.paddingBottom}>
        {children}
      </div>
    );
  },
}));
const keyboard = (name: string, screenY: number) =>
  act(() => h.listeners.get(name)?.({ duration: 250, endCoordinates: { screenY } }));
const bottom = () => screen.getByTestId("content").dataset.bottom;
afterEach(() => {
  cleanup();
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

it("follows a rotation whichever of the page and the keyboard settles last", () => {
  render(<KeyboardAvoidingPage>Message box</KeyboardAvoidingPage>);
  keyboard("keyboardWillShow", 538);
  h.frame = { y: 60, height: 342 };
  act(() => h.layout?.());
  // The keyboard still reports its portrait position, below the landscape page.
  expect(bottom()).toBeUndefined();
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
  expect(bottom()).toBeUndefined();
});

it("leaves the browser and Android to resize the page themselves", () => {
  h.platform.OS = "web";
  render(<KeyboardAvoidingPage>Message box</KeyboardAvoidingPage>);
  expect(h.layout).toBeUndefined();
  expect(h.listeners.size).toBe(0);
});
