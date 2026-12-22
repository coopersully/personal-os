// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { type PropsWithChildren, type Ref, useImperativeHandle } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { KeyboardAvoidingPage } from "./keyboard-avoiding-page";

const h = vi.hoisted(() => ({
  platform: { OS: "ios" },
  layout: undefined as (() => void) | undefined,
  top: 116,
}));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", () => ({
  Platform: h.platform,
  View: ({
    ref,
    onLayout,
    children,
  }: PropsWithChildren<{
    ref: Ref<{ measureInWindow: (done: (x: number, y: number) => void) => void }>;
    onLayout?: () => void;
  }>) => {
    useImperativeHandle(ref, () => ({ measureInWindow: (done) => done(0, h.top) }));
    h.layout = onLayout;
    return <div>{children}</div>;
  },
  KeyboardAvoidingView: ({
    behavior,
    keyboardVerticalOffset,
    children,
  }: PropsWithChildren<{ behavior?: string; keyboardVerticalOffset: number }>) => (
    <div data-testid="avoiding" data-behavior={behavior} data-offset={keyboardVerticalOffset}>
      {children}
    </div>
  ),
}));
afterEach(() => {
  cleanup();
  h.platform.OS = "ios";
});

it("counts the header above the page, so the keyboard cannot cover its footer", () => {
  render(<KeyboardAvoidingPage>Message box</KeyboardAvoidingPage>);
  act(() => h.layout?.());
  expect(screen.getByTestId("avoiding").dataset).toMatchObject({
    behavior: "padding",
    offset: "116",
  });
});

it("leaves the browser and Android to resize the page themselves", () => {
  h.platform.OS = "web";
  render(<KeyboardAvoidingPage>Message box</KeyboardAvoidingPage>);
  expect(h.layout).toBeUndefined();
  expect(screen.getByTestId("avoiding").dataset.behavior).toBeUndefined();
});
