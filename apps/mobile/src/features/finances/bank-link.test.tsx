// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren, ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FinanceAccountsScreen } from "./accounts";
import { FinanceAccountScreen } from "./details";
import { onboardingFixture } from "./onboarding-fixture";

vi.mock("../../components/dropdown", () => import("../../../test/dropdown"));
vi.mock("../../components/workspace-chrome", () => import("../../../test/workspace-chrome"));
vi.mock("expo-crypto", () => ({ randomUUID: () => crypto.randomUUID() }));
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({
  owner: "owner-a",
  platform: "ios",
  workspaceApp: null as string | null,
  openMainApp: vi.fn(async (_path?: string) => true),
  link: {
    create: vi.fn(),
    open: vi.fn(),
    config: null as null | {
      token: string;
      onSuccess: (value: unknown) => void;
      onExit: (value: unknown) => void;
    },
  },
  params: {} as Record<string, string>,
  setParams: vi.fn(),
  push: vi.fn(),
  navigate: vi.fn(),
  back: vi.fn(),
  alert: vi.fn(),
  screen: vi.fn(),
  error: vi.fn(),
  success: vi.fn(),
  dismiss: vi.fn(),
  info: vi.fn(),
  loading: vi.fn(() => "feedback"),
  api: {
    getFinanceOnboarding: vi.fn(),
    listFinanceAccounts: vi.fn(),
    listFinanceTransactions: vi.fn(),
    listRecoverableFinanceConnections: vi.fn(),
    completeFinanceAccountConnection: vi.fn(),
    getPlaidStatus: vi.fn(),
    getPlaidLinkToken: vi.fn(),
    exchangePlaidToken: vi.fn(),
    completePlaidReconnect: vi.fn(),
  },
}));
vi.mock("../../navigation/workspace-app", () => ({
  get workspaceApp() {
    return h.workspaceApp;
  },
  openMainApp: h.openMainApp,
}));
vi.mock("react-native-plaid-link-sdk", () => ({ createPlaidLinkSession: h.link.create }));
vi.mock("react-native", async () => {
  const { Animated, Easing, PanResponder, AccessibilityInfo } = await import(
    "../../../test/native"
  );
  const Box = ({ children, testID }: PropsWithChildren<{ testID?: string }>) => (
    <div data-testid={testID}>{children}</div>
  );
  return {
    StyleSheet: { create: (value: unknown) => value },
    Animated,
    Easing,
    PanResponder,
    AccessibilityInfo,
    AppState: { currentState: "active", addEventListener: () => ({ remove: vi.fn() }) },
    Keyboard: { addListener: () => ({ remove: vi.fn() }) },
    useWindowDimensions: () => ({ height: 852, width: 393 }),
    Image: () => null,
    View: Box,
    ScrollView: Box,
    Text: Box,
    Modal: ({ children }: PropsWithChildren) => <div role="dialog">{children}</div>,
    ActivityIndicator: ({ accessibilityLabel }: { accessibilityLabel?: string }) => (
      <span role="progressbar" aria-label={accessibilityLabel} />
    ),
    Alert: { alert: h.alert },
    Platform: {
      get OS() {
        return h.platform;
      },
    },
    useColorScheme: () => "light",
    Pressable: ({
      children,
      onPress,
      disabled,
      accessibilityLabel,
      accessibilityHint,
    }: PropsWithChildren<{
      onPress?: () => void;
      disabled?: boolean;
      accessibilityLabel?: string;
      accessibilityHint?: string;
    }>) => (
      <button
        type="button"
        aria-label={accessibilityLabel}
        aria-description={accessibilityHint}
        disabled={disabled}
        onClick={onPress}
      >
        {children}
      </button>
    ),
    TextInput: ({
      accessibilityLabel,
      value,
      onChangeText,
      editable = true,
    }: {
      accessibilityLabel?: string;
      value: string;
      onChangeText: (value: string) => void;
      editable?: boolean;
    }) => (
      <input
        aria-label={accessibilityLabel}
        disabled={!editable}
        value={value}
        onChange={(event) => onChangeText(event.target.value)}
      />
    ),
  };
});
vi.mock("../../components/screen", () => ({
  Screen: ({ children }: PropsWithChildren) => <main>{children}</main>,
}));
vi.mock("../../components/icons", () => ({
  Icon: ({ name }: { name: string }) => <span data-icon={name} />,
}));
vi.mock("../../components/glass-surface", () => ({
  GlassSurface: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { user: { id: h.owner, planningTimezone: "America/New_York" } },
    session: { api: () => h.api, epoch: () => h.owner },
  }),
}));
vi.mock("sonner-native", () => ({ toast: h }));
vi.mock("expo-router", () => ({
  router: h,
  useLocalSearchParams: () => h.params,
  useFocusEffect: () => undefined,
  Stack: {
    Screen: ({
      options,
    }: {
      options: { title?: string; headerLeft?: () => ReactNode; headerRight?: () => ReactNode };
    }) => {
      h.screen(options);
      return (
        <>
          {options.headerLeft?.() ?? null}
          {options.headerRight?.() ?? null}
        </>
      );
    },
  },
}));

const synchronization = {
  failureCode: null,
  failureCount: 0,
  lastAttemptAt: "2026-11-12T12:00:00Z",
  lastSuccessAt: "2026-11-12T12:00:00Z",
  message: null,
  nextRetryAt: null,
  recovery: null,
  state: "current",
};
const linked = {
  id: "linked-1",
  name: "Everyday checking",
  institution: "Example bank",
  currencyCode: "USD",
  balance: 2400,
  includeInPlanning: true,
  kind: "cash",
  provider: "plaid",
  ownershipType: "individual",
  ownershipShare: 1,
  synchronization,
  status: "connected",
  accountMask: "1234",
  lastSyncedAt: "2026-11-12T12:00:00Z",
  createdAt: "2026-10-01T12:00:00Z",
  updatedAt: "2026-11-01T12:00:00Z",
};
const lapsed = { ...linked, status: "needs_reauth" };
const rejection = (status: number, message = "rejected") =>
  new ApiClientError({ code: "error", message, status });
function accounts(list: unknown[]) {
  return {
    accounts: list,
    totals: { cash: 0, netWorth: 0, debt: 0, investments: 0, otherAssets: 0 },
    accountSemantics: {
      possibleDuplicateGroups: [],
      unresolvedOwnershipAccountIds: [],
      excludedAccountIds: [],
      trustworthy: true,
    },
  };
}
function mount(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
/** A success is never written on the page, and a problem at most once: in the form or its alert. */
function expectResultSaidOnce() {
  for (const [message] of h.success.mock.calls as unknown[][])
    expect(screen.queryByText(String(message))).toBeNull();
  for (const said of [h.error, h.info])
    for (const [message] of said.mock.calls as unknown[][])
      expect(screen.queryAllByText(String(message)).length).toBeLessThan(2);
}
/** What Plaid's Link reports once a person finishes signing in. */
const success = {
  publicToken: "public-sandbox-token",
  metadata: {
    institution: { id: "ins_109508", name: "First Platypus Bank" },
    accounts: [
      { id: "a", name: " Plaid Checking ", mask: "0000", type: "depository", subtype: {} },
      { id: "b", name: "Plaid Saving", type: "depository", subtype: {} },
      { id: "c", type: "depository", subtype: {} },
    ],
    linkSessionId: "session",
  },
};
const exit = (error?: unknown) => ({ error, metadata: { linkSessionId: "s", requestId: "r" } });
/** Waits for Link to be presented, then lets the person finish it. */
async function finishLink(result: "success" | "cancel" | "error") {
  await waitFor(() => expect(h.link.open).toHaveBeenCalledOnce());
  await act(async () => {
    if (result === "success") h.link.config?.onSuccess(success);
    else
      h.link.config?.onExit(
        result === "cancel"
          ? exit()
          : exit({
              errorCode: "INSTITUTION_DOWN",
              errorType: "INSTITUTION_ERROR",
              errorMessage: "provider canary",
              displayMessage: "provider display canary",
            }),
      );
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  for (const mock of Object.values(h.api)) mock.mockReset();
  h.api.getFinanceOnboarding.mockResolvedValue(onboardingFixture());
  h.owner = "owner-a";
  h.platform = "ios";
  h.workspaceApp = null;
  h.params = {};
  h.link.config = null;
  h.link.open.mockReset().mockResolvedValue(undefined);
  h.link.create.mockReset().mockImplementation(async (config) => {
    h.link.config = config;
    return { open: h.link.open };
  });
  h.api.listFinanceAccounts.mockResolvedValue(accounts([linked]));
  h.api.listFinanceTransactions.mockResolvedValue({ items: [], nextCursor: null });
  h.api.listRecoverableFinanceConnections.mockResolvedValue([]);
  h.api.getPlaidStatus.mockResolvedValue({ available: true, environment: "sandbox" });
  h.api.getPlaidLinkToken.mockImplementation(async (accountId?: string) => ({
    linkToken: "link-sandbox-token",
    intentId: accountId ? null : "mobile-intent",
  }));
});
afterEach(cleanup);

it("connects a bank through Plaid Link and reports the accounts the server confirmed", async () => {
  h.api.exchangePlaidToken.mockResolvedValue([linked, { ...linked, id: "linked-2" }]);
  mount(<FinanceAccountsScreen />);
  await screen.findByRole("button", { name: /Everyday checking/ });
  press("Connect a bank or card with Plaid");
  expect(h.loading).toHaveBeenCalledWith("Opening bank sign-in…");
  // A second tap while the bank page opens starts nothing more.
  press("Connect a bank or card with Plaid");
  expect(h.loading).toHaveBeenCalledTimes(1);
  await finishLink("success");
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Connected 2 accounts.", { id: "feedback" }),
  );
  // A new connection asks for a token that is not tied to an account.
  expect(h.api.getPlaidLinkToken).toHaveBeenCalledWith(undefined, "ios");
  expect(h.link.config?.token).toBe("link-sandbox-token");
  // Only the public token, institution and account names and masks leave the device.
  expect(h.api.exchangePlaidToken).toHaveBeenCalledExactlyOnceWith({
    intentId: "mobile-intent",
    publicToken: "public-sandbox-token",
    institution: "First Platypus Bank",
    metadata: {
      institutionId: "ins_109508",
      accounts: [
        { name: "Plaid Checking", mask: "0000" },
        { name: "Plaid Saving", mask: null },
      ],
    },
  });
  expect(h.loading).toHaveBeenLastCalledWith("Connecting accounts…", { id: "feedback" });
  expect(h.api.completePlaidReconnect).not.toHaveBeenCalled();
  // The list is re-read after the connection.
  await waitFor(() => expect(h.api.listFinanceAccounts.mock.calls.length).toBeGreaterThan(1));
  expect(screen.getByRole("button", { name: /Connect a bank/ })).toHaveProperty("disabled", false);
  expectResultSaidOnce();
});

it("says nothing was connected when the person closes Link", async () => {
  mount(<FinanceAccountsScreen />);
  await screen.findByRole("button", { name: /Everyday checking/ });
  press(/Connect a bank/);
  await finishLink("cancel");
  await waitFor(() =>
    expect(h.info).toHaveBeenCalledWith("Bank sign-in cancelled. Nothing was connected.", {
      id: "feedback",
    }),
  );
  expect(h.api.exchangePlaidToken).not.toHaveBeenCalled();
  expect(h.success).not.toHaveBeenCalled();
  expect(h.error).not.toHaveBeenCalled();
  expectResultSaidOnce();
});

it("reports a provider error without exchanging anything or repeating Plaid's text", async () => {
  mount(<FinanceAccountsScreen />);
  await screen.findByRole("button", { name: /Everyday checking/ });
  press(/Connect a bank/);
  await finishLink("error");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Bank sign-in didn’t finish. Nothing was connected.", {
      id: "feedback",
    }),
  );
  expect(h.api.exchangePlaidToken).not.toHaveBeenCalled();
  expect(JSON.stringify(h.error.mock.calls)).not.toContain("canary");
  expect(h.success).not.toHaveBeenCalled();
  expectResultSaidOnce();
});

it("shows the server's reason when it refuses the connection", async () => {
  h.api.exchangePlaidToken.mockRejectedValue(
    rejection(409, "These bank accounts are already connected."),
  );
  mount(<FinanceAccountsScreen />);
  await screen.findByRole("button", { name: /Everyday checking/ });
  press(/Connect a bank/);
  await finishLink("success");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Nothing was connected. These bank accounts are already connected.",
      { id: "feedback" },
    ),
  );
  expect(h.success).not.toHaveBeenCalled();
  expectResultSaidOnce();
});

it("never repeats an exchange whose outcome is unknown", async () => {
  h.api.exchangePlaidToken.mockRejectedValue(new Error("network"));
  mount(<FinanceAccountsScreen />);
  await screen.findByRole("button", { name: /Everyday checking/ });
  press(/Connect a bank/);
  await finishLink("success");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Couldn’t confirm the connection. Check Accounts before connecting again.",
      { id: "feedback" },
    ),
  );
  expect(h.api.exchangePlaidToken).toHaveBeenCalledOnce();
  expect(h.success).not.toHaveBeenCalled();
  expectResultSaidOnce();
});

it("does not open Link when the server has no bank connection or cannot issue a token", async () => {
  h.api.getPlaidStatus.mockResolvedValueOnce({ available: false });
  mount(<FinanceAccountsScreen />);
  await screen.findByRole("button", { name: /Everyday checking/ });
  press(/Connect a bank/);
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Bank connections aren’t set up on this server. Nothing was connected.",
      { id: "feedback" },
    ),
  );
  expect(h.api.getPlaidLinkToken).not.toHaveBeenCalled();
  h.api.getPlaidLinkToken.mockRejectedValueOnce(new Error("network"));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: /Connect a bank/ })).toHaveProperty(
      "disabled",
      false,
    ),
  );
  press(/Connect a bank/);
  await waitFor(() =>
    expect(h.error).toHaveBeenLastCalledWith(
      "Couldn’t start bank sign-in. Nothing was connected.",
      { id: "feedback" },
    ),
  );
  expect(h.link.create).not.toHaveBeenCalled();
  expectResultSaidOnce();
});

it("reports a native Link that cannot open", async () => {
  h.link.create.mockRejectedValue(new Error("native module missing"));
  mount(<FinanceAccountsScreen />);
  await screen.findByRole("button", { name: /Everyday checking/ });
  press(/Connect a bank/);
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Bank sign-in couldn’t open on this iPhone. Nothing was connected.",
      { id: "feedback" },
    ),
  );
  expect(h.api.exchangePlaidToken).not.toHaveBeenCalled();
  expectResultSaidOnce();
});

it("drops the result when the signed-in person changes while Link is open", async () => {
  const view = mount(<FinanceAccountsScreen />);
  await screen.findByRole("button", { name: /Everyday checking/ });
  press(/Connect a bank/);
  await waitFor(() => expect(h.link.open).toHaveBeenCalledOnce());
  h.owner = "owner-b";
  view.rerender(
    <QueryClientProvider client={new QueryClient()}>
      <FinanceAccountsScreen />
    </QueryClientProvider>,
  );
  await act(async () => h.link.config?.onSuccess(success));
  await waitFor(() => expect(h.dismiss).toHaveBeenCalledWith("feedback"));
  expect(h.api.exchangePlaidToken).not.toHaveBeenCalled();
  expect(h.success).not.toHaveBeenCalled();
});

it("offers no bank connection outside the iPhone build", async () => {
  h.platform = "web";
  h.params = { id: linked.id };
  h.api.listFinanceAccounts.mockResolvedValue(accounts([lapsed]));
  const view = mount(<FinanceAccountsScreen />);
  // Once in the list, and once above it because it needs attention.
  expect(await screen.findAllByRole("button", { name: /Everyday checking/ })).toHaveLength(2);
  expect(screen.queryByRole("button", { name: /Connect a bank/ })).toBeNull();
  view.unmount();
  mount(<FinanceAccountScreen />);
  await screen.findByText("Updates are paused");
  expect(screen.queryByRole("button", { name: /Reconnect account/ })).toBeNull();
});

it("starts signing in by itself when an alert sent the person here", async () => {
  h.params = { id: linked.id, reconnect: "1" };
  h.api.listFinanceAccounts.mockResolvedValue(accounts([lapsed]));
  mount(<FinanceAccountScreen />);
  await waitFor(() => expect(h.api.getPlaidLinkToken).toHaveBeenCalledWith(linked.id, "ios"), {
    timeout: 3000,
  });
  await finishLink("success");
});

it("signs in again for an account that needs it and verifies with the server", async () => {
  h.params = { id: linked.id };
  h.api.listFinanceAccounts.mockResolvedValue(accounts([lapsed]));
  h.api.completePlaidReconnect.mockResolvedValue({
    accountId: linked.id,
    authorizationVerified: true,
    synchronizationScheduled: true,
  });
  mount(<FinanceAccountScreen />);
  await screen.findByText("Reconnect account");
  press(/Reconnect account/);
  await finishLink("success");
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Bank sign-in verified. A sync is scheduled.", {
      id: "feedback",
    }),
  );
  // The token is issued for this account, which puts Link in update mode.
  expect(h.api.getPlaidLinkToken).toHaveBeenCalledWith(linked.id, "ios");
  expect(h.api.completePlaidReconnect).toHaveBeenCalledExactlyOnceWith(
    linked.id,
    expect.stringMatching(/^[0-9a-f-]{36}$/),
  );
  expect(h.api.exchangePlaidToken).not.toHaveBeenCalled();
  expect(h.loading).toHaveBeenLastCalledWith("Verifying bank sign-in…", { id: "feedback" });
  expectResultSaidOnce();
});

it("reconnects an account the bank stopped sharing from its question", async () => {
  h.params = { id: linked.id };
  h.api.listFinanceAccounts.mockResolvedValue(
    accounts([
      {
        ...lapsed,
        synchronization: { failureCode: "plaid_account_missing_from_item", state: "blocked" },
      },
    ]),
  );
  h.api.completePlaidReconnect.mockResolvedValue({
    accountId: linked.id,
    authorizationVerified: true,
    synchronizationScheduled: true,
  });
  mount(<FinanceAccountScreen />);
  await screen.findByText(/^Did you close Everyday checking/);
  // The question is the only way to reconnect here, so the action never shows twice.
  expect(screen.queryByText("Reconnect account")).toBeNull();
  press(/^Reconnect:/);
  await finishLink("success");
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Bank sign-in verified. A sync is scheduled.", {
      id: "feedback",
    }),
  );
  expect(h.api.getPlaidLinkToken).toHaveBeenCalledWith(linked.id, "ios");
  expectResultSaidOnce();
});

it("keeps the reconnect key while the outcome is unknown and renews it after a refusal", async () => {
  h.params = { id: linked.id };
  h.api.listFinanceAccounts.mockResolvedValue(accounts([lapsed]));
  h.api.completePlaidReconnect
    .mockRejectedValueOnce(new Error("network"))
    .mockRejectedValueOnce(rejection(409, "This bank connection needs recovery."))
    .mockResolvedValueOnce({});
  mount(<FinanceAccountScreen />);
  await screen.findByText("Reconnect account");
  const attempt = async () => {
    h.link.open.mockClear();
    press(/Reconnect account/);
    await finishLink("success");
  };
  await attempt();
  await waitFor(() =>
    expect(h.error).toHaveBeenLastCalledWith(
      "Couldn’t confirm the bank sign-in was verified. Check the account’s status before trying again.",
      { id: "feedback" },
    ),
  );
  await attempt();
  await waitFor(() =>
    expect(h.error).toHaveBeenLastCalledWith(
      "Couldn’t verify this bank sign-in. This bank connection needs recovery.",
      { id: "feedback" },
    ),
  );
  await attempt();
  await waitFor(() => expect(h.success).toHaveBeenCalledOnce());
  const keys = h.api.completePlaidReconnect.mock.calls.map(([, key]) => key);
  expect(keys[1]).toBe(keys[0]);
  expect(keys[2]).not.toBe(keys[1]);
  expectResultSaidOnce();
});

it("leaves the account alone when reconnecting is cancelled or fails at the bank", async () => {
  h.params = { id: linked.id };
  h.api.listFinanceAccounts.mockResolvedValue(accounts([lapsed]));
  mount(<FinanceAccountScreen />);
  await screen.findByText("Reconnect account");
  press(/Reconnect account/);
  await finishLink("cancel");
  await waitFor(() =>
    expect(h.info).toHaveBeenCalledWith("Bank sign-in cancelled. Nothing changed.", {
      id: "feedback",
    }),
  );
  h.link.open.mockClear();
  press(/Reconnect account/);
  await finishLink("error");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Bank sign-in didn’t finish. Nothing changed.", {
      id: "feedback",
    }),
  );
  expect(h.api.completePlaidReconnect).not.toHaveBeenCalled();
  expectResultSaidOnce();
});

it("offers reconnecting only for a connected bank account that needs sign-in", async () => {
  h.params = { id: linked.id };
  const view = mount(<FinanceAccountScreen />);
  await screen.findByRole("button", { name: "Edit account" });
  expect(screen.queryByText("Reconnect account")).toBeNull();
  view.unmount();
  h.api.listFinanceAccounts.mockResolvedValue(
    accounts([
      {
        ...lapsed,
        synchronization: { ...synchronization, failureCode: "finance_account_disconnected" },
      },
    ]),
  );
  mount(<FinanceAccountScreen />);
  await screen.findByRole("button", { name: "Edit account" });
  expect(screen.queryByText("Reconnect account")).toBeNull();
});

it("reports the connection even when the screen is left while accounts are connecting", async () => {
  let settle: (value: unknown[]) => void = () => undefined;
  h.api.exchangePlaidToken.mockReturnValue(new Promise((resolve) => (settle = resolve)));
  const view = mount(<FinanceAccountsScreen />);
  await screen.findByRole("button", { name: /Everyday checking/ });
  press(/Connect a bank/);
  await finishLink("success");
  await waitFor(() => expect(h.api.exchangePlaidToken).toHaveBeenCalledOnce());
  view.unmount();
  await act(async () => settle([linked]));
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Connected 1 account.", { id: "feedback" }),
  );
});

it("reports a reconnect after the screen is left and keeps its key for the next visit", async () => {
  h.params = { id: linked.id };
  h.api.listFinanceAccounts.mockResolvedValue(accounts([lapsed]));
  let fail: (error: Error) => void = () => undefined;
  h.api.completePlaidReconnect
    .mockReturnValueOnce(new Promise((_resolve, reject) => (fail = reject)))
    .mockResolvedValueOnce({});
  const view = mount(<FinanceAccountScreen />);
  await screen.findByText("Reconnect account");
  press(/Reconnect account/);
  await finishLink("success");
  await waitFor(() => expect(h.api.completePlaidReconnect).toHaveBeenCalledOnce());
  view.unmount();
  h.dismiss.mockClear();
  await act(async () => fail(new Error("network")));
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Couldn’t confirm the bank sign-in was verified. Check the account’s status before trying again.",
      { id: "feedback" },
    ),
  );
  expect(h.dismiss).not.toHaveBeenCalledWith("feedback");
  // Coming back to the account retries under the same key, so the server verifies once.
  mount(<FinanceAccountScreen />);
  await screen.findByText("Reconnect account");
  h.link.open.mockClear();
  press(/Reconnect account/);
  await finishLink("success");
  await waitFor(() => expect(h.success).toHaveBeenCalledOnce());
  const keys = h.api.completePlaidReconnect.mock.calls.map(([, key]) => key);
  expect(keys[1]).toBe(keys[0]);
});

it("sends only names the server accepts, so a linked bank is not refused for its label", async () => {
  h.api.exchangePlaidToken.mockResolvedValue([linked]);
  mount(<FinanceAccountsScreen />);
  await screen.findByRole("button", { name: /Everyday checking/ });
  press(/Connect a bank/);
  await waitFor(() => expect(h.link.open).toHaveBeenCalledOnce());
  await act(async () =>
    h.link.config?.onSuccess({
      publicToken: "public-sandbox-token",
      metadata: {
        institution: { id: "ins_1", name: "   " },
        accounts: [
          { id: "a", name: "N".repeat(300), mask: "9".repeat(40) },
          { id: "b", name: "  " },
          ...Array.from({ length: 120 }, (_, index) => ({ id: `x${index}`, name: `A${index}` })),
        ],
        linkSessionId: "session",
      },
    }),
  );
  await waitFor(() => expect(h.success).toHaveBeenCalledOnce());
  const [input] = h.api.exchangePlaidToken.mock.calls[0] as [
    {
      institution: string | null;
      metadata: { institutionId: string | null; accounts: { name: string; mask: string | null }[] };
    },
  ];
  expect(input.institution).toBeNull();
  expect(input.metadata.institutionId).toBe("ins_1");
  expect(input.metadata.accounts).toHaveLength(100);
  expect(input.metadata.accounts[0]).toEqual({ name: "N".repeat(240), mask: "9".repeat(32) });
  expect(input.metadata.accounts[1]).toEqual({ name: "A0", mask: null });
});

it("says access ended when the server refuses the connection for permission", async () => {
  h.api.exchangePlaidToken.mockRejectedValue(rejection(403, "Agent tokens cannot connect banks."));
  mount(<FinanceAccountsScreen />);
  await screen.findByRole("button", { name: /Everyday checking/ });
  press(/Connect a bank/);
  await finishLink("success");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "You no longer have permission to change finances. Nothing was changed.",
      { id: "feedback" },
    ),
  );
  expect(h.success).not.toHaveBeenCalled();
  expectResultSaidOnce();
});

it("does not say nothing changed when a finished bank sign-in cannot be recorded", async () => {
  h.params = { id: linked.id };
  h.api.listFinanceAccounts.mockResolvedValue(accounts([lapsed]));
  h.api.completePlaidReconnect.mockRejectedValue(rejection(403));
  mount(<FinanceAccountScreen />);
  await screen.findByText("Reconnect account");
  press(/Reconnect account/);
  await finishLink("success");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Bank sign-in finished, but nohmi couldn’t record it: you no longer have permission to change finances. Check the account’s status.",
      { id: "feedback" },
    ),
  );
  expect(h.error).not.toHaveBeenCalledWith(
    expect.stringContaining("Nothing was changed"),
    expect.anything(),
  );
  expect(h.success).not.toHaveBeenCalled();
  expectResultSaidOnce();
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
async function openConnect() {
  mount(<FinanceAccountsScreen />);
  await screen.findByRole("button", { name: /Everyday checking/ });
  press(/Connect a bank/);
}
/** Ends with only the toast dismissed: nothing is reported to the person who signed out. */
function expectOnlyDismissed() {
  expect(h.dismiss).toHaveBeenCalledWith("feedback");
  expect(h.success).not.toHaveBeenCalled();
  expect(h.error).not.toHaveBeenCalled();
  expect(h.info).not.toHaveBeenCalled();
}

it("says when a connected bank shared no accounts", async () => {
  h.api.exchangePlaidToken.mockResolvedValue([]);
  await openConnect();
  await finishLink("success");
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Bank connected. It shared no accounts.", {
      id: "feedback",
    }),
  );
});

it("gives the server's reason when a sign-in can't start, and none when it gave none", async () => {
  h.api.getPlaidLinkToken
    .mockRejectedValueOnce(rejection(403, "Bank linking is paused."))
    .mockRejectedValueOnce(rejection(422, " "));
  await openConnect();
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Couldn’t start bank sign-in. Bank linking is paused.", {
      id: "feedback",
    }),
  );
  await waitFor(() =>
    expect(screen.getByRole("button", { name: /Connect a bank/ })).toHaveProperty(
      "disabled",
      false,
    ),
  );
  press(/Connect a bank/);
  await waitFor(() =>
    expect(h.error).toHaveBeenLastCalledWith("Couldn’t start bank sign-in.", { id: "feedback" }),
  );
});

it("drops a bank sign-in whose start settles after the person signed out", async () => {
  for (const step of ["status", "status-error", "token"] as const) {
    const pending = deferred<unknown>();
    if (step === "token") h.api.getPlaidLinkToken.mockReturnValueOnce(pending.promise);
    else h.api.getPlaidStatus.mockReturnValueOnce(pending.promise);
    await openConnect();
    await waitFor(() =>
      expect(step === "token" ? h.api.getPlaidLinkToken : h.api.getPlaidStatus).toHaveBeenCalled(),
    );
    h.owner = "owner-b";
    await act(async () =>
      step === "status"
        ? pending.resolve({ available: true })
        : step === "token"
          ? pending.resolve("link-sandbox-token")
          : pending.reject(new Error("offline")),
    );
    await waitFor(() => expect(h.dismiss).toHaveBeenCalledWith("feedback"));
    expectOnlyDismissed();
    expect(h.link.create).not.toHaveBeenCalled();
    cleanup();
    vi.clearAllMocks();
    h.owner = "owner-a";
  }
});

it("drops a Link that fails to open or finishes after the person signed out", async () => {
  const opening = deferred<never>();
  h.link.create.mockReturnValueOnce(opening.promise);
  await openConnect();
  await waitFor(() => expect(h.link.create).toHaveBeenCalled());
  h.owner = "owner-b";
  await act(async () => opening.reject(new Error("native module missing")));
  await waitFor(() => expect(h.dismiss).toHaveBeenCalledWith("feedback"));
  expectOnlyDismissed();
});

it("drops a connection or reconnect that settles after the person signed out", async () => {
  for (const settle of ["resolve", "reject"] as const) {
    const exchanging = deferred<unknown>();
    h.api.exchangePlaidToken.mockReturnValueOnce(exchanging.promise);
    await openConnect();
    await finishLink("success");
    await waitFor(() => expect(h.api.exchangePlaidToken).toHaveBeenCalled());
    h.owner = "owner-b";
    await act(async () =>
      settle === "resolve" ? exchanging.resolve([linked]) : exchanging.reject(new Error("x")),
    );
    await waitFor(() => expect(h.dismiss).toHaveBeenCalledWith("feedback"));
    expectOnlyDismissed();
    cleanup();
    vi.clearAllMocks();
    h.owner = "owner-a";
  }
  h.params = { id: linked.id };
  h.api.listFinanceAccounts.mockResolvedValue(accounts([lapsed]));
  for (const settle of ["resolve", "reject"] as const) {
    const verifying = deferred<unknown>();
    h.api.completePlaidReconnect.mockReturnValueOnce(verifying.promise);
    mount(<FinanceAccountScreen />);
    await screen.findByText("Reconnect account");
    press(/Reconnect account/);
    await finishLink("success");
    await waitFor(() => expect(h.api.completePlaidReconnect).toHaveBeenCalled());
    h.owner = "owner-b";
    await act(async () =>
      settle === "resolve"
        ? verifying.resolve({ accountId: linked.id })
        : verifying.reject(rejection(409, "Stale.")),
    );
    await waitFor(() => expect(h.dismiss).toHaveBeenCalledWith("feedback"));
    expectOnlyDismissed();
    cleanup();
    vi.clearAllMocks();
    h.owner = "owner-a";
  }
});

it("recovers a retained bank connection after reopening Accounts without exchanging consent", async () => {
  h.api.listRecoverableFinanceConnections.mockResolvedValueOnce([
    { id: "receipt", createdAt: "2026-12-11T10:00:00Z", busy: false },
  ]);
  h.api.completeFinanceAccountConnection.mockResolvedValue({ data: { status: "connected" } });
  mount(<FinanceAccountsScreen />);
  fireEvent.click(await screen.findByRole("button", { name: /Finish connecting bank/ }));
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Bank connected.", { id: "feedback" }),
  );
  expect(h.api.completeFinanceAccountConnection).toHaveBeenCalledExactlyOnceWith("receipt");
  expect(h.api.exchangePlaidToken).not.toHaveBeenCalled();
  expect(h.link.open).not.toHaveBeenCalled();
  expectResultSaidOnce();
});

it("does not describe a concurrent exchange as a refused connection", async () => {
  h.api.exchangePlaidToken.mockRejectedValue(
    new ApiClientError({
      code: "conflict",
      status: 409,
      message: "internal",
      details: { recovery: "check_connection" },
    }),
  );
  mount(<FinanceAccountsScreen />);
  await screen.findByRole("button", { name: /Everyday checking/ });
  press(/Connect a bank/);
  await finishLink("success");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Bank sign-in is already being saved. Check Accounts for its status.",
      { id: "feedback" },
    ),
  );
  expect(h.api.exchangePlaidToken).toHaveBeenCalledOnce();
  expectResultSaidOnce();
});

const receipt = { id: "attempt-12345678", createdAt: "2026-12-11T10:00:00Z", busy: false };
it("retries reading bank recovery receipts and never submits a busy receipt", async () => {
  h.api.listRecoverableFinanceConnections
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue([{ ...receipt, id: "attempt-87654321", busy: true }, receipt]);
  h.api.completeFinanceAccountConnection.mockResolvedValue({ data: { status: "needs_reauth" } });
  mount(<FinanceAccountsScreen />);
  fireEvent.click(await screen.findByRole("button", { name: "Check saved bank connections" }));
  const pending = await screen.findByRole("button", { name: /Saving bank accounts.*87654321/ });
  expect(pending).toBeDisabled();
  fireEvent.click(pending);
  expect(h.api.completeFinanceAccountConnection).not.toHaveBeenCalled();
  press(/Finish connecting bank.*12345678/);
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Check this connection before trying again.", {
      id: "feedback",
    }),
  );
  expect(h.api.completeFinanceAccountConnection).toHaveBeenCalledExactlyOnceWith(receipt.id);
  expect(h.api.exchangePlaidToken).not.toHaveBeenCalled();
  expect(h.success).not.toHaveBeenCalled();
  expectResultSaidOnce();
});

it.each([
  [rejection(409, "Connection changed."), "Couldn’t save this bank. Connection changed."],
  [rejection(422, " "), "Couldn’t save this bank."],
  [new Error("offline"), "Check Accounts before trying again."],
] as const)(
  "keeps a recovery receipt available on %s without exchanging the token again",
  async (error, copy) => {
    h.api.listRecoverableFinanceConnections.mockResolvedValue([receipt]);
    h.api.completeFinanceAccountConnection.mockRejectedValue(error);
    mount(<FinanceAccountsScreen />);
    fireEvent.click(await screen.findByRole("button", { name: /Finish connecting bank/ }));
    await waitFor(() => expect(h.error).toHaveBeenCalledWith(copy, { id: "feedback" }));
    expect(h.api.exchangePlaidToken).not.toHaveBeenCalled();
    expect(h.link.open).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Finish connecting bank/ })).toBeEnabled();
    expectResultSaidOnce();
  },
);

it("refuses an exchange without a retained consent intent", async () => {
  h.api.getPlaidLinkToken.mockResolvedValue({ linkToken: "missing-intent", intentId: null });
  mount(<FinanceAccountsScreen />);
  fireEvent.click(await screen.findByRole("button", { name: /Connect a bank/ }));
  await finishLink("success");
  expect(h.error).toHaveBeenCalledWith("Start bank sign-in again to connect this account.", {
    id: "feedback",
  });
  expect(h.api.exchangePlaidToken).not.toHaveBeenCalled();
  expectResultSaidOnce();
});

it("reports exactly one connected account and never the number of selected bank rows", async () => {
  h.api.exchangePlaidToken.mockResolvedValue([linked]);
  mount(<FinanceAccountsScreen />);
  fireEvent.click(await screen.findByRole("button", { name: /Connect a bank/ }));
  await finishLink("success");
  expect(h.success).toHaveBeenCalledWith("Connected 1 account.", { id: "feedback" });
  expectResultSaidOnce();
});

it("shows the reason for a rejected Link request without starting bank sign-in", async () => {
  h.api.getPlaidLinkToken.mockRejectedValue(rejection(422, "Check the connection first."));
  mount(<FinanceAccountsScreen />);
  fireEvent.click(await screen.findByRole("button", { name: /Connect a bank/ }));
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Couldn’t start bank sign-in. Check the connection first.",
      { id: "feedback" },
    ),
  );
  expect(h.link.open).not.toHaveBeenCalled();
  expectResultSaidOnce();
});

it.each([
  ["getPlaidStatus", false],
  ["getPlaidLinkToken", false],
  ["getPlaidLinkToken", true],
  ["exchangePlaidToken", false],
  ["exchangePlaidToken", true],
  ["completePlaidReconnect", false],
  ["completePlaidReconnect", true],
  ["completeFinanceAccountConnection", false],
  ["completeFinanceAccountConnection", true],
] as const)("drops a late %s result on sign-out (rejected %s)", async (method, failed) => {
  const reconnect = method === "completePlaidReconnect",
    recovery = method === "completeFinanceAccountConnection";
  if (reconnect) {
    h.params = { id: linked.id };
    h.api.listFinanceAccounts.mockResolvedValue(accounts([lapsed]));
  }
  if (recovery) h.api.listRecoverableFinanceConnections.mockResolvedValue([receipt]);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  h.api[method].mockImplementationOnce(async () => {
    await pending;
    if (failed) throw new Error("old session");
    return { available: true, linkToken: "old", data: { status: "connected" } };
  });
  mount(reconnect ? <FinanceAccountScreen /> : <FinanceAccountsScreen />);
  fireEvent.click(
    await screen.findByRole("button", {
      name: reconnect
        ? /Reconnect account/
        : recovery
          ? /Finish connecting bank/
          : /Connect a bank/,
    }),
  );
  if (reconnect || method === "exchangePlaidToken") await finishLink("success");
  await waitFor(() => expect(h.api[method]).toHaveBeenCalledOnce());
  h.owner = "owner-b";
  await act(async () => {
    release();
  });
  await waitFor(() => expect(h.dismiss).toHaveBeenCalledWith("feedback"));
  if (method === "getPlaidStatus" || method === "getPlaidLinkToken")
    expect(h.link.open).not.toHaveBeenCalled();
  expect(h.success).not.toHaveBeenCalled();
  expect(h.error).not.toHaveBeenCalled();
  expectResultSaidOnce();
});

it("connects a bank in nohmi from the Finances app, where the bank's own app returns", async () => {
  h.workspaceApp = "finances";
  mount(<FinanceAccountsScreen />);
  await screen.findByRole("button", { name: /Everyday checking/ });
  press("Connect a bank or card with Plaid");
  await waitFor(() => expect(h.openMainApp).toHaveBeenCalledWith("finances/accounts"));
  expect(h.api.getPlaidStatus).not.toHaveBeenCalled();
  expect(h.error).not.toHaveBeenCalled();
  h.openMainApp.mockResolvedValueOnce(false);
  press("Connect a bank or card with Plaid");
  await waitFor(() => expect(h.error).toHaveBeenCalledOnce());
});
