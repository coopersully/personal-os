// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import type { GestureResponderEvent } from "react-native";
import { beforeEach, expect, it, vi } from "vitest";
import { useSteadyPress } from "./steady-press";

const h = vi.hoisted(() => ({ os: "ios" }));
vi.mock("react-native", () => ({
  Platform: {
    get OS() {
      return h.os;
    },
  },
}));

const at = (pageX?: number) => ({ nativeEvent: { pageX } }) as GestureResponderEvent;
const row = (open: () => void) => renderHook(() => useSteadyPress(open)).result.current;
beforeEach(() => {
  h.os = "ios";
});

it("opens a row on a tap, and not on a sideways swipe that ends on it", () => {
  const open = vi.fn();
  const press = row(open);
  press.onPressIn?.(at(100));
  press.onPress?.(at(106));
  expect(open).toHaveBeenCalledTimes(1);
  press.onPressIn?.(at(100));
  press.onPress?.(at(180));
  press.onPressIn?.(at(180));
  press.onPress?.(at(100));
  expect(open).toHaveBeenCalledTimes(1);
});

it("opens for VoiceOver, which presses without a place", () => {
  const open = vi.fn();
  const press = row(open);
  press.onPress?.(at(300));
  press.onPressIn?.(at(100));
  press.onPress?.(at());
  expect(open).toHaveBeenCalledTimes(2);
});

it("leaves a browser's own presses alone", () => {
  h.os = "web";
  const open = vi.fn();
  expect(row(open)).toEqual({ onPress: open, onPressIn: undefined });
});
