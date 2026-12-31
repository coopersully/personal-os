// @vitest-environment jsdom

import { workspaceSettingsChangedEvent } from "@personal-os/client-features/query";
import { packAuthorizeRequest, type User } from "@personal-os/domain";
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type PropsWithChildren, useEffect, useState } from "react";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { WorkspaceClearance } from "../../components/workspace-clearance";
import type { CompactHeader } from "../../components/workspace-header";
import { WebWorkspaceActive } from "../../navigation/web-workspace-slot";
import { guardConversationComposer } from "../mail/composer-guard";
import { ExpoBrowserShell } from "./browser-shell";
import type { DesktopAction } from "./desktop-host";
import { useMacCompose } from "./mac-window";
import { rememberPendingConnect } from "./pending-connect";

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({
  quick: undefined as undefined | { run: (action: DesktopAction) => void; failed: () => void },
  path: "/tasks",
  params: {} as Record<string, string>,
  width: 1280,
  replace: vi.fn(),
  navigate: vi.fn(),
  push: vi.fn(),
  webClear: vi.fn(),
  webClients: 0,
  resetDraft: vi.fn(),
  me: (() => new Response(null, { status: 500 })) as () => Response,
  routes: {} as Record<string, () => Response>,
  toast: {
    loading: vi.fn(() => "toast-id"),
    success: vi.fn(),
    error: vi.fn(),
    dismiss: vi.fn(),
  },
  financeBadge: undefined as { value: string; label: string } | undefined,
  mailAgent: false,
  compact: undefined as CompactHeader | undefined,
  lists: [] as object[],
  projects: [] as object[],
}));
vi.mock("../../components/page-bar-backdrop", () => ({ PageBarBackdrop: () => null }));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  useWindowDimensions: () => ({ width: h.width, height: 800, fontScale: 1, scale: 2 }),
}));
vi.mock("react-native-gesture-handler", () => ({
  GestureHandlerRootView: ({ children }: PropsWithChildren) => <>{children}</>,
}));
vi.mock("expo-router", () => ({
  router: { replace: h.replace, navigate: h.navigate, push: h.push },
  usePathname: () => h.path,
  useUnstableGlobalHref: () => {
    const query = new URLSearchParams(h.params).toString();
    return query ? `${h.path}?${query}` : h.path;
  },
}));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("./desktop-host", async (original) => ({
  ...(await original<typeof import("./desktop-host")>()),
  receiveDesktopActions: (handlers: NonNullable<typeof h.quick>) => {
    h.quick = handlers;
    return () => undefined;
  },
}));
vi.mock("expo/fetch", () => ({ fetch: vi.fn() }));
vi.mock("../auth/storage", () => ({ sessionStorage: vi.fn() }));
vi.mock("../auth/query-lifecycle", () => ({ bindForegroundRefresh: () => () => {} }));
vi.mock("../../components/app-toaster", () => ({ AppToaster: () => <p>toaster</p> }));
vi.mock("../../components/icons", () => ({
  Icon: ({ name, filled }: { name: string; filled?: boolean }) => (
    <span data-icon={name} data-filled={String(!!filled)} />
  ),
}));
vi.mock("../../components/workspace-header", () => ({
  WorkspaceHeader: ({ compact }: { compact?: CompactHeader }) => {
    h.compact = compact;
    return <p>{compact?.searching ? "workspace search" : "workspace header"}</p>;
  },
}));
vi.mock("../../components/workspace-dock", () => ({ WorkspaceDock: () => <p>page dock</p> }));
vi.mock("../../navigation/workspace-motion", () => ({
  WorkspaceMotion: ({ children }: PropsWithChildren) => <>{children}</>,
  useWorkspaceMotion: () => null,
  workspaceOrder: ["index", "tasks", "mail", "finances", "calendar"],
}));
vi.mock("../tasks/data", async () => {
  const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
  const { useState } = await import("react");
  return {
    MobileDataProvider: ({ children }: PropsWithChildren) => {
      const [client] = useState(() => new QueryClient());
      return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    },
    useTaskResources: () => ({
      lists: { data: h.lists },
      projects: { data: h.projects },
      settings: { data: undefined },
    }),
  };
});
vi.mock("../tasks/navigation-counts", () => ({
  browseScopes: { all: {}, upcoming: {}, history: {}, trash: {} },
  useItemCounts: () => [13, 25, 9, 0, undefined],
}));
vi.mock("../finances/conversation", () => ({
  DockedConversation: ({ hidden }: { hidden: boolean }) => (
    <textarea aria-label="Message Finances" data-hidden={String(hidden)} />
  ),
}));
vi.mock("../finances/bank-link", () => ({
  useBankLink: () => ({ pending: false, start: vi.fn() }),
}));
vi.mock("../finances/plaid-link", () => ({ canLinkBank: () => false }));
vi.mock("../finances/conversation-unread", () => ({ useAssistantBadge: () => h.financeBadge }));
vi.mock("../decisions/mail-asking", () => ({
  useMailDecisionCount: () => ({ agent: { active: h.mailAgent }, count: 0 }),
}));
vi.mock("../mail/data", () => ({
  useMailAccounts: () => ({
    data: [
      {
        mailboxes: [
          { role: "inbox", unreadCount: 2 },
          { role: "archive", unreadCount: 40 },
        ],
      },
    ],
  }),
}));
vi.mock("../manager/conversation-draft", () => ({ resetManagerDraft: h.resetDraft }));
vi.mock("../auth/sign-in", async () => {
  const { useAuth } = await import("../auth/context");
  return {
    SignIn: () => {
      const { session } = useAuth();
      return (
        <button
          type="button"
          onClick={() => void session.login({ email: "person@example.test", password: "secret" })}
        >
          Sign in
        </button>
      );
    },
  };
});
vi.mock("../manager/conversation", () => ({
  ManagerConversation: ({ embedded, workspace }: { embedded?: boolean; workspace?: string }) => (
    <textarea
      aria-label={workspace ? `Message ${workspace}` : "Message agent"}
      data-embedded={String(!!embedded)}
    />
  ),
}));
vi.mock("./connect-app", () => ({
  ConnectAppScreen: ({ search }: { search: string }) => <p>approve {search}</p>,
}));
vi.mock("@personal-os/web/expo-host", () => ({
  createWebQueryClient: () => {
    h.webClients += 1;
    return { clear: h.webClear };
  },
  ExpoWebHost: ({
    router,
    user,
  }: {
    router: { location: string; navigate: (href: string, options: { replace: boolean }) => void };
    user?: { id: string };
  }) => (
    <section aria-label="web host" data-location={router.location} data-user={user?.id}>
      <button type="button" onClick={() => router.navigate("/today", { replace: false })}>
        web link
      </button>
    </section>
  ),
}));
vi.mock("@personal-os/web/renderer", () => ({
  RendererContext: ({
    location,
    navigate,
    children,
  }: PropsWithChildren<{
    location: string;
    navigate: (href: string, options: { replace: boolean }) => void;
  }>) => (
    <div data-testid="renderer" data-location={location}>
      <button type="button" onClick={() => navigate("/tasks?view=all", { replace: false })}>
        renderer push
      </button>
      <button type="button" onClick={() => navigate("/tasks?review=open", { replace: true })}>
        renderer alias
      </button>
      <button type="button" onClick={() => navigate("/goals", { replace: false })}>
        renderer web link
      </button>
      {children}
    </div>
  ),
}));

const account = (overrides: Partial<User> = {}) =>
  ({
    id: "owner",
    displayName: "Test Person",
    theme: "light",
    setup: { status: "complete" },
    ...overrides,
  }) as User;
const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
const unauthorized = () => json(401, { error: { code: "unauthorized", message: "No" } });

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(
        typeof input === "string" ? input : input instanceof URL ? input : input.url,
      );
      if (url.pathname === "/v1/me") return h.me();
      const route = h.routes[url.pathname];
      if (!route) throw new Error(`Unexpected request ${url.pathname}`);
      return route();
    }),
  );
});
afterEach(() => {
  cleanup();
  h.quick = undefined;
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  h.path = "/tasks";
  h.params = {};
  h.width = 1280;
  h.routes = {};
  h.financeBadge = undefined;
  h.mailAgent = false;
  h.webClients = 0;
  h.lists = [];
  h.projects = [];
  window.localStorage.clear();
  document.documentElement.className = "";
});

/** The screen can appear a moment before its effects run, so a slow machine could press too early. */
const settled = () => act(async () => {});

function shell(entry?: Parameters<typeof ExpoBrowserShell>[0]["entry"]) {
  return render(
    <ExpoBrowserShell entry={entry}>
      <WorkspaceClearance.Consumer>
        {(bottom) => (
          <WebWorkspaceActive.Consumer>
            {(active) => (
              <>
                <i data-testid="navigators" />
                {active ? <p data-clearance={bottom}>routed screen</p> : null}
              </>
            )}
          </WebWorkspaceActive.Consumer>
        )}
      </WorkspaceClearance.Consumer>
    </ExpoBrowserShell>,
  );
}

it("checks the session first, then sends a signed-out visit to sign-in with its return target", async () => {
  h.me = unauthorized;
  h.params = { view: "all" };
  shell();
  expect(screen.getByRole("progressbar")).toBeInTheDocument();
  await waitFor(() =>
    expect(h.replace).toHaveBeenCalledWith(`/login?next=${encodeURIComponent("/tasks?view=all")}`),
  );
  expect(screen.queryByText("routed screen")).toBeNull();
  expect(screen.getByText("toaster")).toBeInTheDocument();
});

it("signs in on the sign-in screen and returns to the target in the shell", async () => {
  h.me = unauthorized;
  h.path = "/login";
  h.params = { next: "/tasks" };
  h.routes["/v1/auth/login"] = () => json(200, { sessionToken: "cookie", user: account() });
  const view = shell();
  fireEvent.click(await screen.findByRole("button", { name: "Sign in" }));
  await waitFor(() => expect(h.replace).toHaveBeenCalledWith("/tasks"));
  h.path = "/tasks";
  h.params = {};
  view.rerender(
    <ExpoBrowserShell>
      <p>routed screen</p>
    </ExpoBrowserShell>,
  );
  expect(await screen.findByText("routed screen")).toBeInTheDocument();
});

it("draws registration in the shell under the same history, keeping the return target", async () => {
  h.me = unauthorized;
  h.path = "/login";
  window.history.replaceState(null, "", "/login?next=%2Ftasks");
  const view = shell();
  // Every signed-out screen links to the public documents, as the web footer does.
  expect(await screen.findByRole("navigation", { name: "About nohmi and policies" })).toBeVisible();
  for (const name of ["Privacy Policy", "Terms of Use", "Data Use", "SMS Policy", "Support"])
    expect(screen.getByRole("link", { name })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("link", { name: "Have an invite? Create an account" }));
  expect(h.push).toHaveBeenCalledWith("/signup?next=%2Ftasks");
  h.path = "/signup";
  h.params = { next: "/tasks" };
  window.history.replaceState(null, "", "/signup?next=%2Ftasks");
  view.rerender(
    <ExpoBrowserShell>
      <p>routed screen</p>
    </ExpoBrowserShell>,
  );
  expect(await screen.findByRole("heading", { name: "Redeem your invite code" })).toBeVisible();
  expect(screen.queryByRole("region", { name: "web host" })).toBeNull();
  expect(screen.getByRole("navigation", { name: "About nohmi and policies" })).toBeVisible();
  // Back to sign-in adds a history entry too, keeping the target.
  fireEvent.click(screen.getByRole("link", { name: "Already have an account? Sign in" }));
  expect(h.push).toHaveBeenLastCalledWith("/login?next=%2Ftasks");
  h.routes["/v1/auth/invitations/validate"] = () => json(200, { valid: true });
  h.routes["/v1/auth/register"] = () =>
    json(201, {
      sessionToken: "cookie",
      user: account({ setup: { status: "not_started" } as User["setup"] }),
    });
  const enter = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  enter("Invitation code", "abcd1234");
  enter("Name", "Sam Rivera");
  enter("Email", "sam@example.test");
  enter("Password", "N3w-password!");
  enter("Confirm password", "N3w-password!");
  fireEvent.click(screen.getByRole("button", { name: "Create account" }));
  // The new account returns to its target; the shell then sends it on to setup.
  await waitFor(() => expect(h.replace).toHaveBeenCalledWith("/tasks"));
  expect(h.toast.loading).toHaveBeenCalledWith("Creating your account…");
  expect(h.toast.error).not.toHaveBeenCalled();
  window.history.replaceState(null, "", "/");
});

it("explains an expired invitation beside its field before creating anything", async () => {
  h.me = unauthorized;
  h.path = "/signup";
  h.routes["/v1/auth/invitations/validate"] = () => json(200, { valid: false });
  h.routes["/v1/auth/register"] = () => {
    throw new Error("must not register");
  };
  shell();
  const code = await screen.findByLabelText("Invitation code");
  fireEvent.change(code, { target: { value: "ABCD" } });
  fireEvent.blur(code);
  expect(await screen.findByText("Enter all eight characters from your invitation.")).toBeVisible();
  fireEvent.change(code, { target: { value: "ABCD1234" } });
  fireEvent.blur(code);
  expect(await screen.findByText("This invitation is invalid or expired.")).toBeVisible();
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Sam" } });
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "sam@example.test" } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "N3w-password!" } });
  fireEvent.change(screen.getByLabelText("Confirm password"), {
    target: { value: "N3w-password!" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Create account" }));
  expect(screen.getByLabelText("Invitation code")).toHaveFocus();
  expect(h.toast.loading).not.toHaveBeenCalled();
  expect(h.toast.error).not.toHaveBeenCalled();
});

it("confirms an email from its link with Sonner progress, then opens Today", async () => {
  h.me = unauthorized;
  h.path = "/";
  h.params = { verifyEmail: "secret" };
  h.routes["/v1/auth/email-verification/confirm"] = () => json(200, { user: account() });
  shell();
  expect(await screen.findByRole("heading", { name: "Confirm your email" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Confirm email" }));
  await waitFor(() => expect(h.replace).toHaveBeenCalledWith("/today"));
  expect(h.toast.loading).toHaveBeenCalledWith("Confirming your email…");
  expect(h.toast.success).toHaveBeenCalledWith("Email confirmed", { id: "toast-id" });
  expect(screen.queryByRole("status")).toBeNull();
});

it("returns to the app connection that waited for the confirmed email", async () => {
  const request = packAuthorizeRequest({
    client_id: "client",
    code_challenge: "a".repeat(43),
    code_challenge_method: "S256",
    redirect_uri: "https://claude.ai/callback",
    resource: "https://mcp.nohmi.xyz/mcp",
  });
  rememberPendingConnect(`?request=${request}`);
  h.me = unauthorized;
  h.path = "/";
  h.params = { verifyEmail: "secret" };
  h.routes["/v1/auth/email-verification/confirm"] = () => json(200, { user: account() });
  shell();
  fireEvent.click(await screen.findByRole("button", { name: "Confirm email" }));
  await waitFor(() => expect(h.replace).toHaveBeenCalledWith(`/connect?request=${request}`));
});

it("reports an expired verification link through Sonner only", async () => {
  h.me = unauthorized;
  h.path = "/";
  h.params = { verifyEmail: "secret" };
  h.routes["/v1/auth/email-verification/confirm"] = () =>
    json(400, { error: { code: "invalid", message: "Expired" } });
  shell();
  fireEvent.click(await screen.findByRole("button", { name: "Confirm email" }));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t confirm your email", {
      id: "toast-id",
      description: "This link is invalid or has expired.",
    }),
  );
  expect(screen.queryByText("This link is invalid or has expired.")).toBeNull();
});

it("resets a password from its link, rejecting weak or mismatched input first", async () => {
  h.me = unauthorized;
  h.path = "/";
  h.params = { resetPassword: "secret" };
  h.routes["/v1/auth/password-reset"] = () => json(204);
  shell();
  const password = await screen.findByLabelText("New password");
  const confirmation = screen.getByLabelText("Confirm password");
  const submit = screen.getByRole("button", { name: "Reset password" });
  fireEvent.change(password, { target: { value: "short" } });
  fireEvent.click(submit);
  // Correctable input is explained beside its field, never by a toast.
  expect(screen.getByText(/^Use between \d+ and \d+ characters\.$/)).toBeVisible();
  fireEvent.change(password, { target: { value: "N3w-password!" } });
  fireEvent.change(confirmation, { target: { value: "N3w-password?" } });
  fireEvent.click(submit);
  expect(screen.getByText("Passwords must match.")).toBeVisible();
  expect(h.toast.error).not.toHaveBeenCalled();
  expect(h.toast.loading).not.toHaveBeenCalled();
  fireEvent.change(confirmation, { target: { value: "N3w-password!" } });
  expect(screen.queryByText("Passwords must match.")).toBeNull();
  fireEvent.click(submit);
  await waitFor(() => expect(h.replace).toHaveBeenCalledWith("/login"));
  expect(h.toast.success).toHaveBeenCalledWith("Password reset", {
    id: "toast-id",
    description: "Sign in with your new password.",
  });
});

it("sends an unfinished account to setup, which the shell draws and saves on the server", async () => {
  const setup = (overrides: Partial<User["setup"]>) =>
    account({
      email: "test@example.test",
      emailVerified: true,
      setup: {
        status: "in_progress",
        currentStep: "welcome",
        selectedWorkspaces: ["tasks"],
        ...overrides,
      } as User["setup"],
    });
  h.me = () => json(200, { user: setup({}) });
  let saved = setup({ currentStep: "workspaces" });
  h.routes["/v1/setup"] = () => json(200, { user: saved });
  const view = shell();
  await waitFor(() => expect(h.replace).toHaveBeenCalledWith("/setup"));
  h.path = "/setup";
  view.rerender(
    <ExpoBrowserShell>
      <p>routed screen</p>
    </ExpoBrowserShell>,
  );
  expect(await screen.findByRole("heading", { name: "Hi, Test." })).toBeVisible();
  expect(screen.queryByRole("region", { name: "web host" })).toBeNull();
  expect(screen.queryByText("routed screen")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  expect(
    await screen.findByRole("heading", { name: "What should nohmi help with?" }),
  ).toBeVisible();
  expect(screen.getByRole("checkbox", { name: "Tasks" })).toHaveAttribute("aria-checked", "true");
  // Leaving setup saves the dismissal first, then opens Today.
  saved = setup({ status: "dismissed", currentStep: "workspaces" });
  fireEvent.click(screen.getByRole("button", { name: "Exit setup" }));
  await waitFor(() => expect(h.replace).toHaveBeenCalledWith("/today"));
  // A successful save is silent.
  expect(h.toast.success).not.toHaveBeenCalled();
  expect(h.toast.error).not.toHaveBeenCalled();
});

it("draws a detailed Finance tool in the frame, under Expo Router's history", async () => {
  h.me = () => json(200, { user: account() });
  h.path = "/finances/transactions";
  h.params = { layout: "expanded" };
  const view = shell();
  const host = await screen.findByRole("region", { name: "web host" });
  expect(host).toHaveAttribute("data-location", "/finances/transactions?layout=expanded");
  expect(screen.queryByText("routed screen")).toBeNull();
  // Its tables need the width the conversation takes in this window.
  expect(h.width).toBeLessThan(1536);
  expect(screen.queryByRole("complementary", { name: "Agent chat" })).toBeNull();
  // The Expo navigators stay registered under it, or Expo Router would reset them to Today.
  expect(screen.getByTestId("navigators")).toBeInTheDocument();
  // Its navigations go through Expo Router and the central dispatch.
  fireEvent.click(screen.getByRole("button", { name: "web link" }));
  expect(h.push).toHaveBeenCalledWith("/today");
  // Back to an Expo route: the frame returns and the same web cache serves the next web page.
  h.path = "/tasks";
  h.params = {};
  view.rerender(
    <ExpoBrowserShell>
      <p>routed screen</p>
    </ExpoBrowserShell>,
  );
  expect(await screen.findByText("routed screen")).toBeInTheDocument();
  h.path = "/finances/transactions";
  h.params = { import: "1" };
  view.rerender(
    <ExpoBrowserShell>
      <p>routed screen</p>
    </ExpoBrowserShell>,
  );
  await screen.findByRole("region", { name: "web host" });
  expect(h.webClients).toBe(1);
  expect(h.webClear).not.toHaveBeenCalled();
});

it("draws downloads without a frame or an account", async () => {
  h.me = unauthorized;
  h.path = "/downloads";
  shell();
  const host = await screen.findByRole("region", { name: "web host" });
  expect(host).toHaveAttribute("data-location", "/downloads");
  expect(host).not.toHaveAttribute("data-user");
  expect(screen.queryByRole("textbox", { name: "Message agent" })).toBeNull();
});

it("clears the web cache when the session ends", async () => {
  h.me = () => json(200, { user: account() });
  h.path = "/finances/transactions";
  h.params = { layout: "expanded" };
  shell();
  await screen.findByRole("region", { name: "web host" });
  h.me = unauthorized;
  act(() => {
    window.dispatchEvent(new Event("focus"));
  });
  await waitFor(() => expect(h.webClear).toHaveBeenCalled());
  await waitFor(() =>
    expect(h.replace).toHaveBeenCalledWith(
      `/login?next=${encodeURIComponent("/finances/transactions?layout=expanded")}`,
    ),
  );
});

it("offers account recovery while the account is unreachable and retries with Sonner", async () => {
  h.me = () => json(503, { error: { code: "unavailable", message: "Down" } });
  shell();
  expect(await screen.findByRole("alert", { name: "Reconnect to your account" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t reconnect to your account.", {
      id: "account-reconnect",
    }),
  );
  h.toast.dismiss.mockClear();
  h.me = () => json(200, { user: account() });
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  expect(await screen.findByText("routed screen")).toBeInTheDocument();
  // Both attempts used one notice, so the success also clears the earlier failure.
  expect(h.toast.loading.mock.calls).toEqual([
    ["Reconnecting to your account…", { id: "account-reconnect" }],
    ["Reconnecting to your account…", { id: "account-reconnect" }],
  ]);
  await waitFor(() => expect(h.toast.dismiss).toHaveBeenCalledWith("account-reconnect"));
});

it("clears a failed reconnect notice when the session turns out to have ended", async () => {
  h.me = () => json(200, { user: account() });
  shell();
  expect(await screen.findByText("routed screen")).toBeInTheDocument();
  h.me = () => json(503, { error: { code: "unavailable", message: "Down" } });
  act(() => {
    window.dispatchEvent(new Event("focus"));
  });
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  await waitFor(() => expect(h.toast.error).toHaveBeenCalled());
  h.toast.dismiss.mockClear();
  h.me = unauthorized;
  act(() => {
    window.dispatchEvent(new Event("focus"));
  });
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  await waitFor(() => expect(h.toast.dismiss).toHaveBeenCalledWith("account-reconnect"));
});

it("blocks a signed-in account whose revalidation fails, until a retry succeeds", async () => {
  h.me = () => json(200, { user: account() });
  shell();
  expect(await screen.findByText("routed screen")).toBeInTheDocument();
  h.me = () => json(503, { error: { code: "unavailable", message: "Down" } });
  act(() => {
    window.dispatchEvent(new Event("focus"));
  });
  expect(await screen.findByRole("alert", { name: "Reconnect to your account" })).toBeVisible();
  expect(screen.getByText("routed screen")).toBeInTheDocument();
  h.me = () => json(200, { user: account() });
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  await waitFor(() => expect(h.toast.dismiss).toHaveBeenCalledWith("account-reconnect"));
});

it("follows the system theme, not a stored account choice, and resets on sign-out", async () => {
  const matchMedia = window.matchMedia;
  window.matchMedia = ((query: string) => ({
    matches: query === "(prefers-color-scheme: dark)",
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  onTestFinished(() => {
    window.matchMedia = matchMedia;
  });
  h.me = () => json(200, { user: account({ theme: "light" }) });
  shell();
  await screen.findByText("routed screen");
  // The theme is applied in a passive effect, which can flush after the routed screen appears.
  await waitFor(() => expect(document.documentElement).toHaveClass("dark"));
  expect(document.documentElement.style.colorScheme).toBe("dark");
  h.routes["/v1/tasks"] = unauthorized;
  // Any owned request the API rejects ends the session in place.
  h.me = unauthorized;
  act(() => {
    window.dispatchEvent(new Event("focus"));
  });
  await waitFor(() => expect(h.resetDraft).toHaveBeenCalled());
  await waitFor(() =>
    expect(h.replace).toHaveBeenCalledWith(`/login?next=${encodeURIComponent("/tasks")}`),
  );
  expect(screen.queryByText("routed screen")).toBeNull();
});

it("replaces a legacy entry link and shows its recovery notice once the account is open", async () => {
  h.me = () => json(200, { user: account() });
  const view = shell({
    owner: "expo",
    href: "/tasks",
    replace: true,
    notice: "This link can’t be opened.",
  });
  expect(h.replace).toHaveBeenCalledWith("/tasks");
  await screen.findByText("routed screen");
  // The routed screen can commit before the account's notice effect runs.
  const expectOneNotice = () => {
    expect(h.toast.error).toHaveBeenCalledExactlyOnceWith("Open link", {
      description: "This link can’t be opened.",
    });
    expect(document.body).not.toHaveTextContent("Open link");
    expect(document.body).not.toHaveTextContent("This link can’t be opened.");
  };
  await waitFor(expectOneNotice);

  h.path = "/mail";
  view.rerender(
    <ExpoBrowserShell>
      <p>routed screen</p>
    </ExpoBrowserShell>,
  );
  expect(screen.getByTestId("renderer")).toHaveAttribute("data-location", "/mail");
  expectOneNotice();
});

it("draws the rail and the workspace's page sidebar on a wide window", async () => {
  h.me = () => json(200, { user: account() });
  shell();
  const rail = await screen.findByRole("navigation", { name: "Workspace navigation" });
  expect(screen.getByText("routed screen")).toHaveAttribute("data-clearance", "0");
  const links = Array.from(rail.querySelectorAll('[role="link"]')).map((link) =>
    link.getAttribute("aria-label"),
  );
  expect(links).toEqual([
    "Today",
    "Calendar",
    "Tasks",
    "Mail",
    "Finances",
    "Notes",
    "Messages",
    "Settings",
  ]);
  expect(screen.getByRole("link", { name: "Tasks" }).querySelector("[data-icon]")).toHaveAttribute(
    "data-filled",
    "true",
  );
  expect(screen.getByRole("navigation", { name: "Tasks pages" })).toBeInTheDocument();
  // Counts appear once read; an unread total shows none rather than a zero.
  expect(screen.getByRole("link", { name: "Upcoming, 9" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Trash" })).toBeInTheDocument();
  expect(screen.getByText("workspace header")).toBeInTheDocument();
  expect(screen.queryByText("page dock")).toBeNull();
  // One page title above the content, named plainly outside the Mac app.
  expect(screen.getByRole("heading", { name: "To-do" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("link", { name: "Mail" }));
  expect(h.push).toHaveBeenCalledWith("/mail/overview");
  fireEvent.click(screen.getByRole("link", { name: "Today" }));
  expect(h.push).toHaveBeenLastCalledWith("/today");
  fireEvent.click(screen.getByRole("link", { name: "All lists" }));
  expect(h.push).toHaveBeenLastCalledWith("/tasks/lists");
  // Bare Settings stays as it is: the list on a phone, and Profile beside it on a wide window.
  fireEvent.click(screen.getByRole("link", { name: "Settings" }));
  expect(h.push).toHaveBeenLastCalledWith("/settings");
});

it("shows Finance counts and Mail’s Overview in the sidebar like the iPhone dock", async () => {
  h.me = () => json(200, { user: account() });
  h.path = "/finances/spending";
  h.financeBadge = { value: "3", label: "3 unread messages" };
  const view = shell();
  expect(
    await screen.findByRole("link", { name: "Assistant, 3 unread messages" }),
  ).toHaveTextContent("3");
  expect(
    screen.getByRole("link", { name: "Spending" }).querySelector("[data-icon]"),
  ).toHaveAttribute("data-filled", "true");
  view.unmount();
  h.path = "/mail";
  const mail = shell();
  await screen.findByRole("navigation", { name: "Mail pages" });
  // Only inboxes count as unread mail.
  expect(
    screen.getByRole("link", { name: "Inbox, 2" }).querySelector("[data-icon]"),
  ).toHaveAttribute("data-filled", "true");
  // Overview is there with or without an agent, and comes first.
  const pages = screen.getByRole("navigation", { name: "Mail pages" });
  expect(pages.querySelector('[role="link"]')).toHaveAttribute("aria-label", "Overview");
  mail.unmount();
  h.mailAgent = true;
  shell();
  fireEvent.click(await screen.findByRole("link", { name: "Overview" }));
  expect(h.push).toHaveBeenLastCalledWith("/mail/overview");
  fireEvent.click(screen.getByRole("link", { name: "Chat" }));
  expect(h.push).toHaveBeenCalledWith("/mail/chat");
});

it("uses the iPhone app bar and page dock on a narrow window", async () => {
  h.me = () => json(200, { user: account() });
  h.width = 390;
  const view = shell();
  expect(await screen.findByText("page dock")).toBeInTheDocument();
  expect(screen.getByText("routed screen")).toHaveAttribute("data-clearance", "56");
  expect(screen.getByText("workspace header")).toBeInTheDocument();
  expect(screen.queryByRole("navigation", { name: "Workspace navigation" })).toBeNull();
  view.unmount();
  // Today and Calendar have no pages, so no dock.
  h.path = "/today";
  shell();
  await screen.findByText("routed screen");
  expect(screen.queryByText("page dock")).toBeNull();
});

it("gives web components Expo's location and routes their navigations through Expo", async () => {
  h.me = () => json(200, { user: account() });
  h.params = { view: "today" };
  shell();
  expect(await screen.findByTestId("renderer")).toHaveAttribute(
    "data-location",
    "/tasks?view=today",
  );
  fireEvent.click(screen.getByRole("button", { name: "renderer push" }));
  expect(h.push).toHaveBeenCalledWith("/tasks?view=all");
  fireEvent.click(screen.getByRole("button", { name: "renderer alias" }));
  expect(h.replace).toHaveBeenCalledWith("/tasks/decisions");
  fireEvent.click(screen.getByRole("button", { name: "renderer web link" }));
  expect(h.replace).toHaveBeenCalledWith("/settings?page=goals");
});

it("names the signed-in account to web components that share Expo's cache", async () => {
  h.me = () => json(200, { user: account() });
  // The Finance setup check reads ["me"] on its first render and never starts without it.
  function Reader() {
    const client = useQueryClient();
    const [owner] = useState(() => client.getQueryData<User>(["me"])?.id);
    return <p>account {owner}</p>;
  }
  render(
    <ExpoBrowserShell>
      <Reader />
    </ExpoBrowserShell>,
  );
  expect(await screen.findByText(`account ${account().id}`)).toBeInTheDocument();
});

it("re-reads a workspace's settings after a web Settings page saves them", async () => {
  h.me = () => json(200, { user: account() });
  const key = ["settings", account().id, 1, "workspace-calendar"];
  let client: QueryClient | undefined;
  function Reader() {
    client = useQueryClient();
    client.setQueryDefaults(key, { gcTime: Number.POSITIVE_INFINITY });
    return <p>reader</p>;
  }
  render(
    <ExpoBrowserShell>
      <Reader />
    </ExpoBrowserShell>,
  );
  await screen.findByText("reader");
  client?.setQueryData(key, { preferences: {} });
  // The shell starts listening in an effect, which can run after the page is drawn.
  await waitFor(() => {
    act(() => {
      window.dispatchEvent(
        new CustomEvent(workspaceSettingsChangedEvent, { detail: { workspace: "calendar" } }),
      );
    });
    expect(client?.getQueryState(key)?.isInvalidated).toBe(true);
  });
});

it("docks the manager pane beside the routed screen on a wide window, with an app-bar toggle", async () => {
  window.localStorage.removeItem("agent-chat-hidden");
  h.me = () => json(200, { user: account() });
  h.path = "/memory";
  const view = shell();
  const pane = await screen.findByRole("complementary", { name: "Agent chat" });
  expect(pane).toContainElement(screen.getByRole("textbox", { name: "Message agent" }));
  expect(pane).not.toContainElement(screen.getByText("routed screen"));
  const toggle = screen.getByRole("button", { name: "Hide agent chat" });
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  // Moving between routes keeps the same pane (and its draft) mounted.
  const draft = screen.getByRole("textbox", { name: "Message agent" });
  h.path = "/reviews";
  view.rerender(
    <ExpoBrowserShell>
      <p>routed screen</p>
    </ExpoBrowserShell>,
  );
  expect(screen.getByRole("textbox", { name: "Message agent" })).toBe(draft);
  fireEvent.click(toggle);
  expect(screen.queryByRole("complementary", { name: "Agent chat" })).toBeNull();
  expect(window.localStorage.getItem("agent-chat-hidden")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Open agent chat" }));
  expect(await screen.findByRole("complementary", { name: "Agent chat" })).toBeVisible();
  // Hiding keeps the conversation mounted, so the unsent draft survives.
  expect(screen.getByRole("textbox", { name: "Message agent" })).toBe(draft);
  // Floating is a Mac window feature; browsers ignore a stored preference.
  expect(screen.queryByRole("button", { name: "Float agent chat" })).toBeNull();
  // The conversation screens are the chat themselves: no second pane.
  h.path = "/agent-chat";
  view.rerender(
    <ExpoBrowserShell>
      <p>routed screen</p>
    </ExpoBrowserShell>,
  );
  expect(screen.queryByRole("complementary", { name: "Agent chat" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Hide agent chat" })).toBeNull();
});

it("shows the workspace's own chat beside its pages, and nohmi elsewhere", async () => {
  h.me = () => json(200, { user: account() });
  const view = shell();
  const pane = await screen.findByRole("complementary", { name: "Agent chat" });
  const visit = (path: string) => {
    h.path = path;
    view.rerender(
      <ExpoBrowserShell>
        <p>routed screen</p>
      </ExpoBrowserShell>,
    );
  };
  for (const [path, title, field] of [
    ["/tasks", "Tasks", "Message tasks"],
    ["/task-editor", "Tasks", "Message tasks"],
    // The week is nohmi's own plan.
    ["/tasks/plan", "nohmi", "Message agent"],
    ["/calendar", "Calendar", "Message calendar"],
    ["/calendar-event", "Calendar", "Message calendar"],
    ["/memory", "nohmi", "Message agent"],
    ["/mail", "Mail", "Message mail"],
    ["/finances", "Finances", "Message Finances"],
    // Records the conversation links to keep it beside them.
    ["/finance-transaction", "Finances", "Message Finances"],
    ["/finance-account", "Finances", "Message Finances"],
    ["/finance-chat-reference", "Finances", "Message Finances"],
    // The assistant page holds the Finances conversation itself.
    ["/finances/assistant", "nohmi", "Message agent"],
  ] as const) {
    visit(path);
    expect(within(pane).getByRole("heading", { name: title })).toBeInTheDocument();
    expect(within(pane).getAllByRole("textbox")).toEqual([
      screen.getByRole("textbox", { name: field }),
    ]);
  }
  visit("/finances");
  fireEvent.click(screen.getByRole("button", { name: "Hide agent chat" }));
  expect(screen.getByLabelText("Message Finances")).toHaveAttribute("data-hidden", "true");
});

it("names same-title project links by their parent and keeps their distinct destinations", async () => {
  h.me = () => json(200, { user: account() });
  const record = {
    availability: "active",
    deletedAt: null,
    lifecycle: "open",
    position: 0,
    updatedAt: "2026-12-01T00:00:00.000Z",
  };
  const owners = [
    {
      name: "Personal",
      listId: "10000000-0000-4000-8000-000000000001",
      projectId: "10000000-0000-4000-8000-000000000002",
    },
    {
      name: "Work",
      listId: "10000000-0000-4000-8000-000000000003",
      projectId: "10000000-0000-4000-8000-000000000004",
    },
  ];
  h.lists = owners.map(({ listId, name }) => ({ ...record, id: listId, name }));
  h.projects = owners.map(({ projectId, listId }) => ({
    ...record,
    id: projectId,
    listId,
    name: "Quarterly reset",
  }));
  shell();
  for (const { listId, projectId, name } of owners) {
    const link = await screen.findByRole("link", { name: `Quarterly reset · ${name}` });
    expect(link).toHaveTextContent(`Quarterly reset · ${name}`);
    fireEvent.click(link);
    expect(h.push).toHaveBeenLastCalledWith(`/tasks?list=${listId}&project=${projectId}`);
  }
});

it("lists open projects and lists in the sidebar and keeps a folded group folded", async () => {
  h.me = () => json(200, { user: account() });
  const record = {
    availability: "active",
    deletedAt: null,
    lifecycle: "open",
    position: 0,
    updatedAt: "2026-12-01T00:00:00.000Z",
  };
  h.lists = [{ ...record, id: "10000000-0000-4000-8000-000000000001", name: "Work" }];
  h.projects = [
    {
      ...record,
      id: "10000000-0000-4000-8000-000000000002",
      listId: "10000000-0000-4000-8000-000000000001",
      name: "Quarterly reset",
    },
  ];
  const view = shell();
  expect(await screen.findByRole("link", { name: "Quarterly reset" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Work" })).toBeInTheDocument();
  const fold = screen.getByRole("button", { name: "Projects" });
  expect(fold).toHaveAttribute("aria-expanded", "true");
  fireEvent.click(fold);
  expect(screen.queryByRole("link", { name: "Quarterly reset" })).toBeNull();
  view.unmount();
  shell();
  expect(await screen.findByRole("button", { name: "Projects" })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  expect(screen.getByRole("link", { name: "Work" })).toBeInTheDocument();
});

it("marks the open scope in the sidebar, default views included", async () => {
  h.me = () => json(200, { user: account() });
  const filled = (name: string) =>
    screen.getByRole("link", { name }).querySelector("[data-icon]")?.getAttribute("data-filled");
  h.path = "/mail";
  h.params = { view: "all" };
  const inbox = shell();
  await screen.findByRole("navigation", { name: "Mail pages" });
  expect(filled("Inbox, 2")).toBe("true");
  expect(filled("Starred")).toBe("false");
  inbox.unmount();
  h.params = { view: "starred" };
  shell();
  await screen.findByRole("navigation", { name: "Mail pages" });
  expect(filled("Inbox, 2")).toBe("false");
  expect(filled("Starred")).toBe("true");
});

it("gives the Inbox list its own icon in the Tasks sidebar", async () => {
  h.me = () => json(200, { user: account() });
  h.lists = [
    {
      availability: "active",
      deletedAt: null,
      lifecycle: "open",
      position: 0,
      updatedAt: "2026-12-01T00:00:00.000Z",
      id: "10000000-0000-4000-8000-000000000003",
      kind: "inbox",
      name: "Loose ends",
    },
  ];
  shell();
  const link = await screen.findByRole("link", { name: "Loose ends" });
  expect(link.querySelector("[data-icon]")).toHaveAttribute("data-icon", "inbox");
});

it("opens the account menu from the rail", async () => {
  h.me = () => json(200, { user: account() });
  shell();
  const button = await screen.findByRole("button", { name: "Account menu" });
  await settled();
  fireEvent.click(button);
  expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Close menu" }));
  expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
});

it("opens the full conversation from the app bar on a narrow window", async () => {
  window.localStorage.removeItem("agent-chat-hidden");
  h.me = () => json(200, { user: account() });
  h.width = 390;
  shell();
  await screen.findByText("routed screen");
  expect(screen.queryByRole("complementary", { name: "Agent chat" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Open agent chat" }));
  expect(h.push).toHaveBeenCalledWith("/tasks/chat");
});

it("clears the web cache when another account signs in", async () => {
  h.me = () => json(200, { user: account() });
  h.path = "/finances/transactions";
  h.params = { layout: "expanded" };
  shell();
  await screen.findByRole("region", { name: "web host" });
  h.me = () => json(200, { user: account({ id: "other" }) });
  act(() => {
    window.dispatchEvent(new Event("focus"));
  });
  await waitFor(() => expect(h.webClear).toHaveBeenCalled());
});

it("drives the Mac title bar and menus, and reports which panes are open", async () => {
  window.localStorage.removeItem("agent-chat-hidden");
  const posted: { controls: Record<string, boolean> }[] = [];
  Object.assign(window, {
    webkit: {
      messageHandlers: {
        nohmiGlass: {
          postMessage: async (message: { controls: Record<string, boolean> }) => {
            posted.push(message);
            return true;
          },
        },
      },
    },
  });
  const send = (command: string) => {
    const event = new CustomEvent("nohmi-command", { detail: command, cancelable: true });
    act(() => {
      window.dispatchEvent(event);
    });
    return event.defaultPrevented;
  };
  try {
    h.me = () => json(200, { user: account() });
    shell();
    await screen.findByRole("navigation", { name: "Tasks pages" });
    // The Mac app qualifies the shared page name.
    expect(screen.getByRole("heading", { name: "To Do List" })).toBeInTheDocument();
    await waitFor(() =>
      expect(posted.at(-1)?.controls).toMatchObject({
        ready: true,
        railOpen: true,
        sidebarOpen: true,
        chatOpen: true,
      }),
    );
    // AppKit's chat button replaces the page's own toggle once it accepts the controls.
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Hide agent chat" })).toBeNull(),
    );
    expect(send("sidebar")).toBe(true);
    expect(screen.queryByRole("navigation", { name: "Tasks pages" })).toBeNull();
    expect(send("rail")).toBe(true);
    expect(screen.queryByRole("navigation", { name: "Workspace navigation" })).toBeNull();
    expect(window.localStorage.getItem("nohmi.workspace-rail-collapsed.v1")).toBe("true");
    expect(send("chat")).toBe(true);
    expect(screen.queryByRole("complementary", { name: "Agent chat" })).toBeNull();
    await waitFor(() =>
      expect(posted.at(-1)?.controls).toMatchObject({
        railOpen: false,
        sidebarOpen: false,
        chatOpen: false,
      }),
    );
    expect(send("mail")).toBe(true);
    expect(h.push).toHaveBeenLastCalledWith("/mail/overview");
    expect(send("reminder")).toBe(true);
    expect(h.push).toHaveBeenLastCalledWith({
      pathname: "/task-editor",
      params: { kind: "reminder" },
    });
    // Find opens the search field when none is on screen, and AppKit supplies its button.
    expect(h.compact).toMatchObject({ searching: false, searchButton: false });
    expect(send("find")).toBe(true);
    expect(h.compact?.searching).toBe(true);
    const field = document.createElement("input");
    field.id = "nohmi-search";
    field.value = "draft";
    document.body.append(field);
    expect(send("find")).toBe(true);
    expect(document.activeElement).toBe(field);
    expect(field.selectionStart).toBe(0);
    expect(field.selectionEnd).toBe(5);
    field.remove();
    // Compose stays with AppKit's fallback until a page such as Mail registers a composer.
    expect(send("compose")).toBe(false);
    expect(send("unknown")).toBe(false);
  } finally {
    delete (window as { webkit?: unknown }).webkit;
  }
});

it("floats the agent chat inside the Mac window and docks it again with the same draft", async () => {
  window.localStorage.removeItem("agent-chat-hidden");
  window.localStorage.removeItem("agent-chat-floating");
  window.localStorage.removeItem("agent-chat-floating-layout");
  Object.assign(window, {
    webkit: { messageHandlers: { nohmiGlass: { postMessage: async () => true } } },
  });
  try {
    h.me = () => json(200, { user: account() });
    h.path = "/memory";
    shell();
    const draft = await screen.findByRole("textbox", { name: "Message agent" });
    fireEvent.click(screen.getByRole("button", { name: "Float agent chat" }));
    expect(window.localStorage.getItem("agent-chat-floating")).toBe("true");
    expect(screen.getByRole("textbox", { name: "Message agent" })).toBe(draft);
    const move = screen.getByRole("button", { name: "Move agent chat" });
    fireEvent.keyDown(move, { key: "ArrowLeft" });
    expect(
      JSON.parse(window.localStorage.getItem("agent-chat-floating-layout") ?? "{}"),
    ).toMatchObject({
      right: false,
      bottom: true,
    });
    expect(screen.getByRole("button", { name: "Resize floating chat" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Dock agent chat" }));
    expect(window.localStorage.getItem("agent-chat-floating")).toBe("false");
    expect(screen.queryByRole("button", { name: "Move agent chat" })).toBeNull();
    expect(screen.getByRole("textbox", { name: "Message agent" })).toBe(draft);
  } finally {
    delete (window as { webkit?: unknown }).webkit;
  }
});

it("opens Mail's composer from File and asks an open reply before Go leaves it", async () => {
  const posted: { controls: Record<string, boolean> }[] = [];
  Object.assign(window, {
    webkit: {
      messageHandlers: {
        nohmiGlass: {
          postMessage: async (message: { controls: Record<string, boolean> }) => {
            posted.push(message);
            return true;
          },
        },
      },
    },
  });
  const compose = vi.fn();
  const reply = vi.fn<(proceed: () => void) => void>();
  function MailPage() {
    useMacCompose(compose);
    useEffect(() => guardConversationComposer(reply), []);
    return <p>mail page</p>;
  }
  const send = (command: string) => {
    const event = new CustomEvent("nohmi-command", { detail: command, cancelable: true });
    act(() => {
      window.dispatchEvent(event);
    });
    return event.defaultPrevented;
  };
  try {
    h.me = () => json(200, { user: account() });
    h.path = "/mail";
    render(
      <ExpoBrowserShell>
        <MailPage />
      </ExpoBrowserShell>,
    );
    await screen.findByText("mail page");
    await waitFor(() => expect(posted.at(-1)?.controls).toMatchObject({ compose: true }));
    expect(send("compose")).toBe(true);
    expect(compose).toHaveBeenCalledOnce();
    // The reply keeps the window until it agrees to close.
    expect(send("today")).toBe(true);
    expect(reply).toHaveBeenCalledOnce();
    expect(h.replace).not.toHaveBeenCalledWith("/today");
    act(() => reply.mock.calls[0]?.[0]());
    expect(
      [...h.replace.mock.calls, ...h.navigate.mock.calls, ...h.push.mock.calls].flat(),
    ).toContain("/today");
  } finally {
    delete (window as { webkit?: unknown }).webkit;
  }
});

it("withholds pane commands on a narrow window", async () => {
  Object.assign(window, {
    webkit: { messageHandlers: { nohmiGlass: { postMessage: async () => true } } },
  });
  try {
    h.me = () => json(200, { user: account() });
    h.width = 390;
    shell();
    await screen.findByText("routed screen");
    for (const command of ["rail", "sidebar", "chat"]) {
      const event = new CustomEvent("nohmi-command", { detail: command, cancelable: true });
      window.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    }
  } finally {
    delete (window as { webkit?: unknown }).webkit;
  }
});

it("keeps the rail and sidebar in a browser even when a collapsed preference is stored", async () => {
  window.localStorage.setItem("nohmi.workspace-rail-collapsed.v1", "true");
  window.localStorage.setItem("nohmi.expo-sidebar-collapsed.v1", "true");
  h.me = () => json(200, { user: account() });
  shell();
  expect(await screen.findByRole("navigation", { name: "Workspace navigation" })).toBeVisible();
  expect(screen.getByRole("navigation", { name: "Tasks pages" })).toBeVisible();
});

it("shows a Finances-only account no other workspace, conversation or Mac command", async () => {
  window.localStorage.removeItem("agent-chat-hidden");
  Object.assign(window, {
    webkit: { messageHandlers: { nohmiGlass: { postMessage: async () => true } } },
  });
  const send = (command: string) => {
    const event = new CustomEvent("nohmi-command", { detail: command, cancelable: true });
    act(() => {
      window.dispatchEvent(event);
    });
    return event.defaultPrevented;
  };
  try {
    h.me = () => json(200, { user: account({ workspaces: ["finances"] }) });
    h.path = "/settings";
    h.params = { page: "profile" };
    shell();
    const rail = await screen.findByRole("navigation", { name: "Workspace navigation" });
    await settled();
    expect(
      Array.from(rail.querySelectorAll('[role="link"]')).map((link) =>
        link.getAttribute("aria-label"),
      ),
    ).toEqual(["Finances", "Settings"]);
    const pane = screen.getByRole("complementary", { name: "Agent chat" });
    expect(pane.querySelector('[role="heading"], h1, h2')).toHaveTextContent("Finances");
    // The window listens for commands just after it draws. A command sent earlier is refused too,
    // so the one that works goes first.
    await waitFor(() => expect(send("finances")).toBe(true));
    expect(h.push).toHaveBeenLastCalledWith("/finances");
    h.push.mockClear();
    for (const command of ["today", "mail", "task", "event"]) expect(send(command)).toBe(false);
    expect(h.push).not.toHaveBeenCalled();
  } finally {
    Reflect.deleteProperty(window, "webkit");
  }
});

it("opens Mac quick actions, but not another workspace's for a Finances-only account", async () => {
  h.me = () => json(200, { user: account() });
  const full = shell();
  await screen.findByText("routed screen");
  // The frame starts listening for quick actions just after it draws.
  await waitFor(() => expect(h.quick).toBeDefined());
  act(() => h.quick?.run({ action: "capture", kind: "task" }));
  expect(h.push).toHaveBeenLastCalledWith({
    pathname: "/task-editor",
    params: { kind: "task" },
  });
  act(() => h.quick?.run({ action: "open", path: "/finances" }));
  expect(h.push).toHaveBeenLastCalledWith("/finances");
  act(() => h.quick?.run({ action: "error", message: "nope" }));
  act(() => h.quick?.failed());
  expect(h.toast.error).toHaveBeenCalledTimes(2);
  full.unmount();
  h.quick = undefined;
  h.push.mockClear();
  h.toast.error.mockClear();

  h.me = () => json(200, { user: account({ workspaces: ["finances"] }) });
  h.path = "/finances";
  h.width = 390;
  shell();
  await screen.findByText("routed screen");
  await waitFor(() => expect(h.quick).toBeDefined());
  act(() => h.quick?.run({ action: "capture", kind: "task" }));
  expect(h.push).not.toHaveBeenCalled();
  expect(h.toast.error).toHaveBeenCalledWith("Quick action", {
    description: "This account opens Finances only.",
  });
  fireEvent.click(screen.getByRole("button", { name: "Open agent chat" }));
  expect(h.push).toHaveBeenLastCalledWith("/finances/chat");
});
