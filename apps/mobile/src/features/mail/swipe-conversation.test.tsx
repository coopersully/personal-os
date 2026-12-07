// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import type {
  GestureResponderEvent,
  PanResponderCallbacks,
  PanResponderGestureState,
} from "react-native";
import { afterEach, expect, it, vi } from "vitest";
import { SwipeConversation } from "./swipe-conversation.ios";

vi.mock("react-native-reanimated", () => import("../../../test/reanimated"));
vi.mock("expo-haptics", () => ({
  impactAsync: vi.fn(async () => undefined),
  selectionAsync: vi.fn(async () => undefined),
  ImpactFeedbackStyle: { Light: "light" },
}));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({ callbacks: {} as PanResponderCallbacks }));
vi.mock("../../navigation/use-stable-pan", () => ({
  useStablePan: (callbacks: PanResponderCallbacks) => {
    h.callbacks = callbacks;
    return { panHandlers: {} };
  },
}));
vi.mock("react-native", async () => {
  const native = await import("../../../test/native");
  return {
    ...native,
    Animated: {
      Value: class {
        interpolate() {
          return 72;
        }
        setValue() {}
        stopAnimation() {}
      },
      View: native.View,
      spring: () => ({ start: () => {} }),
    },
  };
});
vi.mock("../../components/icons", () => ({ Icon: () => null }));
afterEach(cleanup);
it("commits horizontal swipes once on release and ignores short, vertical and unavailable actions", () => {
  const read = vi.fn(),
    archive = vi.fn();
  const actions = [
    { id: "unread", label: "Mark as read", icon: "mail" as const, onPress: read },
    { id: "archive", label: "Archive", icon: "archive" as const, onPress: archive },
  ];
  const view = render(
    <SwipeConversation actions={actions} selecting={false}>
      Message
    </SwipeConversation>,
  );
  const e = {} as GestureResponderEvent;
  const gesture = (dx: number, dy: number) => ({ dx, dy }) as PanResponderGestureState;
  const capture = (dx: number, dy: number) =>
    h.callbacks.onMoveShouldSetPanResponderCapture?.(e, gesture(dx, dy));
  const release = (dx: number, dy: number) =>
    act(() => h.callbacks.onPanResponderRelease?.(e, gesture(dx, dy)));
  expect(capture(5, 60)).toBe(false);
  expect(capture(90, 2)).toBe(true);
  act(() => h.callbacks.onPanResponderMove?.(e, gesture(85, 1)));
  expect(screen.getByText("Mark as read")).toBeTruthy();
  act(() => h.callbacks.onPanResponderMove?.(e, gesture(-90, 1)));
  expect(screen.getByText("Archive")).toBeTruthy();
  release(45, 0);
  expect(read).not.toHaveBeenCalled();
  release(90, 2);
  release(-85, 0);
  expect(read).toHaveBeenCalledTimes(1);
  expect(archive).toHaveBeenCalledTimes(1);
  view.rerender(
    <SwipeConversation
      actions={actions}
      selecting={false}
      swipe={{ left: "none", right: "archive" }}
    >
      Message
    </SwipeConversation>,
  );
  expect(capture(-90, 0)).toBe(false);
  release(90, 0);
  expect(archive).toHaveBeenCalledTimes(2);

  view.rerender(
    <SwipeConversation actions={actions.slice(0, 1)} selecting={false}>
      Message
    </SwipeConversation>,
  );
  expect(capture(-90, 0)).toBe(false);
  view.rerender(
    <SwipeConversation actions={actions} selecting>
      Message
    </SwipeConversation>,
  );
  expect(capture(90, 0)).toBe(false);
});
