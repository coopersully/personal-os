// @vitest-environment jsdom

import { renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useDirtyDismiss } from "./use-dirty-dismiss";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  prevent: undefined as undefined | ((event: { repeat: () => void }) => void),
  alert: vi.fn(),
}));
vi.mock("expo-router", () => ({
  usePreventRemove: (_active: boolean, callback: (event: { repeat: () => void }) => void) => {
    h.prevent = callback;
    return () => {};
  },
}));
vi.mock("react-native", () => ({ Alert: { alert: h.alert }, Platform: { OS: "web" } }));

afterEach(() => vi.unstubAllGlobals());

it("asks through the browser, since React Native Web has no Alert dialog", () => {
  const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
  vi.stubGlobal("confirm", confirm);
  renderHook(() => useDirtyDismiss(true, false));
  const repeat = vi.fn();
  h.prevent?.({ repeat });
  expect(repeat).not.toHaveBeenCalled();
  h.prevent?.({ repeat });
  expect(repeat).toHaveBeenCalledOnce();
  expect(confirm).toHaveBeenCalledWith("Discard changes?\n\nYour unsaved changes will be lost.");
  expect(h.alert).not.toHaveBeenCalled();
});
