// @vitest-environment jsdom

import type { User } from "@personal-os/domain";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ExpoBrowserShell } from "./browser-shell";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  path: "/tasks",
  params: {} as Record<string, string>,
  width: 1280,
  replace: vi.fn(),
  navigate: vi.fn(),
  push: vi.fn(),
  handOff: vi.fn(),
  resetDraft: vi.fn(),
  me: (() => new Response(null, { status: 500 })) as () => Response,
  routes: {} as Record<string, () => Response>,
  toast: {
    loading: vi.fn(() => "toast-id"),
    success: vi.fn(),
    error: vi.fn(),
    dismiss: vi.fn(),
  },
  noticeError: vi.fn(),
  financeBadge: undefined as { value: string; label: string } | undefined,
  mailHosts: undefined as { schedules: { state: string }[] } | undefined,
}));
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
  useGlobalSearchParams: () => h.params,
}));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("expo/fetch", () => ({ fetch: vi.fn() }));
vi.mock("../auth/storage", () => ({ sessionStorage: vi.fn() }));
vi.mock("../auth/query-lifecycle", () => ({ bindForegroundRefresh: () => () => {} }));
vi.mock("../../components/action-toast", () => ({
  actionToast: (title: string) => ({
    error: (description: string) => h.noticeError(title, description),
  }),
}));
vi.mock("../../components/app-toaster", () => ({ AppToaster: () => <p>toaster</p> }));
vi.mock("../../components/icons", () => ({
  Icon: ({ name, filled }: { name: string; filled?: boolean }) => (
    <span data-icon={name} data-filled={String(!!filled)} />
  ),
}));
vi.mock("../../components/workspace-header", () => ({
  WorkspaceHeader: () => <p>workspace header</p>,
}));
vi.mock("../../components/workspace-dock", () => ({ WorkspaceDock: () => <p>page dock</p> }));
vi.mock("../../navigation/workspace-motion", () => ({
  WorkspaceMotion: ({ children }: PropsWithChildren) => <>{children}</>,
  useWorkspaceMotion: () => null,
  regionMotion: () => ({}),
  workspaceOrder: ["index", "tasks", "mail", "finances", "calendar"],
}));
vi.mock("../tasks/data", () => ({
  MobileDataProvider: ({ children }: PropsWithChildren) => <>{children}</>,
}));
vi.mock("../finances/conversation-unread", () => ({ useAssistantBadge: () => h.financeBadge }));
vi.mock("../mail/data", () => ({ useMailUpkeep: () => ({ data: h.mailHosts }) }));
vi.mock("../tasks/upkeep", () => ({ useTasksUpkeep: () => ({ installed: false }) }));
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
vi.mock("./handoff", () => ({ handOff: h.handOff }));
vi.mock("@personal-os/web/expo-host", () => ({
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
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  h.path = "/tasks";
  h.params = {};
  h.width = 1280;
  h.routes = {};
  h.financeBadge = undefined;
  h.mailHosts = undefined;
  document.documentElement.className = "";
});

function shell(entry?: Parameters<typeof ExpoBrowserShell>[0]["entry"]) {
  return render(
    <ExpoBrowserShell entry={entry}>
      <p>routed screen</p>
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

it("hands registration to the web host, keeping the return target", async () => {
  h.me = unauthorized;
  h.path = "/login";
  window.history.replaceState(null, "", "/login?next=%2Ftasks");
  shell();
  fireEvent.click(await screen.findByRole("link", { name: "Have an invite? Create an account" }));
  expect(h.handOff).toHaveBeenCalledWith("/signup?next=%2Ftasks", { push: true });
  window.history.replaceState(null, "", "/");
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
  expect(h.toast.error).toHaveBeenCalledWith("Choose a stronger password", expect.anything());
  fireEvent.change(password, { target: { value: "N3w-password!" } });
  fireEvent.change(confirmation, { target: { value: "N3w-password?" } });
  fireEvent.click(submit);
  expect(h.toast.error).toHaveBeenLastCalledWith("Passwords must match");
  fireEvent.change(confirmation, { target: { value: "N3w-password!" } });
  fireEvent.click(submit);
  await waitFor(() => expect(h.replace).toHaveBeenCalledWith("/login"));
  expect(h.toast.success).toHaveBeenCalledWith("Password reset", {
    id: "toast-id",
    description: "Sign in with your new password.",
  });
});

it("hands an unfinished account to setup and a web-only location to the web host", async () => {
  h.me = () => json(200, { user: account({ setup: { status: "in_progress" } as User["setup"] }) });
  const view = shell();
  await waitFor(() => expect(h.handOff).toHaveBeenCalledWith("/setup"));
  view.unmount();
  h.me = () => json(200, { user: account() });
  h.path = "/goals";
  shell();
  await waitFor(() => expect(h.handOff).toHaveBeenCalledWith("/goals"));
});

it("offers account recovery while the account is unreachable and retries with Sonner", async () => {
  h.me = () => json(503, { error: { code: "unavailable", message: "Down" } });
  shell();
  expect(await screen.findByRole("alert", { name: "Reconnect to your account" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t reconnect to your account.", {
      id: "toast-id",
      duration: Number.POSITIVE_INFINITY,
    }),
  );
  h.me = () => json(200, { user: account() });
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  expect(await screen.findByText("routed screen")).toBeInTheDocument();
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
  expect(h.toast.dismiss).toHaveBeenCalledWith("toast-id");
});

it("applies the account theme to the document and resets on sign-out", async () => {
  h.me = () => json(200, { user: account({ theme: "dark" }) });
  shell();
  await screen.findByText("routed screen");
  expect(document.documentElement).toHaveClass("dark");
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
  shell({ owner: "expo", href: "/tasks", replace: true, notice: "This link can’t be opened." });
  expect(h.replace).toHaveBeenCalledWith("/tasks");
  await screen.findByText("routed screen");
  expect(h.noticeError).toHaveBeenCalledExactlyOnceWith("Open link", "This link can’t be opened.");
});

it("draws the rail and the workspace's page sidebar on a wide window", async () => {
  h.me = () => json(200, { user: account() });
  shell();
  const rail = await screen.findByRole("navigation", { name: "Workspace navigation" });
  const links = Array.from(rail.querySelectorAll('[role="link"]')).map((link) =>
    link.getAttribute("aria-label"),
  );
  expect(links).toEqual(["today", "tasks", "mail", "finances", "calendar", "Messages", "Settings"]);
  expect(screen.getByRole("link", { name: "tasks" }).querySelector("[data-icon]")).toHaveAttribute(
    "data-filled",
    "true",
  );
  expect(screen.getByRole("navigation", { name: "tasks pages" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "projects" })).toBeInTheDocument();
  expect(screen.getByText("workspace header")).toBeInTheDocument();
  expect(screen.queryByText("page dock")).toBeNull();
  fireEvent.click(screen.getByRole("link", { name: "mail" }));
  expect(h.navigate).toHaveBeenCalledWith("/mail");
  fireEvent.click(screen.getByRole("link", { name: "today" }));
  expect(h.navigate).toHaveBeenLastCalledWith("/today");
  fireEvent.click(screen.getByRole("link", { name: "projects" }));
  expect(h.navigate).toHaveBeenLastCalledWith("/tasks/projects");
  // Settings is still a web route: the document goes to the web host.
  fireEvent.click(screen.getByRole("link", { name: "Settings" }));
  expect(h.handOff).toHaveBeenCalledWith("/settings", { push: true });
});

it("shows Finance counts and Mail decisions in the sidebar like the iPhone dock", async () => {
  h.me = () => json(200, { user: account() });
  h.path = "/finances/spending";
  h.financeBadge = { value: "3", label: "3 unread messages" };
  const view = shell();
  expect(
    await screen.findByRole("link", { name: "assistant, 3 unread messages" }),
  ).toHaveTextContent("3");
  expect(
    screen.getByRole("link", { name: "spending" }).querySelector("[data-icon]"),
  ).toHaveAttribute("data-filled", "true");
  view.unmount();
  h.path = "/mail";
  const mail = shell();
  await screen.findByRole("navigation", { name: "mail pages" });
  expect(screen.queryByRole("link", { name: "Decisions" })).toBeNull();
  mail.unmount();
  h.mailHosts = { schedules: [{ state: "active" }] };
  shell();
  expect(await screen.findByRole("link", { name: "Decisions" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("link", { name: "Chat" }));
  // Mail chat is still a web route.
  expect(h.handOff).toHaveBeenCalledWith("/mail/chat", { push: true });
});

it("uses the iPhone app bar and page dock on a narrow window", async () => {
  h.me = () => json(200, { user: account() });
  h.width = 390;
  const view = shell();
  expect(await screen.findByText("page dock")).toBeInTheDocument();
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
  expect(h.handOff).toHaveBeenCalledWith("/goals", { push: true });
});
