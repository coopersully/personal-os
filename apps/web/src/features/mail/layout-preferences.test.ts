// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useMacMailSplit } from "./layout-preferences";

const layout = { "mail-list": 34, "mail-reader": 66 };

afterEach(() => vi.unstubAllGlobals());

it("leaves browser and explicit single-pane layouts alone", () => {
  const { result, rerender } = renderHook((split) => useMacMailSplit(split, layout), {
    initialProps: true,
  });
  expect(result.current).toEqual({});
  vi.stubGlobal("webkit", { messageHandlers: { nohmiGlass: {} } });
  rerender(true);
  expect(result.current).toEqual({});
  vi.stubGlobal("webkit", { messageHandlers: { nohmiGlass: { postMessage: vi.fn() } } });
  rerender(false);
  expect(result.current).toEqual({});
});

it("recovers the preferred Mail split after chat shrinks the reader below its minimum", () => {
  vi.stubGlobal("webkit", { messageHandlers: { nohmiGlass: { postMessage: vi.fn() } } });
  const disconnect = vi.fn();
  let resize = (_width: number) => {};
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(cb: (entries: { contentRect: { width: number } }[]) => void) {
        resize = (width) => cb([{ contentRect: { width } }]);
      }
      observe() {}
      disconnect = disconnect;
    },
  );
  let frame = () => {};
  vi.stubGlobal("requestAnimationFrame", (cb: () => void) => {
    frame = cb;
    return 42;
  });
  const cancel = vi.fn();
  vi.stubGlobal("cancelAnimationFrame", cancel);
  const { result, unmount } = renderHook(() => useMacMailSplit(true, layout));
  const { elementRef, groupRef } = result.current;
  if (!groupRef || !elementRef) throw new Error("Expected native split view");
  const setLayout = vi.fn();
  const getLayout = vi.fn().mockReturnValue(layout);
  groupRef.current = { getLayout, setLayout };
  act(() => elementRef(document.createElement("div")));
  resize(826);
  frame();
  expect(setLayout).not.toHaveBeenCalled();
  resize(506);
  getLayout.mockReturnValue({ "mail-list": 43.75, "mail-reader": 56.25 });
  resize(600);
  resize(600);
  expect(setLayout).not.toHaveBeenCalled();
  resize(826);
  frame();
  expect(setLayout).toHaveBeenCalledExactlyOnceWith(layout);
  unmount();
  expect(disconnect).toHaveBeenCalledOnce();
  expect(cancel).toHaveBeenLastCalledWith(42);
});
