import { beforeEach, expect, it, vi } from "vitest";
import * as elsewhere from "./finance-widget-settings";
import { setShowAmountsWhenLocked, showAmountsWhenLocked } from "./finance-widget-settings.ios";

const h = vi.hoisted(() => ({
  ios: { bundleIdentifier: "app.personal-os.mobile" } as { bundleIdentifier?: string } | undefined,
  values: new Map<string, string>(),
  reloadWidget: vi.fn(),
  fail: false,
  ignoreRemoval: false,
}));
vi.mock("@bacons/apple-targets", () => ({
  ExtensionStorage: class {
    static reloadWidget = h.reloadWidget;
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
  h.reloadWidget.mockClear();
  h.fail = false;
  h.ignoreRemoval = false;
});

it("keeps amounts off a locked iPhone until the person turns them on", () => {
  expect(showAmountsWhenLocked()).toBe(false);
  expect(setShowAmountsWhenLocked(true)).toBe(true);
  // The key and value the widget extension reads (FinanceWidgetSettings).
  expect(h.values.get("financeShowAmountsWhenLocked")).toBe("1");
  expect(showAmountsWhenLocked()).toBe(true);
  expect(h.reloadWidget).toHaveBeenCalledOnce();
  expect(setShowAmountsWhenLocked(false)).toBe(true);
  expect(showAmountsWhenLocked()).toBe(false);
});

it("reports a change that did not save and reads off without the App Group", () => {
  expect(setShowAmountsWhenLocked(true)).toBe(true);
  h.ignoreRemoval = true;
  expect(setShowAmountsWhenLocked(false)).toBe(false);
  h.fail = true;
  expect(setShowAmountsWhenLocked(true)).toBe(false);
  expect(showAmountsWhenLocked()).toBe(false);
  h.ios = undefined;
  expect(setShowAmountsWhenLocked(true)).toBe(false);
  expect(showAmountsWhenLocked()).toBe(false);
});

it("offers nothing on other platforms", () => {
  expect(elsewhere.showAmountsWhenLocked()).toBe(false);
  expect(elsewhere.setShowAmountsWhenLocked(true)).toBe(false);
});
