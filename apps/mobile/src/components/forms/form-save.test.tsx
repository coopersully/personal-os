// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { CSSProperties, PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FloatingAdd, FormSave, FormSaveSpace } from "./form-save";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
type Frame = { endCoordinates: { screenY: number } };
const h = vi.hoisted(() => ({
  listeners: new Map<string, Set<(event: Frame) => void>>(),
  subscribe: vi.fn(),
  bottomInset: 34,
  platform: { OS: "ios" },
}));
vi.mock("react-native", () => {
  const PositionedView = ({
    children,
    style,
    testID = "save-position",
  }: PropsWithChildren<{ style: CSSProperties; testID?: string }>) => (
    <div data-testid={testID} style={style}>
      {children}
    </div>
  );
  return {
    View: PositionedView,
    Text: ({ children }: PropsWithChildren) => <span>{children}</span>,
    KeyboardAvoidingView: PositionedView,
    Platform: h.platform,
    StyleSheet: { create: <T,>(value: T) => value },
    useWindowDimensions: () => ({ width: 390, height: 844 }),
    Keyboard: {
      addListener: (name: string, callback: (event: Frame) => void) => {
        h.subscribe(name);
        const listeners = h.listeners.get(name) ?? new Set();
        listeners.add(callback);
        h.listeners.set(name, listeners);
        return { remove: () => listeners.delete(callback) };
      },
    },
    Pressable: ({
      children,
      accessibilityLabel,
      disabled,
      onPress,
      style,
    }: PropsWithChildren<{
      accessibilityLabel: string;
      disabled?: boolean;
      onPress: () => void;
      style: (state: { pressed: boolean }) => CSSProperties;
    }>) => (
      <button
        type="button"
        data-testid={h.platform.OS === "ios" ? "save-surface" : undefined}
        style={style({ pressed: false })}
        aria-label={accessibilityLabel}
        disabled={disabled}
        onClick={onPress}
      >
        {children}
      </button>
    ),
  };
});
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ bottom: h.bottomInset }),
}));
vi.mock("../../theme", () => ({
  useTheme: () => ({
    ink: "rgb(1, 1, 1)",
    canvas: "rgb(2, 2, 2)",
    white: "rgb(3, 3, 3)",
    tasks: "rgb(4, 4, 4)",
  }),
  workspaceColor: () => "",
}));
vi.mock("../settings-accent", () => ({ useSettingsAccent: () => "blue" }));
vi.mock("../icons", () => ({ Icon: () => null }));
vi.mock("../glass-surface", () => ({
  GlassSurface: ({ children, style }: PropsWithChildren<{ style: CSSProperties }>) => (
    <div data-testid="save-surface" style={style}>
      {children}
    </div>
  ),
}));
const frame = (screenY: number) =>
  act(() => {
    for (const listener of h.listeners.get("keyboardWillChangeFrame") ?? [])
      listener({ endCoordinates: { screenY } });
  });
const hide = () =>
  act(() => {
    for (const listener of h.listeners.get("keyboardDidHide") ?? [])
      listener({ endCoordinates: { screenY: 844 } });
  });
afterEach(cleanup);
beforeEach(() => {
  h.listeners.clear();
  h.subscribe.mockClear();
  h.bottomInset = 34;
  h.platform.OS = "ios";
});
it("keeps the actual Save above changing keyboard frames and returns to its safe-area position when hidden", () => {
  const save = vi.fn();
  render(<FormSave disabled={false} onPress={save} />);
  expect(screen.getAllByTestId("save-position")[0]).toHaveStyle({ bottom: "0px", right: "18px" });
  expect(screen.getByTestId("save-surface")).toHaveStyle({ marginBottom: "34px" });
  frame(510);
  expect(screen.getAllByTestId("save-position")[0]).toHaveStyle({ bottom: "334px" });
  // The home indicator is under the keyboard, so its room is given back to the form.
  expect(screen.getByTestId("save-surface")).toHaveStyle({ marginBottom: "12px" });
  frame(600);
  expect(screen.getAllByTestId("save-position")[0]).toHaveStyle({ bottom: "244px" });
  // The words are on the button, not only in its accessible name.
  expect(screen.getByText("Save changes")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  expect(save).toHaveBeenCalledOnce();
  hide();
  expect(screen.getAllByTestId("save-position")[0]).toHaveStyle({ bottom: "0px" });
  expect(screen.getByTestId("save-surface")).toHaveStyle({ marginBottom: "34px" });
});
it("retains explicit offset authority without subscribing to duplicate keyboard events", () => {
  h.bottomInset = 0;
  const view = render(<FormSave disabled onPress={vi.fn()} keyboardOffset={120} />);
  expect(screen.getAllByTestId("save-position")[0]).toHaveStyle({ bottom: "120px" });
  expect(screen.getByTestId("save-surface")).toHaveStyle({ marginBottom: "16px" });
  expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
  // While it waits it is faint, so it stands on the page's own color.
  expect(screen.getByTestId("save-backing")).toHaveStyle({ bottom: "16px" });
  expect(h.subscribe).not.toHaveBeenCalled();
  frame(510);
  hide();
  expect(screen.getAllByTestId("save-position")[0]).toHaveStyle({ bottom: "120px" });
  view.rerender(<FormSave disabled onPress={vi.fn()} keyboardOffset={0} />);
  expect(screen.getAllByTestId("save-position")[0]).toHaveStyle({ bottom: "0px" });
  expect(h.subscribe).not.toHaveBeenCalled();
});
it("removes default subscriptions when an explicit offset takes over and resubscribes when default returns", () => {
  const view = render(<FormSave disabled={false} onPress={vi.fn()} />);
  frame(510);
  view.rerender(<FormSave disabled={false} onPress={vi.fn()} keyboardOffset={42} />);
  expect([...h.listeners.values()].every((listeners) => listeners.size === 0)).toBe(true);
  frame(600);
  hide();
  expect(screen.getAllByTestId("save-position")[0]).toHaveStyle({ bottom: "42px" });
  view.rerender(<FormSave disabled={false} onPress={vi.fn()} />);
  frame(600);
  expect(screen.getAllByTestId("save-position")[0]).toHaveStyle({ bottom: "244px" });
});
it("cleans up keyboard subscriptions on unmount and clamps an offscreen keyboard to zero", () => {
  const view = render(<FormSave disabled={false} onPress={vi.fn()} />);
  frame(900);
  expect(screen.getAllByTestId("save-position")[0]).toHaveStyle({ bottom: "0px" });
  expect(h.listeners.get("keyboardWillChangeFrame")?.size).toBe(1);
  expect(h.listeners.get("keyboardDidHide")?.size).toBe(1);
  view.unmount();
  expect([...h.listeners.values()].every((listeners) => listeners.size === 0)).toBe(true);
});
it("holds room for the button above an open keyboard, and none otherwise", () => {
  render(<FormSaveSpace />);
  expect(screen.queryByTestId("form-save-space")).toBeNull();
  frame(510);
  // Keyboard, button and the gap on both sides of it.
  expect(screen.getByTestId("form-save-space")).toHaveStyle({ height: "414px" });
  hide();
  expect(screen.queryByTestId("form-save-space")).toBeNull();
});

it("ends a page above its floating button without a keyboard when asked", () => {
  render(<FormSaveSpace always />);
  // The 34-point home indicator, the 56-point button and a gap.
  expect(screen.getByTestId("form-save-space")).toHaveStyle({ height: "102px" });
  frame(510);
  expect(screen.getByTestId("form-save-space")).toHaveStyle({ height: "414px" });
});

it("is solid on iPhone, in the workspace's color or ink", () => {
  const view = render(<FormSave disabled={false} onPress={vi.fn()} />);
  const surface = () => screen.getByTestId("save-surface");
  expect(surface()).toHaveStyle({ backgroundColor: "rgb(1, 1, 1)", height: "56px", opacity: 1 });
  view.rerender(<FormSave disabled workspace="tasks" onPress={vi.fn()} />);
  expect(surface()).toHaveStyle({ backgroundColor: "rgb(4, 4, 4)", opacity: 0.4 });
  const add = vi.fn();
  view.rerender(<FloatingAdd label="Add task" workspace="tasks" onPress={add} />);
  expect(surface()).toHaveStyle({ backgroundColor: "rgb(4, 4, 4)", minWidth: "56px" });
  expect(screen.queryByText("Add task")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Add task" }));
  expect(add).toHaveBeenCalledOnce();
  view.rerender(<FloatingAdd label="Add goal" onPress={add} />);
  expect(surface()).toHaveStyle({ backgroundColor: "rgb(1, 1, 1)" });
});

it("keeps the browser's glass", () => {
  h.platform.OS = "web";
  render(<FormSave disabled={false} onPress={vi.fn()} />);
  expect(screen.getAllByTestId("save-position")[0]).toHaveStyle({ right: "20px" });
  expect(screen.getByTestId("save-surface").tagName).toBe("DIV");
});
it("lays the footer and its feedback out after the viewport with keyboard clearance", () => {
  render(<FormSave footer disabled={false} onPress={vi.fn()} />);
  const footer = screen.getAllByTestId("save-position")[0];
  expect(footer).toHaveStyle({ flexShrink: "0", paddingBottom: "0px" });
  expect(footer).not.toHaveStyle({ position: "absolute" });
  frame(510);
  expect(footer).toHaveStyle({ paddingBottom: "334px" });
});
