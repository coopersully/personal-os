// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren, ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AccountActions } from "./account-actions";
import { FinanceAccountDuplicate } from "./account-duplicate";
import { FinanceAccountEditor } from "./account-editor";
import { FinanceAccountsScreen } from "./accounts";
import { FinanceAccountScreen } from "./details";
import { onboardingFixture } from "./onboarding-fixture";

vi.mock("../../components/workspace-chrome", () => import("../../../test/workspace-chrome"));
vi.mock("../../components/alert", () => ({ Alert: { alert: h.alert } }));
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("expo-crypto", () => ({
  randomUUID: () => crypto.randomUUID(),
  CryptoDigestAlgorithm: { SHA256: "sha256" },
  digestStringAsync: async (_algorithm: string, text: string) =>
    (await import("node:crypto")).createHash("sha256").update(text).digest("hex"),
}));
const markers = vi.hoisted(() => new Map<string, string>());
vi.mock("expo-secure-store", () => ({
  getItemAsync: async (key: string) => markers.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => markers.set(key, value),
  deleteItemAsync: async (key: string) => markers.delete(key),
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: "device",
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
  owner: "owner-a",
  params: {} as Record<string, string>,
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
    recoverFinanceCreation: vi.fn(),
    listFinanceTransactions: vi.fn(),
    createFinanceAccount: vi.fn(),
    updateFinanceAccount: vi.fn(),
    syncFinanceAccount: vi.fn(),
    disconnectFinanceAccount: vi.fn(),
    deleteFinanceAccount: vi.fn(),
    getFinanceAccountDuplicatePreview: vi.fn(),
    resolveFinanceAccountDuplicate: vi.fn(),
    requestFinanceAccountRepair: vi.fn(),
    applyFinanceAccountRepair: vi.fn(),
  },
}));
vi.mock("../../components/dropdown", () => import("../../../test/dropdown"));
vi.mock("react-native", async () => {
  const { Animated, Easing, PanResponder, AccessibilityInfo } = await import("../../../test/native");
  const Box = ({ children, testID }: PropsWithChildren<{ testID?: string }>) => (
    <div data-testid={testID}>{children}</div>
  );
  return {
    Animated,
    Easing,
    PanResponder,
    AccessibilityInfo,
    StyleSheet: { create: (value: unknown) => value },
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
    Platform: { OS: "web" },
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
const manual = {
  id: "manual-1",
  name: "House fund",
  institution: "Harbor Credit Union",
  currencyCode: "USD",
  balance: 2400,
  includeInPlanning: true,
  kind: "cash",
  provider: "manual",
  ownershipType: "individual",
  ownershipShare: 1,
  synchronization,
  status: "manual",
  accountMask: null,
  lastSyncedAt: null,
  createdAt: "2026-10-01T12:00:00Z",
  updatedAt: "2026-11-01T12:00:00Z",
};
const linked = {
  ...manual,
  id: "linked-1",
  name: "Everyday checking",
  institution: "Example bank",
  provider: "plaid",
  status: "connected",
  accountMask: "1234",
  lastSyncedAt: "2026-11-12T12:00:00Z",
};
const twin = { ...linked, id: "linked-2", name: "Checking (new login)" };
const revision = "b".repeat(64);
const preview = {
  keptAccount: twin,
  redundantAccount: linked,
  keptTransactionCount: 40,
  redundantTransactionCount: 38,
  overlappingTransactionCount: 36,
  uniqueRedundantTransactionCount: 2,
  match: "provider_identity",
  revision,
};
const completed = <T,>(data: T) => ({
  outcome: "completed",
  data,
  communication: { headline: "" },
});
const rejection = (status: number) =>
  new ApiClientError({ code: "error", message: "rejected", status });
function accounts(list: unknown[], duplicates: string[][] = []) {
  return {
    accounts: list,
    totals: { cash: 0, netWorth: 0, debt: 0, investments: 0, otherAssets: 0 },
    accountSemantics: {
      possibleDuplicateGroups: duplicates.map((accountIds) => ({ accountIds })),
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
/** Presses a button of the most recent native confirmation. */
function confirm(label: string) {
  const buttons = h.alert.mock.calls.at(-1)?.[2] as { text: string; onPress?: () => void }[];
  act(() => buttons.find((button) => button.text === label)?.onPress?.());
}
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
/** A success is never written on the page, and a problem at most once: in the form or its alert. */
function expectResultSaidOnce() {
  for (const [message] of h.success.mock.calls)
    expect(screen.queryByText(String(message))).toBeNull();
  for (const said of [h.error, h.info])
    for (const [message] of said.mock.calls)
      expect(screen.queryAllByText(String(message)).length).toBeLessThan(2);
}

beforeEach(() => {
  markers.clear();
  vi.clearAllMocks();
  for (const mock of Object.values(h.api)) mock.mockReset();
  h.api.getFinanceOnboarding.mockResolvedValue(onboardingFixture());
  h.owner = "owner-a";
  h.api.recoverFinanceCreation.mockResolvedValue({ state: "unknown" });
  h.params = {};
  h.api.listFinanceAccounts.mockResolvedValue(accounts([manual, linked]));
  h.api.listFinanceTransactions.mockResolvedValue({ items: [], nextCursor: null });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("opens the manual account form from the Accounts tab", async () => {
  mount(<FinanceAccountsScreen />);
  await screen.findByRole("button", { name: /Everyday checking/ });
  press("Add account");
  expect(h.push).toHaveBeenCalledWith("/finance-account-edit");
});

it("adds a manual account only once its fields are valid", async () => {
  h.api.createFinanceAccount.mockResolvedValue({ ...manual, id: "manual-2" });
  mount(<FinanceAccountEditor />);
  await screen.findByLabelText("Name");
  expect(screen.getByRole("button", { name: /^(Save changes|Add account)$/ })).toHaveProperty(
    "disabled",
    true,
  );
  // The form says why Save is unavailable, and only the heading and the button name the action.
  expect(screen.getByText(/Name, Institution and Currency are required\./)).toBeTruthy();
  expect(screen.getAllByText("Add account").length).toBe(2);
  expect(h.screen.mock.lastCall?.[0]).toMatchObject({ title: "", headerBackVisible: false });
  type("Name", "  Travel fund ");
  type("Institution", "Harbor Credit Union");
  type("Currency", "eu");
  type("Balance", "12.345");
  expect(screen.getByRole("button", { name: /^(Save changes|Add account)$/ })).toHaveProperty(
    "disabled",
    true,
  );
  // An invalid field says what to correct instead of relying on colour.
  expect(screen.getByText("Use a three-letter code such as USD.")).toBeTruthy();
  expect(screen.getByText("Enter an amount such as 2400.00.")).toBeTruthy();
  type("Currency", "eur");
  type("Balance", "1,250.50");
  expect(screen.queryByText("Use a three-letter code such as USD.")).toBeNull();
  expect(screen.queryByText("Enter an amount such as 2400.00.")).toBeNull();
  // Every field, typed or chosen, sits in the one wrapper that lines rows up with the card.
  const rows = screen.getByTestId("padded-surface-rows");
  expect(rows.contains(screen.getByLabelText("Name"))).toBe(true);
  expect(rows.contains(screen.getByRole("button", { name: "Account type, Cash" }))).toBe(true);
  press("Account type, Cash");
  press("Investments");
  press(/^(Save changes|Add account)$/);
  await waitFor(() => expect(h.success).toHaveBeenCalledWith("Account added", { id: "feedback" }));
  expect(h.api.createFinanceAccount).toHaveBeenCalledWith({
    expectedOwnerId: "owner-a",
    idempotencyKey: expect.any(String),
    balance: 1250.5,
    currencyCode: "EUR",
    institution: "Harbor Credit Union",
    kind: "investment",
    name: "Travel fund",
    provider: "manual",
  });
  expect(h.loading).toHaveBeenCalledOnce();
  expect(h.back).toHaveBeenCalledOnce();
  expectResultSaidOnce();
});

it("keeps the draft when adding is rejected and leaves an unknown balance blank", async () => {
  h.api.createFinanceAccount.mockRejectedValue(rejection(422));
  mount(<FinanceAccountEditor />);
  await screen.findByLabelText("Name");
  type("Name", "Travel fund");
  type("Institution", "Harbor Credit Union");
  press(/^(Save changes|Add account)$/);
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Couldn’t add this account. Your draft is still here.", {
      id: "feedback",
    }),
  );
  expect(h.api.createFinanceAccount).toHaveBeenCalledWith(
    expect.objectContaining({ balance: null, currencyCode: "USD", kind: "cash" }),
  );
  expect(h.back).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Name")).toHaveProperty("value", "Travel fund");
  // A definitive rejection wrote nothing, so the retry creates without a lookup.
  const reads = h.api.listFinanceAccounts.mock.calls.length;
  h.api.createFinanceAccount.mockResolvedValue(manual);
  press(/^(Save changes|Add account)$/);
  await waitFor(() => expect(h.success).toHaveBeenCalled());
  expect(h.api.listFinanceAccounts).toHaveBeenCalledTimes(reads + 1); // refresh after success only
  expectResultSaidOnce();
});

it("does not add a second account after an uncertain result that was recorded", async () => {
  h.api.createFinanceAccount.mockRejectedValue(new Error("connection lost"));
  mount(<FinanceAccountEditor />);
  await screen.findByLabelText("Name");
  type("Name", "Travel fund");
  type("Institution", "Harbor Credit Union");
  press(/^(Save changes|Add account)$/);
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      expect.stringContaining("Couldn’t confirm the account was added."),
      { id: "feedback" },
    ),
  );
  expect(h.success).not.toHaveBeenCalled();
  // The lookup itself can fail: nothing is written while the outcome is unknown.
  h.api.recoverFinanceCreation.mockRejectedValueOnce(new Error("offline"));
  press(/^(Save changes|Add account)$/);
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Couldn’t check whether the account was added. Try again shortly.",
      { id: "feedback" },
    ),
  );
  h.api.listFinanceAccounts.mockResolvedValue(
    accounts([
      manual,
      linked,
      { ...manual, id: "manual-9", name: "Travel fund", institution: "Harbor Credit Union" },
    ]),
  );
  h.api.recoverFinanceCreation.mockResolvedValue({ state: "completed", id: "manual-9" });
  press(/^(Save changes|Add account)$/);
  await waitFor(() =>
    expect(h.info).toHaveBeenCalledWith(
      "The earlier account request completed. Nothing was added again.",
      { id: "feedback" },
    ),
  );
  expect(h.api.recoverFinanceCreation).toHaveBeenCalledWith({
    expectedOwnerId: "owner-a",
    kind: "account",
    idempotencyKey: h.api.createFinanceAccount.mock.calls[0][0].idempotencyKey,
  });

  expect(h.api.createFinanceAccount).toHaveBeenCalledOnce();
  expect(h.back).toHaveBeenCalledOnce();
});

it("matches an uncertain add by the values it was sent with after the draft is corrected", async () => {
  h.api.createFinanceAccount.mockRejectedValue(new Error("timeout"));
  mount(<FinanceAccountEditor />);
  await screen.findByLabelText("Name");
  type("Name", "Savigns");
  type("Institution", "Harbor Credit Union");
  press(/^(Save changes|Add account)$/);
  await waitFor(() => expect(h.error).toHaveBeenCalled());
  // The first attempt was recorded under the misspelt name.
  h.api.listFinanceAccounts.mockResolvedValue(
    accounts([
      manual,
      linked,
      { ...manual, id: "manual-9", name: "Savigns", institution: "Harbor Credit Union" },
    ]),
  );
  h.api.recoverFinanceCreation.mockResolvedValue({ state: "completed", id: "manual-9" });
  type("Name", "Savings");
  press(/^(Save changes|Add account)$/);
  await waitFor(() =>
    expect(h.info).toHaveBeenCalledWith(
      expect.stringContaining("The earlier account request completed"),
      expect.objectContaining({ id: "feedback" }),
    ),
  );
  expect(h.api.createFinanceAccount).toHaveBeenCalledOnce();
  expect(h.success).not.toHaveBeenCalled();
  expect(h.back).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Name")).toHaveValue("Savings");
  press("Review earlier account");
  expect(h.push).toHaveBeenCalledWith({ pathname: "/finance-account", params: { id: "manual-9" } });
  expectResultSaidOnce();
});

it("adds the corrected draft when the earlier uncertain attempt was not recorded", async () => {
  h.api.createFinanceAccount
    .mockRejectedValueOnce(new Error("timeout"))
    .mockResolvedValue({ ...manual, id: "manual-2" });
  mount(<FinanceAccountEditor />);
  await screen.findByLabelText("Name");
  type("Name", "Savigns");
  type("Institution", "Harbor Credit Union");
  press(/^(Save changes|Add account)$/);
  await waitFor(() => expect(h.error).toHaveBeenCalled());
  h.api.recoverFinanceCreation.mockResolvedValue({ state: "failed" });
  type("Name", "Savings");
  press(/^(Save changes|Add account)$/);
  await waitFor(() => expect(h.success).toHaveBeenCalledWith("Account added", { id: "feedback" }));
  expect(h.api.createFinanceAccount).toHaveBeenCalledTimes(2);
  expect(h.api.createFinanceAccount.mock.calls[1][0].name).toBe("Savings");
  expect(h.api.createFinanceAccount.mock.calls[1][0].idempotencyKey).not.toBe(
    h.api.createFinanceAccount.mock.calls[0][0].idempotencyKey,
  );
});

it("retries an unknown account creation with the exact original key", async () => {
  h.api.createFinanceAccount
    .mockRejectedValueOnce(rejection(503))
    .mockResolvedValue({ ...manual, id: "manual-2" });
  mount(<FinanceAccountEditor />);
  await screen.findByLabelText("Name");
  // An existing account with the same identity is not mistaken for the lost attempt.
  type("Name", manual.name);
  type("Institution", manual.institution);
  press(/^(Save changes|Add account)$/);
  await waitFor(() => expect(h.error).toHaveBeenCalled());
  press(/^(Save changes|Add account)$/);
  await waitFor(() => expect(h.success).toHaveBeenCalledWith("Account added", { id: "feedback" }));
  expect(h.api.createFinanceAccount).toHaveBeenCalledTimes(2);
  expect(h.api.createFinanceAccount.mock.calls[1]).toEqual(
    h.api.createFinanceAccount.mock.calls[0],
  );
});

it("renames an account against the revision that was reviewed", async () => {
  h.params = { id: linked.id };
  h.api.updateFinanceAccount.mockResolvedValue(completed({ ...linked, name: "Bills" }));
  mount(<FinanceAccountEditor />);
  expect(await screen.findByLabelText("Name")).toHaveProperty("value", linked.name);
  // A connected account's balance belongs to its institution.
  expect(screen.queryByLabelText("Balance")).toBeNull();
  expect(screen.queryByLabelText("Currency")).toBeNull();
  press("Close");
  expect(h.back).toHaveBeenCalledOnce();
  type("Name", " Bills ");
  press("Cancel");
  expect(h.alert).toHaveBeenCalledWith("Discard changes?", expect.any(String), expect.any(Array));
  confirm("Keep editing");
  expect(h.back).toHaveBeenCalledOnce();
  press(/^(Save changes|Add account)$/);
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Account updated", { id: "feedback" }),
  );
  expect(h.api.updateFinanceAccount).toHaveBeenCalledWith(linked.id, {
    name: "Bills",
    expectedUpdatedAt: linked.updatedAt,
    idempotencyKey: expect.any(String),
  });
  expect(h.back).toHaveBeenCalledTimes(2);
  expectResultSaidOnce();
});

it("updates a manual balance and closes without writing when nothing changed", async () => {
  h.params = { id: manual.id };
  h.api.updateFinanceAccount.mockResolvedValue(completed(manual));
  mount(<FinanceAccountEditor />);
  await screen.findByLabelText("Balance");
  type("Balance", "");
  type("Balance", "2400");
  press(/^(Save changes|Add account)$/);
  await waitFor(() => expect(h.info).toHaveBeenCalledWith("No changes to save", expect.anything()));
  expect(h.api.updateFinanceAccount).not.toHaveBeenCalled();
  type("Balance", "");
  press(/^(Save changes|Add account)$/);
  await waitFor(() => expect(h.success).toHaveBeenCalled());
  expect(h.api.updateFinanceAccount).toHaveBeenCalledWith(
    manual.id,
    expect.objectContaining({ balance: null }),
  );
});

it("keeps a rename draft when the account changed elsewhere", async () => {
  h.params = { id: linked.id };
  h.api.updateFinanceAccount.mockRejectedValue(rejection(409));
  mount(<FinanceAccountEditor />);
  await screen.findByLabelText("Name");
  const reads = h.api.listFinanceAccounts.mock.calls.length;
  type("Name", "Bills");
  press(/^(Save changes|Add account)$/);
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      expect.stringContaining("This account changed elsewhere."),
      { id: "feedback" },
    ),
  );
  // The conflict re-reads accounts, so reopening the editor starts from the latest revision.
  await waitFor(() => expect(h.api.listFinanceAccounts).toHaveBeenCalledTimes(reads + 1));
  expect(h.back).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Name")).toHaveProperty("value", "Bills");
  // A confirmed conflict wrote nothing, so the next attempt is a new request.
  const first = h.api.updateFinanceAccount.mock.calls[0][1].idempotencyKey;
  press(/^(Save changes|Add account)$/);
  await waitFor(() => expect(h.api.updateFinanceAccount).toHaveBeenCalledTimes(2));
  expect(h.api.updateFinanceAccount.mock.calls[1][1].idempotencyKey).not.toBe(first);
  expectResultSaidOnce();
});

it("retries an uncertain rename with the same key and reports unapplied outcomes honestly", async () => {
  h.params = { id: linked.id };
  h.api.updateFinanceAccount
    .mockRejectedValueOnce(new Error("timeout"))
    .mockResolvedValueOnce({
      outcome: "user_input_required",
      communication: { headline: "Approve this change in Finance chat" },
    })
    .mockResolvedValue({ outcome: "failed", communication: { headline: "Name already in use" } });
  mount(<FinanceAccountEditor />);
  await screen.findByLabelText("Name");
  type("Name", "Bills");
  press(/^(Save changes|Add account)$/);
  const reads = h.api.listFinanceAccounts.mock.calls.length;
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(expect.stringContaining("Couldn’t confirm the save."), {
      id: "feedback",
    }),
  );
  // An unknown outcome also re-reads accounts.
  await waitFor(() => expect(h.api.listFinanceAccounts).toHaveBeenCalledTimes(reads + 1));
  press(/^(Save changes|Add account)$/);
  await waitFor(() =>
    expect(h.info).toHaveBeenCalledWith("Approve this change in Finance chat", { id: "feedback" }),
  );
  const [first, second] = h.api.updateFinanceAccount.mock.calls;
  expect(second[1]).toEqual(first[1]);
  press(/^(Save changes|Add account)$/);
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Name already in use", { id: "feedback" }),
  );
  expect(h.success).not.toHaveBeenCalled();
  expect(h.back).not.toHaveBeenCalled();
});

it("renames a connected account whose provider balance is not a two-decimal amount", async () => {
  h.params = { id: linked.id };
  h.api.listFinanceAccounts.mockResolvedValue(accounts([{ ...linked, balance: 12.345 }]));
  h.api.updateFinanceAccount.mockResolvedValue(completed(linked));
  mount(<FinanceAccountEditor />);
  await screen.findByLabelText("Name");
  expect(screen.queryByLabelText("Balance")).toBeNull();
  type("Name", "Bills");
  press(/^(Save changes|Add account)$/);
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Account updated", { id: "feedback" }),
  );
  expect(h.api.updateFinanceAccount.mock.calls[0][1]).not.toHaveProperty("balance");
});

it("says when the account to edit is unavailable", async () => {
  h.params = { id: "missing" };
  mount(<FinanceAccountEditor />);
  expect(await screen.findByText("This account is unavailable.")).toBeTruthy();
});

it("offers only the actions that apply to a manual account", async () => {
  h.params = { id: manual.id };
  mount(<FinanceAccountScreen />);
  fireEvent.click(await screen.findByRole("button", { name: "Edit account" }));
  expect(h.push).toHaveBeenCalledWith({
    pathname: "/finance-account-edit",
    params: { id: manual.id },
  });
  expect(screen.queryByRole("button", { name: "Sync account" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Stop tracking account" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Review duplicate" })).toBeNull();
});

it("offers no repair for a bank account that has no current Plaid Item", async () => {
  h.params = { id: linked.id };
  h.api.listFinanceAccounts.mockResolvedValue(
    accounts([
      {
        ...linked,
        synchronization: {
          ...synchronization,
          failureCode: "finance_provider_item_migration_required",
          state: "blocked",
          message: "This Plaid account must be linked to an authoritative Provider Item.",
        },
      },
    ]),
  );
  mount(<FinanceAccountScreen />);
  expect(await screen.findByRole("button", { name: "Sync account" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Repair account" })).toBeNull();
});

it("shows the history gap and opens Spending for statement checks", async () => {
  h.params = { id: linked.id };
  const message = "Some transactions may be missing from August.";
  h.api.listFinanceAccounts.mockResolvedValue(
    accounts([
      {
        ...linked,
        synchronization: {
          ...synchronization,
          failureCode: "plaid_account_history_gap",
          state: "blocked",
          message,
        },
      },
    ]),
  );
  mount(<FinanceAccountScreen />);
  expect(await screen.findByText(message)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Check statements" }));
  expect(h.push).toHaveBeenCalledWith("/finances/spending");
  expect(screen.getByRole("button", { name: "Sync account" })).toBeTruthy();
});

it("syncs a connected account with one toast and refreshes its freshness", async () => {
  h.params = { id: linked.id };
  const provider = Promise.withResolvers<number>();
  h.api.syncFinanceAccount.mockReturnValueOnce(provider.promise).mockResolvedValue(0);
  mount(<FinanceAccountScreen />);
  fireEvent.click(await screen.findByRole("button", { name: "Sync account" }));
  expect(h.loading).toHaveBeenCalledWith("Syncing account…");
  // The provider handoff is pending: no second request and no early success.
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Sync account" })).toHaveProperty("disabled", true),
  );
  expect(h.success).not.toHaveBeenCalled();
  const reads = h.api.listFinanceAccounts.mock.calls.length;
  await act(async () => provider.resolve(3));
  expect(h.success).toHaveBeenCalledWith("Account synced. 3 records updated.", { id: "feedback" });
  expect(h.api.syncFinanceAccount).toHaveBeenCalledExactlyOnceWith(linked.id);
  await waitFor(() => expect(h.api.listFinanceAccounts.mock.calls.length).toBeGreaterThan(reads));
  press("Sync account");
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Account synced. Nothing new from the institution.", {
      id: "feedback",
    }),
  );
  expect(h.loading).toHaveBeenCalledTimes(2);
  expectResultSaidOnce();
});

it("starts a repair as background work with one toast and no inline result", async () => {
  h.params = { id: linked.id };
  h.api.requestFinanceAccountRepair
    .mockResolvedValueOnce({ id: "r-1", status: "queued" })
    .mockRejectedValueOnce(rejection(400))
    .mockRejectedValueOnce(new Error("timeout"));
  mount(<FinanceAccountScreen />);
  fireEvent.click(await screen.findByRole("button", { name: "Repair account" }));
  expect(h.loading).toHaveBeenCalledWith("Starting repair…");
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith(
      "Repair started. nohmi is reading the bank’s history; Ledger checks shows what it finds.",
      { id: "feedback" },
    ),
  );
  expect(h.api.requestFinanceAccountRepair).toHaveBeenCalledWith(linked.id);
  for (const expected of [
    "This account can’t be repaired now. Reconnect it if the bank asks you to sign in.",
    "Couldn’t confirm the repair started. Check Ledger checks before trying again.",
  ]) {
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Repair account" })).toHaveProperty(
        "disabled",
        false,
      ),
    );
    press("Repair account");
    await waitFor(() =>
      expect(
        [...h.success.mock.calls, ...h.error.mock.calls].map(([message]) => message),
      ).toContain(expected),
    );
  }
  expectResultSaidOnce();
});

it("separates a rejected sync from one whose outcome is unknown", async () => {
  h.params = { id: linked.id };
  h.api.syncFinanceAccount
    .mockRejectedValueOnce(rejection(409))
    .mockRejectedValueOnce(new Error("timeout"));
  mount(<FinanceAccountScreen />);
  fireEvent.click(await screen.findByRole("button", { name: "Sync account" }));
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "This account couldn’t sync. Check its status before retrying.",
      { id: "feedback" },
    ),
  );
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Sync account" })).toHaveProperty("disabled", false),
  );
  press("Sync account");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Couldn’t confirm the sync. It may still finish; check Updated before retrying.",
      { id: "feedback" },
    ),
  );
  expect(h.success).not.toHaveBeenCalled();
  expectResultSaidOnce();
});

it("withholds sync from accounts that need reconnecting or already stopped tracking", async () => {
  h.params = { id: linked.id };
  h.api.listFinanceAccounts.mockResolvedValue(accounts([{ ...linked, status: "needs_reauth" }]));
  const view = mount(<FinanceAccountScreen />);
  await screen.findByRole("button", { name: "Stop tracking account" });
  expect(screen.queryByRole("button", { name: "Sync account" })).toBeNull();
  view.unmount();
  h.api.listFinanceAccounts.mockResolvedValue(
    accounts([
      {
        ...linked,
        synchronization: { ...synchronization, failureCode: "finance_account_disconnected" },
      },
    ]),
  );
  mount(<FinanceAccountScreen />);
  await screen.findByRole("button", { name: "Edit account" });
  expect(screen.queryByRole("button", { name: "Sync account" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Stop tracking account" })).toBeNull();
});

it("stops tracking an account only after explicit confirmation", async () => {
  h.params = { id: linked.id };
  h.api.disconnectFinanceAccount.mockResolvedValue(completed(linked));
  mount(<FinanceAccountScreen />);
  fireEvent.click(await screen.findByRole("button", { name: "Stop tracking account" }));
  expect(h.alert).toHaveBeenCalledWith(
    `Stop tracking ${linked.name}?`,
    expect.stringContaining("keep its ledger history"),
    expect.any(Array),
  );
  confirm("Keep connected");
  expect(h.api.disconnectFinanceAccount).not.toHaveBeenCalled();
  expect(h.loading).not.toHaveBeenCalled();
  confirm("Stop tracking");
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Account tracking stopped. History preserved.", {
      id: "feedback",
    }),
  );
  expect(h.api.disconnectFinanceAccount).toHaveBeenCalledExactlyOnceWith(linked.id, {
    idempotencyKey: expect.any(String),
  });
  expect(h.loading).toHaveBeenCalledOnce();
  expectResultSaidOnce();
});

const droppedAccount = {
  ...linked,
  name: "Closing",
  accountMask: "2065",
  institution: "Morgan Stanley",
  balance: null,
  kind: "investment",
  status: "needs_reauth",
  synchronization: {
    ...synchronization,
    failureCode: "plaid_account_missing_from_item",
    state: "blocked",
  },
};

it("asks whether an account the bank stopped sharing is closed and records the answer", async () => {
  h.params = { id: linked.id };
  h.api.listFinanceAccounts.mockResolvedValue(accounts([droppedAccount]));
  h.api.disconnectFinanceAccount
    .mockRejectedValueOnce(new Error("timeout"))
    .mockRejectedValueOnce(rejection(409))
    .mockResolvedValueOnce({ outcome: "failed", communication: { headline: "Already closed" } })
    .mockResolvedValueOnce({ outcome: "pending", communication: { headline: "Still saving" } })
    .mockResolvedValueOnce(completed(droppedAccount));
  mount(<FinanceAccountScreen />);
  await screen.findByText("Morgan Stanley stopped sharing Closing ••2065. Is it closed?");
  expect(screen.getByText("Not shared")).toBeTruthy();
  // Reconnecting needs the iPhone build; this one says where to do it.
  expect(screen.queryByRole("button", { name: "Reconnect Closing ••2065" })).toBeNull();
  expect(screen.getByText(/To reconnect it, open nohmi on your iPhone/)).toBeTruthy();
  // The browser build's Alert does nothing, so the browser's own confirmation asks.
  const ask = vi.fn(() => false);
  vi.stubGlobal("confirm", ask);
  press("Closing ••2065 is closed");
  expect(ask).toHaveBeenCalledWith(expect.stringMatching(/^Is Closing ••2065 closed\?/));
  ask.mockReturnValue(true);
  expect(h.api.disconnectFinanceAccount).not.toHaveBeenCalled();
  const answer = async () => {
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Closing ••2065 is closed" })).toHaveProperty(
        "disabled",
        false,
      ),
    );
    press("Closing ••2065 is closed");
  };
  await answer();
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Couldn’t confirm the account was closed. Check its status before retrying.",
      { id: "feedback" },
    ),
  );
  await answer();
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Couldn’t mark this account closed. Nothing changed.", {
      id: "feedback",
    }),
  );
  await answer();
  await waitFor(() => expect(h.error).toHaveBeenCalledWith("Already closed", { id: "feedback" }));
  await answer();
  await waitFor(() => expect(h.info).toHaveBeenCalledWith("Still saving", { id: "feedback" }));
  await answer();
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Account closed. History preserved.", {
      id: "feedback",
    }),
  );
  const calls = h.api.disconnectFinanceAccount.mock.calls;
  expect(calls.every((call) => call[0] === linked.id && call[1].closed === true)).toBe(true);
  // The key is kept only while the outcome is unknown.
  expect(calls[1]?.[1].idempotencyKey).toBe(calls[0]?.[1].idempotencyKey);
  expect(calls[2]?.[1].idempotencyKey).not.toBe(calls[1]?.[1].idempotencyKey);
  expectResultSaidOnce();
});

it("drops the answer's feedback after the screen closes", async () => {
  h.params = { id: linked.id };
  vi.stubGlobal(
    "confirm",
    vi.fn(() => true),
  );
  h.api.listFinanceAccounts.mockResolvedValue(accounts([droppedAccount]));
  for (const settle of ["resolve", "reject"] as const) {
    h.dismiss.mockClear();
    const provider = Promise.withResolvers<unknown>();
    h.api.disconnectFinanceAccount.mockReturnValueOnce(provider.promise);
    const view = mount(<FinanceAccountScreen />);
    fireEvent.click(await screen.findByRole("button", { name: "Closing ••2065 is closed" }));
    view.unmount();
    await act(async () =>
      settle === "resolve"
        ? provider.resolve(completed(droppedAccount))
        : provider.reject(new Error("timeout")),
    );
    expect(h.dismiss).toHaveBeenCalledWith("feedback");
  }
  expect(h.success).not.toHaveBeenCalled();
  expect(h.error).not.toHaveBeenCalled();
});

it("lists a dropped account as a question and a closed one as not tracked", async () => {
  h.api.listFinanceAccounts.mockResolvedValue(
    accounts([
      { ...droppedAccount, kind: "cash" },
      {
        ...linked,
        id: "closed",
        name: "Old checking",
        includeInPlanning: false,
        status: "needs_reauth",
        synchronization: { ...synchronization, failureCode: "finance_account_disconnected" },
      },
    ]),
  );
  mount(<FinanceAccountsScreen />);
  await screen.findByText(/Closed or reconnect\?/);
  expect(screen.getByText(/Not tracked · Excluded from planning/)).toBeTruthy();
  expect(screen.queryByText(/Reconnect needed/)).toBeNull();
});

it("reuses the stop-tracking key until the outcome is known", async () => {
  h.params = { id: linked.id };
  h.api.disconnectFinanceAccount
    .mockRejectedValueOnce(new Error("timeout"))
    .mockResolvedValueOnce({
      outcome: "failed",
      communication: { headline: "Account already stopped" },
    })
    .mockRejectedValueOnce(rejection(409));
  mount(<FinanceAccountScreen />);
  const stop = async () => {
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Stop tracking account" })).toHaveProperty(
        "disabled",
        false,
      ),
    );
    press("Stop tracking account");
    confirm("Stop tracking");
  };
  await screen.findByRole("button", { name: "Stop tracking account" });
  await stop();
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Couldn’t confirm tracking stopped. Check the account’s status before retrying.",
      { id: "feedback" },
    ),
  );
  await stop();
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Account already stopped", { id: "feedback" }),
  );
  await stop();
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Couldn’t stop tracking this account. It is still tracked.",
      { id: "feedback" },
    ),
  );
  const keys = h.api.disconnectFinanceAccount.mock.calls.map((call) => call[1].idempotencyKey);
  expect(keys[1]).toBe(keys[0]);
  expect(keys[2]).not.toBe(keys[1]);
  expect(h.success).not.toHaveBeenCalled();
});

it("drops feedback for a sync that finishes after the screen closes", async () => {
  h.params = { id: linked.id };
  const provider = Promise.withResolvers<number>();
  h.api.syncFinanceAccount.mockReturnValue(provider.promise);
  const view = mount(<FinanceAccountScreen />);
  fireEvent.click(await screen.findByRole("button", { name: "Sync account" }));
  view.unmount();
  await act(async () => provider.resolve(1));
  expect(h.dismiss).toHaveBeenCalledWith("feedback");
  expect(h.success).not.toHaveBeenCalled();
});

it("opens duplicate review from the account actions", async () => {
  h.params = { id: linked.id };
  h.api.listFinanceAccounts.mockResolvedValue(accounts([linked, twin], [[linked.id, twin.id]]));
  mount(<FinanceAccountScreen />);
  fireEvent.click(await screen.findByRole("button", { name: "Review duplicate" }));
  expect(h.push).toHaveBeenCalledWith({
    pathname: "/finance-account-duplicate",
    params: { id: linked.id },
  });
});

it("distinguishes identical records even with matching local reference suffixes", async () => {
  const old = { ...linked, id: "old-12345678" };
  const keep = { ...linked, id: "new-12345678" };
  h.params = { id: old.id };
  h.api.listFinanceAccounts.mockResolvedValue(accounts([old, keep], [[old.id, keep.id]]));
  h.api.getFinanceAccountDuplicatePreview.mockResolvedValue(
    completed({ ...preview, redundantAccount: old, keptAccount: keep }),
  );
  mount(<FinanceAccountDuplicate />);
  await screen.findByRole("button", { name: /Record new-12345678/ });
  fireEvent.click(
    await screen.findByRole("button", { name: /Stop tracking duplicate.*Record old-12345678/ }),
  );
  expect(h.alert).toHaveBeenCalledWith(
    expect.stringContaining("record old-12345678"),
    expect.stringContaining("record new-12345678"),
    expect.any(Array),
  );
});

it("resolves a duplicate after comparing both accounts and confirming", async () => {
  h.params = { id: linked.id };
  h.api.listFinanceAccounts.mockResolvedValue(accounts([linked, twin], [[linked.id, twin.id]]));
  h.api.getFinanceAccountDuplicatePreview.mockResolvedValue(completed(preview));
  h.api.resolveFinanceAccountDuplicate.mockResolvedValue(completed(linked));
  mount(<FinanceAccountDuplicate />);
  // The only eligible account is chosen, and source freshness stays visible.
  fireEvent.click(await screen.findByRole("button", { name: /Stop tracking duplicate/ }));
  expect(h.api.getFinanceAccountDuplicatePreview).toHaveBeenCalledWith(linked.id, twin.id);
  expect(screen.getByText("Keeping")).toBeTruthy();
  expect(screen.getAllByText(/Up to date/).length).toBe(2);
  expect(screen.getByText(/matching provider details/)).toBeTruthy();
  expect(h.alert).toHaveBeenCalledWith(
    `Stop tracking ${linked.name} (record ${linked.id})?`,
    expect.stringContaining("2 transactions found only in"),
    expect.any(Array),
  );
  confirm("Keep both");
  expect(h.api.resolveFinanceAccountDuplicate).not.toHaveBeenCalled();
  confirm("Stop tracking");
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith(
      "Duplicate tracking stopped. Transaction history preserved.",
      { id: "feedback" },
    ),
  );
  expect(h.api.resolveFinanceAccountDuplicate).toHaveBeenCalledExactlyOnceWith(linked.id, {
    keepAccountId: twin.id,
    revision,
    idempotencyKey: expect.any(String),
  });
  expect(h.loading).toHaveBeenCalledOnce();
  expect(h.back).toHaveBeenCalledOnce();
  expectResultSaidOnce();
});

it("requires choosing which account to keep when several qualify", async () => {
  h.params = { id: linked.id };
  const third = { ...twin, id: "linked-3", name: "Checking (old login)" };
  h.api.listFinanceAccounts.mockResolvedValue(
    accounts([linked, twin, third], [[linked.id, twin.id, third.id]]),
  );
  h.api.getFinanceAccountDuplicatePreview.mockResolvedValue(
    completed({ ...preview, keptAccount: third, match: "possible" }),
  );
  mount(<FinanceAccountDuplicate />);
  await screen.findByText("Choose the account to keep before reviewing the comparison.");
  expect(h.api.getFinanceAccountDuplicatePreview).not.toHaveBeenCalled();
  const hint = (name: RegExp) =>
    screen.getByRole("button", { name }).getAttribute("aria-description");
  expect(hint(/Checking \(old login\)/)).toBe("Selects this as the account to keep tracking.");
  press(/Checking \(old login\)/);
  await screen.findByRole("button", { name: /Stop tracking duplicate/ });
  // The chosen row announces its selection; the other still offers to be chosen.
  expect(hint(/Checking \(old login\)/)).toBe("Selected as the account to keep tracking.");
  expect(hint(/Checking \(new login\)/)).toBe("Selects this as the account to keep tracking.");
  expect(h.api.getFinanceAccountDuplicatePreview).toHaveBeenCalledWith(linked.id, third.id);
  expect(screen.getByText(/may be duplicates/)).toBeTruthy();
});

it("reloads the comparison when the accounts changed before resolution", async () => {
  h.params = { id: linked.id };
  h.api.listFinanceAccounts.mockResolvedValue(accounts([linked, twin], [[linked.id, twin.id]]));
  h.api.getFinanceAccountDuplicatePreview
    .mockResolvedValueOnce(completed(preview))
    .mockResolvedValue(completed({ ...preview, revision: "c".repeat(64) }));
  h.api.resolveFinanceAccountDuplicate
    .mockRejectedValueOnce(rejection(409))
    .mockResolvedValue(completed(linked));
  mount(<FinanceAccountDuplicate />);
  fireEvent.click(await screen.findByRole("button", { name: /Stop tracking duplicate/ }));
  confirm("Stop tracking");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "These accounts changed, so nothing was stopped. Review the refreshed comparison.",
      { id: "feedback" },
    ),
  );
  expect(h.back).not.toHaveBeenCalled();
  await waitFor(() => expect(h.api.getFinanceAccountDuplicatePreview).toHaveBeenCalledTimes(2));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: /Stop tracking duplicate/ })).toHaveProperty(
      "disabled",
      false,
    ),
  );
  press(/Stop tracking duplicate/);
  confirm("Stop tracking");
  await waitFor(() => expect(h.success).toHaveBeenCalled());
  const [first, second] = h.api.resolveFinanceAccountDuplicate.mock.calls;
  expect(second[1].revision).toBe("c".repeat(64));
  expect(second[1].idempotencyKey).not.toBe(first[1].idempotencyKey);
  expectResultSaidOnce();
});

it("keeps the changed-accounts message for a conflict and words singular counts correctly", async () => {
  h.params = { id: linked.id };
  h.api.listFinanceAccounts.mockResolvedValue(accounts([linked, twin], [[linked.id, twin.id]]));
  h.api.getFinanceAccountDuplicatePreview.mockResolvedValue(
    completed({ ...preview, uniqueRedundantTransactionCount: 1 }),
  );
  h.api.resolveFinanceAccountDuplicate.mockRejectedValue(rejection(403));
  mount(<FinanceAccountDuplicate />);
  fireEvent.click(await screen.findByRole("button", { name: /Stop tracking duplicate/ }));
  expect(h.alert).toHaveBeenCalledWith(
    `Stop tracking ${linked.name} (record ${linked.id})?`,
    expect.stringContaining(`1 transaction found only in ${linked.name} leaves planning.`),
    expect.any(Array),
  );
  confirm("Stop tracking");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Couldn’t stop tracking this duplicate. Nothing was stopped.",
      { id: "feedback" },
    ),
  );
  expect(h.back).not.toHaveBeenCalled();
  expectResultSaidOnce();
});

it("retries an uncertain duplicate resolution with the same key", async () => {
  h.params = { id: linked.id };
  h.api.listFinanceAccounts.mockResolvedValue(accounts([linked, twin], [[linked.id, twin.id]]));
  h.api.getFinanceAccountDuplicatePreview.mockResolvedValue(completed(preview));
  h.api.resolveFinanceAccountDuplicate
    .mockRejectedValueOnce(new Error("timeout"))
    .mockResolvedValue({ outcome: "failed", communication: { headline: "Already resolved" } });
  mount(<FinanceAccountDuplicate />);
  fireEvent.click(await screen.findByRole("button", { name: /Stop tracking duplicate/ }));
  confirm("Stop tracking");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Couldn’t confirm tracking stopped. Check both accounts before retrying.",
      { id: "feedback" },
    ),
  );
  await waitFor(() =>
    expect(screen.getByRole("button", { name: /Stop tracking duplicate/ })).toHaveProperty(
      "disabled",
      false,
    ),
  );
  press(/Stop tracking duplicate/);
  confirm("Stop tracking");
  await waitFor(() => expect(h.error).toHaveBeenCalledWith("Already resolved", { id: "feedback" }));
  const [first, second] = h.api.resolveFinanceAccountDuplicate.mock.calls;
  expect(second[1]).toEqual(first[1]);
  expect(h.success).not.toHaveBeenCalled();
  expect(h.back).not.toHaveBeenCalled();
});

it("explains why a duplicate cannot be resolved yet", async () => {
  h.params = { id: linked.id };
  h.api.listFinanceAccounts.mockResolvedValue(
    accounts(
      [linked, { ...twin, synchronization: { ...synchronization, state: "stale" } }],
      [[linked.id, twin.id]],
    ),
  );
  const view = mount(<FinanceAccountDuplicate />);
  await screen.findByText(/A connected account with current synchronization is required/);
  expect(screen.queryByRole("button", { name: /Stop tracking duplicate/ })).toBeNull();
  view.unmount();
  h.api.listFinanceAccounts.mockResolvedValue(accounts([linked, twin], [[linked.id, twin.id]]));
  h.api.getFinanceAccountDuplicatePreview.mockResolvedValue({
    outcome: "failed",
    data: null,
    communication: { headline: "These accounts are no longer comparable" },
  });
  const unavailable = mount(<FinanceAccountDuplicate />);
  await screen.findByText("These accounts are no longer comparable");
  expect(screen.queryByRole("button", { name: /Stop tracking duplicate/ })).toBeNull();
  unavailable.unmount();
  h.api.listFinanceAccounts.mockResolvedValue(accounts([linked, twin]));
  mount(<FinanceAccountDuplicate />);
  await screen.findByText(`${linked.name} no longer has a possible duplicate.`);
});

it("offers CSV import only on an account whose provider has a CSV export", async () => {
  const venmo = { ...manual, id: "00000000-0000-4000-8000-0000000000c5", provider: "venmo" };
  h.params = { id: venmo.id };
  h.api.listFinanceAccounts.mockResolvedValue(accounts([venmo, manual]));
  const view = mount(<FinanceAccountScreen />);
  fireEvent.click(await screen.findByRole("button", { name: "Import CSV" }));
  expect(h.push).toHaveBeenCalledWith({
    pathname: "/finance-import",
    params: { accountId: venmo.id },
  });
  view.unmount();
  h.params = { id: manual.id };
  mount(<FinanceAccountScreen />);
  await screen.findByRole("button", { name: "Edit account" });
  expect(screen.queryByRole("button", { name: "Import CSV" })).toBeNull();
});

it("adds an account for a service's CSV exports, so an import has somewhere to go", async () => {
  h.api.createFinanceAccount.mockResolvedValue({ ...manual, id: "venmo-1", provider: "venmo" });
  mount(<FinanceAccountEditor />);
  await screen.findByLabelText("Name");
  expect(screen.getByRole("button", { name: "Records from, Entered by hand" })).toBeTruthy();
  expect(
    screen.getByText(/a CSV can only be imported into an account of the same service/),
  ).toBeTruthy();
  type("Name", "Venmo");
  type("Institution", "Venmo");
  press("Records from, Entered by hand");
  press("Venmo CSV exports");
  expect(
    screen.getByText(/Use Import CSV in this account’s actions to import Venmo exports/),
  ).toBeTruthy();
  press(/^(Save changes|Add account)$/);
  await waitFor(() => expect(h.success).toHaveBeenCalledWith("Account added", { id: "feedback" }));
  expect(h.api.createFinanceAccount).toHaveBeenCalledWith({
    expectedOwnerId: "owner-a",
    idempotencyKey: expect.any(String),
    balance: null,
    currencyCode: null,
    institution: "Venmo",
    kind: "cash",
    name: "Venmo",
    provider: "venmo",
  });
  expectResultSaidOnce();
});

it("looks for an unconfirmed service account under the service it was sent with", async () => {
  h.api.createFinanceAccount.mockRejectedValueOnce(new Error("offline"));
  mount(<FinanceAccountEditor />);
  await screen.findByLabelText("Name");
  type("Name", "Venmo");
  type("Institution", "Venmo");
  press("Records from, Entered by hand");
  press("Venmo CSV exports");
  press(/^(Save changes|Add account)$/);
  await waitFor(() => expect(h.error).toHaveBeenCalled());
  // A manual account of the same name is not the earlier attempt; the Venmo one is.
  h.api.listFinanceAccounts.mockResolvedValue(
    accounts([
      manual,
      { ...manual, id: "other", name: "Venmo", institution: "Venmo", provider: "manual" },
      { ...manual, id: "venmo-1", name: "Venmo", institution: "Venmo", provider: "venmo" },
    ]),
  );
  h.api.recoverFinanceCreation.mockResolvedValue({ state: "completed", id: "venmo-1" });
  press(/^(Save changes|Add account)$/);
  await waitFor(() =>
    expect(h.info).toHaveBeenCalledWith(
      "The earlier account request completed. Nothing was added again.",
      { id: "feedback" },
    ),
  );
  expect(h.api.createFinanceAccount).toHaveBeenCalledTimes(1);
});

it("lets the owner identify a legacy export currency against the displayed account revision", async () => {
  const wallet = {
    ...manual,
    id: "00000000-0000-4000-8000-0000000000c2",
    provider: "venmo",
    currencyCode: null,
  };
  h.params = { id: wallet.id };
  h.api.listFinanceAccounts.mockResolvedValue(accounts([wallet]));
  h.api.updateFinanceAccount.mockResolvedValue(completed({ ...wallet, currencyCode: "USD" }));
  mount(<FinanceAccountEditor />);
  await screen.findByLabelText("Currency");
  type("Currency", "usd");
  press(/^(Save changes|Add account)$/);
  await waitFor(() =>
    expect(h.api.updateFinanceAccount).toHaveBeenCalledWith(
      wallet.id,
      expect.objectContaining({ currencyCode: "USD", expectedUpdatedAt: wallet.updatedAt }),
    ),
  );
});

it("does not call a CSV account's balance an institution's", async () => {
  const venmo = { ...manual, id: "00000000-0000-4000-8000-0000000000c6", provider: "venmo" };
  h.params = { id: venmo.id };
  h.api.listFinanceAccounts.mockResolvedValue(accounts([venmo]));
  mount(<FinanceAccountEditor />);
  expect(await screen.findByText(/takes CSV imports from its service/)).toBeTruthy();
  expect(screen.queryByLabelText("Balance")).toBeNull();
});

it("presents a CSV account as kept by hand, never as needing a reconnect", async () => {
  const venmo = {
    ...manual,
    id: "00000000-0000-4000-8000-0000000000c7",
    name: "Venmo wallet",
    institution: "Venmo",
    provider: "venmo",
    // Legacy snapshots used a bank connection status for CSV accounts.
    status: "needs_reauth",
    balance: null,
    lastSyncedAt: null,
  };
  h.api.listFinanceAccounts.mockResolvedValue(accounts([venmo]));
  const list = mount(<FinanceAccountsScreen />);
  const row = await screen.findByRole("button", { name: /Venmo wallet/ });
  expect(row.textContent).toContain("CSV imports");
  expect(row.textContent).toContain("Not set");
  expect(row.textContent).not.toContain("Reconnect needed");
  expect(row.textContent).not.toContain("Unavailable");
  list.unmount();
  h.params = { id: venmo.id };
  const page = mount(<FinanceAccountScreen />);
  expect(await screen.findByText("Venmo CSV imports")).toBeTruthy();
  expect(screen.getByText("Added by CSV import")).toBeTruthy();
  expect(screen.getByText("Not set")).toBeTruthy();
  for (const absent of ["Reconnect needed", "Not synced", "Status", "Updated", "Unavailable"])
    expect(screen.queryByText(absent)).toBeNull();
  page.unmount();
  // A balance that was entered is shown as usual.
  h.api.listFinanceAccounts.mockResolvedValue(
    accounts([{ ...venmo, balance: 42.17, currencyCode: "USD" }]),
  );
  mount(<FinanceAccountScreen />);
  expect(await screen.findByText("$42.17")).toBeTruthy();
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

it("shows an unsynced duplicate without a number and says when nothing leaves planning", async () => {
  h.params = { id: linked.id };
  const stale = {
    ...linked,
    accountMask: null,
    lastSyncedAt: null,
    synchronization: { ...synchronization, state: "failed" },
  };
  h.api.listFinanceAccounts.mockResolvedValue(accounts([stale, twin], [[linked.id, twin.id]]));
  h.api.getFinanceAccountDuplicatePreview.mockResolvedValue(
    completed({ ...preview, redundantAccount: stale, uniqueRedundantTransactionCount: 0 }),
  );
  mount(<FinanceAccountDuplicate />);
  await screen.findByRole("button", { name: /Stop tracking duplicate/ });
  expect(screen.getByText(/^Example bank · Record .* · Account number unavailable$/)).toBeTruthy();
  expect(screen.getByText(/^never · /)).toBeTruthy();
  expect(screen.getByText(new RegExp(`^Only in ${linked.name} · Record `))).toBeTruthy();
  expect(screen.getAllByText("0").length).toBeGreaterThan(0);
});

it("says when a duplicate resolution needs review and keeps the page", async () => {
  h.params = { id: linked.id };
  h.api.listFinanceAccounts.mockResolvedValue(accounts([linked, twin], [[linked.id, twin.id]]));
  h.api.getFinanceAccountDuplicatePreview.mockResolvedValue(completed(preview));
  h.api.resolveFinanceAccountDuplicate.mockResolvedValue({
    outcome: "needs_review",
    communication: { headline: "Waiting for the bank to finish syncing." },
  });
  mount(<FinanceAccountDuplicate />);
  fireEvent.click(await screen.findByRole("button", { name: /Stop tracking duplicate/ }));
  confirm("Stop tracking");
  await waitFor(() =>
    expect(h.info).toHaveBeenCalledWith("Waiting for the bank to finish syncing.", {
      id: "feedback",
    }),
  );
  expect(h.back).not.toHaveBeenCalled();
  expectResultSaidOnce();
});

it("only dismisses its toast when a duplicate resolution lands after the page closed", async () => {
  h.params = { id: linked.id };
  h.api.listFinanceAccounts.mockResolvedValue(accounts([linked, twin], [[linked.id, twin.id]]));
  h.api.getFinanceAccountDuplicatePreview.mockResolvedValue(completed(preview));
  for (const settle of ["resolve", "reject"] as const) {
    const resolving = deferred<unknown>();
    h.api.resolveFinanceAccountDuplicate.mockReturnValueOnce(resolving.promise);
    const view = mount(<FinanceAccountDuplicate />);
    fireEvent.click(await screen.findByRole("button", { name: /Stop tracking duplicate/ }));
    confirm("Stop tracking");
    await waitFor(() => expect(h.api.resolveFinanceAccountDuplicate).toHaveBeenCalled());
    view.unmount();
    await act(async () =>
      settle === "resolve"
        ? resolving.resolve(completed(linked))
        : resolving.reject(rejection(500)),
    );
    expect(h.dismiss).toHaveBeenCalledWith("feedback");
    expect(h.success).not.toHaveBeenCalled();
    expect(h.error).not.toHaveBeenCalled();
    expect(h.back).not.toHaveBeenCalled();
    vi.clearAllMocks();
    h.api.resolveFinanceAccountDuplicate.mockReset();
  }
});

it("sends a changed institution and type, and keeps the draft when the save is refused", async () => {
  h.params = { id: manual.id };
  h.api.updateFinanceAccount
    .mockRejectedValueOnce(rejection(422))
    .mockResolvedValueOnce(completed(manual));
  mount(<FinanceAccountEditor />);
  await screen.findByLabelText("Institution");
  type("Institution", " Harbor Bank ");
  press("Account type, Cash");
  press("Investments");
  press(/^(Save changes|Add account)$/);
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Couldn’t save this account. Your draft is still here.", {
      id: "feedback",
    }),
  );
  expect(screen.getByLabelText("Institution")).toHaveProperty("value", " Harbor Bank ");
  press(/^(Save changes|Add account)$/);
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Account updated", { id: "feedback" }),
  );
  const [first, retry] = h.api.updateFinanceAccount.mock.calls.map(([, input]) => input);
  expect(first).toMatchObject({ institution: "Harbor Bank", kind: "investment" });
  // A refused save wrote nothing, so the retry is a new attempt.
  expect(retry.idempotencyKey).not.toBe(first.idempotencyKey);
  expectResultSaidOnce();
});

it("only dismisses an account save or add that lands after the editor closed", async () => {
  for (const [id, call, settle] of [
    [manual.id, h.api.updateFinanceAccount, "resolve"],
    [manual.id, h.api.updateFinanceAccount, "reject"],
    [undefined, h.api.createFinanceAccount, "resolve"],
    [undefined, h.api.createFinanceAccount, "reject"],
  ] as const) {
    h.params = id ? { id } : {};
    const pending = deferred<unknown>();
    call.mockReturnValueOnce(pending.promise);
    const view = mount(<FinanceAccountEditor />);
    await screen.findByLabelText("Name");
    type("Name", "Renamed fund");
    type("Institution", "Harbor Credit Union");
    press(/^(Save changes|Add account)$/);
    await waitFor(() => expect(call).toHaveBeenCalled());
    view.unmount();
    await act(async () =>
      settle === "resolve" ? pending.resolve(completed(manual)) : pending.reject(new Error("x")),
    );
    expect(h.dismiss).toHaveBeenCalledWith("feedback");
    expect(h.success).not.toHaveBeenCalled();
    expect(h.error).not.toHaveBeenCalled();
    expect(h.back).not.toHaveBeenCalled();
    vi.clearAllMocks();
  }
});

it("keeps uncertain account creation blocked when the lookup fails and allows discarding the draft", async () => {
  h.api.createFinanceAccount.mockRejectedValue(new Error("timeout"));
  mount(<FinanceAccountEditor />);
  await screen.findByLabelText("Name");
  type("Name", "Reserve");
  type("Institution", "Bank");
  press(/^(Save changes|Add account)$/);
  await waitFor(() => expect(h.error).toHaveBeenCalledOnce());
  h.api.recoverFinanceCreation.mockRejectedValueOnce(new Error("offline"));
  press(/^(Save changes|Add account)$/);
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Couldn’t check whether the account was added. Try again shortly.",
      { id: "feedback" },
    ),
  );
  expect(h.api.createFinanceAccount).toHaveBeenCalledOnce();
  expect(screen.getByLabelText("Name")).toHaveValue("Reserve");
  expect(h.back).not.toHaveBeenCalled();
  press("Cancel");
  confirm("Discard");
  expect(h.back).toHaveBeenCalledOnce();
  expectResultSaidOnce();
});

it("keeps an institution and account type correction editable after a definitive refusal", async () => {
  h.params = { id: manual.id };
  h.api.updateFinanceAccount
    .mockRejectedValueOnce(rejection(422))
    .mockResolvedValueOnce(completed(manual));
  mount(<FinanceAccountEditor />);
  await screen.findByLabelText("Institution");
  type("Institution", " New broker ");
  press("Account type, Cash");
  press("Investments");
  press(/^(Save changes|Add account)$/);
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Couldn’t save this account. Your draft is still here.", {
      id: "feedback",
    }),
  );
  expect(h.back).not.toHaveBeenCalled();
  press(/^(Save changes|Add account)$/);
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Account updated", { id: "feedback" }),
  );
  const [initial, next] = h.api.updateFinanceAccount.mock.calls;
  expect(next[1]).toEqual({
    institution: "New broker",
    kind: "investment",
    expectedUpdatedAt: manual.updatedAt,
    idempotencyKey: expect.any(String),
  });
  expect(initial[1].idempotencyKey).not.toBe(next[1].idempotencyKey);
  expectResultSaidOnce();
});

it.each([
  "create",
  "create refusal",
  "edit",
  "edit refusal",
  "edit refresh",
  "retry lookup",
] as const)("drops account feedback after leaving during %s", async (stage) => {
  const edit = stage.startsWith("edit");
  if (edit) h.params = { id: manual.id };
  const ui = mount(<FinanceAccountEditor />);
  await screen.findByLabelText("Name");
  type("Name", "Travel");
  if (!edit) type("Institution", "Harbor");
  if (stage === "retry lookup") {
    h.api.createFinanceAccount.mockRejectedValueOnce(new Error("unconfirmed"));
    press(/^(Save changes|Add account)$/);
    await waitFor(() => expect(h.error).toHaveBeenCalledOnce());
    h.error.mockClear();
  }
  const read = stage === "edit refresh" || stage === "retry lookup";
  if (stage === "edit refresh") h.api.updateFinanceAccount.mockResolvedValue(completed(manual));
  const method =
    stage === "retry lookup"
      ? h.api.recoverFinanceCreation
      : read
        ? h.api.listFinanceAccounts
        : edit
          ? h.api.updateFinanceAccount
          : h.api.createFinanceAccount;
  let release!: () => void;
  const result = new Promise<void>((resolve) => {
    release = resolve;
  });
  method.mockClear().mockImplementationOnce(async () => {
    await result;
    if (stage.endsWith("refusal")) throw rejection(422);
    return read ? accounts([manual]) : completed(manual);
  });
  press(/^(Save changes|Add account)$/);
  await waitFor(() => expect(method).toHaveBeenCalledOnce());
  ui.unmount();
  await act(async () => {
    release();
  });
  await waitFor(() => expect(h.dismiss).toHaveBeenCalledWith("feedback"));
  expect(h.success).not.toHaveBeenCalled();
  expect(h.error).not.toHaveBeenCalled();
  expect(h.back).not.toHaveBeenCalled();
  if (stage === "retry lookup") expect(h.api.createFinanceAccount).toHaveBeenCalledOnce();
});

it("keeps a zero-loss duplicate awaiting review when the older account has never synced", async () => {
  const older = {
    ...linked,
    accountMask: null,
    lastSyncedAt: null,
    synchronization: { ...synchronization, state: "stale" },
  };
  const kept = { ...twin, accountMask: null };
  h.params = { id: older.id };
  h.api.listFinanceAccounts.mockResolvedValue(accounts([older, kept], [[older.id, kept.id]]));
  h.api.getFinanceAccountDuplicatePreview.mockResolvedValue(
    completed({
      ...preview,
      keptAccount: kept,
      redundantAccount: older,
      uniqueRedundantTransactionCount: 0,
      overlappingTransactionCount: 38,
    }),
  );
  h.api.resolveFinanceAccountDuplicate.mockResolvedValue({
    outcome: "pending_review",
    communication: { headline: "Waiting on approval." },
  });
  mount(<FinanceAccountDuplicate />);
  fireEvent.click(await screen.findByRole("button", { name: /Stop tracking duplicate/ }));
  expect(screen.getAllByText(/Account number unavailable/)).toHaveLength(2);
  expect(screen.getByText(/never ·/)).toBeTruthy();
  expect(h.alert).toHaveBeenCalledWith(
    expect.any(String),
    expect.stringContaining("0 transactions found only in"),
    expect.any(Array),
  );
  confirm("Stop tracking");
  await waitFor(() =>
    expect(h.info).toHaveBeenCalledWith("Waiting on approval.", { id: "feedback" }),
  );
  expect(h.success).not.toHaveBeenCalled();
  expect(h.back).not.toHaveBeenCalled();
  expectResultSaidOnce();
});

it.each(["resolve", "reject", "refresh"] as const)(
  "drops duplicate feedback on leaving during %s",
  async (stage) => {
    h.params = { id: linked.id };
    h.api.listFinanceAccounts.mockResolvedValue(accounts([linked, twin], [[linked.id, twin.id]]));
    h.api.getFinanceAccountDuplicatePreview.mockResolvedValue(completed(preview));
    const ui = mount(<FinanceAccountDuplicate />);
    fireEvent.click(await screen.findByRole("button", { name: /Stop tracking duplicate/ }));
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    const method =
      stage === "refresh" ? h.api.listFinanceAccounts : h.api.resolveFinanceAccountDuplicate;
    h.api.resolveFinanceAccountDuplicate.mockResolvedValue(completed(linked));
    method.mockClear().mockImplementationOnce(async () => {
      await pending;
      if (stage === "reject") throw rejection(409);
      return stage === "refresh" ? accounts([twin]) : completed(linked);
    });
    confirm("Stop tracking");
    await waitFor(() => expect(method).toHaveBeenCalledOnce());
    ui.unmount();
    await act(async () => {
      release();
    });
    await waitFor(() => expect(h.dismiss).toHaveBeenCalledWith("feedback"));
    expect(h.success).not.toHaveBeenCalled();
    expect(h.error).not.toHaveBeenCalled();
    expect(h.back).not.toHaveBeenCalled();
  },
);

async function interruptedAccount() {
  h.api.createFinanceAccount.mockRejectedValueOnce(new Error("timeout"));
  const ui = mount(<FinanceAccountEditor />);
  await screen.findByLabelText("Name");
  type("Name", manual.name);
  type("Institution", manual.institution);
  type("Balance", "2400");
  type("Currency", "USD");
  press(/^(Save changes|Add account)$/);
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(expect.stringContaining("Couldn’t confirm the account"), {
      id: "feedback",
    }),
  );
  return { ui, key: h.api.createFinanceAccount.mock.calls[0][0].idempotencyKey as string };
}

it.each([
  ["Balance", () => type("Balance", "2900")],
  ["Institution", () => type("Institution", "Another bank")],
  ["Currency", () => type("Currency", "CAD")],
  [
    "Account type",
    () => {
      press("Account type, Cash");
      press("Investments");
    },
  ],
  [
    "Provider",
    () => {
      press("Records from, Entered by hand");
      press("PayPal CSV exports");
    },
  ],
] as const)(
  "retains a %s correction and reconciles only the exact original account receipt after restarting",
  async (field, edit) => {
    const { ui, key } = await interruptedAccount();
    ui.unmount();
    const [[slot, raw]] = Array.from(markers);
    expect(slot).toMatch(/^finance-create-v1\.[a-f0-9]{64}$/);
    expect(JSON.parse(raw)).toEqual({ key, digest: expect.stringMatching(/^[a-f0-9]{64}$/) });
    h.api.listFinanceAccounts.mockResolvedValue(
      accounts([manual, { ...manual, id: "decoy" }, { ...manual, id: "exact" }]),
    );
    h.api.recoverFinanceCreation.mockResolvedValue({ state: "completed", id: "exact" });
    mount(<FinanceAccountEditor />);
    await screen.findByLabelText("Name");
    type("Name", manual.name);
    type("Institution", manual.institution);
    type("Balance", "2400");
    type("Currency", "USD");
    edit();
    press(/^(Save changes|Add account)$/);
    await waitFor(() =>
      expect(h.info).toHaveBeenCalledWith(
        expect.stringContaining("Review it before adding a separate account"),
        expect.objectContaining({ id: "feedback" }),
      ),
    );
    expect(h.api.recoverFinanceCreation).toHaveBeenCalledWith({
      expectedOwnerId: "owner-a",
      kind: "account",
      idempotencyKey: key,
    });
    if (field === "Balance") expect(screen.getByLabelText("Balance")).toHaveValue("2900");
    press("Review earlier account");
    expect(h.push).toHaveBeenCalledWith({ pathname: "/finance-account", params: { id: "exact" } });
    press(/^(Save changes|Add account)$/);
    await waitFor(() => expect(h.info).toHaveBeenCalledTimes(2));
    expect(h.api.createFinanceAccount).toHaveBeenCalledOnce();
    expect(h.api.updateFinanceAccount).not.toHaveBeenCalled();
    expect(h.success).not.toHaveBeenCalled();
    expect(h.back).not.toHaveBeenCalled();
    expectResultSaidOnce();
  },
);

it("leaves the first owner's receipt untouched across sign-out and a second owner's creation", async () => {
  const { ui, key } = await interruptedAccount();
  ui.unmount();
  h.owner = "another-owner";
  h.api.createFinanceAccount.mockResolvedValueOnce(manual);
  mount(<FinanceAccountEditor />);
  await screen.findByLabelText("Name");
  type("Name", manual.name);
  type("Institution", manual.institution);
  press(/^(Save changes|Add account)$/);
  await waitFor(() => expect(h.success).toHaveBeenCalledWith("Account added", { id: "feedback" }));
  expect(h.api.recoverFinanceCreation).not.toHaveBeenCalled();
  expect(h.api.createFinanceAccount.mock.calls[1][0].idempotencyKey).not.toBe(key);
  expect(Array.from(markers.values()).map((raw) => JSON.parse(raw).key)).toEqual([key]);
  expectResultSaidOnce();
});

it("rechecks an unconfirmed changed payload before sending it under the same key", async () => {
  const { key } = await interruptedAccount();
  type("Balance", "2900");
  press(/^(Save changes|Add account)$/);
  await waitFor(() => expect(h.info).toHaveBeenCalledOnce());
  const choice = h.info.mock.calls[0][1].action;
  expect(choice.label).toBe("Try this version");
  expect(h.api.createFinanceAccount).toHaveBeenCalledOnce();
  h.api.createFinanceAccount.mockResolvedValueOnce({ ...manual, balance: 2900 });
  await act(async () => choice.onClick());
  await waitFor(() => expect(h.success).toHaveBeenCalledWith("Account added", { id: "feedback" }));
  expect(h.api.recoverFinanceCreation).toHaveBeenCalledTimes(2);
  expect(h.api.createFinanceAccount).toHaveBeenLastCalledWith(
    expect.objectContaining({ idempotencyKey: key, balance: 2900 }),
  );
  expect(markers.size).toBe(0);
  expectResultSaidOnce();
});

it.each([rejection(409), new Error("lost second reply")])(
  "does not attribute a completed receipt to either racing balance after %s",
  async (error) => {
    const { key } = await interruptedAccount();
    type("Balance", "2900");
    press(/^(Save changes|Add account)$/);
    await waitFor(() => expect(h.info).toHaveBeenCalledOnce());
    h.api.recoverFinanceCreation
      .mockResolvedValueOnce({ state: "unknown" })
      .mockResolvedValue({ state: "completed", id: "winner" });
    h.api.createFinanceAccount.mockRejectedValueOnce(error);
    await act(async () => h.info.mock.calls[0][1].action.onClick());
    if (error instanceof ApiClientError)
      await waitFor(() => expect(h.info).toHaveBeenCalledTimes(2));
    else await waitFor(() => expect(h.error).toHaveBeenCalledTimes(2));
    expect(h.api.createFinanceAccount).toHaveBeenLastCalledWith(
      expect.objectContaining({ idempotencyKey: key, balance: 2900 }),
    );
    type("Balance", "2400");
    press(/^(Save changes|Add account)$/);
    await waitFor(() =>
      expect(h.info).toHaveBeenCalledWith(
        expect.stringContaining("Review it before adding a separate account"),
        expect.anything(),
      ),
    );
    expect(screen.getByLabelText("Balance")).toHaveValue("2400");
    expect(h.back).not.toHaveBeenCalled();
    expect(h.success).not.toHaveBeenCalled();
    expect(h.api.createFinanceAccount).toHaveBeenCalledTimes(2);
    expectResultSaidOnce();
  },
);

it("does not replay a pending creation or use an old action after receipt status changes", async () => {
  await interruptedAccount();
  type("Balance", "2900");
  press(/^(Save changes|Add account)$/);
  await waitFor(() => expect(h.info).toHaveBeenCalledOnce());
  const choice = h.info.mock.calls[0][1].action;
  h.api.recoverFinanceCreation
    .mockResolvedValueOnce({ state: "pending" })
    .mockResolvedValue({ state: "completed", id: "finished" });
  await act(async () => choice.onClick());
  await waitFor(() =>
    expect(h.info).toHaveBeenCalledWith(expect.stringContaining("still pending"), {
      id: "feedback",
    }),
  );
  await act(async () => choice.onClick());
  await waitFor(() =>
    expect(h.info).toHaveBeenCalledWith(
      expect.stringContaining("Review it before adding a separate account"),
      expect.anything(),
    ),
  );
  expect(h.api.createFinanceAccount).toHaveBeenCalledOnce();
  expect(h.success).not.toHaveBeenCalled();
  expect(h.back).not.toHaveBeenCalled();
  expectResultSaidOnce();
});

it("keeps the same key until a response or receipt identifies an account", async () => {
  h.api.createFinanceAccount.mockResolvedValueOnce({});
  mount(<FinanceAccountEditor />);
  await screen.findByLabelText("Name");
  type("Name", manual.name);
  type("Institution", manual.institution);
  press(/^(Save changes|Add account)$/);
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(expect.stringContaining("Couldn’t confirm the account"), {
      id: "feedback",
    }),
  );
  const key = h.api.createFinanceAccount.mock.calls[0][0].idempotencyKey;
  h.api.recoverFinanceCreation
    .mockResolvedValueOnce({ state: "completed", id: " " })
    .mockResolvedValue({ state: "completed", id: manual.id });
  press(/^(Save changes|Add account)$/);
  await waitFor(() => expect(h.error).toHaveBeenCalledTimes(2));
  expect(h.back).not.toHaveBeenCalled();
  expect(h.success).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Name")).toHaveValue(manual.name);
  press(/^(Save changes|Add account)$/);
  await waitFor(() => expect(h.back).toHaveBeenCalledOnce());
  expect(h.api.recoverFinanceCreation.mock.calls).toEqual([
    [{ kind: "account", expectedOwnerId: "owner-a", idempotencyKey: key }],
    [{ kind: "account", expectedOwnerId: "owner-a", idempotencyKey: key }],
  ]);
  expect(h.api.createFinanceAccount).toHaveBeenCalledOnce();
  expectResultSaidOnce();
});

it("does not discard a lost request on a rejection of the retry", async () => {
  const { key } = await interruptedAccount();
  h.api.createFinanceAccount.mockRejectedValueOnce(rejection(422));
  press(/^(Save changes|Add account)$/);
  await waitFor(() => expect(h.error).toHaveBeenCalledTimes(2));
  expect(h.api.createFinanceAccount.mock.calls[1][0].idempotencyKey).toBe(key);
  h.api.recoverFinanceCreation.mockResolvedValueOnce({ state: "completed", id: manual.id });
  press(/^(Save changes|Add account)$/);
  await waitFor(() => expect(h.back).toHaveBeenCalledOnce());
  expect(h.api.recoverFinanceCreation).toHaveBeenLastCalledWith({
    expectedOwnerId: "owner-a",
    kind: "account",
    idempotencyKey: key,
  });
  expect(h.api.createFinanceAccount).toHaveBeenCalledTimes(2);
  expect(h.success).not.toHaveBeenCalled();
  expectResultSaidOnce();
});

it("keeps an unreadable receipt untouched and does not issue a second account request", async () => {
  const { key } = await interruptedAccount();
  const [slot] = markers.keys();
  const bad = JSON.stringify({ key, digest: "truncated" });
  markers.set(slot, bad);
  press(/^(Save changes|Add account)$/);
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(expect.stringContaining("Couldn’t check whether"), {
      id: "feedback",
    }),
  );
  expect(markers.get(slot)).toBe(bad);
  expect(h.api.recoverFinanceCreation).not.toHaveBeenCalled();
  expect(h.api.createFinanceAccount).toHaveBeenCalledOnce();
  expect(h.back).not.toHaveBeenCalled();
  expectResultSaidOnce();
});

it("checks the original key even after another tab recovered the request and cleared storage", async () => {
  const { key } = await interruptedAccount();
  // The other tab may have saved $2,900 under this same key.
  markers.clear();
  h.api.recoverFinanceCreation.mockResolvedValue({ state: "completed", id: manual.id });
  press(/^(Save changes|Add account)$/);
  await waitFor(() => expect(h.info).toHaveBeenCalledOnce());
  expect(h.back).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Balance")).toHaveValue("2400");
  press("Review earlier account");
  expect(h.push).toHaveBeenCalledWith({ pathname: "/finance-account", params: { id: manual.id } });
  expect(h.api.recoverFinanceCreation).toHaveBeenCalledWith({
    expectedOwnerId: "owner-a",
    kind: "account",
    idempotencyKey: key,
  });
  expect(h.api.createFinanceAccount).toHaveBeenCalledOnce();
});
it("requires a fresh decision before adding the current draft after the earlier account was removed", async () => {
  const { key } = await interruptedAccount();
  h.api.recoverFinanceCreation.mockResolvedValue({ state: "removed" });
  press(/^(Save changes|Add account)$/);
  await waitFor(() => expect(h.info).toHaveBeenCalledOnce());
  const action = h.info.mock.calls[0][1].action;
  expect(action.label).toBe("Add as new");
  type("Name", "Updated");
  expect(h.api.createFinanceAccount).toHaveBeenCalledOnce();
  h.api.createFinanceAccount.mockResolvedValueOnce({ ...manual, name: "Updated" });
  await act(async () => action.onClick());
  await waitFor(() => expect(h.success).toHaveBeenCalledOnce());
  expect(h.api.createFinanceAccount.mock.calls[1][0]).toMatchObject({
    name: "Updated",
    expectedOwnerId: "owner-a",
  });
  expect(h.api.createFinanceAccount.mock.calls[1][0].idempotencyKey).not.toBe(key);
});

it.each([
  ["show", 0, true],
  ["show", 1, true],
  ["auto", 0, true],
  ["auto", 1, false],
  ["hide", 0, false],
  ["hide", 1, false],
] as const)(
  "honors %s manual entry with %i connections across accounts and actions",
  async (visibility, count, visible) => {
    h.api.getFinanceOnboarding.mockResolvedValue(onboardingFixture(visibility, count));
    const tab = mount(<FinanceAccountsScreen />);
    expect(screen.queryByRole("button", { name: "Add account" })).toBeNull();
    await screen.findByRole("button", { name: /Everyday checking/ });
    expect(Boolean(screen.queryByRole("button", { name: "Add account" }))).toBe(visible);
    tab.unmount();
    for (const [provider, action] of [
      ["manual", "Add transaction"],
      ["venmo", "Import CSV"],
    ] as const) {
      h.params = { id: manual.id };
      h.api.listFinanceAccounts.mockResolvedValue(accounts([{ ...manual, provider }]));
      const view = mount(<FinanceAccountScreen />);
      await screen.findByRole("button", { name: "Edit account" });
      if (visible) await screen.findByRole("button", { name: action });
      else expect(screen.queryByRole("button", { name: action })).toBeNull();
      view.unmount();
    }
  },
);

it("blocks direct manual creation when hidden without blocking edits of existing accounts", async () => {
  h.api.getFinanceOnboarding.mockResolvedValue(onboardingFixture("hide"));
  const view = mount(<FinanceAccountEditor />);
  await screen.findByText(/Manual entry is hidden/);
  expect(screen.queryByLabelText("Name")).toBeNull();
  view.unmount();
  h.params = { id: manual.id };
  mount(<FinanceAccountEditor />);
  await screen.findByLabelText("Name");
  type("Name", "Edited");
  expect(screen.getByRole("button", { name: /^(Save changes|Add account)$/ })).toBeEnabled();
});

it("offers retry instead of creating on a failed visibility read", async () => {
  h.api.getFinanceOnboarding.mockRejectedValueOnce(new Error("offline"));
  mount(<FinanceAccountEditor />);
  fireEvent.click(await screen.findByRole("button", { name: "Retry loading" }));
  await screen.findByLabelText("Name");
});

it("keeps an open manual account draft through a failed visibility refresh, but closes new entry", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  const view = render(
    <QueryClientProvider client={client}>
      <FinanceAccountEditor />
    </QueryClientProvider>,
  );
  await screen.findByLabelText("Name");
  type("Name", "Family fund");
  h.api.getFinanceOnboarding.mockRejectedValue(new Error("offline"));
  await act(async () => {
    await client.invalidateQueries({ queryKey: ["finances", h.owner, "onboarding"] });
  });
  await waitFor(() => expect(h.error).toHaveBeenCalled());
  expect(screen.getByLabelText("Name")).toHaveValue("Family fund");
  view.unmount();
  render(
    <QueryClientProvider client={client}>
      <FinanceAccountEditor />
    </QueryClientProvider>,
  );
  await screen.findByRole("button", { name: "Retry loading" });
  expect(screen.queryByLabelText("Name")).toBeNull();
});

it("corrects a confirmed checking role to savings on the version the person reviewed", async () => {
  h.params = { id: linked.id };
  h.api.listFinanceAccounts.mockResolvedValue(
    accounts([{ ...linked, confirmedRole: "checking" }, manual]),
  );
  h.api.updateFinanceAccount.mockResolvedValue(completed(linked));
  mount(<FinanceAccountEditor />);
  await screen.findByRole("button", { name: "Account role, Checking" });
  expect(screen.queryByRole("button", { name: "Account type, Cash" })).toBeNull();
  press("Account role, Checking");
  press("Savings");
  press(/^(Save changes|Add account)$/);
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Account updated", { id: "feedback" }),
  );
  expect(h.api.updateFinanceAccount).toHaveBeenCalledExactlyOnceWith(linked.id, {
    role: "savings",
    kind: "cash",
    expectedUpdatedAt: linked.updatedAt,
    idempotencyKey: expect.any(String),
  });
  expect(h.api.listFinanceAccounts).toHaveBeenCalledTimes(2);
});

it("lets a person assign a vault only to another cash account and identifies it even if names match", async () => {
  h.params = { id: manual.id };
  h.api.listFinanceAccounts.mockResolvedValue(
    accounts([
      manual,
      { ...linked, accountMask: "1000" },
      { ...twin, name: linked.name, accountMask: "2000" },
      { ...linked, id: "debt", kind: "debt", name: "Student loan" },
      { ...linked, id: "vault", name: "Trip", confirmedRole: "vault", parentAccountId: linked.id },
    ]),
  );
  h.api.updateFinanceAccount.mockResolvedValue(completed(manual));
  mount(<FinanceAccountEditor />);
  await screen.findByRole("button", { name: "Account role, Choose" });
  press("Account role, Choose");
  press("A vault inside another account");
  expect(screen.getByRole("button", { name: /^(Save changes|Add account)$/ })).toBeDisabled();
  press("Parent account, Choose");
  expect(screen.queryByRole("button", { name: /Student loan|Trip|House fund/ })).toBeNull();
  press(/Everyday checking.*Example bank.*2000/);
  press(/^(Save changes|Add account)$/);
  await waitFor(() =>
    expect(h.api.updateFinanceAccount).toHaveBeenCalledExactlyOnceWith(manual.id, {
      role: "vault",
      kind: "cash",
      parentAccountId: twin.id,
      expectedUpdatedAt: manual.updatedAt,
      idempotencyKey: expect.any(String),
    }),
  );
});

it.each([
  ["the most common currency", ["EUR", "USD", "EUR", null], "EUR"],
  ["USD with no other accounts", [], "USD"],
])("starts a hand-entered account in %s and never without one", async (_name, held, expected) => {
  h.api.listFinanceAccounts.mockResolvedValue(
    accounts(held.map((currencyCode, index) => ({ ...manual, id: `held-${index}`, currencyCode }))),
  );
  mount(<FinanceAccountEditor />);
  expect(await screen.findByLabelText("Currency")).toHaveProperty("value", expected);
  type("Name", "Wallet");
  type("Institution", "By hand");
  const add = () => screen.getByRole("button", { name: /^(Save changes|Add account)$/ });
  expect(add()).toHaveProperty("disabled", false);
  type("Currency", "");
  expect(add()).toHaveProperty("disabled", true);
  // A CSV export states its own currency, so it may stay blank there.
  press("Records from, Entered by hand");
  press("Venmo CSV exports");
  expect(add()).toHaveProperty("disabled", false);
});

it("gives a hand-entered account without a currency one in Edit account", async () => {
  const wallet = { ...manual, currencyCode: null };
  h.params = { id: wallet.id };
  h.api.listFinanceAccounts.mockResolvedValue(accounts([wallet]));
  h.api.updateFinanceAccount.mockResolvedValue(completed(manual));
  mount(<FinanceAccountEditor />);
  expect(await screen.findByLabelText("Currency")).toHaveProperty("value", "");
  expect(screen.getByText(/can’t be added to your totals/)).toBeTruthy();
  type("Currency", "usd");
  press(/^(Save changes|Add account)$/);
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Account updated", { id: "feedback" }),
  );
  expect(h.api.updateFinanceAccount).toHaveBeenCalledWith(wallet.id, {
    currencyCode: "USD",
    expectedUpdatedAt: wallet.updatedAt,
    idempotencyKey: expect.any(String),
  });
});

it("removes a hand-entered account only after confirming, and no other kind", async () => {
  h.api.deleteFinanceAccount.mockResolvedValue(undefined);
  const view = mount(<AccountActions account={manual as never} duplicate={false} />);
  press("Remove account");
  expect(h.alert).toHaveBeenCalledWith(
    "Remove House fund?",
    expect.stringContaining("every transaction in it"),
    expect.any(Array),
  );
  expect(h.api.deleteFinanceAccount).not.toHaveBeenCalled();
  confirm("Remove");
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Account removed", { id: "feedback" }),
  );
  expect(h.api.deleteFinanceAccount).toHaveBeenCalledWith(manual.id);
  expect(h.back).toHaveBeenCalledOnce();
  view.unmount();
  mount(<AccountActions account={linked as never} duplicate={false} />);
  expect(screen.queryByRole("button", { name: "Remove account" })).toBeNull();
});

it.each([
  [rejection(409), /depends on it/],
  [rejection(422), /Nothing was changed/],
  [new Error("offline"), /Couldn’t confirm the account was removed/],
])("keeps the account page open when removing fails (%s)", async (error, message) => {
  h.api.deleteFinanceAccount.mockRejectedValue(error);
  mount(<AccountActions account={manual as never} duplicate={false} />);
  press("Remove account");
  confirm("Remove");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(expect.stringMatching(message), { id: "feedback" }),
  );
  expect(h.back).not.toHaveBeenCalled();
  expect(h.success).not.toHaveBeenCalled();
  expectResultSaidOnce();
});

it("counts an account that is already gone as removed", async () => {
  h.api.deleteFinanceAccount.mockRejectedValue(rejection(404));
  mount(<AccountActions account={manual as never} duplicate={false} />);
  press("Remove account");
  confirm("Remove");
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Account removed", { id: "feedback" }),
  );
});

it.each(["resolve", "reject"])("says nothing when the page closed first (%s)", async (stage) => {
  const held = deferredRemoval();
  const view = mount(<AccountActions account={manual as never} duplicate={false} />);
  press("Remove account");
  confirm("Remove");
  await waitFor(() => expect(h.api.deleteFinanceAccount).toHaveBeenCalledOnce());
  view.unmount();
  await act(async () => (stage === "resolve" ? held.resolve() : held.reject(new Error("offline"))));
  await waitFor(() => expect(h.dismiss).toHaveBeenCalledWith("feedback"));
  expect(h.success).not.toHaveBeenCalled();
  expect(h.error).not.toHaveBeenCalled();
  expect(h.back).not.toHaveBeenCalled();
});
function deferredRemoval() {
  let resolve = () => {};
  let reject = (_error: Error) => {};
  h.api.deleteFinanceAccount.mockReturnValue(
    new Promise<void>((yes, no) => {
      resolve = yes;
      reject = no;
    }),
  );
  return { resolve: () => resolve(), reject: (error: Error) => reject(error) };
}
