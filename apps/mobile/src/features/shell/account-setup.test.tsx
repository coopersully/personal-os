// @vitest-environment jsdom
import type { User } from "@personal-os/domain";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { type PropsWithChildren, useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { answeredBefore, makingAccount } from "../onboarding/draft";
import type { SetupHost } from "../onboarding/setup";
import { setupSourcesKey } from "../onboarding/sources";
import { connectionOutcome } from "../settings/use-connection-return";
import { AccountSetupScreen } from "./account-setup";
import { readSetupReplay } from "./setup-steps";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({
  setup: undefined as SetupHost | undefined,
  receiveActions: vi.fn((_handlers: { run: (action: object) => void }) => () => undefined),
  replace: vi.fn(),
  navigate: vi.fn(),
  toast: {
    loading: vi.fn(() => "toast-id"),
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    dismiss: vi.fn(),
  },
  api: {
    updateAccountSetup: vi.fn(),
    recordTodaySetupStep: vi.fn(async () => ({})),
    listConnectors: vi.fn(),
    getConnectorAuthorizationAttempt: vi.fn(),
  },
  accept: undefined as undefined | ((user: User) => void),
}));
vi.mock("react-native", () => import("../../../test/native"));
vi.mock("expo-router", () => ({ router: { replace: h.replace } }));
vi.mock("sonner-native", () => ({ toast: Object.assign(vi.fn(), h.toast) }));
vi.mock("./desktop-host", () => ({ receiveDesktopActions: h.receiveActions }));
vi.mock("./navigate", () => ({ shellNavigate: h.navigate }));
// The questions have their own tests. This is what the browser does with the answers.
vi.mock("../onboarding/setup", () => ({
  Setup: (props: SetupHost) => {
    h.setup = props;
    const accounts = useQuery({
      queryKey: setupSourcesKey(props.user.id),
      queryFn: () => h.api.listConnectors(),
    });
    return <p>{accounts.data ? `${accounts.data.length} accounts` : "Reading"}</p>;
  },
}));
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
  h.api.listConnectors.mockResolvedValue([]);
  h.api.updateAccountSetup
    .mockReset()
    .mockImplementation(async (input) =>
      input.action === "complete"
        ? person({ status: "complete", currentStep: "ready" })
        : person({ currentStep: input.currentStep ?? "ready" }),
    );
});
afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
});
const setup = () => h.setup as SetupHost;
const finished = { status: "complete", currentStep: "ready" } as const;

it("saves each answer and leaves for Today once the account says setup is over", async () => {
  makingAccount(3);
  render(<Harness initial={person({ selectedWorkspaces: [] })} />);
  expect(setup()).toMatchObject({ before: 3, startAt: "welcome", openLabel: "Open Today" });
  expect(setup().onClose).toBeUndefined();
  // Its setup is open, so nothing covers it any more.
  expect(answeredBefore()).toBe(0);
  act(() => setup().onAnswer("google", ["calendar"]));
  await act(async () => setup().onOpen());
  expect(h.api.updateAccountSetup.mock.calls).toEqual([
    [{ action: "progress", currentStep: "google", selectedWorkspaces: ["calendar"] }],
    [{ action: "complete" }],
  ]);
  expect(h.api.recordTodaySetupStep).toHaveBeenCalledWith("completed");
  expect(h.navigate).toHaveBeenCalledExactlyOnceWith("/today", { replace: true });
  expect(h.toast.error).not.toHaveBeenCalled();
});

it("goes back to where a reload left it", () => {
  render(<Harness initial={person({ currentStep: "google", selectedWorkspaces: ["mail"] })} />);
  expect(setup().startAt).toBe("google");
});

it("stays in setup when it can't be finished, and sends the missed answer first next time", async () => {
  render(<Harness initial={person()} />);
  h.api.updateAccountSetup.mockRejectedValueOnce(new Error("down"));
  act(() => setup().onAnswer("ready", ["mail"]));
  h.api.updateAccountSetup.mockRejectedValueOnce(new Error("down"));
  await act(async () => setup().onOpen());
  expect(h.toast.error).toHaveBeenCalledWith("Couldn’t finish setup", {
    id: "toast-id",
    description: "Check your connection and try again.",
  });
  expect(h.navigate).not.toHaveBeenCalled();
  h.api.updateAccountSetup.mockClear();
  await act(async () => setup().onOpen());
  expect(h.api.updateAccountSetup.mock.calls).toEqual([
    [{ action: "progress", currentStep: "ready", selectedWorkspaces: ["mail"] }],
    [{ action: "complete" }],
  ]);
  expect(h.navigate).toHaveBeenCalledWith("/today", { replace: true });
});

it("finishes setup on the way to the agent that was chosen", async () => {
  render(<Harness initial={person()} />);
  await act(async () => setup().onAgent("claude"));
  expect(h.api.updateAccountSetup).toHaveBeenLastCalledWith({ action: "complete" });
  expect(h.navigate).toHaveBeenCalledWith("/settings/agents/setup?app=claude", { replace: true });
});

it("ends a Finances-only account in Finances, and records nothing for a Today it lacks", async () => {
  render(<Harness initial={person({}, { workspaces: ["finances"] } as Partial<User>)} />);
  expect(setup().openLabel).toBe("Open Finances");
  h.api.updateAccountSetup.mockResolvedValue(
    person(finished, { workspaces: ["finances"] } as Partial<User>),
  );
  await act(async () => setup().onOpen());
  expect(h.navigate).toHaveBeenCalledWith("/finances", { replace: true });
  expect(h.api.recordTodaySetupStep).not.toHaveBeenCalled();
});

it("replays setup from Settings and saves only the workspaces", async () => {
  h.api.updateAccountSetup.mockImplementation(async () => person(finished));
  render(<Harness initial={person(finished)} search="?replay=1" />);
  expect(setup()).toMatchObject({ startAt: "welcome", openLabel: "Done" });
  act(() => setup().onAnswer("google", ["mail"]));
  expect(readSetupReplay("owner")).toBe("google");
  await act(async () => setup().onOpen());
  expect(h.api.updateAccountSetup.mock.calls).toEqual([
    [{ action: "preferences", selectedWorkspaces: ["mail"] }],
  ]);
  expect(readSetupReplay("owner")).toBeNull();
  expect(h.navigate).toHaveBeenCalledWith("/settings?page=profile", { replace: true });
});

it("carries a replay on after Google, and closes it without saving", () => {
  window.sessionStorage.setItem("nohmi.setup-replay.owner", "google");
  render(<Harness initial={person(finished)} />);
  expect(setup().startAt).toBe("google");
  act(() => setup().onClose?.());
  expect(readSetupReplay("owner")).toBeNull();
  expect(h.navigate).toHaveBeenCalledWith("/settings?page=profile", { replace: true });
  expect(h.api.updateAccountSetup).not.toHaveBeenCalled();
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
  expect(await screen.findByText("0 accounts")).toBeVisible();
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
  await screen.findByText("0 accounts");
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

it("finishes a connection that came back to the Mac app during setup, and nothing else", () => {
  render(<Harness initial={person()} />);
  const { run } = h.receiveActions.mock.lastCall?.[0] ?? {};
  const path = "/settings/connections/finish?provider=google&state=a&code=b";
  run?.({ action: "open", path: "/mail" });
  run?.({ action: "capture", kind: "task" });
  expect(h.navigate).not.toHaveBeenCalled();
  run?.({ action: "open", path });
  expect(h.navigate).toHaveBeenCalledExactlyOnceWith(path);
});
