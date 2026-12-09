// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { MoreMenu } from "./more-menu";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("../theme", () => ({
  useTheme: () => ({ dark: false, ink: "#111", secondary: "#666", surface: "#eee", line: "#ddd" }),
  touchTarget: 44,
  spacing: { sm: 8, page: 20 },
  radius: { menu: 12 },
}));
vi.mock("react-native", async () => ({
  ...(await import("../../test/native")),
  Platform: { OS: "web" },
  useColorScheme: () => "light",
}));
vi.mock("./icons", () => ({ Icon: () => null }));
vi.mock("expo-glass-effect", () => ({
  isLiquidGlassAvailable: () => false,
  GlassView: ({ children }: PropsWithChildren) => <div data-testid="glass">{children}</div>,
}));

afterEach(cleanup);

const action = (id: string, onPress = vi.fn()) => ({
  id,
  label: id,
  icon: "check" as const,
  onPress,
});

it("draws one glass circle that opens up to five actions", () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const first = vi.fn();
  render(
    <MoreMenu
      label="Finances"
      actions={[
        action("One", first),
        ...["Two", "Three", "Four", "Five", "Six"].map((id) => action(id)),
      ]}
    />,
  );
  expect(screen.getAllByTestId("glass")).toHaveLength(1);
  expect(warn).toHaveBeenCalledWith("Finances: a More menu holds at most 5 actions.");
  fireEvent.click(screen.getByRole("button", { name: "Finances, more actions" }));
  expect(screen.getByText("⋯")).toBeTruthy();
  expect(screen.queryByText("Six")).toBeNull();
  fireEvent.click(screen.getByText("One"));
  expect(first).toHaveBeenCalledOnce();
  warn.mockRestore();
});

it("draws nothing without actions", () => {
  const { container } = render(<MoreMenu label="Finances" actions={[]} />);
  expect(container.innerHTML).toBe("");
});
