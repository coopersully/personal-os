// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type { PropsWithChildren, ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { PageBarBackdrop } from "./page-bar-backdrop";
import { PageBarBackdrop as WebBackdrop } from "./page-bar-backdrop.web";
import { fadeColor, fadeColors } from "./page-bar-fade";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", async () => ({
  ...(await import("../../test/native")),
  StyleSheet: { absoluteFill: { position: "absolute" } },
  View: ({ children, testID, style }: PropsWithChildren<{ testID?: string; style?: unknown }>) => (
    <div data-testid={testID} data-style={JSON.stringify(style)}>
      {children}
    </div>
  ),
}));
vi.mock("@react-native-masked-view/masked-view", () => ({
  default: ({ children, maskElement }: PropsWithChildren<{ maskElement: ReactNode }>) => (
    <div data-testid="mask">
      {maskElement}
      {children}
    </div>
  ),
}));
vi.mock("expo-blur", () => ({
  BlurView: ({ tint, intensity }: { tint: string; intensity: number }) => (
    <div data-testid="blur" data-tint={tint} data-intensity={intensity} />
  ),
}));
vi.mock("expo-linear-gradient", () => ({
  LinearGradient: ({ colors }: { colors: string[] }) => (
    <div data-testid="gradient" data-colors={colors.join("|")} />
  ),
}));
afterEach(cleanup);

it("fades the page's own color to clear without shifting hue", () => {
  expect(fadeColors("#18181b")).toEqual([
    "rgba(24,24,27,0)",
    "rgba(24,24,27,0.88)",
    "rgba(24,24,27,1)",
  ]);
  expect(fadeColor("white", 0)).toBe("transparent");
  expect(fadeColor("white", 0.5)).toBe("white");
});

it("blurs what scrolls behind under a mask and lays the page fade on top", () => {
  const { rerender } = render(<PageBarBackdrop color="#faf9f7" dark={false} />);
  expect(screen.getByTestId("blur")).toHaveAttribute("data-tint", "light");
  const [mask, fade] = screen.getAllByTestId("gradient");
  expect(mask).toHaveAttribute("data-colors", "transparent|black");
  expect(fade).toHaveAttribute("data-colors", fadeColors("#faf9f7").join("|"));
  rerender(<PageBarBackdrop color="#18181b" dark />);
  expect(screen.getByTestId("blur")).toHaveAttribute("data-tint", "dark");
});

it("draws the same fade and masked blur with CSS in the browser", () => {
  render(<WebBackdrop color="#faf9f7" dark={false} />);
  const style = screen.getByTestId("page-bar-backdrop").getAttribute("data-style") ?? "";
  expect(style).toContain("rgba(250,249,247,0) 0%");
  expect(style).toContain("rgba(250,249,247,1) 100%");
  expect(style).toContain("blur(14px)");
  expect(style).toContain("black 35%");
  // No material edge: the bar is only the page.
  expect(style).not.toMatch(/border|boxShadow/);
});
