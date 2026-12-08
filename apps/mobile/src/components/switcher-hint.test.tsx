// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  stored: null as string | null,
  fail: false,
  writes: [] as string[],
}));
vi.mock("expo-secure-store", () => ({
  getItemAsync: async () => {
    if (h.fail) throw new Error("locked");
    return h.stored;
  },
  setItemAsync: async (_key: string, value: string) => {
    h.writes.push(value);
  },
}));
vi.mock("react-native", async () => {
  const native = await import("../../test/native");
  return { ...native, Platform: { OS: "ios" } };
});
vi.mock("react-native-reanimated", () => ({ useReducedMotion: () => true }));
vi.mock("../theme", () => ({ useTheme: () => ({ ink: "#000", secondary: "#666" }) }));
vi.mock("./icons", () => ({ Icon: () => null }));

import { markSwitcherSeen, resetSwitcherHint, useSwitcherHint } from "./switcher-hint";

function Probe() {
  return <p>{useSwitcherHint() ? "shown" : "hidden"}</p>;
}
const day = 24 * 60 * 60 * 1000;
beforeEach(() => {
  resetSwitcherHint();
  h.stored = null;
  h.fail = false;
  h.writes = [];
});
afterEach(cleanup);

it("shows on a first visit and stays away once the switcher is used", async () => {
  render(<Probe />);
  await act(async () => {});
  expect(screen.getByText("shown")).toBeTruthy();
  act(() => markSwitcherSeen());
  expect(screen.getByText("hidden")).toBeTruthy();
  expect(h.writes).toHaveLength(1);
});
it("stays away for a month after it was last seen, then comes back", async () => {
  h.stored = new Date(Date.now() - 10 * day).toISOString();
  const first = render(<Probe />);
  await act(async () => {});
  expect(screen.getByText("hidden")).toBeTruthy();
  first.unmount();
  resetSwitcherHint();
  h.stored = new Date(Date.now() - 31 * day).toISOString();
  render(<Probe />);
  await act(async () => {});
  expect(screen.getByText("shown")).toBeTruthy();
});
it("never shows when its storage cannot be read", async () => {
  h.fail = true;
  render(<Probe />);
  await act(async () => {});
  expect(screen.getByText("hidden")).toBeTruthy();
});
