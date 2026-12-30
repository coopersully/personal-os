// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ExpoBrowserShell } from "./browser-shell";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
vi.mock("react-native", () => import("../../../test/native"));
vi.mock("react-native-gesture-handler", () => ({
  GestureHandlerRootView: ({ children }: PropsWithChildren) => <>{children}</>,
}));
vi.mock("expo-router", () => ({
  router: { replace: vi.fn() },
  useUnstableGlobalHref: () => "/tasks",
}));
vi.mock("sonner-native", () => ({
  toast: { loading: vi.fn(), success: vi.fn(), error: vi.fn(), dismiss: vi.fn() },
}));
vi.mock("expo/fetch", () => ({ fetch: vi.fn() }));
vi.mock("../auth/storage", () => ({ sessionStorage: vi.fn() }));
vi.mock("../auth/query-lifecycle", () => ({ bindForegroundRefresh: () => () => {} }));
vi.mock("../../components/app-toaster", () => ({ AppToaster: () => null }));
vi.mock("../../navigation/workspace-motion", () => ({
  WorkspaceMotion: ({ children }: PropsWithChildren) => <>{children}</>,
}));
vi.mock("../tasks/data", async () => {
  const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
  const client = new QueryClient();
  return {
    MobileDataProvider: ({ children }: PropsWithChildren) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  };
});
vi.mock("../auth/sign-in", () => ({ SignIn: () => null }));
vi.mock("../manager/conversation", () => ({ ManagerConversation: () => null }));
vi.mock("../manager/conversation-draft", () => ({ resetManagerDraft: vi.fn() }));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
vi.mock("./connect-app", () => ({ ConnectAppScreen: () => null }));
vi.mock("./account-setup", () => ({ AccountSetupScreen: () => null }));
vi.mock("../onboarding/sign-up", () => ({ SignUp: () => null }));
vi.mock("../onboarding/cover", () => ({ SetupCover: () => null }));
vi.mock("./manager-pane", () => ({
  ManagerPaneProvider: ({ children }: PropsWithChildren) => <>{children}</>,
}));
vi.mock("./shell-frame", () => ({
  ShellFrame: ({ children }: PropsWithChildren) => <main>{children}</main>,
}));
vi.mock("@personal-os/web/renderer", () => ({
  RendererContext: ({ children }: PropsWithChildren) => <>{children}</>,
}));
vi.mock("@personal-os/web/expo-host", () => ({}));

const me = vi.fn<() => Promise<Response>>();
const signedIn = async () =>
  new Response(JSON.stringify({ user: { id: "owner", setup: { status: "complete" } } }), {
    headers: { "content-type": "application/json" },
  });
const offline = async () => {
  throw new TypeError("Failed to fetch");
};
beforeEach(() => vi.stubGlobal("fetch", me));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it.each(["online", "focus"])(
  "ends the reconnect screen by itself when a later check (%s) reaches the account",
  async (event) => {
    me.mockImplementation(signedIn);
    render(<ExpoBrowserShell>routed screen</ExpoBrowserShell>);
    expect(await screen.findByText("routed screen")).toBeVisible();
    // A laptop wakes: the window gets focus before its network is back.
    me.mockImplementation(offline);
    act(() => void window.dispatchEvent(new Event("focus")));
    expect(await screen.findByRole("alert", { name: "Reconnect to your account" })).toBeVisible();
    me.mockImplementation(signedIn);
    act(() => void window.dispatchEvent(new Event(event)));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(screen.getByText("routed screen")).toBeVisible();
  },
);
