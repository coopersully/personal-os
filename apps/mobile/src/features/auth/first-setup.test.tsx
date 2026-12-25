// @vitest-environment jsdom
import type { AccountSetupState } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FirstSetupScreen, setupPage } from "./first-setup";
import { hasLeftSetup, shouldOpenSetup } from "./first-setup-memory";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const guide = { mcpUrl: "https://nohmi.example.test/mcp", skill: { setupPrompt: "Set up nohmi." } };
const h = vi.hoisted(() => ({
  setup: {} as Partial<AccountSetupState>,
  verified: true,
  workspaces: undefined as string[] | undefined,
  active: undefined as ((state: string) => void) | undefined,
  bank: { pending: false, start: vi.fn() },
  push: vi.fn(),
  session: {},
  stored: new Map<string, string>(),
  replace: vi.fn(),
  accept: vi.fn(),
  openURL: vi.fn(),
  share: vi.fn(),
  toast: Object.assign(vi.fn(), {
    loading: vi.fn(() => "toast"),
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  }),
  api: {
    updateAccountSetup: vi.fn(),
    recordTodaySetupStep: vi.fn(),
    listConnectors: vi.fn(),
    listEventCopies: vi.fn(),
    getFinanceOverview: vi.fn(),
    getGoogleAuthorizationUrl: vi.fn(),
    getAgentConnectionGuide: vi.fn(),
    getMe: vi.fn(),
    resendEmailVerification: vi.fn(),
  },
}));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Linking: { openURL: h.openURL },
  Share: { share: h.share, dismissedAction: "dismissedAction" },
  AppState: {
    addEventListener: (_: string, listener: (state: string) => void) => {
      h.active = listener;
      return { remove: () => {} };
    },
  },
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 59, bottom: 34, left: 0, right: 0 }),
}));
vi.mock("expo-linear-gradient", () => ({
  LinearGradient: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("expo-secure-store", () => ({
  getItemAsync: async (key: string) => h.stored.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => void h.stored.set(key, value),
}));
vi.mock("expo-router", () => ({
  router: { push: h.push, replace: h.replace },
  Redirect: ({ href }: { href: string }) => <span>Redirect {href}</span>,
}));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../finances/bank-link", () => ({ useBankLink: () => h.bank }));
vi.mock("../finances/plaid-link", () => ({ canLinkBank: () => true }));
vi.mock("./context", () => ({
  useAuth: () => ({
    state: {
      user: {
        id: "owner",
        emailVerified: h.verified,
        workspaces: h.workspaces,
        setup: {
          status: "not_started",
          currentStep: "welcome",
          selectedWorkspaces: [],
          ...h.setup,
        },
      },
    },
    session: h.session,
  }),
}));
Object.assign(h.session, { epoch: () => 1, acceptUserUpdate: h.accept, api: () => h.api });
beforeEach(() => {
  vi.clearAllMocks();
  h.stored.clear();
  h.setup = {};
  h.verified = true;
  h.workspaces = undefined;
  h.accept.mockReturnValue(true);
  h.openURL.mockResolvedValue(true);
  h.share.mockResolvedValue({ action: "sharedAction" });
  h.api.updateAccountSetup.mockReset().mockResolvedValue({});
  h.api.recordTodaySetupStep.mockResolvedValue({});
  h.api.listConnectors.mockResolvedValue([]);
  h.api.listEventCopies.mockResolvedValue([]);
  h.api.getFinanceOverview.mockResolvedValue({ accounts: [] });
  h.api.getGoogleAuthorizationUrl.mockResolvedValue("https://accounts.example.test/start");
  h.api.getAgentConnectionGuide.mockResolvedValue(guide);
});
afterEach(cleanup);
const open = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <FirstSetupScreen />
    </QueryClientProvider>,
  );
const press = async (name: string | RegExp) =>
  fireEvent.click(await screen.findByRole("button", { name }));
const connect = (selectedWorkspaces: AccountSetupState["selectedWorkspaces"]) => {
  h.setup = { status: "in_progress", currentStep: "google", selectedWorkspaces };
  return open();
};

it("saves what to look after, then connects, then adds an agent and finishes", async () => {
  open();
  expect(screen.getByRole("heading", { name: "What should nohmi look after?" })).toBeVisible();
  fireEvent.click(screen.getByRole("checkbox", { name: /^Mail/ }));
  fireEvent.click(screen.getByRole("checkbox", { name: /^Finances/ }));
  expect(screen.getByRole("checkbox", { name: /^Mail/ })).not.toBeChecked();
  await press("Continue");
  expect(await screen.findByRole("heading", { name: "Connect what you use" })).toBeVisible();
  await waitFor(() =>
    expect(h.api.updateAccountSetup).toHaveBeenLastCalledWith({
      action: "progress",
      currentStep: "google",
      selectedWorkspaces: ["tasks", "calendar", "finances"],
    }),
  );
  await press("Later");
  expect(await screen.findByRole("heading", { name: "Add your agent" })).toBeVisible();
  fireEvent.click(screen.getByRole("radio", { name: "Codex" }));
  await press("Use Codex");
  await waitFor(() => expect(h.replace).toHaveBeenCalledWith("/today-set-up"));
  expect(h.share).toHaveBeenCalledWith({
    message: expect.stringMatching(/https:\/\/nohmi\.example\.test\/mcp[\s\S]*Set up nohmi\./),
  });
  await waitFor(() => expect(h.api.recordTodaySetupStep).toHaveBeenCalledWith("completed"));
  expect(h.api.updateAccountSetup.mock.calls.map(([input]) => input.action)).toEqual([
    "progress",
    "progress",
    "complete",
  ]);
});

it("needs one choice, and can be skipped", async () => {
  open();
  for (const name of [/^Mail/, /^Tasks/, /^Calendar/])
    fireEvent.click(screen.getByRole("checkbox", { name }));
  expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
  await press("Skip");
  await waitFor(() => expect(h.replace).toHaveBeenCalledWith("/"));
  await waitFor(() => expect(h.api.updateAccountSetup).toHaveBeenCalledWith({ action: "dismiss" }));
});

it("never keeps the person in setup when saving fails, and saves it all later", async () => {
  h.api.updateAccountSetup.mockRejectedValue(new Error("offline"));
  open();
  fireEvent.click(screen.getByRole("checkbox", { name: /^Mail/ }));
  await press("Continue");
  await press("Later");
  await press("Not now");
  expect(h.replace).toHaveBeenCalledExactlyOnceWith("/today-set-up");
  expect(h.toast.error).not.toHaveBeenCalled();
  const session = h.session as unknown as Parameters<typeof shouldOpenSetup>[0];
  await waitFor(() => expect([...h.stored.values()].join()).toContain("selected"));
  await act(async () => {});
  // The next launch, online again.
  h.api.updateAccountSetup.mockReset().mockResolvedValue({ id: "owner" });
  expect(await shouldOpenSetup(session, "owner")).toBe(false);
  await waitFor(() => expect(h.accept).toHaveBeenCalledWith({ id: "owner" }, 1));
  expect(h.api.updateAccountSetup.mock.calls).toEqual([
    [
      {
        action: "progress",
        currentStep: "ready",
        selectedWorkspaces: ["tasks", "calendar"],
      },
    ],
    [{ action: "complete" }],
  ]);
});

it("skips at once, even while the account doesn't answer", async () => {
  h.api.updateAccountSetup.mockReturnValue(new Promise(() => {}));
  open();
  fireEvent.click(screen.getByRole("button", { name: "Skip" }));
  expect(h.replace).toHaveBeenCalledWith("/");
  expect(hasLeftSetup("owner")).toBe(true);
  await waitFor(() => expect([...h.stored.values()].join()).toContain("dismiss"));
});

it("goes back from the second page on, keeping what was chosen", async () => {
  open();
  expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
  fireEvent.click(screen.getByRole("checkbox", { name: /^Mail/ }));
  await press("Continue");
  await press("Later");
  await press("Back");
  expect(screen.getByRole("heading", { name: "Connect what you use" })).toBeVisible();
  await press("Back");
  expect(screen.getByRole("checkbox", { name: /^Mail/ })).not.toBeChecked();
});

it("doesn't share or finish for a page the person went back from", async () => {
  h.setup = { status: "in_progress", currentStep: "ready" };
  let answer = (_: typeof guide) => {};
  h.api.getAgentConnectionGuide.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  open();
  await press("Use Claude");
  await press("Back");
  await act(async () => answer(guide));
  expect(h.share).not.toHaveBeenCalled();
  expect(h.replace).not.toHaveBeenCalled();
});

it("opens Google in the browser and turns the row once the account is there", async () => {
  connect(["mail", "calendar"]);
  await waitFor(() =>
    expect(screen.getByRole("button", { name: /^Google.*Connect$/ })).toBeEnabled(),
  );
  await press(/^Google/);
  await waitFor(() =>
    expect(h.openURL).toHaveBeenCalledWith("https://accounts.example.test/start"),
  );
  expect(h.api.getGoogleAuthorizationUrl).toHaveBeenCalledWith(
    expect.objectContaining({ services: ["mail", "calendar"] }),
  );
  // Opening the browser is not a connection.
  expect(screen.queryByText("Connected")).toBeNull();
  h.api.listConnectors.mockResolvedValue([{ provider: "google", calendarEnabled: true }]);
  h.api.listEventCopies.mockResolvedValue([{ copies: [1, 2] }, { copies: [3] }]);
  act(() => h.active?.("active"));
  expect(await screen.findByText("Connected")).toBeVisible();
  expect(await screen.findByText("3 copies folded")).toBeVisible();
  act(() => h.active?.("active"));
  await press(/^iCloud Calendar/);
  expect(h.push).toHaveBeenCalledWith("/settings/connections");
});

it("reports a Google page that can't open", async () => {
  h.api.getGoogleAuthorizationUrl.mockResolvedValue("http://accounts.example.test");
  connect(["mail"]);
  await waitFor(() => expect(screen.getByRole("button", { name: /^Google/ })).toBeEnabled());
  await press(/^Google, Mail, Connect/);
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t open Google", {
      id: "toast",
      description: "Try again in a moment.",
    }),
  );
  expect(h.openURL).not.toHaveBeenCalled();
});

it("reads the accounts again when they didn't load", async () => {
  h.api.listConnectors.mockRejectedValueOnce(new Error("offline"));
  connect(["calendar"]);
  await press(/^Google, Calendar, Try again/);
  expect(await screen.findByRole("button", { name: /^Google.*Connect$/ })).toBeVisible();
});

it("asks for a verified email before Google or iCloud", async () => {
  h.verified = false;
  h.api.getMe.mockResolvedValueOnce({ emailVerified: false, email: "person@example.test" });
  connect(["mail", "calendar"]);
  await waitFor(() => expect(h.api.listConnectors).toHaveBeenCalled());
  expect(screen.getByRole("button", { name: /^Google/ })).toBeDisabled();
  expect(screen.getByRole("button", { name: /^iCloud/ })).toBeDisabled();
  await press(/^Verify your email/);
  await waitFor(() => expect(h.api.resendEmailVerification).toHaveBeenCalled());
  h.api.getMe.mockResolvedValueOnce({ emailVerified: true });
  await press(/^Verify your email/);
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Email verified", { id: "toast" }),
  );
  h.api.getMe.mockRejectedValueOnce("offline");
  await press(/^Verify your email/);
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t check your email", {
      id: "toast",
      description: "Try again in a moment.",
    }),
  );
});

it("connects a bank through Plaid and says what nohmi can't see", async () => {
  h.api.getFinanceOverview.mockResolvedValue({ accounts: [{ id: "account" }] });
  h.bank.pending = false;
  connect(["finances"]);
  expect(screen.getByText(/never sees your bank password/)).toBeVisible();
  expect(h.api.listConnectors).not.toHaveBeenCalled();
  await press(/^Your bank/);
  expect(h.bank.start).toHaveBeenCalled();
  expect(await screen.findByText("Connected")).toBeVisible();
});

it("reads only the bank again for Finances alone, and nothing on the way out", async () => {
  connect(["finances"]);
  await waitFor(() => expect(h.api.getFinanceOverview).toHaveBeenCalled());
  act(() => h.active?.("background"));
  act(() => h.active?.("active"));
  expect(h.api.listConnectors).not.toHaveBeenCalled();
  expect(h.api.listEventCopies).not.toHaveBeenCalled();
});

it("counts a single folded copy as one", async () => {
  h.api.listConnectors.mockResolvedValue([{ provider: "icloud", calendarEnabled: true }]);
  h.api.listEventCopies.mockResolvedValue([{ copies: [1] }]);
  connect(["calendar"]);
  expect(await screen.findByText("1 copy folded")).toBeVisible();
});

it("has nothing to connect for Tasks alone", () => {
  connect(["tasks"]);
  expect(screen.getByText("Nothing to connect. It’s ready.")).toBeVisible();
});

it("waits when the message wasn't shared, and reports one it couldn't make", async () => {
  h.setup = { status: "in_progress", currentStep: "ready" };
  h.share.mockResolvedValue({ action: "dismissedAction" });
  open();
  await press("Use Claude");
  await waitFor(() => expect(h.share).toHaveBeenCalled());
  expect(h.api.updateAccountSetup).not.toHaveBeenCalled();
  h.api.getAgentConnectionGuide.mockRejectedValue(new TypeError("Failed to fetch"));
  await waitFor(() => expect(screen.getByRole("button", { name: "Use Claude" })).toBeEnabled());
  await press("Use Claude");
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t share the message", {
      description: "Check your connection and try again.",
    }),
  );
  h.api.recordTodaySetupStep.mockRejectedValue(new Error("offline"));
  await waitFor(() => expect(screen.getByRole("button", { name: "Not now" })).toBeEnabled());
  await press("Not now");
  await waitFor(() => expect(h.replace).toHaveBeenCalledWith("/today-set-up"));
});

it("sends anyone whose setup is over, or not theirs to do, to Today", () => {
  h.setup = { status: "complete" };
  open();
  expect(screen.getByText("Redirect /")).toBeVisible();
  cleanup();
  h.setup = {};
  h.workspaces = ["finances"];
  open();
  expect(screen.getByText("Redirect /")).toBeVisible();
});

it("resumes a browser's finer step on the phone's page", () => {
  expect(setupPage("workspaces")).toBe("workspaces");
  expect(setupPage("verify_email")).toBe("connect");
  expect(setupPage("finances")).toBe("connect");
  expect(setupPage("ready")).toBe("agent");
});
