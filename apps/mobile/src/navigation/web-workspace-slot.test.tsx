// @vitest-environment jsdom

import { createRequire } from "node:module";
import { cleanup, render, screen } from "@testing-library/react";
import { type PropsWithChildren, useEffect } from "react";
import { afterEach, expect, it, vi } from "vitest";
import WebRootLayout from "../app/_layout.web";
import { WebRootSlot, WebWorkspaceActive, WebWorkspaceSlot } from "./web-workspace-slot";

vi.mock("react", async () => createRequire(`${process.cwd()}/package.json`)("react"));
vi.mock("react-native", () => import("../../test/native"));
const h = vi.hoisted(() => ({
  open: "workspaces-1",
  unmounted: vi.fn(),
}));
type Route = { key: string; name: string };
/** The root stack as Expo Router keeps it: an editor opened over a workspace page. */
const root: Route[] = [
  { key: "workspaces-1", name: "(workspaces)" },
  { key: "calendar-event-1", name: "calendar-event" },
  { key: "task-editor-1", name: "task-editor" },
];
vi.mock("expo-router", async () => {
  const { createContext, useContext } = await import("react");
  type Context = {
    state: { index: number; routes: Route[] };
    descriptors: Record<string, { options: object; render: () => React.ReactNode }>;
  };
  const Level = createContext<Context | null>(null);
  const control = (name: string) => () => <button type="button">{name}</button>;
  // Expo Router resets a navigator to its first page when it unmounts.
  function Workspaces() {
    useEffect(() => () => h.unmounted(), []);
    return (
      <Level.Provider
        value={{
          state: { index: 0, routes: [{ key: "tasks-1", name: "tasks" }] },
          descriptors: {
            "tasks-1": { options: { headerRight: control("List actions") }, render: () => null },
          },
        }}
      >
        <WebWorkspaceSlot />
      </Level.Provider>
    );
  }
  function RootLevel({ children }: PropsWithChildren) {
    const routes = root.slice(0, root.findIndex(({ key }) => key === h.open) + 1);
    const value = {
      state: { index: routes.length - 1, routes },
      descriptors: {
        "workspaces-1": { options: {}, render: () => <Workspaces /> },
        "calendar-event-1": {
          options: { headerShown: false, headerRight: control("Hidden actions") },
          render: () => <p>covered event</p>,
        },
        "task-editor-1": {
          options: { headerLeft: control("Cancel"), headerRight: control("Record actions") },
          render: () => <p>task editor</p>,
        },
      },
    };
    return <Level.Provider value={value}>{children}</Level.Provider>;
  }
  const useLevel = () => useContext(Level) as Context;
  function Slot() {
    const { state, descriptors } = useLevel();
    const key = state.routes[state.index]?.key ?? "";
    return key === "tasks-1" ? <p>task list</p> : (descriptors[key]?.render() ?? null);
  }
  return { Navigator: Object.assign(RootLevel, { useContext: useLevel }), Slot, router: {} };
});
vi.mock("../features/shell/browser-shell", () => ({
  ExpoBrowserShell: ({ children }: PropsWithChildren) => <main>{children}</main>,
}));
vi.mock("../features/shell/desktop-window", () => ({
  DesktopOverlay: () => null,
  DesktopStartup: ({ children }: PropsWithChildren) => children,
  desktopOverlayWindow: () => false,
}));
vi.mock("../features/shell/route-preload", () => ({ RoutePreload: () => null }));
vi.mock("./dispatch", () => ({
  dispatch: (href: string) => ({ href, owner: "expo", replace: false }),
}));
vi.mock("./web-host-loader", () => ({ loadWebHost: vi.fn() }));

afterEach(() => {
  cleanup();
  h.unmounted.mockClear();
});

it("keeps the workspace page to return to while an editor covers it", () => {
  const view = render(<WebRootLayout />);
  expect(screen.getByText("task list")).toBeVisible();

  h.open = "task-editor-1";
  view.rerender(<WebRootLayout />);
  expect(screen.getByText("task editor")).toBeVisible();
  // Only the navigator stays: its page, and any other covered screen, unmount.
  expect(screen.queryByText("task list")).toBeNull();
  expect(screen.queryByText("covered event")).toBeNull();
  expect(h.unmounted).not.toHaveBeenCalled();

  h.open = "workspaces-1";
  view.rerender(<WebRootLayout />);
  expect(screen.getByText("task list")).toBeVisible();
  expect(screen.queryByText("task editor")).toBeNull();
  expect(h.unmounted).not.toHaveBeenCalled();
});

it("draws the header controls only the open page declares", () => {
  const names = () => screen.queryAllByRole("button").map((button) => button.textContent);
  h.open = "workspaces-1";
  const view = render(<WebRootLayout />);
  expect(names()).toEqual(["List actions"]);

  h.open = "task-editor-1";
  view.rerender(<WebRootLayout />);
  expect(names()).toEqual(["Cancel", "Record actions"]);

  // A page that hides its header draws its own controls.
  h.open = "calendar-event-1";
  view.rerender(<WebRootLayout />);
  expect(screen.getByText("covered event")).toBeVisible();
  expect(names()).toEqual([]);
});

it("draws no page while the web host is showing one, and keeps the workspace to return to", async () => {
  const { Navigator } = await import("expo-router");
  h.open = "task-editor-1";
  const page = (active: boolean) => (
    <Navigator>
      <WebWorkspaceActive.Provider value={active}>
        <WebRootSlot />
      </WebWorkspaceActive.Provider>
    </Navigator>
  );
  const view = render(page(true));
  expect(screen.getByText("task editor")).toBeVisible();
  view.rerender(page(false));
  expect(screen.queryByText("task editor")).toBeNull();
  expect(screen.queryByRole("button")).toBeNull();
  expect(h.unmounted).not.toHaveBeenCalled();
});
