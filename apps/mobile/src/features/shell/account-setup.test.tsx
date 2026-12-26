// @vitest-environment jsdom
import type { User } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { type PropsWithChildren, useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { connectionOutcome } from "../settings/use-connection-return";
import { AccountSetupScreen, openProviderAuthorization } from "./account-setup";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({
  replace: vi.fn(),
  navigate: vi.fn(),
  openURL: vi.fn(),
  openDesktop: vi.fn(),
  confirm: vi.fn((_title: string) => true),
  desktop: false,
  toast: {
    loading: vi.fn(() => "toast-id"),
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    dismiss: vi.fn(),
  },
  api: {
    updateAccountSetup: vi.fn(),
    listConnectors: vi.fn(),
    getFinanceOverview: vi.fn(),
    getConnectorAuthorizationAttempt: vi.fn(),
    getGoogleAuthorizationUrl: vi.fn(),
    connectICloud: vi.fn(),
    getMe: vi.fn(),
    resendEmailVerification: vi.fn(),
  },
  accept: undefined as undefined | ((user: User) => void),
}));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Linking: { openURL: h.openURL },
}));
vi.mock("expo-router", () => ({ router: { replace: h.replace } }));
vi.mock("sonner-native", () => ({ toast: Object.assign(vi.fn(), h.toast) }));
vi.mock("../../components/icons", () => ({ Icon: ({ name }: { name: string }) => <i>{name}</i> }));
vi.mock("../finances/bank-link", () => ({
  useBankLink: () => ({ pending: false, start: vi.fn() }),
}));
vi.mock("../finances/plaid-link", () => ({ canLinkBank: () => false }));
vi.mock("../tasks/ui", () => ({
  confirm: (title: string, _message: string, accept: () => void) => {
    if (h.confirm(title)) accept();
  },
}));
vi.mock("./desktop-host", () => ({
  isDesktopHost: () => h.desktop,
  openDesktopUrl: async (url: string) => h.openDesktop(url),
}));
vi.mock("./navigate", () => ({ shellNavigate: h.navigate }));
vi.mock("../auth/context", () => ({
  useAuth: () => ({
    session: {
      api: () => h.api,
      epoch: () => 1,
      acceptUserUpdate: (user: User) => {
        h.accept?.(user);
        return true;
      },
    },
  }),
}));

const person = (setup: Partial<User["setup"]> = {}, overrides: Partial<User> = {}) =>
  ({
    id: "owner",
    displayName: "Sam Rivera",
    email: "sam@example.test",
    emailVerified: true,
    setup: {
      status: "in_progress",
      currentStep: "welcome",
      selectedWorkspaces: ["tasks"],
      ...setup,
    },
    ...overrides,
  }) as User;

/** The shell's role: the screen's saved account comes back as its `user`. */
function Harness({ initial, search = "" }: { initial: User; search?: string }) {
  const [user, setUser] = useState(initial);
  h.accept = setUser;
  return (
    <TestQueryClient>
      <AccountSetupScreen user={user} search={search} />
    </TestQueryClient>
  );
}
function TestQueryClient({ children }: PropsWithChildren) {
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  vi.clearAllMocks();
  h.desktop = false;
  h.confirm.mockReturnValue(true);
  h.api.listConnectors.mockResolvedValue([]);
  h.api.getFinanceOverview.mockResolvedValue({ accounts: [] });
});
afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
});

const saving = (next: (input: { action: string }) => User) =>
  h.api.updateAccountSetup.mockImplementation(async (input) => next(input));

it("saves each step on the server and leaves for Today once the account says it is done", async () => {
  saving((input) =>
    input.action === "complete"
      ? person({ status: "complete", currentStep: "ready" })
      : person({ currentStep: "ready" }),
  );
  render(<Harness initial={person({ currentStep: "workspaces" })} />);
  fireEvent.click(screen.getByRole("checkbox", { name: "Calendar" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Tasks" }));
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  await waitFor(() =>
    expect(h.api.updateAccountSetup).toHaveBeenCalledWith({
      action: "progress",
      currentStep: "google",
      selectedWorkspaces: ["calendar"],
    }),
  );
  expect(await screen.findByRole("heading", { name: "Your workspace is ready." })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Open today" }));
  await waitFor(() => expect(h.navigate).toHaveBeenCalledWith("/today", { replace: true }));
  expect(h.api.updateAccountSetup).toHaveBeenLastCalledWith({ action: "complete" });
  expect(h.toast.success).not.toHaveBeenCalled();
  expect(h.toast.error).not.toHaveBeenCalled();
});

it("reports a failed save through Sonner and stays on the step", async () => {
  h.api.updateAccountSetup.mockRejectedValue(new Error("down"));
  render(<Harness initial={person()} />);
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t save setup", {
      description: "Check your connection and try again.",
    }),
  );
  expect(screen.getByRole("heading", { name: "Hi, Sam." })).toBeVisible();
  expect(screen.queryByText("Check your connection and try again.")).toBeNull();
});

it("asks before leaving a provider step with nothing connected", async () => {
  saving(() => person({ currentStep: "icloud", selectedWorkspaces: ["mail"] }));
  render(<Harness initial={person({ currentStep: "google", selectedWorkspaces: ["mail"] })} />);
  expect(await screen.findByText("No Google accounts connected")).toBeVisible();
  h.confirm.mockReturnValueOnce(false);
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  expect(h.confirm).toHaveBeenCalledWith(
    "You haven’t added a Google account. Continue without one?",
  );
  expect(h.api.updateAccountSetup).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  await waitFor(() =>
    expect(h.api.updateAccountSetup).toHaveBeenCalledWith({
      action: "progress",
      currentStep: "icloud",
      selectedWorkspaces: ["mail"],
    }),
  );
});

it("starts Google authorization that returns to setup, in this tab", async () => {
  const assign = vi.fn();
  const location = window.location;
  Object.defineProperty(window, "location", { configurable: true, value: { assign } });
  try {
    h.api.getGoogleAuthorizationUrl.mockResolvedValue("https://accounts.google.test/o");
    render(
      <Harness
        initial={person({ currentStep: "google", selectedWorkspaces: ["calendar", "mail"] })}
      />,
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "Mail" }));
    fireEvent.click(screen.getByRole("button", { name: "Connect Google" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://accounts.google.test/o"));
    expect(h.api.getGoogleAuthorizationUrl).toHaveBeenCalledWith({
      returnTo: "/setup",
      services: ["calendar"],
    });
  } finally {
    Object.defineProperty(window, "location", { configurable: true, value: location });
  }
});

it("opens authorization in the system browser on a Mac and refuses an unsafe address", async () => {
  h.desktop = true;
  await openProviderAuthorization("https://accounts.google.test/o");
  // The native opener: the webview cannot open a browser window itself.
  expect(h.openDesktop).toHaveBeenCalledWith("https://accounts.google.test/o");
  expect(h.openURL).not.toHaveBeenCalled();
  expect(() => openProviderAuthorization("http://accounts.google.test/o")).toThrow(
    "The authorization address is invalid.",
  );
});

it("confirms a connector's return through one toast and clears the callback from the address", async () => {
  let confirm: (value: unknown) => void = () => {};
  h.api.getConnectorAuthorizationAttempt.mockReturnValue(
    new Promise((resolve) => {
      confirm = resolve;
    }),
  );
  render(
    <Harness
      initial={person({ currentStep: "google", selectedWorkspaces: ["mail"] })}
      search="?connection_attempt=attempt-1"
    />,
  );
  expect(h.replace).toHaveBeenCalledWith("/setup");
  expect(await screen.findByText("No Google accounts connected")).toBeVisible();
  confirm({ accountId: null, provider: "google", retryable: false, status: "connected" });
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Google connected", {
      id: "toast-id",
      description: "nohmi will keep this account up to date automatically.",
    }),
  );
  expect(h.toast.loading).toHaveBeenCalledWith("Confirming your connection…", {
    description: "Checking the secure result with nohmi.",
  });
  expect(h.api.getConnectorAuthorizationAttempt).toHaveBeenCalledWith("attempt-1");
  // The connected account list is read again for the new account.
  await waitFor(() => expect(h.api.listConnectors).toHaveBeenCalledTimes(2));
  expect(screen.queryByText("Google connected")).toBeNull();
});

it("dismisses the confirming toast when setup closes before the result arrives", async () => {
  h.api.getConnectorAuthorizationAttempt.mockReturnValue(new Promise(() => {}));
  const view = render(
    <Harness
      initial={person({ currentStep: "google", selectedWorkspaces: ["mail"] })}
      search="?connection_attempt=attempt-1"
    />,
  );
  await screen.findByText("No Google accounts connected");
  view.unmount();
  expect(h.toast.dismiss).toHaveBeenCalledWith("toast-id");
});

it("reports an unusable connector return without an inline alert", async () => {
  render(
    <Harness
      initial={person({ currentStep: "google" })}
      search="?connection_result=restart_required"
    />,
  );
  expect(h.toast.error).toHaveBeenCalledWith("Restart the connection", {
    description: "That connection link is no longer available. Start a new connection to continue.",
  });
  expect(h.replace).toHaveBeenCalledWith("/setup");
  expect(
    connectionOutcome({ accountId: null, provider: "google", retryable: true, status: "failed" }),
  ).toMatchObject({ connected: false, title: "Google couldn’t connect" });
  expect(
    connectionOutcome({
      accountId: null,
      provider: "google",
      retryable: false,
      status: "permission_incomplete",
    }).title,
  ).toBe("Google needs permission");
});

it("keeps an unverified account on verification until the link is opened", async () => {
  h.api.getMe.mockResolvedValue(person({}, { emailVerified: false }));
  h.api.resendEmailVerification.mockResolvedValue(undefined);
  render(
    <Harness
      initial={person(
        { currentStep: "google", selectedWorkspaces: ["mail"] },
        { emailVerified: false },
      )}
    />,
  );
  expect(screen.getByRole("heading", { name: "Verify your email" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Send another email" }));
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Email sent", {
      id: "toast-id",
      description: "Open the link sent to sam@example.test.",
    }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Still waiting for verification", {
      id: "toast-id",
      description: "Open the link in your inbox, then check again.",
    }),
  );
  expect(h.api.updateAccountSetup).not.toHaveBeenCalled();
});

it("connects an Apple account with corrections beside the fields", async () => {
  h.api.connectICloud.mockResolvedValue({ accountId: "a", email: "sam@icloud.com" });
  render(<Harness initial={person({ currentStep: "icloud", selectedWorkspaces: ["calendar"] })} />);
  fireEvent.click(await screen.findByRole("button", { name: "Connect Apple" }));
  expect(screen.getByText("Enter the email of your Apple Account.")).toBeVisible();
  expect(h.api.connectICloud).not.toHaveBeenCalled();
  expect(h.toast.loading).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Apple Account email"), {
    target: { value: "sam@icloud.com" },
  });
  fireEvent.change(screen.getByLabelText("App-specific password"), {
    target: { value: "abcd-efgh-ijkl-mnop" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Connect Apple" }));
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Apple account connected", { id: "toast-id" }),
  );
  expect(h.api.connectICloud).toHaveBeenCalledWith(
    expect.objectContaining({ email: "sam@icloud.com", calendar: true, mail: false }),
  );
});

it("replays setup from Settings without touching first-run progress", async () => {
  const done = person({ status: "complete", currentStep: "ready" });
  saving(() => done);
  render(<Harness initial={done} search="?replay=1" />);
  expect(screen.getByRole("heading", { name: "Hi, Sam." })).toBeVisible();
  expect(h.replace).toHaveBeenCalledWith("/setup");
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  expect(
    await screen.findByRole("heading", { name: "What should nohmi help with?" }),
  ).toBeVisible();
  expect(h.api.updateAccountSetup).toHaveBeenCalledWith({
    action: "preferences",
    selectedWorkspaces: ["tasks"],
  });
  await waitFor(() =>
    expect(window.sessionStorage.getItem("nohmi.setup-replay.owner")).toBe("workspaces"),
  );
  fireEvent.click(screen.getByRole("button", { name: "Exit setup" }));
  expect(h.navigate).toHaveBeenCalledWith("/settings?page=profile", {
    replace: true,
  });
  expect(window.sessionStorage.getItem("nohmi.setup-replay.owner")).toBeNull();
  await act(async () => {});
});

it("explains in the browser that banks connect after setup", async () => {
  render(
    <Harness initial={person({ currentStep: "finances", selectedWorkspaces: ["finances"] })} />,
  );
  expect(await screen.findByText("No financial institutions connected")).toBeVisible();
  expect(screen.getByText("Connect a bank later")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Connect with Plaid" })).toBeNull();
});

it("settles the confirming toast after thirty seconds even if a request never answers", async () => {
  vi.useFakeTimers();
  try {
    let answer: (value: unknown) => void = () => {};
    h.api.getConnectorAuthorizationAttempt.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    render(
      <Harness
        initial={person({ currentStep: "google", selectedWorkspaces: ["mail"] })}
        search="?connection_attempt=slow"
      />,
    );
    await act(async () => {
      vi.advanceTimersByTime(29_999);
    });
    expect(h.toast.error).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(h.toast.error).toHaveBeenCalledWith("Restart the connection", {
      id: "toast-id",
      description: "This is taking longer than expected. Start the connection again.",
    });
    // A late answer after the limit changes nothing.
    await act(async () =>
      answer({ accountId: null, provider: "google", retryable: false, status: "connected" }),
    );
    expect(h.toast.success).not.toHaveBeenCalled();
    expect(h.toast.error).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

it("offers a retry for a failed account read and never treats it as nothing connected", async () => {
  h.api.listConnectors.mockRejectedValueOnce(new Error("down"));
  saving(() => person({ currentStep: "icloud", selectedWorkspaces: ["mail"] }));
  render(<Harness initial={person({ currentStep: "google", selectedWorkspaces: ["mail"] })} />);
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith(
      "Couldn’t load connected accounts",
      expect.objectContaining({
        id: "setup-connectors-read",
        action: expect.objectContaining({ label: "Retry" }),
      }),
    ),
  );
  expect(screen.queryByText("No Google accounts connected")).toBeNull();
  expect(screen.queryByText("Couldn’t load connected accounts")).toBeNull();
  expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  expect(h.confirm).not.toHaveBeenCalled();
  // Retry re-reads only the connected accounts.
  const retry = (
    h.toast.error.mock.calls.at(-1) as unknown as [string, { action: { onClick(): void } }]
  )[1].action;
  await act(async () => retry.onClick());
  expect(await screen.findByText("No Google accounts connected")).toBeVisible();
  expect(h.api.listConnectors).toHaveBeenCalledTimes(2);
  expect(h.api.getFinanceOverview).not.toHaveBeenCalled();
  expect(h.toast.dismiss).toHaveBeenCalledWith("setup-connectors-read");
  expect(screen.getByRole("button", { name: "Continue" })).not.toBeDisabled();
});

it("takes a Finances-only account from welcome to its bank and then to Finances", async () => {
  const limited = (step: User["setup"]["currentStep"], status: User["setup"]["status"]) =>
    person(
      { currentStep: step, status, selectedWorkspaces: ["finances"] },
      { workspaces: ["finances"] },
    );
  saving((input) =>
    input.action === "complete"
      ? limited("ready", "complete")
      : limited((input as unknown as { currentStep: "finances" }).currentStep, "in_progress"),
  );
  render(<Harness initial={limited("welcome", "in_progress")} />);
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  await waitFor(() =>
    expect(h.api.updateAccountSetup).toHaveBeenCalledWith({
      action: "progress",
      currentStep: "finances",
      selectedWorkspaces: ["finances"],
    }),
  );
  cleanup();
  render(<Harness initial={limited("ready", "in_progress")} />);
  fireEvent.click(await screen.findByRole("button", { name: "Open Finances" }));
  await waitFor(() => expect(h.navigate).toHaveBeenCalledWith("/finances", { replace: true }));
  expect(h.api.listConnectors).not.toHaveBeenCalled();
});

it("starts a Finances-only account over when an older app saved another workspace's step", () => {
  render(
    <Harness
      initial={person(
        { currentStep: "google", selectedWorkspaces: ["mail", "finances"] },
        { workspaces: ["finances"] },
      )}
    />,
  );
  expect(screen.getByText(/^Hi, /)).toBeInTheDocument();
  expect(h.api.listConnectors).not.toHaveBeenCalled();
});
