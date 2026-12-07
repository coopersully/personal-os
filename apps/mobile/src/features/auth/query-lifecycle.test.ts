import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-query", () => ({ focusManager: { setEventListener: vi.fn() } }));
vi.mock("react-native", () => ({ AppState: { addEventListener: vi.fn() } }));

import { appStateFocusListener, bindForegroundRefresh } from "./query-lifecycle";

function fakeAppState() {
  let listener: ((state: "active" | "background" | "inactive") => void) | undefined;
  const remove = vi.fn();
  return {
    remove,
    emit: (state: "active" | "background" | "inactive") => listener?.(state),
    addEventListener: vi.fn((_type: "change", next: typeof listener) => {
      listener = next;
      return { remove };
    }),
  };
}

describe("foreground refresh", () => {
  it("reports focus only while the app is active", () => {
    const appState = fakeAppState();
    const setFocused = vi.fn();
    const cleanup = appStateFocusListener(appState)(setFocused);
    appState.emit("background");
    appState.emit("inactive");
    appState.emit("active");
    expect(setFocused.mock.calls).toEqual([[false], [false], [true]]);
    cleanup();
    expect(appState.remove).toHaveBeenCalledOnce();
  });

  it("installs the AppState listener on the focus manager and detaches it", () => {
    const appState = fakeAppState();
    const manager = { setEventListener: vi.fn() };
    const unbind = bindForegroundRefresh(manager, appState);
    const setup = manager.setEventListener.mock.calls[0]?.[0];
    const setFocused = vi.fn();
    const detach = setup(setFocused);
    appState.emit("active");
    expect(setFocused).toHaveBeenCalledWith(true);
    unbind();
    const noop = manager.setEventListener.mock.calls[1]?.[0];
    expect(noop(setFocused)()).toBeUndefined();
    detach();
    expect(appState.remove).toHaveBeenCalledOnce();
  });

  it("defaults to TanStack's focus manager and React Native AppState", async () => {
    const { focusManager } = await import("@tanstack/react-query");
    bindForegroundRefresh();
    expect(focusManager.setEventListener).toHaveBeenCalledOnce();
  });
});
