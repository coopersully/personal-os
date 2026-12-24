// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PictureTour } from "./picture-tour";
import { Tour } from "./tour.native";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  announce: vi.fn(),
  workspaces: ["today", "tasks", "calendar", "mail", "finances"],
}));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  AccessibilityInfo: { announceForAccessibility: h.announce },
}));
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 48, bottom: 12, left: 0, right: 0 }),
}));
vi.mock("../../navigation/access", () => ({
  useWorkspaceAccess: () => ({ includes: (id: string) => h.workspaces.includes(id) }),
}));
vi.mock("../../components/glass-button", () => ({
  GlassButton: ({ label, onPress }: { label: string; onPress: () => void }) => (
    <button type="button" onClick={onPress}>
      {label}
    </button>
  ),
}));
beforeEach(() => {
  h.announce.mockClear();
  h.workspaces = ["today", "tasks", "calendar", "mail", "finances"];
});
afterEach(cleanup);
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

it("walks through every workspace, says each is an example, and ends with Done", () => {
  const finish = vi.fn();
  render(<Tour onFinish={finish} />);
  expect(screen.queryByRole("button", { name: "Back" })).not.toBeInTheDocument();
  for (const [index, [title, drawing]] of (
    [
      ["Start with Today", /A morning sky/],
      ["Build your day, stone by stone", /An arch of eight stones/],
      ["See the whole day at once", /A day from morning to night/],
      ["Know who is waiting", /An open letter/],
      ["See your way to payday", /A green hill/],
    ] as const
  ).entries()) {
    if (index) press("Next");
    expect(screen.getByRole("heading", { name: title })).toBeVisible();
    expect(screen.getByRole("image", { name: drawing })).toHaveAccessibleName(/^Example\. /);
    expect(screen.getByText(`Example ${index + 1} of 5, not your own data`)).toBeVisible();
    if (index) expect(h.announce).toHaveBeenLastCalledWith(`${title}, example ${index + 1} of 5`);
  }
  expect(h.announce).toHaveBeenCalledTimes(4);
  press("Back");
  expect(screen.getByRole("heading", { name: "Know who is waiting" })).toBeVisible();
  press("Next");
  expect(finish).not.toHaveBeenCalled();
  press("Done");
  expect(finish).toHaveBeenCalledOnce();
});

it("can be closed from any page", () => {
  const finish = vi.fn();
  render(<PictureTour onFinish={finish} />);
  press("Close tour");
  expect(finish).toHaveBeenCalledOnce();
});

it("shows only the workspaces the account can open", () => {
  h.workspaces = ["finances"];
  render(<PictureTour onFinish={vi.fn()} />);
  expect(screen.getByRole("heading", { name: "See your way to payday" })).toBeVisible();
  expect(screen.getByText("An example, not your own data")).toBeVisible();
  expect(screen.getByRole("button", { name: "Done" })).toBeVisible();
  cleanup();
  h.workspaces = [];
  const finish = vi.fn();
  render(<PictureTour onFinish={finish} />);
  expect(finish).toHaveBeenCalledOnce();
});
