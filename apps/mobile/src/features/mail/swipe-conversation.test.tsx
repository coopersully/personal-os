// @vitest-environment jsdom
import { colorRoles } from "@personal-os/design-tokens/native";
import { act, cleanup, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import type {
  GestureResponderEvent,
  PanResponderCallbacks,
  PanResponderGestureState,
} from "react-native";
import { afterEach, expect, it, vi } from "vitest";
import { SwipeConversation } from "./swipe-conversation";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  callbacks: {} as PanResponderCallbacks,
  scheme: "light" as "light" | "dark",
}));
// Only an iPhone has swipes, so the test asks for its file by name.
vi.mock("../../components/swipe-row", () => import("../../components/swipe-row.ios"));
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
    useColorScheme: () => h.scheme,
    Text: ({ children, style }: PropsWithChildren<{ style: { color: string } }>) => (
      <span data-color={style.color}>{children}</span>
    ),
    Animated: {
      Value: class {
        interpolate() {
          return 72;
        }
        setValue() {}
        stopAnimation() {}
      },
      View: ({ children, style }: PropsWithChildren<{ style: { backgroundColor?: string } }>) => (
        <div data-background={style.backgroundColor}>{children}</div>
      ),
      spring: () => ({ start: () => {} }),
    },
  };
});
vi.mock("../../components/icons", () => ({
  Icon: ({ color }: { color: string }) => <span data-testid="swipe-icon" data-color={color} />,
}));
afterEach(() => {
  cleanup();
  h.scheme = "light";
});

it.each(["light", "dark"] as const)(
  "pairs %s swipe labels and icons with their tested contrast roles",
  (scheme) => {
    h.scheme = scheme;
    const roles = colorRoles[scheme];
    render(
      <SwipeConversation
        actions={[
          { id: "block", label: "Screen out", icon: "cancel", destructive: true, onPress: vi.fn() },
          { id: "allow", label: "Let in", icon: "check", onPress: vi.fn() },
        ]}
        swipe={{ left: "block", right: "allow" }}
        selecting={false}
      >
        Sender
      </SwipeConversation>,
    );
    for (const [dx, label, background, foreground] of [
      [-90, "Screen out", roles.destructive, roles.canvas],
      [90, "Let in", roles.primary, roles.onPrimary],
    ] as const) {
      act(() =>
        h.callbacks.onPanResponderMove?.(
          {} as GestureResponderEvent,
          { dx, dy: 0 } as PanResponderGestureState,
        ),
      );
      const text = screen.getByText(label);
      expect(text.parentElement).toHaveAttribute("data-background", background);
      expect(text).toHaveAttribute("data-color", foreground);
      expect(screen.getByTestId("swipe-icon")).toHaveAttribute("data-color", foreground);
    }
  },
);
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

it("offers Reply later on a configured snooze swipe and leaves disabled rows alone", () => {
  const later = vi.fn();
  const snooze = vi.fn();
  const row = (disabled: boolean) => (
    <SwipeConversation
      actions={[
        { id: "snooze", label: "Snooze", icon: "clock", onPress: snooze },
        { id: "replyLater", label: "Reply later", icon: "clock", onPress: later, disabled },
      ]}
      swipe={{ left: "snooze", right: "none" }}
      selecting={false}
    >
      Invoice
    </SwipeConversation>
  );
  const view = render(row(false));
  const e = {} as GestureResponderEvent;
  const gesture = { dx: -95, dy: 2 } as PanResponderGestureState;
  act(() => h.callbacks.onPanResponderMove?.(e, gesture));
  expect(screen.getByText("Reply later")).toBeVisible();
  expect(later).not.toHaveBeenCalled();
  act(() => h.callbacks.onPanResponderRelease?.(e, gesture));
  expect(later).toHaveBeenCalledTimes(1);
  view.rerender(row(true));
  act(() => h.callbacks.onPanResponderRelease?.(e, gesture));
  expect(later).toHaveBeenCalledTimes(1);
  expect(snooze).not.toHaveBeenCalled();
});
