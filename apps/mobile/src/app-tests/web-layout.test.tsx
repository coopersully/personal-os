// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Unmatched } from "expo-router";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";

import WebRootLayout, { ErrorBoundary } from "../app/_layout.web";
import NativeNotFound from "../app/+not-found";
import WebNotFound from "../app/+not-found.web";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", () => import("../../test/native"));
const h = vi.hoisted(() => ({ openLinks: vi.fn() }));
vi.mock("expo-router", () => ({
  Navigator: Object.assign(({ children }: PropsWithChildren) => <div>{children}</div>, {
    useContext: () => ({
      state: { index: 0, routes: [{ key: "tasks", name: "tasks" }] },
      descriptors: { tasks: { render: () => <main>routed workspace</main> } },
    }),
  }),
  router: {},
  Unmatched: () => <p>unmatched</p>,
  Slot: () => <main>routed workspace</main>,
}));
vi.mock("../features/shell/desktop-links", () => ({ openLinksInSystemBrowser: h.openLinks }));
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
it("decides once, before anything renders, where the app's outside links open", () => {
  expect(h.openLinks).toHaveBeenCalledTimes(1);
});

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});

it("offers a reload and Today when a page fails, never a blank window", () => {
  const location = { reload: vi.fn(), assign: vi.fn() };
  vi.stubGlobal("location", location);
  try {
    render(<ErrorBoundary retry={async () => {}} />);
    expect(screen.getByRole("alert")).toHaveTextContent("This page couldn’t open");
    // Drawing again would ask for the same missing file, so the way on is a new document.
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    expect(location.reload).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Open Today" }));
    expect(location.assign).toHaveBeenCalledExactlyOnceWith("/today");
  } finally {
    vi.unstubAllGlobals();
  }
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
