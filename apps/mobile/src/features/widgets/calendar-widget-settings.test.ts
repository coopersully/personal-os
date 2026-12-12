import { beforeEach, expect, it, vi } from "vitest";
import { CalendarWidgetSettings as elsewhere } from "./calendar-widget-settings";
import {
  hideLockScreenTitlesKey,
  readHideLockScreenTitles,
  writeHideLockScreenTitles,
} from "./calendar-widget-settings.ios";

const h = vi.hoisted(() => ({
  ios: { bundleIdentifier: "app.personal-os.mobile" } as { bundleIdentifier?: string } | undefined,
  values: new Map<string, string>(),
  groups: [] as string[],
  reloadWidget: vi.fn(),
  fail: false,
  error: vi.fn(),
}));
vi.mock("expo-constants", () => ({
  default: {
    get expoConfig() {
      return { ios: h.ios };
    },
  },
}));
vi.mock("sonner-native", () => ({ toast: { error: h.error } }));
vi.mock("../tasks/ui", () => ({ Section: () => null, ToggleRow: () => null }));
vi.mock("@bacons/apple-targets", () => ({
  ExtensionStorage: class {
    static reloadWidget = h.reloadWidget;
    constructor(group: string) {
      h.groups.push(group);
    }
    get(key: string) {
      return h.values.get(key) ?? null;
    }
    set(key: string, value: number) {
      if (h.fail) throw new Error("App Group unavailable");
      h.values.set(key, String(value));
    }
    remove(key: string) {
      h.values.delete(key);
    }
  },
}));

beforeEach(() => {
  h.ios = { bundleIdentifier: "app.personal-os.mobile" };
  h.values.clear();
  h.groups = [];
  h.fail = false;
  vi.clearAllMocks();
});

it("is off by default and saves the choice for this iPhone's widgets", () => {
  expect(readHideLockScreenTitles()).toBe(false);
  expect(writeHideLockScreenTitles(true)).toBe(true);
  expect(h.values.get(hideLockScreenTitlesKey)).toBe("1");
  expect(h.groups).toContain("group.app.personal-os.mobile");
  expect(readHideLockScreenTitles()).toBe(true);
  expect(writeHideLockScreenTitles(false)).toBe(true);
  expect(readHideLockScreenTitles()).toBe(false);
  expect(h.reloadWidget).toHaveBeenCalledTimes(2);
  // Success stays silent.
  expect(h.error).not.toHaveBeenCalled();
});

it("reports a failed save through Sonner and keeps the old value", () => {
  h.fail = true;
  expect(writeHideLockScreenTitles(true)).toBe(false);
  expect(h.error).toHaveBeenCalledWith("Couldn’t change Lock Screen titles", {
    description: "App Group unavailable",
  });
  expect(readHideLockScreenTitles()).toBe(false);
  h.ios = undefined;
  expect(writeHideLockScreenTitles(true)).toBe(false);
  expect(h.error).toHaveBeenLastCalledWith("Couldn’t change Lock Screen titles", {
    description: "Widgets aren't set up on this iPhone.",
  });
});

it("offers nothing on other platforms", () => {
  expect(elsewhere()).toBeNull();
});
