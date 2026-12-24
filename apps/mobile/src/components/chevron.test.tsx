// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { Chevron } from "./chevron";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", () => ({
  View: ({ children, testID, style }: PropsWithChildren<{ testID?: string; style?: unknown }>) => (
    <div data-testid={testID ?? "drawing"} data-style={JSON.stringify(style)}>
      {children}
    </div>
  ),
}));
vi.mock("./icons", () => ({
  Icon: ({ name, size, color }: { name: string; size: number; color: string }) => (
    <i data-testid="icon" data-size={size} data-color={color} data-icon={name} />
  ),
}));
vi.mock("../theme", () => ({ useTheme: () => ({ secondary: "secondary" }) }));
afterEach(cleanup);
const style = (id: string) => JSON.parse(screen.getByTestId(id).dataset.style ?? "{}");

it.each([
  ["right", "0deg", 11, 20],
  ["left", "180deg", 11, 20],
  ["down", "90deg", 20, 11],
  ["up", "270deg", 20, 11],
] as const)("points %s in a box as large as the arrow it draws", (direction, rotate, w, tall) => {
  render(<Chevron direction={direction} testID="box" />);
  const box = style("box");
  expect(box.width).toBeCloseTo((16 * w) / 24);
  expect(box.height).toBeCloseTo((16 * tall) / 24);
  const drawing = style("drawing");
  expect(drawing.transform[0]).toEqual({ rotate });
  // The drawing's middle is the box's middle.
  expect(drawing.left + 8).toBeCloseTo(box.width / 2);
  expect(drawing.top + 8).toBeCloseTo(box.height / 2);
});

it("has three sizes and is quiet unless it is told a color", () => {
  const { rerender } = render(<Chevron />);
  expect(screen.getByTestId("icon").dataset).toMatchObject({
    icon: "chevron",
    size: "16",
    color: "secondary",
  });
  rerender(<Chevron size="text" />);
  expect(screen.getByTestId("icon").dataset.size).toBe("14");
  rerender(<Chevron size="button" color="ink" />);
  expect(screen.getByTestId("icon").dataset).toMatchObject({ size: "20", color: "ink" });
});
