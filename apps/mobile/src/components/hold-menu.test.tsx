// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { GestureResponderEvent, PanResponderCallbacks } from "react-native";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type HoldMenu, useHoldMenu } from "./hold-menu";
import { HoldPressable } from "./hold-pressable";
import { modalLeaveMs, trackModal } from "./open-modals";
import type { RowAction } from "./row-action-button";
import { SwipeRow as PlainRow } from "./swipe-row";
import { SwipeRow } from "./swipe-row.ios";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  platform: { OS: "ios" },
  tick: vi.fn(),
  pan: undefined as PanResponderCallbacks | undefined,
}));
vi.mock("react-native", async () => ({
  ...(await import("../../test/native")),
  Platform: h.platform,
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
vi.mock("./haptics", () => ({ tick: h.tick }));
vi.mock("./icons", () => ({ Icon: () => null }));
vi.mock("../navigation/use-stable-pan", () => ({
  useStablePan: (callbacks: PanResponderCallbacks) => {
    h.pan = callbacks;
    return { panHandlers: {} };
  },
}));
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.runAllTimers();
  vi.useRealTimers();
  vi.clearAllMocks();
  h.platform.OS = "ios";
});

const action = (id: string, over: Partial<RowAction> = {}): RowAction => ({
  id,
  label: id,
  icon: "check",
  onPress: vi.fn(),
  ...over,
});
const row = (hold?: RowAction[]) => (
  <HoldPressable name="Rent" hold={hold} accessibilityLabel="Rent" style={() => ({})} />
);

it("opens one menu at the finger with a light tap, destructive actions last", () => {
  const remove = action("Delete", { destructive: true });
  const edit = action("Edit");
  render(row([remove, edit]));
  expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  fireEvent.contextMenu(screen.getByRole("button", { name: "Rent" }));
  expect(h.tick).toHaveBeenCalledOnce();
  const words = screen.getAllByRole("button").map((button) => button.textContent);
  expect(words.indexOf("Edit")).toBeLessThan(words.indexOf("Delete"));
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  expect(edit.onPress).toHaveBeenCalledOnce();
  expect(remove.onPress).not.toHaveBeenCalled();
});

it("does nothing on a row without actions", () => {
  render(row([]));
  fireEvent.contextMenu(screen.getByRole("button", { name: "Rent" }));
  expect(h.tick).not.toHaveBeenCalled();
  expect(screen.getAllByRole("button")).toHaveLength(1);
});

/** Reads what the hook gives a row, which the browser's own row can't show. */
function read(actions: RowAction[]) {
  let hold: HoldMenu | undefined;
  function Host() {
    hold = useHoldMenu("Rent", actions);
    return hold.menu;
  }
  render(<Host />);
  return hold?.props as HoldMenu["props"] & { onContextMenu?: (event: object) => void };
}

it("gives VoiceOver the same actions, without the ones that can’t run now", () => {
  const edit = action("Edit");
  const props = read([edit, action("Pause", { disabled: true })]);
  expect(props.accessibilityActions).toEqual([{ name: "Edit", label: "Edit" }]);
  props.onAccessibilityAction?.({ nativeEvent: { actionName: "Edit" } } as never);
  props.onAccessibilityAction?.({ nativeEvent: { actionName: "Pause" } } as never);
  expect(edit.onPress).toHaveBeenCalledOnce();
  expect(props.onContextMenu).toBeUndefined();
});

it("opens on a right-click in a browser, once", () => {
  h.platform.OS = "web";
  const props = read([action("Edit")]);
  const event = {
    defaultPrevented: true,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
    nativeEvent: { pageX: 10, pageY: 20 },
  };
  // A finger held on a touch screen already opened it.
  props.onContextMenu?.(event);
  expect(event.preventDefault).not.toHaveBeenCalled();
  fireEvent.click(document.body);
  props.onContextMenu?.({ ...event, defaultPrevented: false });
  expect(event.preventDefault).toHaveBeenCalledOnce();
  expect(event.stopPropagation).toHaveBeenCalledOnce();
});

it("keeps the menu open when a browser turns the lifted finger into a click", () => {
  h.platform.OS = "web";
  const edit = action("Edit");
  const props = read([edit]);
  const holdIt = () =>
    act(() => props.onLongPress?.({ nativeEvent: { pageX: 1, pageY: 1, touches: [{}] } } as never));
  holdIt();
  fireEvent.click(screen.getByRole("button", { name: "Close menu" }));
  fireEvent.pointerUp(document.body);
  act(() => void vi.runAllTimers());
  // The menu is still here, and the next tap counts.
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  act(() => void vi.runAllTimers());
  expect(edit.onPress).toHaveBeenCalledOnce();
  // A browser that never says the finger was lifted doesn't lose the next tap either.
  holdIt();
  fireEvent.pointerDown(screen.getByRole("button", { name: "Edit" }));
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  act(() => void vi.runAllTimers());
  expect(edit.onPress).toHaveBeenCalledTimes(2);
});

const swipe = (dx: number, dy = 0) => {
  const asks = h.pan?.onMoveShouldSetPanResponderCapture?.(
    {} as GestureResponderEvent,
    { dx, dy } as never,
  );
  if (asks) h.pan?.onPanResponderRelease?.({} as GestureResponderEvent, { dx, dy } as never);
  return !!asks;
};
it("swipes to the action on that side, and never while a menu is open", () => {
  const done = action("Done");
  const tomorrow = action("Tomorrow", { disabled: true });
  render(
    <SwipeRow right={done} left={tomorrow}>
      Task
    </SwipeRow>,
  );
  expect(swipe(90)).toBe(true);
  expect(done.onPress).toHaveBeenCalledOnce();
  expect(swipe(-90)).toBe(false);
  expect(swipe(20, 40)).toBe(false);
  expect(swipe(40)).toBe(true);
  expect(done.onPress).toHaveBeenCalledOnce();
  const closed = trackModal();
  expect(swipe(90)).toBe(false);
  closed();
  // The menu is still sliding away.
  expect(swipe(90)).toBe(false);
  vi.advanceTimersByTime(modalLeaveMs);
  expect(swipe(90)).toBe(true);
});

it("leaves a row as it is where there are no swipes", () => {
  render(<PlainRow right={action("Done")}>Task</PlainRow>);
  expect(screen.getByText("Task")).toBeVisible();
});
