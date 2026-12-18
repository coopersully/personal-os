// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { floatingLayoutKey, useFloatingChat } from "./floating-chat";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});

const area = { width: 1280, height: 800, leading: 296 };
const pointer = (pointerId: number, clientX: number, clientY: number, button = 0) => ({
  nativeEvent: { pointerId, clientX, clientY, button, isPrimary: true },
  currentTarget: { setPointerCapture: vi.fn() },
});
const key = (name: string) => ({ key: name, preventDefault: vi.fn() });
const saved = () => JSON.parse(localStorage.getItem(floatingLayoutKey) ?? "null");

afterEach(() => localStorage.clear());

it("starts in the lower right and keeps clear of the rail when moved left", () => {
  const { result } = renderHook(() => useFloatingChat(area));
  expect(result.current.corner).toBe("bottom-right");
  expect(result.current.style).toMatchObject({ width: 344, height: 420, right: 16, bottom: 16 });
  act(() => result.current.move.onKeyDown(key("ArrowLeft")));
  act(() => result.current.move.onKeyDown(key("ArrowUp")));
  expect(result.current.corner).toBe("top-left");
  expect(result.current.style).toMatchObject({ left: 312, top: 16 });
  expect(saved()).toMatchObject({ right: false, bottom: false });
  // Other keys do nothing.
  const other = key("Enter");
  act(() => result.current.move.onKeyDown(other));
  expect(other.preventDefault).not.toHaveBeenCalled();
});

it("snaps a dragged pane to the nearest corner and previews the drag", () => {
  const { result } = renderHook(() => useFloatingChat(area));
  act(() => result.current.move.onPointerDown(pointer(1, 1000, 600)));
  act(() => result.current.move.onPointerMove(pointer(1, 400, 100)));
  expect(result.current.style.transform).toEqual([{ translateX: -600 }, { translateY: -500 }]);
  // Another pointer is ignored while one drag is in progress.
  act(() => result.current.move.onPointerDown(pointer(2, 0, 0)));
  act(() => result.current.move.onPointerMove(pointer(2, 50, 50)));
  act(() => result.current.move.onPointerUp(pointer(1, 400, 100)));
  expect(result.current.corner).toBe("top-left");
  expect(result.current.style.transform).toBeUndefined();
});

it("treats a click, a cancelled drag and a secondary button as no move", () => {
  const { result } = renderHook(() => useFloatingChat(area));
  act(() => result.current.move.onPointerDown(pointer(1, 1000, 600)));
  act(() => result.current.move.onPointerUp(pointer(1, 1001, 600)));
  act(() => result.current.move.onPointerDown(pointer(1, 1000, 600)));
  act(() => result.current.move.onPointerCancel(pointer(1, 100, 100)));
  act(() => result.current.move.onPointerDown(pointer(1, 1000, 600, 2)));
  act(() => result.current.move.onPointerUp(pointer(1, 100, 100)));
  expect(result.current.corner).toBe("bottom-right");
  expect(saved()).toBeNull();
});

it("resizes from the grip within its limits", () => {
  const { result } = renderHook(() => useFloatingChat(area));
  act(() => result.current.resize.onPointerDown(pointer(1, 900, 400)));
  act(() => result.current.resize.onPointerMove(pointer(1, 860, 380)));
  expect(result.current.style).toMatchObject({ width: 384, height: 440 });
  act(() => result.current.resize.onPointerUp(pointer(1, 0, 0)));
  // Never taller than the window, even during the preview.
  expect(saved()).toMatchObject({ width: 640, height: 768 });
  act(() => result.current.resize.onKeyDown(key("ArrowRight")));
  expect(saved()).toMatchObject({ width: 616 });
});

it("restores a saved layout, clamps it to the window and ignores invalid values", () => {
  localStorage.setItem(
    floatingLayoutKey,
    JSON.stringify({ right: false, bottom: false, width: 9000, height: 100 }),
  );
  const small = renderHook(() => useFloatingChat({ width: 700, height: 500, leading: 64 }));
  expect(small.result.current.corner).toBe("top-left");
  expect(small.result.current.style).toMatchObject({ width: 604, height: 280, left: 80 });
  localStorage.setItem(floatingLayoutKey, "{not json");
  const invalid = renderHook(() => useFloatingChat(area));
  expect(invalid.result.current.corner).toBe("bottom-right");
});
