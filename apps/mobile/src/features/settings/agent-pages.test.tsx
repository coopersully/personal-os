// @vitest-environment jsdom
/** One connected app, who can see what, a private key and the steps to connect. */
import type { ConnectedApp } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type PropsWithChildren, type ReactElement, type ReactNode, useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { accessAreas } from "./access-row";
import { AgentAppScreen } from "./agent-app";
import { ConnectAgentScreen, connectWays } from "./agent-connect";
import { AgentKeyScreen, keyScopes } from "./agent-key";
import { AgentReachScreen, reachTitle } from "./agent-reach";
import {
  appLine,
  appsTitle,
  appTitle,
  brandOf,
  connectKinds,
  isUnused,
  keyLine,
  placeOf,
  reconnectKind,
} from "./connected-apps";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
type Action = { id: string; label: string; onPress: () => void };
const h = vi.hoisted(() => ({
  api: {} as Record<string, ReturnType<typeof vi.fn>>,
  workspaces: undefined as string[] | undefined,
  signedIn: true,
  pictures: false,
  params: {} as Record<string, string>,
  menu: [] as { id: string; label: string; onPress: () => void }[],
  dirty: false,
  router: { push: vi.fn(), back: vi.fn(), replace: vi.fn(), canGoBack: vi.fn(() => true) },
  toast: { loading: vi.fn(() => "toast"), success: vi.fn(), error: vi.fn(), dismiss: vi.fn() },
  openURL: vi.fn(async (_url: string) => true),
  copy: vi.fn(async (_text: string) => true),
  confirm: vi.fn(),
}));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Platform: { OS: "ios" },
  Linking: { openURL: h.openURL },
}));
vi.mock("expo-clipboard", () => ({ setStringAsync: h.copy }));
vi.mock("expo-router", () => ({
  router: h.router,
  useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  useLocalSearchParams: () => h.params,
  Redirect: ({ href }: { href: string }) => <a href={href}>Elsewhere</a>,
  Stack: { Screen: () => null },
}));
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
}));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("../auth/context", () => {
  const session = { epoch: () => 1, api: () => h.api };
  return {
    useOptionalAuth: () => null,
    useAuth: () => ({
      state: {
        user: h.signedIn
          ? { id: "owner", ...(h.workspaces && { workspaces: h.workspaces }) }
          : null,
      },
      session,
    }),
  };
});
vi.mock("../../components/icons", () => ({ icons: {}, Icon: () => null }));
vi.mock("../../components/screen", () => ({
  Screen: ({ children }: PropsWithChildren) => <main>{children}</main>,
}));
vi.mock("../../components/keyboard-avoiding-page", () => ({
  KeyboardAvoidingPage: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("../../components/editor-header", () => ({
  editorActionsOptions: (_label: string, actions: Action[]) => {
    h.menu = actions;
    return {};
  },
}));
vi.mock("../../components/picture-screen", () => ({
  get hasPictures() {
    return h.pictures;
  },
  PictureScreen: ({
    picture,
    children,
  }: PropsWithChildren<{ picture: { title: string; art?: ReactNode; artLabel?: string } }>) => (
    <main>
      <h1>{picture.title}</h1>
      <div role="img" aria-label={picture.artLabel}>
        {picture.art}
      </div>
      {children}
    </main>
  ),
}));
vi.mock("../../components/workspace-chrome", () => ({ WorkspaceChrome: () => null }));
vi.mock("../../components/header-page", () => ({ useWorkspaceHeader: () => {} }));
vi.mock("../../components/forms/use-dirty-dismiss", () => ({
  useDirtyDismiss: (dirty: boolean) => {
    h.dirty = dirty;
  },
}));
vi.mock("../tasks/data", () => ({ errorMessage: (error: Error) => error.message }));
vi.mock("../tasks/ui", () => ({ confirm: h.confirm, Choice: () => null }));

const now = new Date(2026, 6, 14, 13, 10);
const daysAgo = (days: number) => new Date(now.getTime() - days * 24 * 60 * 60_000).toISOString();
const claude: ConnectedApp = {
  id: "claude",
  kind: "app",
  name: "Claude",
  returnsTo: "claude.ai",
  account: {
    id: "account",
    userId: "owner",
    platform: "claude",
    displayName: "Claude",
    accountLabel: null,
    avatarSeed: "seed",
    avatarVersion: 1,
    identitySource: "connection",
    createdAt: daysAgo(3),
    updatedAt: daysAgo(3),
  },
  access: { mail: "change", tasks: "read", finances: "change" },
  actsAlone: ["mail"],
  allOrNothing: false,
  live: true,
  connectedAt: daysAgo(3),
  lastUsedAt: daysAgo(0),
  expiresAt: null,
  agents: ["mail"],
};
const key: ConnectedApp = {
  ...claude,
  id: "key",
  kind: "key",
  name: "Backup script",
  returnsTo: null,
  account: null,
  access: { finances: "read" },
  actsAlone: [],
  connectedAt: daysAgo(60),
  lastUsedAt: null,
  agents: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"], now });
  Object.assign(h, {
    workspaces: undefined,
    signedIn: true,
    pictures: false,
    params: { id: "claude" },
    menu: [],
    dirty: false,
  });
  h.api = {
    listConnectedApps: vi.fn(async () => [claude, key]),
    getExecutionPolicySettings: vi.fn(async () => ({ reviewBypassEnabled: true })),
    changeAgentAccess: vi.fn(async () => ({})),
    disconnectAgent: vi.fn(async () => {}),
    updateAgentAccount: vi.fn(async () => ({})),
    createAccessToken: vi.fn(async () => ({ id: "made", token: "secret-once" })),
    getAgentConnectionGuide: vi.fn(async () => ({
      mcpUrl: "https://nohmi.example.test/mcp",
      textingMcpUrl: "https://nohmi.example.test/texting/mcp",
    })),
    getAgentOverview: vi.fn(async () => ({
      agents: [
        { agent: "mail", state: "off" },
        { agent: "tasks", state: "on" },
      ],
      runs: [],
    })),
  };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const show = (page: ReactElement) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {page}
    </QueryClientProvider>,
  );
const button = (name: string | RegExp) => screen.findByRole("button", { name });
const level = (name: string) => screen.findByRole("radio", { name });
const choose = (label: string) =>
  act(() => h.menu.find((action) => action.label === label)?.onPress());
/** Says yes to the last question asked. */
const agree = () => act(async () => h.confirm.mock.lastCall?.[2]());

it("draws nothing once the person has signed out", () => {
  h.signedIn = false;
  for (const Page of [AgentAppScreen, AgentReachScreen, AgentKeyScreen, ConnectAgentScreen]) {
    expect(show(<Page />).container).toBeEmptyDOMElement();
    cleanup();
  }
});

describe("One app", () => {
  it("says what it can do, and saves one change in place", async () => {
    show(<AgentAppScreen />);
    expect(await level("Mail: Change")).toBeChecked();
    expect(await level("Calendar: Off")).toBeChecked();
    expect(await level("Texting: Off")).toBeChecked();
    fireEvent.click(await level("Mail: Change"));
    expect(h.api.changeAgentAccess).not.toHaveBeenCalled();
    fireEvent.click(await level("Tasks: Change"));
    await waitFor(() =>
      expect(h.api.changeAgentAccess).toHaveBeenCalledWith("claude", { tasks: "change" }),
    );
    fireEvent.click(await button("Mail"));
    expect(h.router.push).toHaveBeenLastCalledWith("/settings/agents/upkeep?agent=mail");
  });

  it("turns texting on for an app that never had it", async () => {
    show(<AgentAppScreen />);
    fireEvent.click(await level("Texting: Change"));
    await waitFor(() =>
      expect(h.api.changeAgentAccess).toHaveBeenCalledWith("claude", { texting: "change" }),
    );
  });

  it("goes back to the saved choice when a change fails", async () => {
    h.api.changeAgentAccess?.mockRejectedValue(new Error("No connection"));
    show(<AgentAppScreen />);
    fireEvent.click(await level("Tasks: Off"));
    await waitFor(() => expect(h.api.changeAgentAccess).toHaveBeenCalled());
    await waitFor(async () => expect(await level("Tasks: Read")).toBeChecked());
  });

  it("asks to disconnect instead of leaving an app that reaches nothing", async () => {
    h.api.listConnectedApps?.mockResolvedValue([
      { ...claude, access: { mail: "read" }, agents: [] },
    ]);
    show(<AgentAppScreen />);
    fireEvent.click(await level("Mail: Off"));
    expect(h.confirm.mock.lastCall?.[0]).toBe("Disconnect Claude?");
    expect(h.api.changeAgentAccess).not.toHaveBeenCalled();
    await agree();
    expect(h.api.disconnectAgent).toHaveBeenCalledWith("claude");
    await waitFor(() => expect(h.router.back).toHaveBeenCalledOnce());
  });

  it("names the agents that stop, and stays when it could not disconnect", async () => {
    h.api.disconnectAgent?.mockRejectedValue(new Error("No connection"));
    show(<AgentAppScreen />);
    await level("Mail: Change");
    choose("Disconnect");
    expect(h.confirm.mock.lastCall?.[1]).toContain("Its upkeep stops too: Mail.");
    await agree();
    expect(h.api.disconnectAgent).toHaveBeenCalled();
    expect(h.router.back).not.toHaveBeenCalled();
  });

  it("says which actions still ask, and opens that page", async () => {
    show(<AgentAppScreen />);
    expect(within(await button(/^Sending email/)).getByText("Does it alone")).toBeVisible();
    const banks = await button(/^Bank connections/);
    expect(within(banks).getByText("Asks you")).toBeVisible();
    fireEvent.click(banks);
    expect(h.router.push).toHaveBeenLastCalledWith("/settings/agents/policy");
  });

  it("renames it", async () => {
    show(<AgentAppScreen />);
    await level("Mail: Change");
    choose("Rename");
    expect(await button("Save")).toBeDisabled();
    fireEvent.change(screen.getByRole("textbox", { name: "Name" }), {
      target: { value: " Work Claude " },
    });
    expect(h.dirty).toBe(true);
    fireEvent.click(await button("Save"));
    await waitFor(() =>
      expect(h.api.updateAgentAccount).toHaveBeenCalledWith("account", {
        displayName: "Work Claude",
      }),
    );
    expect(await level("Mail: Change")).toBeVisible();
  });

  it("offers a signed-out app its way back, and what waits for it", async () => {
    h.api.listConnectedApps?.mockResolvedValue([{ ...claude, live: false }]);
    show(<AgentAppScreen />);
    expect(await screen.findByText("Claude is signed out")).toBeVisible();
    expect(screen.getByText("Paused until you reconnect")).toBeVisible();
    expect(screen.queryByRole("radio")).toBeNull();
    fireEvent.click(await button("Sign in again"));
    expect(h.router.push).toHaveBeenLastCalledWith("/settings/agents/setup?app=claude");
  });

  it("ends a key, which has no name to change", async () => {
    h.params = { id: "key" };
    show(<AgentAppScreen />);
    expect(await screen.findByText("Backup script can read Finances")).toBeVisible();
    expect(h.menu.map(({ label }) => label)).toEqual(["End this key"]);
    choose("End this key");
    expect(h.confirm.mock.lastCall?.slice(0, 2)).toEqual([
      "End the key “Backup script”?",
      "Whatever uses it stops reaching nohmi right away. It can’t be turned back on.",
    ]);
  });

  it("shows a limited account its own workspaces", async () => {
    h.workspaces = ["finances"];
    show(<AgentAppScreen />);
    expect(await level("Finances: Change")).toBeChecked();
    expect(screen.getAllByRole("radiogroup")).toHaveLength(1);
    expect(h.api.getExecutionPolicySettings).not.toHaveBeenCalled();
  });

  it("draws it on the iPhone, and leaves for one that is gone", async () => {
    h.pictures = true;
    show(<AgentAppScreen />);
    expect(await screen.findByRole("img", { name: /^Claude can change Mail/ })).toBeVisible();
    cleanup();
    h.params = { id: "gone" };
    show(<AgentAppScreen />);
    expect(await screen.findByRole("link")).toHaveAttribute("href", "/settings/agents");
  });
});

describe("Who can see what", () => {
  it("answers who sees your money, then lists each app", async () => {
    show(<AgentReachScreen />);
    expect(await screen.findByText("Two connections can see your money")).toBeVisible();
    fireEvent.click(await button("Claude"));
    expect(h.router.push).toHaveBeenLastCalledWith("/settings/agents/app?id=claude");
  });

  it("asks about one nobody uses: keep it, or end it", async () => {
    const old = { ...claude, id: "old", name: "Old app", agents: [], lastUsedAt: daysAgo(30) };
    h.api.listConnectedApps?.mockResolvedValue([claude, key, old]);
    show(<AgentReachScreen />);
    expect(await screen.findByText("End the key “Backup script”?")).toBeVisible();
    expect(screen.getByText(/It can see Finances and has never been used/)).toBeVisible();
    expect(screen.getByText("1 more after this")).toBeVisible();
    fireEvent.click(await button("Keep it"));
    expect(await screen.findByText("Disconnect Old app?")).toBeVisible();
    expect(screen.getByText(/hasn’t been used since/)).toBeVisible();
    fireEvent.click(await button("Disconnect"));
    await waitFor(() => expect(h.api.disconnectAgent).toHaveBeenCalledWith("old"));
  });

  it("counts mail for an account without Finances", () => {
    expect(reachTitle([], true)).toBe("Nothing is connected");
    expect(reachTitle([claude, key], false)).toBe("One connection can see your mail");
  });
});

describe("A private key", () => {
  it("needs a name and something to reach, then shows the key once", async () => {
    show(<AgentKeyScreen />);
    expect(await button("Make the key")).toBeDisabled();
    fireEvent.change(screen.getByRole("textbox", { name: "Name" }), {
      target: { value: "Backup" },
    });
    expect(await button("Make the key")).toBeDisabled();
    fireEvent.click(await level("Tasks: Read"));
    fireEvent.click(await button("Make the key"));
    expect(await screen.findByText("secret-once")).toBeVisible();
    expect(h.api.createAccessToken).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Backup", scopes: keyScopes({ tasks: "read" }, false) }),
    );
    // Leaving now would lose it.
    expect(h.dirty).toBe(true);
    fireEvent.click(await button("Copy key"));
    expect(await button("Copied key")).toBeVisible();
    expect(h.copy).toHaveBeenCalledWith("secret-once");
    fireEvent.click(await button("I saved it"));
    expect(h.router.replace).toHaveBeenLastCalledWith("/settings/agents/app?id=made");
  });

  it("keeps what was typed when it could not be made", async () => {
    h.api.createAccessToken?.mockRejectedValue(new Error("No connection"));
    show(<AgentKeyScreen />);
    const name = screen.getByRole("textbox", { name: "Name" });
    fireEvent.change(name, { target: { value: "Backup" } });
    fireEvent.click(await level("Mail: Change"));
    fireEvent.click(await button("Make the key"));
    await waitFor(() => expect(h.api.createAccessToken).toHaveBeenCalled());
    await waitFor(async () => expect(await button("Make the key")).toBeEnabled());
    expect(name).toHaveValue("Backup");
  });

  it("acts alone only when asked, and only where it can change things", () => {
    const choice = { mail: "change", finances: "read" } as const;
    expect(keyScopes(choice, false).some((scope) => scope.endsWith(":execute"))).toBe(false);
    expect(keyScopes(choice, true).filter((scope) => scope.endsWith(":execute"))).toEqual([
      "mail:execute",
    ]);
  });
});

describe("Connect an app", () => {
  it("asks which app first", async () => {
    h.params = {};
    show(<ConnectAgentScreen />);
    fireEvent.click(await button("ChatGPT"));
    expect(h.router.push).toHaveBeenLastCalledWith("/settings/agents/setup?app=chatgpt");
    fireEvent.click(await button("Make a private key"));
    expect(h.router.push).toHaveBeenLastCalledWith("/settings/agents/key");
  });

  it("gives the steps, and says where to go when the app won’t open", async () => {
    h.params = { app: "claude" };
    h.openURL.mockRejectedValue(new Error("Nothing opens it"));
    h.copy.mockRejectedValueOnce(new Error("No clipboard"));
    show(<ConnectAgentScreen />);
    fireEvent.click(await button("Copy address"));
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledOnce());
    expect(screen.getByText("https://nohmi.example.test/texting/mcp")).toBeVisible();
    fireEvent.click(await button("Open Claude"));
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledTimes(2));
    expect(JSON.stringify(h.toast.error.mock.lastCall)).toContain("claude.ai/customize");
    fireEvent.click(await button("Another app"));
    expect(h.router.replace).toHaveBeenLastCalledWith("/settings/agents/setup");
  });

  it("moves on by itself once the app is in", async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    h.params = { app: "codex" };
    show(<ConnectAgentScreen />);
    expect(await screen.findByText(/^codex mcp add nohmi --url/)).toBeVisible();
    await waitFor(() => expect(h.api.listConnectedApps).toHaveBeenCalled());
    await act(async () => {});
    // One that was here already is not news.
    expect(screen.queryByText("Claude is in")).toBeNull();
    h.api.listConnectedApps?.mockResolvedValue([
      claude,
      key,
      { ...claude, id: "new", name: "Codex", returnsTo: "localhost:1455" },
    ]);
    await act(async () => vi.advanceTimersByTime(4_000));
    expect(await screen.findByText("Codex is in")).toBeVisible();
    fireEvent.click(await button("Turn on upkeep"));
    expect(h.router.replace.mock.lastCall?.[0]).toContain("mail");
    fireEvent.click(await button("See what it can do"));
    expect(h.router.push).toHaveBeenLastCalledWith("/settings/agents/app?id=new");
  });

  it("has steps for every app it offers", () => {
    for (const kind of connectKinds)
      expect(JSON.stringify(connectWays[kind].steps("https://address.test"))).toContain(
        "https://address.test",
      );
  });
});

describe("What an app is called and does", () => {
  it("trusts an address for a brand, never a name", () => {
    expect(brandOf("Claude", "claude.ai")).toBe("claude");
    expect(brandOf("Claude", "claude.ai.example.test")).toBeUndefined();
    expect(brandOf("Anything", "auth.openai.com")).toBe("chatgpt");
    expect(brandOf("Codex", "localhost:1455")).toBe("codex");
    expect(brandOf("Claude", null)).toBeUndefined();
    expect(placeOf("127.0.0.1:80")).toBe("an app on your computer");
    expect(reconnectKind({ ...claude, returnsTo: "localhost:1" })).toBe("claude-code");
    expect(reconnectKind(key)).toBe("other");
  });

  it("puts what it can do in a sentence", () => {
    const open = () => true;
    const title = (access: ConnectedApp["access"]) =>
      appTitle({ ...claude, access }, accessAreas, open);
    expect(title({ mail: "change", tasks: "change", calendar: "change", finances: "change" })).toBe(
      "Claude can do it all",
    );
    expect(title({ mail: "change", tasks: "read" })).toBe("Claude can change Mail");
    expect(title({ mail: "read", tasks: "read", calendar: "read" })).toBe(
      "Claude can read 3 workspaces",
    );
    expect(title({ memory: "read" })).toBe("Claude can read Memory");
    expect(title({})).toBe("Claude can’t see anything");
  });

  it("tells working, quiet and ending apart", () => {
    const quiet = { ...claude, agents: [], lastUsedAt: daysAgo(10) };
    expect(appsTitle([quiet], now)).toBe("Your apps are quiet");
    expect(appsTitle([claude, { ...claude, id: "2" }, key], now)).toBe(
      "Two apps are working for you",
    );
    expect(isUnused({ ...quiet, lastUsedAt: null }, now)).toBe(false);
    expect(appLine({ ...claude, live: false })).toBe("Signed out");
    expect(appLine(key)).toBe("Not used yet");
    expect(keyLine({ ...key, expiresAt: daysAgo(-0.5) }, now)).toBe("Expires today");
  });
});
