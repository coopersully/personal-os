// @vitest-environment jsdom

import type { User } from "@personal-os/domain";
import type { ExpoWebHost } from "@personal-os/web/expo-host";
import { cleanup, render, screen, within } from "@testing-library/react";
import { Unmatched } from "expo-router";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";

type ExpoWorkspace = NonNullable<Parameters<typeof ExpoWebHost>[0]["workspace"]>;

import WebRootLayout from "../app/_layout.web";
import NativeNotFound from "../app/+not-found";
import WebNotFound from "../app/+not-found.web";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  name: "tasks",
  path: "/tasks",
  owner: "demo",
  active: true,
  replace: vi.fn(),
  clear: vi.fn(),
  host: undefined as ExpoWorkspace | undefined,
}));
vi.mock("expo-router", () => ({
  Navigator: Object.assign(
    ({ children }: PropsWithChildren) => <div data-testid="expo-navigator">{children}</div>,
    {
      useContext: () => ({ state: { index: 0, routes: [{ name: h.name }] } }),
    },
  ),
  Unmatched: () => <p>unmatched</p>,
  usePathname: () => h.path,
  Slot: () => <main>routed workspace</main>,
  router: { replace: h.replace },
}));
vi.mock("react-native-gesture-handler", () => ({
  GestureHandlerRootView: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("../components/app-toaster", () => ({ AppToaster: () => null }));
vi.mock("../features/auth/context", async () => {
  const { createContext } = await import("react");
  return { SessionContext: createContext(null) };
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
vi.mock("../features/tasks/data", async () => {
  const { QueryClient } = await import("@tanstack/react-query");
  return {
    createMobileQueryClient: () => {
      const client = new QueryClient();
      vi.spyOn(client, "clear").mockImplementation(h.clear);
      return client;
    },
  };
});
vi.mock("../features/manager/conversation", () => ({
  ManagerConversation: ({ embedded }: { embedded: boolean }) =>
    embedded ? <aside>account manager</aside> : null,
}));
vi.mock("@personal-os/web/expo-host", () => ({
  expoRendererTransport: () => ({ origin: "http://localhost", fetch: vi.fn() }),
  ExpoWebHost: ({ workspace }: { workspace: ExpoWorkspace }) => {
    h.host = workspace;
    return (
      <>
        <main>shared web ui</main>
        {workspace.wrap(
          { id: h.owner } as User,
          <>
            {workspace.render(h.active)}
            {workspace.manager()}
          </>,
        )}
      </>
    );
  },
}));
afterEach(cleanup);

it("keeps the shared web shell inside the Expo navigator", () => {
  render(<WebRootLayout />);
  expect(within(screen.getByTestId("expo-navigator")).getByText("shared web ui")).toHaveTextContent(
    "shared web ui",
  );
});

it("leaves unmatched web paths to the shared web UI", () => {
  const { container } = render(<WebNotFound />);
  expect(container.innerHTML).toBe("");
});

it("keeps Expo Router's unmatched screen on native", () => {
  expect(NativeNotFound).toBe(Unmatched);
});

it("routes supported bookmarks into Expo and leaves unsupported query views with their original renderer", () => {
  render(<WebRootLayout />);
  for (const [path, search] of [
    ["/today", ""],
    ["/calendar", "?view=agenda"],
    ["/finances/accounts", "?accountSearch=travel"],
    ["/mail", "?compose=new"],
    ["/tasks", "?view=all"],
    ["/mail/decisions", ""],
    ["/messages", ""],
  ] as const) {
    expect(h.host?.owns(path, search)).toBe(true);
  }
  expect(h.host?.owns("/calendar", "?view=week")).toBe(false);
  expect(h.host?.owns("/finances/accounts", "?unsupported=1")).toBe(false);
  h.host?.enter("/tasks?view=all#next");
  expect(h.replace).toHaveBeenCalledWith("/tasks?view=all#next");
});
it("unmounts an inactive leaf without dropping the shared manager, preserves nested navigators, and clears the old account cache", () => {
  const rendered = render(<WebRootLayout />);
  expect(screen.getByText("routed workspace")).toBeVisible();
  expect(screen.getByText("account manager")).toBeVisible();
  h.active = false;
  rendered.rerender(<WebRootLayout />);
  expect(screen.queryByText("routed workspace")).toBeNull();
  expect(screen.getByText("account manager")).toBeVisible();
  h.name = "(workspaces)";
  rendered.rerender(<WebRootLayout />);
  expect(screen.getByText("routed workspace")).toBeVisible();
  h.owner = "next";
  rendered.rerender(<WebRootLayout />);
  expect(h.clear).toHaveBeenCalled();
  h.active = true;
  h.owner = "demo";
  h.name = "tasks";
});
