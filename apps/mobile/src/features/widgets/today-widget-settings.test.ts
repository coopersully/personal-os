import { beforeEach, expect, it, vi } from "vitest";
import * as elsewhere from "./today-widget-settings";
import {
  setShowRitualStepsOnLockScreen,
  setShowTitlesOnLockScreen,
  showRitualStepsOnLockScreen,
  showTitlesOnLockScreen,
} from "./today-widget-settings.ios";

const h = vi.hoisted(() => ({
  ios: { bundleIdentifier: "app.personal-os.mobile" } as { bundleIdentifier?: string } | undefined,
  values: new Map<string, string>(),
  groups: [] as string[],
  reloadWidget: vi.fn(),
  fail: false,
  ignoreRemoval: false,
}));
vi.mock("@bacons/apple-targets", () => ({
  ExtensionStorage: class {
    static reloadWidget = h.reloadWidget;
    constructor(group: string) {
      h.groups.push(group);
    }
    get(key: string) {
      if (h.fail) throw new Error("no group");
      return h.values.get(key) ?? null;
    }
    set(key: string, value: string) {
      if (h.fail) throw new Error("no group");
      h.values.set(key, value);
    }
    remove(key: string) {
      if (!h.ignoreRemoval) h.values.delete(key);
    }
  },
}));
vi.mock("expo-constants", () => ({
  default: {
    get expoConfig() {
      return { ios: h.ios };
    },
  },
}));

beforeEach(() => {
  h.ios = { bundleIdentifier: "app.personal-os.mobile" };
  h.values.clear();
  h.groups = [];
  h.reloadWidget.mockClear();
  h.fail = false;
  h.ignoreRemoval = false;
});

it("keeps titles off a locked iPhone until the person turns them on", () => {
  expect(showTitlesOnLockScreen()).toBe(false);
  expect(setShowTitlesOnLockScreen(true)).toBe(true);
  // The key and value the widget extension reads (TodayWidgetSettings).
  expect(h.values.get("todayShowTitlesOnLockScreen")).toBe("1");
  expect(h.groups).toContain("group.app.personal-os.mobile");
  expect(showTitlesOnLockScreen()).toBe(true);
  expect(h.reloadWidget).toHaveBeenCalledOnce();
  expect(setShowTitlesOnLockScreen(false)).toBe(true);
  expect(h.values.has("todayShowTitlesOnLockScreen")).toBe(false);
  expect(showTitlesOnLockScreen()).toBe(false);
});

it("reports a change that could not be saved and reads off without the App Group", () => {
  h.fail = true;
  expect(setShowTitlesOnLockScreen(true)).toBe(false);
  expect(showTitlesOnLockScreen()).toBe(false);
  h.ios = undefined;
  expect(setShowTitlesOnLockScreen(true)).toBe(false);
  expect(showTitlesOnLockScreen()).toBe(false);
});

it("names ritual steps until the person hides them", () => {
  expect(showRitualStepsOnLockScreen()).toBe(true);
  expect(setShowRitualStepsOnLockScreen(false)).toBe(true);
  expect(showRitualStepsOnLockScreen()).toBe(false);
  h.ignoreRemoval = true;
  expect(setShowRitualStepsOnLockScreen(true)).toBe(false);
  h.ignoreRemoval = false;
  expect(setShowRitualStepsOnLockScreen(true)).toBe(true);
  expect(showRitualStepsOnLockScreen()).toBe(true);
  // Unreadable settings may hold a "hide", so nothing is named.
  h.fail = true;
  expect(showRitualStepsOnLockScreen()).toBe(false);
  expect(setShowRitualStepsOnLockScreen(false)).toBe(false);
  h.ios = undefined;
  expect(setShowRitualStepsOnLockScreen(false)).toBe(false);
});

it("keeps nothing on platforms without widgets", () => {
  expect(elsewhere.showTitlesOnLockScreen()).toBe(false);
  expect(elsewhere.setShowTitlesOnLockScreen(true)).toBe(false);
  expect(elsewhere.showRitualStepsOnLockScreen()).toBe(false);
  expect(elsewhere.setShowRitualStepsOnLockScreen(true)).toBe(false);
});

it("does not confirm disabling titles if the shared preference is still enabled", () => {
  h.values.set("todayShowTitlesOnLockScreen", "1");
  h.ignoreRemoval = true;
  expect(setShowTitlesOnLockScreen(false)).toBe(false);
  expect(h.reloadWidget).not.toHaveBeenCalled();
});
