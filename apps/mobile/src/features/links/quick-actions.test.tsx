// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import appConfig from "../../../app.json";
import { pendingLink, takeLink } from "./pending";
import { quickActions } from "./quick-actions";
import { useQuickActions } from "./quick-actions.ios";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  installed: true,
  picked: null as string | null,
  listener: undefined as (() => void) | undefined,
  remove: vi.fn(),
}));
vi.mock("expo", () => ({
  requireOptionalNativeModule: () =>
    h.installed
      ? {
          take: async () => {
            const type = h.picked;
            h.picked = null;
            return type;
          },
          addListener: (_event: string, listener: () => void) => {
            h.listener = listener;
            return { remove: h.remove };
          },
        }
      : null,
}));
function Host() {
  useQuickActions();
  return null;
}
afterEach(() => {
  cleanup();
  takeLink();
  h.installed = true;
  h.picked = null;
  h.listener = undefined;
  h.remove.mockClear();
});

it("opens every shortcut the icon shows, and shows no other", () => {
  const shown = appConfig.expo.ios.infoPlist.UIApplicationShortcutItems;
  expect(shown.map((item) => item.UIApplicationShortcutItemTitle)).toEqual([
    "New task",
    "New event",
    "Write mail",
    "Ask nohmi",
  ]);
  expect(shown.map((item) => item.UIApplicationShortcutItemType)).toEqual(
    Object.keys(quickActions),
  );
});

it("opens the shortcut that launched the app, then one picked while it runs", async () => {
  h.picked = "task";
  const { unmount } = render(<Host />);
  await act(async () => {});
  expect(takeLink()).toEqual({ kind: "screen", href: "/task-new" });
  h.picked = "mail";
  await act(async () => h.listener?.());
  expect(takeLink()).toEqual({ kind: "screen", href: "/mail/compose" });
  unmount();
  expect(h.remove).toHaveBeenCalledOnce();
});

it("ignores an unknown shortcut and a build without the module", async () => {
  h.picked = "someday";
  render(<Host />);
  await act(async () => {});
  expect(pendingLink()).toBeNull();
  cleanup();
  h.installed = false;
  h.picked = "task";
  render(<Host />);
  await act(async () => {});
  expect(pendingLink()).toBeNull();
});
