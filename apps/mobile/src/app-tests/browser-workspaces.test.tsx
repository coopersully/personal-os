// @vitest-environment jsdom

import { createRequire } from "node:module";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import BrowserWorkspaces from "../app/(workspaces)/_layout.web";
import { WebShellOwnsCapture } from "../navigation/web-shell-capture";
import { WebWorkspaceActive } from "../navigation/web-workspace-slot";

vi.mock("react", async () => createRequire(`${process.cwd()}/package.json`)("react"));
const h = vi.hoisted(() => ({ path: "/tasks/habits", push: vi.fn() }));
vi.mock("react-native", async () => ({
  ...(await import("../../test/native")),
  Platform: { OS: "web" },
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
}));
vi.mock("../components/icons", () => ({ Icon: () => null }));
vi.mock("expo-router", () => ({
  Navigator: Object.assign(({ children }: PropsWithChildren) => children, {
    useContext: () => ({
      state: { index: 0, routes: [{ key: "tasks", name: "tasks" }] },
      descriptors: {},
    }),
  }),
  Slot: () => <main>page</main>,
  router: { push: h.push },
  usePathname: () => h.path,
}));

afterEach(() => {
  cleanup();
  h.push.mockClear();
});

it.each([
  ["/tasks/habits", "Add habit", "/task-habit"],
  ["/tasks/goals", "Add goal", "/task-goal"],
  ["/tasks/projects", "Add project", { pathname: "/task-container", params: { kind: "project" } }],
  ["/tasks/lists", "Add list", { pathname: "/task-container", params: { kind: "list" } }],
])("adds from %s in the browser", (path, label, href) => {
  h.path = path;
  render(<BrowserWorkspaces />);
  fireEvent.click(screen.getByRole("button", { name: label }));
  expect(h.push).toHaveBeenCalledExactlyOnceWith(href);
});

it.each(["/tasks", "/tasks/views", "/calendar", "/mail", "/finances"])(
  "leaves %s to its own add button",
  (path) => {
    h.path = path;
    render(<BrowserWorkspaces />);
    expect(screen.queryByRole("button")).toBeNull();
  },
);

it("draws no button under an open editor or in a host that has its own", () => {
  h.path = "/tasks/habits";
  render(
    <WebWorkspaceActive.Provider value={false}>
      <BrowserWorkspaces />
    </WebWorkspaceActive.Provider>,
  );
  expect(screen.queryByRole("button")).toBeNull();
  cleanup();
  render(
    <WebShellOwnsCapture.Provider value={true}>
      <BrowserWorkspaces />
    </WebShellOwnsCapture.Provider>,
  );
  expect(screen.queryByRole("button")).toBeNull();
});
