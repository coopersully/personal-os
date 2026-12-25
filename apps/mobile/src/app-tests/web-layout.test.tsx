// @vitest-environment jsdom

import { cleanup, render, screen, within } from "@testing-library/react";
import { Unmatched } from "expo-router";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";

import WebRootLayout from "../app/_layout.web";
import NativeNotFound from "../app/+not-found";
import WebNotFound from "../app/+not-found.web";
import { WebWorkspaceActive, WebWorkspaceSlot } from "../navigation/web-workspace-slot";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({ route: "(workspaces)" }));
vi.mock("expo-router", () => ({
  Navigator: Object.assign(({ children }: PropsWithChildren) => <div>{children}</div>, {
    useContext: () => ({ state: { index: 0, routes: [{ key: h.route, name: h.route }] } }),
  }),
  Unmatched: () => <p>unmatched</p>,
  Slot: () => <main>routed workspace</main>,
}));
vi.mock("../features/shell/route-preload", () => ({
  RoutePreload: () => <span data-testid="route preload" />,
}));
vi.mock("../features/shell/browser-shell", () => ({
  ExpoBrowserShell: ({
    entry,
    children,
  }: PropsWithChildren<{ entry: { href: string; replace: boolean } }>) => (
    <section aria-label="expo shell" data-href={entry.href} data-replace={String(entry.replace)}>
      {children}
    </section>
  ),
}));
vi.mock("@personal-os/web/expo-host", () => ({
  DesktopStartupHold: ({ children }: PropsWithChildren) => (
    <div data-testid="startup hold">{children}</div>
  ),
  // The Mac app's overlay windows.
  ExpoWebHost: () => <main>web overlay</main>,
}));
afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});

it("keeps only nested navigators under a web page, never the page itself", () => {
  const slot = () => (
    <WebWorkspaceActive.Provider value={false}>
      <WebWorkspaceSlot groups={["(workspaces)"]} />
    </WebWorkspaceActive.Provider>
  );
  const view = render(slot());
  expect(screen.getByText("routed workspace")).toBeInTheDocument();
  h.route = "task-editor";
  view.rerender(slot());
  expect(screen.queryByText("routed workspace")).toBeNull();
  h.route = "(workspaces)";
});

it("leaves unmatched web paths to the shell", () => {
  const { container } = render(<WebNotFound />);
  expect(container.innerHTML).toBe("");
});

it("keeps Expo Router's unmatched screen on native", () => {
  expect(NativeNotFound).toBe(Unmatched);
});

it("opens every document in the Expo shell, Expo route or web page", () => {
  for (const entry of [
    "/tasks?view=all",
    "/today",
    "/login?next=%2Ftasks",
    "/?verifyEmail=x",
    "/settings?page=desktop",
    "/",
    "/signup",
    "/setup",
  ]) {
    window.history.replaceState(null, "", entry);
    const view = render(<WebRootLayout />);
    const shell = screen.getByRole("region", { name: "expo shell" });
    expect(shell).toHaveAttribute("data-href", entry);
    expect(within(shell).getByText("routed workspace")).toBeInTheDocument();
    // An Expo entry preloads its route modules; a web entry preloads the web host instead.
    expect(screen.queryByTestId("route preload") !== null).toBe(
      entry === "/tasks?view=all" || entry === "/today",
    );
    view.unmount();
  }
});

it("normalizes a legacy entry before the shell decides", () => {
  window.history.replaceState(null, "", "/tasks?review=open");
  render(<WebRootLayout />);
  expect(screen.getByRole("region", { name: "expo shell" })).toHaveAttribute(
    "data-replace",
    "true",
  );
});

it("opens the Mac app in the Expo shell behind the startup update gate", async () => {
  window.history.replaceState(null, "", "/tasks");
  Object.assign(window, { __TAURI_INTERNALS__: { invoke: vi.fn() } });
  try {
    render(<WebRootLayout />);
    const hold = await screen.findByTestId("startup hold");
    expect(within(hold).getByRole("region", { name: "expo shell" })).toBeInTheDocument();
  } finally {
    delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  }
});

it("draws the Mac app's Quick access and ritual windows in the web host, outside the shell", async () => {
  Object.assign(window, { __TAURI_INTERNALS__: { invoke: vi.fn() } });
  try {
    for (const entry of ["/index.html#pet", "/index.html#ritual"]) {
      window.history.replaceState(null, "", entry);
      const view = render(<WebRootLayout />);
      expect(await screen.findByText("web overlay")).toBeInTheDocument();
      expect(screen.queryByRole("region", { name: "expo shell" })).toBeNull();
      expect(screen.queryByTestId("startup hold")).toBeNull();
      view.unmount();
    }
  } finally {
    delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  }
  // A browser with the same fragment is an ordinary shell document.
  window.history.replaceState(null, "", "/today#pet");
  render(<WebRootLayout />);
  expect(screen.getByRole("region", { name: "expo shell" })).toBeInTheDocument();
});
