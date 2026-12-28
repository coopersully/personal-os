// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useSwitchColors } from "./switch-colors";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({ platform: { OS: "web" } }));
vi.mock("react-native", () => ({ Platform: h.platform, useColorScheme: () => "light" }));

it("gives a browser switch a track when off and a plain knob when on", () => {
  h.platform.OS = "web";
  const { trackColor, ...knob } = renderHook(() => useSwitchColors("#23784f")).result.current;
  expect(trackColor.true).toBe("#23784f");
  expect(trackColor.false).toMatch(/^#[0-9a-f]{8}$/i);
  expect(knob).toEqual({ thumbColor: "#ffffff", activeThumbColor: "#ffffff" });
});

it("leaves the iPhone's own switch alone", () => {
  h.platform.OS = "ios";
  expect(renderHook(() => useSwitchColors("#23784f")).result.current).toEqual({
    trackColor: { true: "#23784f" },
  });
});
