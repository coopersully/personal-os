// @vitest-environment jsdom
import { colorRoles } from "@personal-os/design-tokens/native";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { RoundButton, roundButtonTone } from "./round-button";
import { WorkspaceAskButton } from "./workspace-add-button";
import { WorkspaceClearance } from "./workspace-clearance";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({ path: "/", push: vi.fn(), bottoms: [] as unknown[] }));
vi.mock("expo-router", () => ({ router: { push: h.push }, usePathname: () => h.path }));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 20, bottom: 0 }),
}));
vi.mock("./icons", () => ({ Icon: () => null }));
vi.mock("react-native", async () => {
  const native = await import("../../test/native");
  return {
    ...native,
    Platform: { OS: "ios" },
    View: ({ style, ...props }: Parameters<typeof native.View>[0] & { style?: unknown }) => {
      const { bottom } = Object.assign({}, ...[style].flat()) as { bottom?: number };
      if (bottom !== undefined) h.bottoms.push(bottom);
      return <native.View {...props} />;
    },
  };
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  h.bottoms = [];
});

it("rests above the bar, or by the bottom edge without one", () => {
  const button = <RoundButton icon="add" label="New" workspace="calendar" onPress={h.push} />;
  render(<WorkspaceClearance.Provider value={0}>{button}</WorkspaceClearance.Provider>);
  expect(h.bottoms).toEqual([18]);
  cleanup();
  render(<WorkspaceClearance.Provider value={80}>{button}</WorkspaceClearance.Provider>);
  expect(h.bottoms).toEqual([18, 16]);
});

it("is the workspace's color with white on it, or ink outside them", () => {
  const theme = { ...colorRoles.light, white: "#ffffff" } as unknown as Parameters<
    typeof roundButtonTone
  >[0];
  for (const id of ["tasks", "mail", "calendar", "finances"] as const)
    expect(roundButtonTone(theme, id)).toEqual({ fill: theme[id], ink: "#ffffff" });
  expect(roundButtonTone(theme, "index")).toEqual({ fill: theme.ink, ink: theme.canvas });
});

it("offers chat on Today only; Finances has it in its bar", () => {
  const view = render(<WorkspaceAskButton />);
  fireEvent.click(screen.getByRole("button"));
  expect(h.push).toHaveBeenCalledOnce();
  h.path = "/finances";
  view.rerender(<WorkspaceAskButton key="finances" />);
  expect(screen.queryByRole("button")).toBeNull();
});
