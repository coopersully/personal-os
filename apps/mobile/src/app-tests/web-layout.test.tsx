// @vitest-environment jsdom

import { taskEditorRoute } from "@personal-os/client-features/tasks";
import type { User } from "@personal-os/domain";
import type { ExpoWebHost } from "@personal-os/web/expo-host";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Unmatched } from "expo-router";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";

type ExpoWorkspace = NonNullable<Parameters<typeof ExpoWebHost>[0]["workspace"]>;

import type { QueryClient } from "@tanstack/react-query";
import WebRootLayout, { ErrorBoundary } from "../app/_layout.web";
import NativeNotFound from "../app/+not-found";
import WebNotFound from "../app/+not-found.web";
import { queryClientSession } from "../features/auth/query-session";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", () => import("../../test/native"));
const h = vi.hoisted(() => ({
  name: "tasks",
  path: "/tasks",
  owner: "demo",
  active: true,
  replace: vi.fn(),
  clear: vi.fn(),
  toast: vi.fn(),
  openLinks: vi.fn(),
  clients: [] as import("@tanstack/react-query").QueryClient[],
  host: undefined as ExpoWorkspace | undefined,
  location: { pathname: "/tasks", search: "" },
}));
vi.mock("expo-router", () => ({
  Navigator: Object.assign(
    ({ children }: PropsWithChildren) => <div data-testid="expo-navigator">{children}</div>,
    {
      useContext: () => ({
        state: { index: 0, routes: [{ key: h.name, name: h.name }] },
        descriptors: { [h.name]: { render: () => <main>routed workspace</main> } },
      }),
    },
  ),
  Unmatched: () => <p>unmatched</p>,
  usePathname: () => h.path,
  Slot: () => <main>routed workspace</main>,
  router: { replace: h.replace },
}));
vi.mock("../features/shell/desktop-links", () => ({ openLinksInSystemBrowser: h.openLinks }));
vi.mock("../features/shell/route-preload", () => ({
  RoutePreload: () => <span data-testid="route preload" />,
}));
vi.mock("react-native-gesture-handler", () => ({
  GestureHandlerRootView: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("../components/app-toaster", () => ({ AppToaster: () => null }));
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
vi.mock("../components/action-toast", () => ({
  actionToast: (title: string) => ({ error: (description: string) => h.toast(title, description) }),
}));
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
  const { bindQueryClientSession } = await import("../features/auth/query-session");
  return {
    createMobileQueryClient: () => {
      const client = new QueryClient();
      vi.spyOn(client, "clear").mockImplementation(h.clear);
      bindQueryClientSession(client);
      h.clients.push(client);
      return client;
    },
  };
});
vi.mock("../features/manager/conversation", () => ({
  ManagerConversation: ({ embedded }: { embedded: boolean }) =>
    embedded ? <aside>account manager</aside> : null,
}));
vi.mock("@personal-os/web/renderer", () => ({
  useRendererLocation: () => h.location,
}));
vi.mock("@personal-os/web/expo-host", () => ({
  expoRendererTransport: () => ({ origin: "http://localhost", fetch: vi.fn() }),
  DesktopStartupHold: ({ children }: PropsWithChildren) => (
    <div data-testid="startup hold">{children}</div>
  ),
  ExpoWebHost: ({ workspace }: { workspace?: ExpoWorkspace }) => {
    // Without a workspace the web host owns its own router: the Mac app's overlay windows.
    if (!workspace) return <main>web overlay</main>;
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
/** The kill-switched layout: the compatibility web host, loaded on demand. */
const Compat = () => <WebRootLayout nativeShell={false} />;

it("opens the Expo-native shell by default", () => {
  window.history.replaceState(null, "", "/today");
  render(<WebRootLayout />);
  expect(screen.getByRole("region", { name: "expo shell" })).toBeInTheDocument();
});

it("decides once, before anything renders, where the app's outside links open", () => {
  expect(h.openLinks).toHaveBeenCalledTimes(1);
});
async function renderCompat() {
  const view = render(<Compat />);
  await screen.findByText("shared web ui");
  return view;
}

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
  h.replace.mockClear();
  h.toast.mockClear();
  h.clients.length = 0;
  h.location = { pathname: "/tasks", search: "" };
  h.path = "/tasks";
});

it("keeps the shared web shell inside the Expo navigator", async () => {
  await renderCompat();
  expect(within(screen.getByTestId("expo-navigator")).getByText("shared web ui")).toHaveTextContent(
    "shared web ui",
  );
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

it("leaves unmatched web paths to the shared web UI", () => {
  const { container } = render(<WebNotFound />);
  expect(container.innerHTML).toBe("");
});

it("keeps Expo Router's unmatched screen on native", () => {
  expect(NativeNotFound).toBe(Unmatched);
});

it("routes supported bookmarks into Expo and leaves unsupported query views with their original renderer", async () => {
  await renderCompat();
  for (const [path, search] of [
    ["/today", ""],
    ["/calendar", "?view=agenda"],
    ["/calendar", ""],
    ["/calendar", "?view=month&date=2026-11-01"],
    ["/finances/accounts", "?accountSearch=travel"],
    ["/mail", "?compose=new"],
    ["/tasks", "?view=all"],
    ["/mail/decisions", ""],
    ["/messages", ""],
  ] as const) {
    expect(h.host?.owns(path, search)).toBe(true);
  }
  expect(h.host?.owns("/calendar", "?view=week")).toBe(true);
  expect(h.host?.owns("/calendar", "?view=week&layout=desktop")).toBe(false);
  expect(h.host?.owns("/finances/accounts", "?unsupported=1")).toBe(false);
  h.host?.enter("/tasks?view=all#next");
  expect(h.replace).toHaveBeenCalledWith("/tasks?view=all#next");
});
it("opens an aliased web address on its Expo screen, from another path or the same one (NOH-163)", async () => {
  const view = await renderCompat();
  const id = "10000000-0000-4000-8000-000000000001";
  expect(h.host?.owns("/finances/activity", "")).toBe(true);
  expect(h.host?.owns("/finances", `?review=finance-contextual:${id}`)).toBe(true);
  h.host?.enter("/finances/activity#latest");
  expect(h.replace).toHaveBeenCalledWith("/finances/assistant?view=Activity#latest");
  h.host?.enter(`/finances?review=finance-contextual:${id}`);
  expect(h.replace).toHaveBeenLastCalledWith(
    `/finance-chat-reference?id=${id}&kind=contextual_question`,
  );
  h.replace.mockClear();
  // `enter` runs only when the path changes; the same-path review link is followed here,
  // with the fragment of the same window entry.
  window.history.replaceState(null, "", "/tasks?review=open#top");
  h.location = { pathname: "/tasks", search: "?review=open" };
  view.rerender(<Compat />);
  expect(h.replace).toHaveBeenCalledExactlyOnceWith("/tasks/decisions#top");
  h.replace.mockClear();
  // Once Expo shows the screen, nothing repeats.
  h.path = "/tasks/decisions";
  view.rerender(<Compat />);
  expect(h.replace).not.toHaveBeenCalled();
});

it("never replaces a window entry newer than the aliased location (NOH-163)", async () => {
  // The window has moved on to a newer entry before the renderer location caught up.
  window.history.replaceState(null, "", "/tasks?view=all#later");
  h.location = { pathname: "/mail", search: "?review=open" };
  const view = await renderCompat();
  expect(h.replace).not.toHaveBeenCalled();
  // Once the renderer reaches the newer entry, it has no alias and nothing is replaced.
  h.location = { pathname: "/tasks", search: "?view=all" };
  view.rerender(<Compat />);
  expect(h.replace).not.toHaveBeenCalled();
});

it("unmounts an inactive leaf without dropping the shared manager, preserves nested navigators, and clears the old account cache", async () => {
  const rendered = await renderCompat();
  expect(screen.getByText("routed workspace")).toBeVisible();
  expect(screen.getByText("account manager")).toBeVisible();
  h.active = false;
  rendered.rerender(<Compat />);
  expect(screen.queryByText("routed workspace")).toBeNull();
  expect(screen.getByText("account manager")).toBeVisible();
  h.name = "(workspaces)";
  rendered.rerender(<Compat />);
  expect(screen.getByText("routed workspace")).toBeVisible();
  h.owner = "next";
  rendered.rerender(<Compat />);
  expect(h.clear).toHaveBeenCalled();
  h.active = true;
  h.owner = "demo";
  h.name = "tasks";
});

it("normalizes the entry link through the central dispatch and keeps the notice for the signed-in toaster", async () => {
  window.history.replaceState(null, "", "/settings?section=security#sessions");
  const legacy = await renderCompat();
  expect(h.replace).toHaveBeenCalledWith("/settings?page=security#sessions");
  expect(h.toast).not.toHaveBeenCalled();
  legacy.unmount();
  h.replace.mockClear();

  window.history.replaceState(null, "", "/tasks?task=not-an-id");
  const invalid = await renderCompat();
  expect(h.replace).toHaveBeenCalledWith("/tasks");
  expect(h.toast).toHaveBeenCalledTimes(1);
  expect(h.toast).toHaveBeenCalledWith("Open link", "This link can’t be opened in nohmi.");
  // A later account in the same document does not repeat the entry notice.
  h.owner = "next";
  invalid.rerender(<Compat />);
  expect(h.toast).toHaveBeenCalledTimes(1);
  h.owner = "demo";
  invalid.unmount();
  h.replace.mockClear();

  window.history.replaceState(null, "", "/today");
  await renderCompat();
  expect(h.replace).not.toHaveBeenCalled();
});

it("keeps Expo screen addresses this host serves", async () => {
  const route = taskEditorRoute({
    kind: "task",
    id: "10000000-0000-4000-8000-000000000001",
    origin: { view: "today" },
  });
  window.history.replaceState(null, "", `${route.pathname}?${new URLSearchParams(route.params)}`);
  await renderCompat();
  expect(h.replace).not.toHaveBeenCalled();
});

it("binds the browser account's cache to the shared client session", async () => {
  const view = await renderCompat();
  const session = queryClientSession(h.clients[0] as QueryClient);
  expect(session?.state()).toMatchObject({
    status: "active",
    scope: { accountId: "demo", origin: "http://localhost" },
  });
  view.unmount();
  expect(session?.state()).toMatchObject({ status: "ended", reason: "signed_out" });
});

it("keeps the web host behind the kill switch", async () => {
  window.history.replaceState(null, "", "/tasks");
  await renderCompat();
  expect(screen.queryByRole("region", { name: "expo shell" })).toBeNull();
});

it("with the shell on, opens every document in the Expo-native shell, Expo route or web page", () => {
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
    const view = render(<WebRootLayout nativeShell />);
    const shell = screen.getByRole("region", { name: "expo shell" });
    expect(shell).toHaveAttribute("data-href", entry);
    expect(within(shell).getByText("routed workspace")).toBeInTheDocument();
    // An Expo entry preloads its route modules; a web entry preloads the web host instead.
    expect(screen.queryByTestId("route preload") !== null).toBe(
      entry === "/tasks?view=all" || entry === "/today",
    );
    expect(screen.queryByText("shared web ui")).toBeNull();
    view.unmount();
  }
});

it("normalizes a legacy entry before the shell decides", () => {
  window.history.replaceState(null, "", "/tasks?review=open");
  render(<WebRootLayout nativeShell />);
  expect(screen.getByRole("region", { name: "expo shell" })).toHaveAttribute(
    "data-replace",
    "true",
  );
});

it("opens the Mac app in the Expo shell behind the startup update gate", async () => {
  window.history.replaceState(null, "", "/tasks");
  Object.assign(window, { __TAURI_INTERNALS__: { invoke: vi.fn() } });
  try {
    render(<WebRootLayout nativeShell />);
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
      const view = render(<WebRootLayout nativeShell />);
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
  render(<WebRootLayout nativeShell />);
  expect(screen.getByRole("region", { name: "expo shell" })).toBeInTheDocument();
});
