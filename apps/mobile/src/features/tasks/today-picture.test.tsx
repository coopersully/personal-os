// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { TodayArch } from "./today-picture";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", () => import("../../../test/native"));
vi.mock("react-native-svg", () => ({
  Circle: ({ fill, stroke }: { fill?: string; stroke?: string }) => (
    <i data-stone={`${fill} ${stroke ?? ""}`.trim()} />
  ),
  Path: () => <i data-check />,
  G: ({ children }: { children?: ReactNode }) => <>{children}</>,
  Text: () => null,
}));
afterEach(cleanup);
const stones = (done: number, total: number) => {
  const { container } = render(<TodayArch done={done} total={total} />);
  const all = [...container.querySelectorAll("[data-stone]")].map((stone) =>
    stone.getAttribute("data-stone"),
  );
  return { all, checks: container.querySelectorAll("[data-check]").length };
};

it("fills only finished stones, so the next one never looks done", () => {
  const start = stones(0, 13);
  expect(start.all[0]).toBe("none #ffd98a");
  expect(start.all.every((stone) => stone?.startsWith("none"))).toBe(true);
  expect(start.checks).toBe(0);
  cleanup();
  const later = stones(2, 4);
  expect(later.all).toEqual(["#ffffff", "#ffffff", "none #ffd98a", "none #ffffff"]);
  expect(later.checks).toBe(2);
});
