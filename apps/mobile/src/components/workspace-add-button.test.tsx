// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { WorkspaceAddButton } from "./workspace-add-button";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({ path: "/tasks", push: vi.fn() }));
vi.mock("expo-router", () => ({ router: { push: h.push }, usePathname: () => h.path }));
vi.mock("react-native", async () => ({
  ...(await import("../../test/native")),
  Platform: { OS: "ios" },
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
vi.mock("./dropdown", () => import("../../test/dropdown"));
vi.mock("./icons", () => ({ Icon: () => null }));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("adds what its page holds with a tap, and anything else after a hold", () => {
  h.path = "/tasks/habits";
  render(<WorkspaceAddButton />);
  const plus = screen.getByRole("button", { name: "Add habit" });
  fireEvent.click(plus);
  expect(h.push).toHaveBeenLastCalledWith("/task-habit");
  for (const [name, to] of [
    ["Task or reminder", "/task-new"],
    ["List", { pathname: "/task-container", params: { kind: "list" } }],
    ["Project", { pathname: "/task-container", params: { kind: "project" } }],
    ["Habit", "/task-habit"],
    ["Goal", "/task-goal"],
  ] as const) {
    fireEvent.contextMenu(plus);
    fireEvent.click(screen.getByRole("button", { name }));
    expect(h.push).toHaveBeenLastCalledWith(to);
  }
});

it("leaves an opened project to add to itself", () => {
  h.path = "/tasks/project";
  render(<WorkspaceAddButton />);
  expect(screen.queryByRole("button")).toBeNull();
});
