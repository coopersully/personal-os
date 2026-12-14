// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useTheme } from "./theme";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({ system: "dark" as "dark" | "light" | null }));
vi.mock("react-native", () => ({ useColorScheme: () => h.system }));
it("follows the system light or dark setting", () => {
  const { result, rerender } = renderHook(useTheme);
  expect(result.current.dark).toBe(true);
  h.system = null;
  rerender();
  expect(result.current.dark).toBe(false);
  h.system = "light";
  rerender();
  expect(result.current.dark).toBe(false);
});
