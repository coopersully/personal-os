// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import type {
  FinanceGoal,
  FinanceMailAccountFind,
  FinanceOnboardingSnapshot,
  FinanceProfile,
  FinanceProfileVersion,
  FinanceSetupDraft,
} from "@personal-os/domain";
import { workspacePreferenceSchemas } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren, ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { householdFor } from "./setup-about";
import { chargeGroups } from "./setup-add-bill";
import { budgetAllocations, budgetRuleRows, groupOf, versionLines } from "./setup-budget";
import { beginSetupBudgetIntent } from "./setup-budget-intent";
import { FinanceSetupFinished } from "./setup-finished";
import { budgetLines, FinanceSetupFlow, goalMonthlyCents, planNumbers } from "./setup-flow";
import { mailboxProgress, mailScanPollMs } from "./setup-mail-accounts";

// Metro resolves the .web adapter for Expo browser builds. Exercise both
// adapters across unmounts with a fresh query client, just like a reload.
const adapter = vi.hoisted(() => ({ browser: false }));
vi.mock("./setup-budget-storage", async (importOriginal) => {
  const native = await importOriginal<typeof import("./setup-budget-storage")>();
  const web = await import("./setup-budget-storage.web");
  const selected = () => (adapter.browser ? web : native);
  return {
    read: (key: string) => selected().read(key),
    write: (key: string, value: string) => selected().write(key, value),
    remove: (key: string) => selected().remove(key),
  };
});
const retryStore = vi.hoisted(() => new Map<string, string>());
vi.mock("expo-secure-store", () => ({
  getItemAsync: async (key: string) => retryStore.get(key),
  setItemAsync: async (key: string, value: string) => retryStore.set(key, value),
  deleteItemAsync: async (key: string) => retryStore.delete(key),
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: "device",
}));
vi.mock("expo-crypto", () => ({
  randomUUID: () => crypto.randomUUID(),
  CryptoDigestAlgorithm: { SHA256: "sha256" },
  digestStringAsync: async (_algorithm: string, text: string) =>
    (await import("node:crypto")).createHash("sha256").update(text).digest("hex"),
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
  workspaces: undefined as string[] | undefined,
  owner: "owner-a",
  canLink: true,
  reduced: true,
  push: vi.fn(),
  replace: vi.fn(),
  back: vi.fn(),
  canGoBack: vi.fn(() => true),
  error: vi.fn(),
  success: vi.fn(),
  dismiss: vi.fn(),
  info: vi.fn(),
  loading: vi.fn(() => "feedback"),
  haptic: vi.fn(async () => {}),
  link: vi.fn(async () => {}),
  openURL: vi.fn(async () => {}),
  appState: vi.fn(() => ({ remove: () => {} })),
  notifications: null as null | {
    enabled: boolean;
    pending: boolean;
    mailEnabled: boolean;
    change: ReturnType<typeof vi.fn>;
  },
  api: {
    getFinanceSetupDraft: vi.fn(),
    confirmFinanceSetupDraft: vi.fn(),
    getFinanceOnboarding: vi.fn(),
    saveFinanceOnboardingAnswers: vi.fn(),
    completeFinanceOnboarding: vi.fn(),
    listFinanceAccounts: vi.fn(),
    getFinanceCategories: vi.fn(),
    updateFinanceAccount: vi.fn(),
    getFinanceBudget: vi.fn(),
    createFinanceBudget: vi.fn(),
    approveFinanceBudget: vi.fn(),
    recoverFinanceSetupBudget: vi.fn(),
    getFinancialProfile: vi.fn(),
    getFinanceProfile: vi.fn(),
    listFinanceGoals: vi.fn(),
    updateFinancialProfile: vi.fn(),
    updateFinanceProfile: vi.fn(),
    manageFinanceGoal: vi.fn(),
    listFinanceTransactions: vi.fn(),
    addFinanceSetupBill: vi.fn(),
    updateFinanceRecurringObligation: vi.fn(),
    getFinanceMailAccounts: vi.fn(),
    scanFinanceMailAccounts: vi.fn(),
    answerFinanceMailAccount: vi.fn(),
    getWorkspaceSettings: vi.fn(),
    updateWorkspaceSettings: vi.fn(),
  },
}));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Linking: { openURL: h.openURL },
  AppState: { addEventListener: h.appState },
}));
vi.mock("./bank-link", () => ({ useBankLink: () => ({ pending: false, start: h.link }) }));
vi.mock("./plaid-link", () => ({ canLinkBank: () => h.canLink }));
vi.mock("react-native-reanimated", async () => ({
  default: { View: (await import("../../../test/native")).View },
  Easing: { out: () => 0, back: () => 0, inOut: () => 0, quad: 0 },
  useReducedMotion: () => h.reduced,
  useSharedValue: (value: number) => ({ value }),
  useAnimatedStyle: () => ({}),
  withDelay: () => 0,
  withRepeat: () => 0,
  withSequence: () => 0,
  withTiming: () => 0,
}));
vi.mock("expo-haptics", () => ({
  notificationAsync: h.haptic,
  NotificationFeedbackType: { Success: "success" },
}));
vi.mock("../../components/setup-avatar", () => ({
  SetupAvatar: () => null,
  SetupAvatarMotion: ({ children }: PropsWithChildren) => children,
}));
vi.mock("../../components/glass-button", () => ({
  GlassButton: ({ label, onPress }: { label: string; onPress: () => void }) => (
    <button type="button" onClick={onPress}>
      {label}
    </button>
  ),
}));
vi.mock("../../components/screen", () => ({
  Screen: ({ children }: PropsWithChildren) => children,
}));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../notifications/finance-push-provider", () => ({
  useFinancePush: () => h.notifications,
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: {
      user: {
        id: h.owner,
        workspaces: h.workspaces,
        planningTimezone: "America/New_York",
        homeLocation: { label: "Durham, NC", coordinates: { latitude: 36, longitude: -79 } },
      },
    },
    session: { api: () => h.api, epoch: () => h.owner },
  }),
}));
vi.mock("sonner-native", () => ({ toast: h }));
vi.mock("expo-router", () => ({
  router: h,
  usePreventRemove: () => () => {},
  useFocusEffect: () => undefined,
  Stack: { Screen: () => null },
}));

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const draft: FinanceSetupDraft = {
  reviewRevision: "a".repeat(64),
  asOf: "2026-12-06",
  currencyCode: "USD",
  source: "ready",
  history: { months: 3 },
  verdict: {
    state: "estimate",
    amountCents: 130_000,
    untilDate: "2026-12-11",
    balanceCents: 250_000,
    billsBeforePaydayCents: 120_000,
    billsBeforePaydayCount: 1,
    cardBalancesExcluded: false,
    assumptions: [],
  },
  pay: [
    {
      id: id(1),
      revision: 1,
      name: "Harbor payroll",
      accountId: id(5),
      currencyCode: "USD",
      amountCents: 200_000,
      cadence: "biweekly",
      nextDate: "2026-12-11",
      steady: true,
      status: "active",
      reviewed: true,
    },
  ],
  bills: [
    {
      id: id(2),
      revision: 1,
      name: "Rent",
      kind: "bill",
      amountCents: 120_000,
      cadence: "monthly",
      nextDate: "2026-12-08",
      status: "needs_review",
    },
    {
      id: id(3),
      revision: 4,
      name: "Gym",
      kind: "subscription",
      amountCents: 4_000,
      cadence: "monthly",
      nextDate: "2026-12-20",
      status: "active",
    },
  ],
  notSpending: {
    items: [
      { id: id(4), kind: "transfer", name: "To savings", amountCents: 50_000, date: "2026-11-20" },
    ],
    transferCount: 1,
    cardPaymentCount: 0,
    refundCount: 0,
  },
  plan: {
    period: "monthly",
    incomeMonthlyCents: 433_333,
    billsMonthlyCents: 124_000,
    flexibleMonthlyCents: 150_000,
    basisMonths: 3,
    categories: [
      { categoryId: id(20), name: "Housing", billsMonthlyCents: 120_000, flexibleMonthlyCents: 0 },
      {
        categoryId: id(21),
        name: "Groceries",
        billsMonthlyCents: 0,
        flexibleMonthlyCents: 100_000,
      },
      {
        categoryId: id(22),
        name: "Fitness",
        billsMonthlyCents: 4_000,
        flexibleMonthlyCents: 50_000,
      },
    ],
    setAsides: [],
  },
};
const snapshot: FinanceOnboardingSnapshot = {
  revision: 2,
  completedAt: null,
  existingAccess: false,
  source: { state: "usable", summary: "Checking is included.", recoveryHref: null },
  contextReview: "reviewed",
  questions: [
    {
      questionId: "profile:monthly_take_home",
      label: "Take-home",
      disposition: "answered",
      answerSummary: "$4,333.33",
      allowsNone: false,
    },
    {
      questionId: "profile:debts",
      label: "Debts",
      disposition: "unreviewed",
      answerSummary: null,
      allowsNone: true,
    },
  ],
  displayPreferences: { reviewed: false, summary: [] },
  automationChoice: null,
  manualVisibility: "auto",
  automation: {
    registrationCount: 0,
    authorizedRegistrationWithCadence: false,
    chatVerification: "unavailable",
    canSendChat: false,
    historyAvailable: false,
  },
};
const saved: FinanceOnboardingSnapshot = {
  ...snapshot,
  revision: 3,
  questions: snapshot.questions.map((question) => ({
    ...question,
    disposition: question.disposition === "unreviewed" ? "unknown" : question.disposition,
  })),
  displayPreferences: { reviewed: true, summary: [] },
  automationChoice: "later",
};
const done: FinanceOnboardingSnapshot = {
  ...saved,
  revision: 4,
  completedAt: "2026-12-06T17:00:00.000Z",
};
const knownProfile: FinanceProfileVersion = {
  createdAt: "2026-12-01T00:00:00.000Z",
  debts: [],
  dependents: 0,
  expectedMonthlyTakeHome: null,
  householdSize: 1,
  id: id(70),
  incomeStability: "unknown",
  insurance: [],
  jurisdiction: "Durham, NC",
  liquidReserves: null,
  preferences: {
    bufferTarget: null,
    debtPriority: null,
    emergencyReserveMonths: null,
    notes: ["I forget yearly renewals"],
  },
  provenance: {},
  userId: id(71),
  version: 4,
};
const knownPayroll: FinanceProfile = {
  effectiveDate: "2026-12-01",
  employer: "Harbor",
  employmentType: "full_time",
  expectedNetPay: null,
  grossAnnualIncome: null,
  housingStatus: "renting",
  nextPayday: null,
  payAccountId: null,
  payFrequency: null,
  role: null,
  updatedAt: "2026-12-01T00:00:00.000Z",
};
const progress = (amountCents = 0) => ({
  state: "applicable" as const,
  evidenceId: id(79),
  currencyCode: "USD",
  asOf: "2026-11-01",
  version: 1,
  amountCents,
});
const knownGoal = {
  id: id(72),
  name: "Emergency fund",
  status: "active",
  version: 1,
} as unknown as FinanceGoal;
const result = <T,>(data: T, outcome = "completed", headline = "Done.") => ({
  outcome,
  data,
  communication: { headline, optionalDetails: [], requiredDisclosures: [] },
});
const rejection = (status: number, message = "rejected") =>
  new ApiClientError({ code: "error", message, status });

function mount(node: ReactNode = <FinanceSetupFlow />) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return { ...render(<QueryClientProvider client={client}>{node}</QueryClientProvider>), client };
}
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const button = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;
/** A success is never written on the page, and a problem at most once: in the form or its alert. */
function expectResultSaidOnce() {
  for (const [message] of h.success.mock.calls)
    expect(screen.queryByText(String(message))).toBeNull();
  for (const said of [h.error, h.info])
    for (const [message] of said.mock.calls)
      expect(screen.queryAllByText(String(message)).length).toBeLessThan(2);
}

beforeEach(() => {
  adapter.browser = false;
  localStorage.clear();
  retryStore.clear();
  h.notifications = null;
  h.canLink = true;
  h.reduced = true;
  // Everything About you, goals and keep in mind ask is already known, so those steps are skipped.
  h.api.getFinancialProfile.mockResolvedValue(result(knownProfile));
  h.api.getFinanceProfile.mockResolvedValue(knownPayroll);
  h.api.listFinanceGoals.mockResolvedValue(result([knownGoal]));
  h.api.getFinanceSetupDraft.mockResolvedValue(draft);
  h.api.getFinanceOnboarding.mockResolvedValue(snapshot);
  h.api.listFinanceAccounts.mockResolvedValue({ accounts: [] });
  h.api.getFinanceCategories.mockResolvedValue([]);
  h.api.getFinanceBudget.mockResolvedValue(result(null));
  h.api.confirmFinanceSetupDraft.mockResolvedValue({ draft, profileVersion: 1 });
  h.api.saveFinanceOnboardingAnswers.mockResolvedValue(saved);
  h.api.completeFinanceOnboarding.mockResolvedValue(done);
  h.api.getFinanceMailAccounts.mockResolvedValue({ mailConnected: false, finds: [] });
  h.api.getWorkspaceSettings.mockResolvedValue({
    workspace: "finances",
    revision: 0,
    preferences: workspacePreferenceSchemas.finances.parse({}),
  });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  for (const mock of Object.values(h.api)) mock.mockReset();
});

it("opens the supported onboarding review when the server lacks the draft endpoint", async () => {
  h.api.getFinanceSetupDraft.mockRejectedValue(
    new ApiClientError({
      code: "not_found",
      message: "The requested endpoint does not exist.",
      status: 404,
    }),
  );
  h.api.getFinanceOnboarding.mockResolvedValue(saved);
  mount();
  await screen.findByText("Review your setup");
  press("Finish later");
  expect(h.back).toHaveBeenCalledOnce();
  expect(h.api.completeFinanceOnboarding).not.toHaveBeenCalled();
  h.canGoBack.mockReturnValueOnce(false);
  press("Later");
  expect(h.replace).toHaveBeenCalledWith("/finances");
  expect(h.api.getFinanceMailAccounts).not.toHaveBeenCalled();
  press("Finish setup");
  await screen.findByText("Setup is complete. Your workspace remains available.");
  expect(h.api.completeFinanceOnboarding).toHaveBeenCalledExactlyOnceWith({
    automationChoice: "later",
    expectedRevision: saved.revision,
    idempotencyKey: expect.any(String),
  });
  expect(h.api.confirmFinanceSetupDraft).not.toHaveBeenCalled();
});

it("saves real debts and bills on separate steps and edits both display sections", async () => {
  h.api.getFinanceSetupDraft.mockRejectedValue(
    new ApiClientError({ code: "not_found", status: 404, message: "Endpoint unavailable" }),
  );
  h.api.getFinanceOnboarding.mockResolvedValue({
    ...snapshot,
    questions: [
      ...snapshot.questions,
      {
        questionId: "planning:obligations",
        label: "Which bills are due?",
        disposition: "unreviewed",
        answerSummary: null,
        allowsNone: true,
      },
    ],
  });
  let profile = knownProfile;
  h.api.getFinancialProfile.mockImplementation(async () => result(profile));
  h.api.updateFinancialProfile.mockImplementation(async (input) => {
    profile = { ...profile, ...input.changes, version: profile.version + 1 };
    return result(profile);
  });
  let settings = {
    workspace: "finances",
    revision: 0,
    preferences: workspacePreferenceSchemas.finances.parse({}),
  };
  h.api.getWorkspaceSettings.mockImplementation(async () => settings);
  h.api.updateWorkspaceSettings.mockImplementation(async (_, input) => {
    settings = {
      ...settings,
      revision: settings.revision + 1,
      preferences: { ...settings.preferences, ...input.preferences },
    };
    return settings;
  });
  mount();
  await screen.findByText("Add debt");
  expect(screen.queryByText("Add bill")).toBeNull();
  press("Add debt");
  fireEvent.change(screen.getByLabelText("Debt name"), { target: { value: "Car loan" } });
  fireEvent.change(screen.getByLabelText("Balance"), { target: { value: "1250.50" } });
  fireEvent.change(screen.getByLabelText("Monthly minimum"), { target: { value: "85" } });
  press("Save and continue");
  await screen.findByText("Add bill");
  expect(profile.debts[0]).toMatchObject({
    name: "Car loan",
    balance: 1250.5,
    minimumMonthlyPayment: 85,
  });
  press("Add bill");
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Rent" } });
  fireEvent.change(screen.getByLabelText("Monthly amount"), { target: { value: "875.25" } });
  fireEvent.change(screen.getByLabelText("Due day of month"), { target: { value: "5" } });
  press("Save and continue");
  await screen.findByText("Transaction view");
  expect(profile.planning?.obligations?.[0]).toMatchObject({
    name: "Rent",
    amountCents: 87525,
    dueDay: 5,
  });
  press(/^Transaction view/);
  fireEvent.click(screen.getByRole("radio", { name: "Cards" }));
  press("Save and continue");
  await screen.findByText("Spending view");
  expect(h.api.updateWorkspaceSettings).toHaveBeenCalledWith("finances", {
    expectedRevision: 0,
    preferences: { financeTransactionView: "cards" },
  });
  press(/^Spending view/);
  fireEvent.click(screen.getByRole("radio", { name: "Trends" }));
  press("Save and continue");
  await screen.findByText("Review your setup");
  expect(h.api.updateWorkspaceSettings).toHaveBeenCalledWith("finances", {
    expectedRevision: 1,
    preferences: { financeSpendingView: "trends" },
  });
  expect(h.api.completeFinanceOnboarding).not.toHaveBeenCalled();
});

async function reviewAndSave() {
  await screen.findByText("Not sure yet");
  press("Not sure yet");
  await screen.findByText("Transaction view");
  press("Continue");
  await screen.findByText("Spending view");
  press("Continue");
  // Later is already chosen, and one press saves the answers and finishes.
  expect(screen.queryByText("Save review")).toBeNull();
  await act(async () => {
    press("Finish setup");
  });
}

it("keeps a failed draft request retryable", async () => {
  h.api.getFinanceSetupDraft.mockRejectedValueOnce(rejection(503));
  mount();
  await screen.findByText(/Setup couldn’t be loaded/);
  press("Try again");
  await screen.findByText("About $1,300.00 left until Dec 11");
});

it("never asks about Mail when the account has no Mail", async () => {
  h.workspaces = ["finances"];
  try {
    mount();
    await screen.findByText("About $1,300.00 left until Dec 11");
    expect(h.api.getFinanceMailAccounts).not.toHaveBeenCalled();
  } finally {
    h.workspaces = undefined;
  }
});

it("opens on a marked draft verdict with what nohmi found", async () => {
  mount();
  await screen.findByText("About $1,300.00 left until Dec 11");
  expect(screen.getByText("Draft")).toBeTruthy();
  expect(button("Review pay")).toBeTruthy();
  expect(screen.getByText("1 bill through payday, $1,200.00")).toBeTruthy();
  expect(
    screen.getByText("1 move between accounts, card payments or refunds left out of spending"),
  ).toBeTruthy();
  expect(button("Review bills")).toBeTruthy();
  expect(screen.queryByText("Use these bills")).toBeNull();
});

it("reveals the dated balance, pending payments and partially settled bills on demand", async () => {
  h.api.getFinanceSetupDraft.mockResolvedValue({
    ...draft,
    verdict: {
      ...draft.verdict,
      pendingCents: 10000,
      reflectedCents: 5000,
      spendingAccounts: [
        {
          id: id(53),
          name: "Checking",
          amountCents: 250000,
          shareBps: 5000,
          asOf: "2026-12-06T12:00:00Z",
        },
      ],
      remainingBills: [{ key: "rent", name: "Rent", amountCents: 110000, date: "2026-12-11" }],
    },
  });
  mount();
  await screen.findByText("About $1,300.00 left until Dec 11");
  press("How was this calculated?");
  expect(screen.getByText(/Checking · 50%/)).toBeTruthy();
  expect(screen.getByText("Dec 11 · Rent · $1,100.00")).toBeTruthy();
  expect(screen.getByText("Pending payments reserved · $100.00")).toBeTruthy();
  expect(screen.getByText(/Already paid and included/)).toBeTruthy();
  press("Hide calculation");
  expect(screen.queryByText(/Already paid and included/)).toBeNull();
});

it("shows which accounts it guessed about and lets the person change them", async () => {
  h.api.getFinanceSetupDraft.mockResolvedValue({
    ...draft,
    verdict: {
      ...draft.verdict,
      assumptions: [
        { accountId: id(60), name: "Brokerage cash", assumption: "counted_as_spending" },
        { accountId: id(61), name: "Mystery account", assumption: "left_out_unknown_type" },
      ],
    },
  });
  mount();
  await screen.findByText("About $1,300.00 left until Dec 11");
  expect(
    screen.getByText("Your spending balance, $2,500.00, less payments through payday."),
  ).toBeTruthy();
  expect(
    screen.getByText(
      "Counting Brokerage cash as spending money because there’s no checking account with it.",
    ),
  ).toBeTruthy();
  expect(
    screen.getByText("Left out Mystery account: nohmi can’t tell what kind of account it is."),
  ).toBeTruthy();
  fireEvent.click(screen.getAllByRole("button", { name: "Change" })[0] as HTMLElement);
  expect(h.push).toHaveBeenCalledWith({ pathname: "/finance-account", params: { id: id(60) } });
});

it("says it can't tell which account is spent from rather than guessing", async () => {
  h.api.getFinanceSetupDraft.mockResolvedValue({
    ...draft,
    verdict: { state: "unknown", reason: "no_spending_account" },
  });
  mount();
  await screen.findByText("Can’t tell yet");
  expect(screen.getByText("nohmi can’t tell which account you spend from yet.")).toBeTruthy();
});

function confirmDraftBills() {
  press("Review bills");
  press("All correct");
  press("Correct");
}

it("saves a reviewed bill list before starting the budget", async () => {
  mount();
  await screen.findByText("Draft");
  confirmDraftBills();
  await screen.findByText("How your budget works");
  // The rules read the person's own rollover settings, here the defaults.
  await screen.findByText("Starts fresh each month");
  screen.getByText("What you’ve saved stays saved");
  screen.getByText("Money kept each month for yearly and quarterly bills keeps building");
  screen.getByText("Goes to savings at month end");
  screen.getByText("Sunday");
  screen.getByText("Never borrows from next month. Bills and set-asides never cover an overspend.");
  screen.getByText("Change any of these in Settings › Finances.");
  expect(h.api.confirmFinanceSetupDraft).toHaveBeenCalledExactlyOnceWith({
    reviewRevision: "a".repeat(64),
    idempotencyKey: expect.any(String),
    pay: [],
    bills: [
      { id: id(2), revision: 1, keep: true },
      { id: id(3), revision: 4, keep: true },
    ],
  });
  expect(h.success).toHaveBeenCalledWith("Saved what you confirmed", { id: "feedback" });
  expectResultSaidOnce();
});

it("shows an unconfirmed recurring source before giving a payday estimate even with variable deposits", async () => {
  const candidate = {
    ...draft.pay[0],
    id: id(86),
    steady: false,
    name: "New processor",
    status: "needs_review" as const,
    reviewed: false,
  };
  h.api.getFinanceSetupDraft.mockResolvedValue({ ...draft, pay: [...draft.pay, candidate] });
  mount(<FinanceSetupFlow payOnly />);
  await screen.findByText("New processor");
  expect(screen.queryByText("About $1,300.00 left until Dec 11")).toBeNull();
  expect(screen.getByText("Still estimating")).toBeTruthy();
});
it("confirms a payroll switch once and reveals payday only after the server saves it", async () => {
  const previous = {
    ...draft.pay[0],
    name: "Old processor",
    lastDate: "2026-11-27",
    reviewed: false,
  };
  const current = {
    ...draft.pay[0],
    id: id(86),
    name: "New processor",
    lastDate: "2026-12-04",
    reviewed: false,
  };
  h.api.getFinanceProfile.mockResolvedValue({ ...knownPayroll, grossAnnualIncome: 145000 });
  const other = { ...current, id: id(87), steady: false, name: "Another deposit", nextDate: null };
  h.api.getFinanceSetupDraft.mockResolvedValue({ ...draft, pay: [previous, current, other] });
  h.api.confirmFinanceSetupDraft.mockResolvedValue({
    draft: {
      ...draft,
      pay: [{ ...current, reviewed: true }],
      pastPay: [{ ...previous, reviewed: true, status: "paused" }],
      plan: { ...draft.plan, incomeMonthlyCents: 1032376 },
    },
    profileVersion: 2,
  });
  mount();
  await screen.findByText("$145,000 a year");
  expect(screen.getByText("Still estimating")).toBeTruthy();
  expect(screen.queryByText("About $1,300.00 left until Dec 11")).toBeNull();
  expect(button("Other deposits (1)")).toBeTruthy();
  expect(screen.queryByText("Another deposit")).toBeNull();
  press("Did your pay change?");
  expect(button("Confirm pay change")).toBeDisabled();
  fireEvent.click(screen.getAllByRole("radio", { name: /Old processor · Last deposit/ })[0]);
  fireEvent.click(
    screen.getAllByRole("radio", { name: /New processor · Last deposit/ }).at(-1) as HTMLElement,
  );
  fireEvent.click(screen.getByRole("radio", { name: "Same job, new payroll provider" }));
  fireEvent.change(screen.getByLabelText("Effective date (YYYY-MM-DD)"), {
    target: { value: "2026-12-02" },
  });
  press("Confirm pay change");
  await screen.findByText("About $1,300.00 left until Dec 11");
  expect(screen.getByText("About $10,324 a month")).toBeTruthy();
  expect(h.api.confirmFinanceSetupDraft).toHaveBeenCalledExactlyOnceWith({
    reviewRevision: "a".repeat(64),
    idempotencyKey: expect.any(String),
    pay: [
      { id: previous.id, revision: previous.revision, keep: false },
      { id: current.id, revision: current.revision, keep: true },
      { id: other.id, revision: other.revision, keep: null },
    ],
    bills: [],
    payReview: {
      transition: {
        previousId: previous.id,
        currentId: current.id,
        kind: "payroll_switch",
        effectiveDate: "2026-12-02",
      },
    },
  });
});

async function reachApproval() {
  const ui = mount();
  await screen.findByText("Draft");
  confirmDraftBills();
  await screen.findByText("How your budget works");
  press("Next");
  await screen.findByText("Does this budget for December look right?");
  press("Looks good");
  await screen.findByText("Approve this budget?");
  press("Approve budget");
  return ui;
}

const recoveredBudget = {
  id: id(9),
  version: 1,
  status: "proposed",
  profileVersionId: id(8),
  createdByActorType: "user",
  effectiveFrom: "2026-12",
  allocations: [
    { key: "Rent", kind: "spending", group: "fixed", amount: 1200 },
    { key: "Buffer", kind: "buffer", amount: 3133.33 },
  ],
  assumptions: ["Review this saved plan."],
};

it.each(["native", "browser"])(
  "resumes the exact proposal after a lost approval reply and %s reload before reconfirming bills",
  async (platform) => {
    adapter.browser = platform === "browser";
    const confirmed = {
      ...draft,
      reviewRevision: "b".repeat(64),
      bills: draft.bills.map((bill) => ({ ...bill, revision: bill.revision + 1 })),
    };
    h.api.confirmFinanceSetupDraft.mockResolvedValue({ draft: confirmed, profileVersion: 1 });
    h.api.createFinanceBudget.mockResolvedValue(result(recoveredBudget));
    h.api.approveFinanceBudget
      .mockRejectedValueOnce(new Error("reply lost"))
      .mockResolvedValue(result({ ...recoveredBudget, status: "active" }));
    h.api.recoverFinanceSetupBudget.mockRejectedValue(new Error("offline"));
    const ui = await reachApproval();
    await waitFor(() => expect(h.error).toHaveBeenCalled());
    expect(h.api.createFinanceBudget.mock.calls[0][0].resources[0].setupRevision).toBe(
      confirmed.reviewRevision,
    );
    expect(retryStore.size).toBe(adapter.browser ? 0 : 1);
    expect(localStorage.length).toBe(adapter.browser ? 1 : 0);
    const [[key, raw]] = adapter.browser ? Object.entries(localStorage) : Array.from(retryStore);
    expect(key).toMatch(/^finance-setup-v2\.[0-9a-f]{64}$/u);
    const intent = {
      create: h.api.createFinanceBudget.mock.calls[0][0].idempotencyKey,
      approve: h.api.approveFinanceBudget.mock.calls[0][0].idempotencyKey,
    };
    expect(JSON.parse(raw)).toEqual(intent);
    ui.unmount();
    h.api.getFinanceSetupDraft.mockResolvedValue(confirmed);
    h.api.getFinanceBudget.mockResolvedValue(result(recoveredBudget));
    h.api.recoverFinanceSetupBudget.mockResolvedValue({
      state: "proposal",
      budget: recoveredBudget,
    });
    mount();
    await screen.findByText(/Review your saved budget for December/);
    expect(screen.getByText("Review this saved plan.")).toBeTruthy();
    expect(h.api.recoverFinanceSetupBudget).toHaveBeenLastCalledWith(intent);
    expect(h.api.approveFinanceBudget).toHaveBeenCalledTimes(1);
    press("Approve budget");
    await screen.findByText("Moves money, pays bills, or signs in to your bank.");
    expect(h.api.confirmFinanceSetupDraft).toHaveBeenCalledTimes(1);
    expect(h.api.createFinanceBudget).toHaveBeenCalledTimes(1);
    expect(h.api.approveFinanceBudget).toHaveBeenCalledTimes(2);
    expect(h.api.approveFinanceBudget.mock.calls[1]).toEqual(
      h.api.approveFinanceBudget.mock.calls[0],
    );
    expect(retryStore.size).toBe(0);
    expect(localStorage.length).toBe(0);
    expectResultSaidOnce();
  },
);

it("reconciles a lost creation response without a proposal ID on the device", async () => {
  h.api.createFinanceBudget.mockRejectedValue(new Error("lost response"));
  h.api.recoverFinanceSetupBudget.mockResolvedValue({ state: "proposal", budget: recoveredBudget });
  h.api.approveFinanceBudget.mockResolvedValue(result({ ...recoveredBudget, status: "active" }));
  await reachApproval();
  await screen.findByText(/Review your saved budget for December/);
  expect(h.api.approveFinanceBudget).not.toHaveBeenCalled();
  press("Approve budget");
  await screen.findByText("Moves money, pays bills, or signs in to your bank.");
  expect(h.api.createFinanceBudget).toHaveBeenCalledTimes(1);
  expect(h.api.approveFinanceBudget).toHaveBeenCalledWith(
    expect.objectContaining({ budgetVersionId: recoveredBudget.id }),
  );
  expect(retryStore.size).toBe(0);
});

it("acknowledges an already active budget after reload without another write", async () => {
  const intent = await beginSetupBudgetIntent(h.owner, id(9));
  h.api.recoverFinanceSetupBudget.mockResolvedValue({ state: "active", month: "2026-12" });
  mount();
  await screen.findByText(/Your budget for December 2026 is active/);
  expect(h.api.recoverFinanceSetupBudget).toHaveBeenCalledWith(intent);
  press("Continue");
  await screen.findByText("Moves money, pays bills, or signs in to your bank.");
  expect(h.api.confirmFinanceSetupDraft).not.toHaveBeenCalled();
  expect(h.api.createFinanceBudget).not.toHaveBeenCalled();
  expect(h.api.approveFinanceBudget).not.toHaveBeenCalled();
  expect(retryStore.size).toBe(0);
});

it("does not use another owner's approval and holds a failed recovery for a fresh read", async () => {
  await beginSetupBudgetIntent("different owner");
  const ui = mount();
  await screen.findByText("Draft");
  expect(h.api.recoverFinanceSetupBudget).not.toHaveBeenCalled();
  ui.unmount();
  await beginSetupBudgetIntent(h.owner);
  h.api.recoverFinanceSetupBudget
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue({ state: "changed", versionId: id(9) });
  h.api.getFinanceBudget.mockResolvedValue(result(recoveredBudget));
  mount();
  await screen.findByText(/Setup couldn’t be loaded/);
  expect(retryStore.size).toBe(2);
  press("Try again");
  await screen.findByText(/This budget changed/);
  expect(screen.queryByRole("button", { name: "Approve budget" })).toBeNull();
  press("Review setup");
  await screen.findByText("Draft");
  expect(h.api.confirmFinanceSetupDraft).not.toHaveBeenCalled();
  expect(h.api.approveFinanceBudget).not.toHaveBeenCalled();
  expect(retryStore.size).toBe(1);
  confirmDraftBills();
  await screen.findByText("How your budget works");
  press("Next");
  await screen.findByText("Does this budget for December look right?");
});

it("clears an interrupted attempt with no saved proposal before setup", async () => {
  await beginSetupBudgetIntent(h.owner);
  h.api.recoverFinanceSetupBudget.mockResolvedValue({ state: "missing" });
  mount();
  await screen.findByText("Draft");
  expect(retryStore.size).toBe(0);
  expect(h.api.createFinanceBudget).not.toHaveBeenCalled();
});

it("discards a malformed browser marker without using its contents to approve anything", async () => {
  adapter.browser = true;
  await beginSetupBudgetIntent(h.owner);
  const key = localStorage.key(0);
  if (!key) throw new Error("Expected the pending owner marker");
  localStorage.setItem(key, JSON.stringify({ agentVersionId: "not-a-version" }));
  mount();
  await screen.findByText("Draft");
  expect(localStorage.length).toBe(0);
  expect(h.api.recoverFinanceSetupBudget).not.toHaveBeenCalled();
  expect(h.api.approveFinanceBudget).not.toHaveBeenCalled();
});

it("releases the pinned approval after a concurrent proposal change, including in the same visit", async () => {
  h.api.createFinanceBudget.mockResolvedValue(result(recoveredBudget));
  h.api.approveFinanceBudget.mockRejectedValueOnce(new Error("lost reply"));
  h.api.recoverFinanceSetupBudget.mockResolvedValue({
    state: "changed",
    versionId: recoveredBudget.id,
  });
  await reachApproval();
  await screen.findByText(/This budget changed/);
  press("Review setup");
  await screen.findByText("Draft");
  expect(retryStore.size).toBe(0);
  expect(h.api.approveFinanceBudget).toHaveBeenCalledTimes(1);
  confirmDraftBills();
  await screen.findByText("How your budget works");
  expect(h.api.confirmFinanceSetupDraft).toHaveBeenCalledTimes(2);
});

it("refreshes pinned pay and bill evidence after approval conflicts", async () => {
  h.api.createFinanceBudget.mockResolvedValue(
    result({ id: id(9), version: 1, status: "proposed" }),
  );
  h.api.approveFinanceBudget.mockRejectedValueOnce(rejection(409));
  await reachApproval();
  await waitFor(() => expect(h.error).toHaveBeenCalled());
  await screen.findByText("Draft");
  expect(h.api.getFinanceSetupDraft.mock.calls.length).toBeGreaterThan(1);
  expect(retryStore.size).toBe(0);
});

it("walks pay, bills and transfers, then approves a balanced plan and finishes", async () => {
  h.notifications = { enabled: false, pending: false, mailEnabled: false, change: vi.fn() };
  h.api.createFinanceBudget.mockResolvedValue(
    result({ id: id(9), version: 1, status: "proposed", profileVersionId: id(8) }),
  );
  h.api.approveFinanceBudget.mockResolvedValue(result({ id: id(9), version: 1, status: "active" }));
  mount();
  await screen.findByText("Draft");
  press("Review pay");
  await screen.findByText("Which deposits are your pay?");
  expect(screen.getByText("$2,000.00 every 2 weeks · Steady")).toBeTruthy();
  expect(screen.getByText("Expected payday Dec 11")).toBeTruthy();
  press("Fix amount or day");
  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "2100" } });
  fireEvent.change(screen.getByLabelText("Next payday"), { target: { value: "2026-12-12" } });
  press("Confirm selected pay");
  await screen.findByText("Draft");
  press("Review bills");

  await screen.findByText("Are these 2 bills you still pay?");
  fireEvent.click(screen.getByRole("checkbox", { name: "Gym is a bill" }));
  press("Continue");

  await screen.findByText("nohmi won’t count 1 transfer as spending. Correct?");
  // The server advances the rent revision and removes the cancelled Gym from
  // the next draft and its fixed allocations.
  h.api.confirmFinanceSetupDraft.mockResolvedValueOnce({
    draft: {
      ...draft,
      reviewRevision: "b".repeat(64),
      bills: [{ ...draft.bills[0], status: "active", revision: 2 }],
      plan: {
        ...draft.plan,
        billsMonthlyCents: 120_000,
        categories: draft.plan.categories.map((row) =>
          row.name === "Fitness" ? { ...row, billsMonthlyCents: 0 } : row,
        ),
      },
    },
    profileVersion: 2,
  });
  press("Correct");
  await screen.findByText("How your budget works");
  press("Next");
  await screen.findByText("Does this budget for December look right?");
  expect(h.api.confirmFinanceSetupDraft).toHaveBeenCalledWith({
    reviewRevision: "a".repeat(64),
    idempotencyKey: expect.any(String),
    pay: [{ id: id(1), revision: 1, keep: true, amountCents: 210_000, nextDate: "2026-12-12" }],
    payReview: {},
    bills: [],
  });
  expect(h.api.confirmFinanceSetupDraft).toHaveBeenLastCalledWith({
    reviewRevision: "a".repeat(64),
    idempotencyKey: expect.any(String),
    pay: [],
    bills: [
      { id: id(2), revision: 1, keep: true },
      { id: id(3), revision: 4, keep: false },
    ],
  });

  expect(screen.getByText("$1,500.00 a month")).toBeTruthy();
  screen.getByText("Fixed · $1,200.00");
  screen.getByText("Flexible · $1,500.00");
  expect(screen.getAllByText("Your average over 3 months")).toHaveLength(3);
  press("Looks good");
  await screen.findByText("Approve this budget?");
  screen.getByText("Housing, Groceries, Fitness");
  expect(h.api.createFinanceBudget).not.toHaveBeenCalled();
  press("Approve budget");
  await screen.findByText("Moves money, pays bills, or signs in to your bank.");
  expect(h.api.createFinanceBudget).toHaveBeenCalledWith(
    expect.objectContaining({
      effectiveFrom: "2026-12",
      status: "proposed",
      resources: [
        {
          key: `Pay ${id(1)}`,
          kind: "income",
          amount: 4333.33,
          sourceId: id(1),
          description: "Harbor payroll",
          payday: true,
          setupRevision: "b".repeat(64),
          setupGoals: {
            mode: "reviewed",
            goals: [
              {
                id: knownGoal.id,
                version: 1,
                progress: { state: "unknown", reason: "missing_evidence" },
              },
            ],
          },
        },
      ],
      allocations: [
        fixed("Housing", id(20), 1200),
        flexible("Groceries", id(21), 1000),
        flexible("Fitness", id(22), 500),
        {
          key: "Buffer",
          kind: "buffer",
          amount: 1633.33,
          description: "What’s left after bills, spending and goals",
        },
      ],
    }),
  );
  expect(h.api.approveFinanceBudget).toHaveBeenCalledWith({
    budgetVersionId: id(9),
    expectedVersion: 1,
    expectedProfileVersionId: id(8),
    approvalSource: "user_instruction",
    idempotencyKey: expect.any(String),
  });
  expect(h.success).toHaveBeenCalledWith("Your budget is approved", { id: "feedback" });
  press("Got it");
  await screen.findByText("Should nohmi notify you about your money?");

  press("Yes, tell me");
  await reviewAndSave();
  await screen.findByText("Finances is set up");
  expect(h.notifications.change).toHaveBeenCalledWith(true);
  expect(h.api.saveFinanceOnboardingAnswers).toHaveBeenCalledWith({
    expectedRevision: 2,
    idempotencyKey: expect.any(String),
    answers: [
      { questionId: "profile:monthly_take_home", disposition: "answered" },
      { questionId: "profile:debts", disposition: "unknown" },
    ],
    displayPreferencesReviewed: true,
    automationChoice: "later",
  });
  expect(h.api.completeFinanceOnboarding).toHaveBeenCalledWith({
    expectedRevision: 3,
    idempotencyKey: expect.any(String),
    automationChoice: "later",
  });
  expect(screen.getByText("About $1,300.00 left until Dec 11")).toBeTruthy();
  expect(screen.getByText("1 paycheck confirmed")).toBeTruthy();
  expect(screen.getByText("1 bill")).toBeTruthy();
  expect(screen.getByText("Plan approved")).toBeTruthy();
  expect(h.haptic).toHaveBeenCalledWith("success");
  press("Set up an agent");
  expect(h.replace).toHaveBeenCalledWith("/finance-automations");
  press("Go to Finances");
  expect(h.replace).toHaveBeenCalledWith("/finances");
  expectResultSaidOnce();
});

it("says it can't tell instead of inventing a verdict or a plan", async () => {
  const unknown: FinanceSetupDraft = {
    ...draft,
    verdict: { state: "unknown", reason: "no_payday" },
    pay: [],
    bills: [],
    notSpending: { items: [], transferCount: 0, cardPaymentCount: 0, refundCount: 0 },
    plan: { ...draft.plan, incomeMonthlyCents: null, billsMonthlyCents: 0 },
  };
  h.api.getFinanceSetupDraft.mockResolvedValue(unknown);
  h.api.confirmFinanceSetupDraft.mockResolvedValue({ draft: unknown, profileVersion: 1 });
  mount();
  await screen.findByText("Can’t tell yet");
  expect(
    screen.getByText("Confirm your current pay and an upcoming payday to see what’s left."),
  ).toBeTruthy();
  press("Review bills");
  await screen.findByText("No bills found yet.");
  press("Continue");
  await screen.findByText("How your budget works");
  press("Next");
  await screen.findByText("Does this budget for December look right?");
  expect(button("Looks good").disabled).toBe(true);
  expect(
    screen.getByText(/Can’t tell yet: nohmi hasn’t found steady pay, so there’s nothing to budget/),
  ).toBeTruthy();
  press("Skip for now");
  await screen.findByText("Moves money, pays bills, or signs in to your bank.");
  press("Got it");
  await reviewAndSave();
  await waitFor(() => expect(h.api.completeFinanceOnboarding).toHaveBeenCalled());
  await screen.findByText("No plan yet");
  expect(h.api.createFinanceBudget).not.toHaveBeenCalled();
});

it("keeps an existing budget instead of approving another", async () => {
  h.api.getFinanceBudget.mockResolvedValue(result({ id: id(7), status: "active" }));
  mount();
  await screen.findByText("Draft");
  confirmDraftBills();
  await screen.findByText("How your budget works");
  press("Next");
  await screen.findByText("You already have a budget.");
  press("Continue");
  await screen.findByText("Moves money, pays bills, or signs in to your bank.");
  press("Got it");
  await reviewAndSave();
  await screen.findByText("Finances is set up");
  expect(h.api.createFinanceBudget).not.toHaveBeenCalled();
});

it("starts by connecting accounts, saying nohmi never sees the login or moves money", async () => {
  h.api.getFinanceSetupDraft.mockResolvedValue({ ...draft, source: "none" });
  mount();
  await screen.findByText("Connect your accounts");
  screen.getByText("nohmi never sees your bank login.");
  screen.getByText("nohmi can’t move money.");
  press("Connect accounts");
  expect(h.link).toHaveBeenCalled();
  fireEvent.click(screen.getByRole("link", { name: "How nohmi handles your money" }));
  expect(h.openURL).toHaveBeenCalledWith("https://nohmi.xyz/docs/guide/#finances");
  press("Later");
  expect(h.back).toHaveBeenCalled();
});

it("returns to Finances when setup is opened directly and postponed", async () => {
  h.api.getFinanceSetupDraft.mockResolvedValue({ ...draft, source: "none" });
  mount();
  await screen.findByText("Connect your accounts");
  h.canGoBack.mockReturnValueOnce(false);
  press("Later");
  expect(h.replace).toHaveBeenCalledWith("/finances");
  expect(h.back).not.toHaveBeenCalled();
  expect(h.api.completeFinanceOnboarding).not.toHaveBeenCalled();
});

const synced = (n: number, values: Record<string, unknown>) => ({
  id: id(n),
  institution: "Synthetic Bank",
  provider: "plaid",
  kind: "cash",
  balance: 100,
  currencyCode: "USD",
  includeInPlanning: true,
  ownershipType: "unknown",
  ownershipShare: null,
  providerType: "depository",
  providerSubtype: "checking",
  providerConnectionId: "item-bank",
  confirmedRole: null,
  parentAccountId: null,
  purposeCategoryId: null,
  notes: null,
  updatedAt: "2026-12-06T12:00:00.000Z",
  ...values,
});

it("shows every account with its kind, then checks each one before the draft", async () => {
  h.api.listFinanceAccounts.mockResolvedValue({
    // Listed vault first: setup still walks each account, then the vaults inside it.
    accounts: [
      synced(6, { name: "Travel vault", providerSubtype: "cash management", balance: 1250 }),
      synced(5, { name: "Everyday checking", accountMask: "4821", balance: 2060 }),
      synced(8, { name: "Emergency fund vault", providerSubtype: "cash management", balance: 900 }),
      synced(7, {
        name: "Freedom",
        kind: "debt",
        providerType: "credit",
        providerSubtype: "credit card",
        balance: 640,
        providerConnectionId: "item-card",
      }),
    ],
  });
  h.api.getFinanceCategories.mockResolvedValue([
    { id: id(71), name: "Income", slug: "income", group: "Financial", color: null, isSystem: true },
    { id: id(70), name: "Gas", slug: "gas", group: "Transport", color: null, isSystem: false },
  ]);
  h.api.updateFinanceAccount.mockImplementation(savedAccount);
  mount();
  await screen.findByText("4 accounts found. All right?");
  screen.getByText("Bank account · checking");
  expect(screen.getAllByText("Vault inside Everyday checking")).toHaveLength(2);
  screen.getByText("Credit card");
  const emergency = screen.getByText("Emergency fund vault");
  const travel = screen.getByText("Travel vault");
  expect(emergency.compareDocumentPosition(travel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  press("Check each one");

  // nohmi's guess is filled in; going on confirms it and says the money is yours.
  await screen.findByText("Account 1 of 4");
  expect(screen.getByRole("radio", { name: "Checking" })).toHaveAttribute("aria-checked", "true");
  press("Next account");
  await waitFor(() =>
    expect(h.api.updateFinanceAccount).toHaveBeenCalledWith(id(5), {
      role: "checking",
      ownershipType: "individual",
      ownershipShare: 1,
      expectedUpdatedAt: "2026-12-06T12:00:00.000Z",
      idempotencyKey: expect.any(String),
    }),
  );
  expect(h.success).toHaveBeenCalledWith(
    "Saved Everyday checking",
    expect.objectContaining({ id: "feedback" }),
  );

  // The vault is one "What is it?" answer, with its parent filled in.
  await screen.findByText("Account 2 of 4");
  expect(screen.getByRole("radio", { name: "A vault inside another account" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  screen.getByText("Inside which account?");
  // Another vault, even one nohmi only guessed, can't hold this one.
  expect(screen.queryByRole("radio", { name: "Travel vault" })).toBeNull();
  fireEvent.click(screen.getByRole("checkbox", { name: "Emergency only" }));
  press("Next account");
  await waitFor(() =>
    expect(h.api.updateFinanceAccount).toHaveBeenLastCalledWith(
      id(8),
      expect.objectContaining({ role: "vault", parentAccountId: id(5), notes: "Emergency only" }),
    ),
  );

  await screen.findByText("Account 3 of 4");
  press("Next account");

  // A card says what it's for and can be left out of what's yours.
  await screen.findByText("Account 4 of 4");
  // Money coming in or moving between accounts isn't something a card is for.
  expect(screen.queryByRole("radio", { name: "Income" })).toBeNull();
  fireEvent.click(screen.getByRole("radio", { name: "Gas" }));
  fireEvent.click(screen.getByRole("switch", { name: "This card is yours" }));
  press("Done");
  await waitFor(() =>
    expect(h.api.updateFinanceAccount).toHaveBeenLastCalledWith(
      id(7),
      expect.objectContaining({
        role: "credit_card",
        purposeCategoryId: id(70),
        includeInPlanning: false,
      }),
    ),
  );
  await screen.findByText("Draft");
  expectResultSaidOnce();
});

/** A completed account save, at a version later than the one the screen showed. */
const savedUpdatedAt = "2026-12-06T12:05:00.000Z";
const savedAccount = async (accountId: string) => ({
  outcome: "completed",
  data: { id: accountId, updatedAt: savedUpdatedAt },
  communication: { headline: "Saved" },
});

it("undoes a saved account with the exact inverse", async () => {
  h.api.listFinanceAccounts.mockResolvedValue({
    accounts: [
      synced(5, { name: "Everyday checking", ownershipType: "individual", ownershipShare: 1 }),
    ],
  });
  h.api.updateFinanceAccount.mockImplementation(savedAccount);
  mount();
  await screen.findByText("1 account found. Right?");
  press("Check each one");
  await screen.findByText("Account 1 of 1");
  fireEvent.click(screen.getByRole("radio", { name: "Savings" }));
  press("Done");
  await waitFor(() => expect(h.success).toHaveBeenCalled());
  const [, options] = h.success.mock.calls[0] as unknown as [
    string,
    { action: { onClick: () => void } },
  ];
  options.action.onClick();
  await waitFor(() =>
    expect(h.api.updateFinanceAccount).toHaveBeenLastCalledWith(id(5), {
      role: null,
      kind: "cash",
      // Undo only applies over the version the save produced.
      expectedUpdatedAt: savedUpdatedAt,
      idempotencyKey: expect.any(String),
    }),
  );
  const [save, undo] = h.api.updateFinanceAccount.mock.calls.map((call) => call[1].idempotencyKey);
  expect(undo).not.toBe(save);
});

it("keeps the person on an account whose save failed", async () => {
  h.api.listFinanceAccounts.mockResolvedValue({
    accounts: [synced(5, { name: "Everyday checking" })],
  });
  h.api.updateFinanceAccount.mockRejectedValue(new Error("offline"));
  mount();
  await screen.findByText("1 account found. Right?");
  press("Check each one");
  await screen.findByText("Account 1 of 1");
  press("Done");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Couldn’t confirm Everyday checking was saved. Try again; it won’t be saved twice.",
      { id: "feedback" },
    ),
  );
  screen.getByText("Account 1 of 1");
  expectResultSaidOnce();
  // A retry of the same unconfirmed save reuses its key, so it can't apply twice.
  press("Done");
  await waitFor(() => expect(h.api.updateFinanceAccount).toHaveBeenCalledTimes(2));
  const [first, retry] = h.api.updateFinanceAccount.mock.calls.map(
    (call) => call[1].idempotencyKey,
  );
  expect(retry).toBe(first);
});

it("reloads after a conflict and reports an unconfirmed save without moving on", async () => {
  mount();
  await screen.findByText("Draft");
  h.api.confirmFinanceSetupDraft.mockRejectedValueOnce(rejection(409));
  confirmDraftBills();
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Something changed since this was shown. Nothing was saved; check again.",
      { id: "feedback" },
    ),
  );
  await waitFor(() => expect(h.api.getFinanceSetupDraft).toHaveBeenCalledTimes(2));
  expect(screen.getByText("Draft")).toBeTruthy();

  h.api.confirmFinanceSetupDraft.mockRejectedValueOnce(rejection(502));
  confirmDraftBills();
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Couldn’t confirm this was saved. Try again; it won’t be saved twice.",
      { id: "feedback" },
    ),
  );
  const [first] = h.api.confirmFinanceSetupDraft.mock.calls.at(-1) ?? [];
  h.api.confirmFinanceSetupDraft.mockResolvedValueOnce({ draft, profileVersion: 1 });
  press("Correct");
  await screen.findByText("How your budget works");
  const [retry] = h.api.confirmFinanceSetupDraft.mock.calls.at(-1) ?? [];
  expect(retry.idempotencyKey).toBe(first.idempotencyKey);
  expectResultSaidOnce();
});

it("does not show completion when the server still has a blocker", async () => {
  h.api.saveFinanceOnboardingAnswers.mockResolvedValue({
    ...saved,
    source: { ...saved.source, state: "missing" },
  });
  mount();
  await skipToBudget();
  press("Skip for now");
  await screen.findByText("Moves money, pays bills, or signs in to your bank.");
  press("Got it");
  await screen.findByText("Add debt");
  press("Not sure yet");
  await screen.findByText("Transaction view");
  press("Continue");
  await screen.findByText("Spending view");
  press("Continue");
  press("Finish setup");
  await screen.findByText("Add an account or import records to continue.");
  expect(h.api.completeFinanceOnboarding).not.toHaveBeenCalled();
  expect(screen.queryByText("Finances is set up")).toBeNull();
});

it("reports a budget that was saved but not approved", async () => {
  h.api.createFinanceBudget.mockResolvedValue(
    result({ id: id(9), version: 1, status: "proposed", profileVersionId: null }),
  );
  h.api.approveFinanceBudget.mockResolvedValue(
    result({ id: id(9), version: 1, status: "proposed" }),
  );
  mount();
  await skipToBudget();
  press("Looks good");
  await screen.findByText("Approve this budget?");
  press("Approve budget");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Your budget was saved but not approved. Approve it from Plan.",
      { id: "feedback" },
    ),
  );
  expect(screen.getByText("Approve this budget?")).toBeTruthy();
});

it("balances the plan to the cent or refuses when pay doesn't cover it", () => {
  expect(planNumbers(draft, 150_000)).toEqual({
    income: 433_333,
    bills: 124_000,
    flexible: 150_000,
    buffer: 159_333,
  });
  expect(planNumbers(draft, 400_000)).toBeNull();
  expect(planNumbers(draft, null)).toBeNull();
});

it("splits bills and flexible spending across categories to the cent, then funds goals", () => {
  const numbers = { income: 433_333, bills: 124_000, flexible: 100_001, buffer: 209_332 };
  const goal = (n: number, name: string, extra: Partial<FinanceGoal>) =>
    ({
      id: id(n),
      name,
      status: "active",
      priority: "medium",
      currentAmount: 0,
      progress: progress(Math.round((extra.currentAmount ?? 0) * 100)),
      targetAmount: 3000,
      deadline: "2027-09-01",
      version: 1,
      ...extra,
    }) as FinanceGoal;
  const goals = [
    goal(80, "A big trip", {}),
    goal(81, "Emergency fund", { priority: "high", targetAmount: 30_000, deadline: "2027-12-01" }),
    goal(82, "Someday", { deadline: null }),
    goal(83, "Done already", { currentAmount: 3000 }),
  ];
  const result = budgetLines(draft, numbers, goals);
  expect(result?.lines.map(({ key, group, cents }) => ({ key, group, cents }))).toEqual([
    { key: "Housing", group: "fixed", cents: 120_000 },
    { key: "Fitness bills", group: "fixed", cents: 4_000 },
    { key: "Groceries", group: "flexible", cents: 66_667 },
    { key: "Fitness", group: "flexible", cents: 33_334 },
    // Highest priority first: $30,000 over 12 months takes everything that's left.
    { key: "Emergency fund", group: "saving", cents: 209_332 },
  ]);
  expect(result?.lines.at(-1)?.reason).toBe(
    "$30,000.00 by Dec 2027 needs $2,500.00 a month; this is what’s left",
  );
  expect(result?.buffer).toBe(0);
  const roomy = budgetLines(draft, { ...numbers, buffer: 500_000 }, goals);
  expect(roomy?.lines.slice(4).map(({ key, cents, reason }) => ({ key, cents, reason }))).toEqual([
    { key: "Emergency fund", cents: 250_000, reason: "$30,000.00 by Dec 2027" },
    { key: "A big trip", cents: 33_334, reason: "$3,000.00 by Sep 2027" },
  ]);
  expect(roomy?.buffer).toBe(500_000 - 250_000 - 33_334);
  const uncategorized = { ...draft, plan: { ...draft.plan, categories: [] } };
  expect(budgetLines(uncategorized, numbers, [])).toBeNull();
  // $124 of bills nohmi couldn't categorize are shared across the categories with bills.
  const shared = budgetLines(draft, { ...numbers, bills: 136_400, buffer: 196_932 }, []);
  expect(shared?.lines[0]).toMatchObject({
    key: "Housing",
    cents: 132_000,
    reason: "$1,200.00 in bills here, plus a share of bills without a category",
  });
});

it("asks for everything left when a goal is due this month", () => {
  const due = {
    status: "active",
    deadline: "2026-12-31",
    targetAmount: 500,
    currentAmount: 100.5,
    version: 1,
    progress: progress(10050),
  } as FinanceGoal;
  expect(goalMonthlyCents(due, "2026-12-06")).toBe(39_950);
  expect(goalMonthlyCents({ ...due, status: "paused" }, "2026-12-06")).toBeNull();
});

it("opens the person's own Claude with the budget prompt", async () => {
  mount();
  await skipToBudget();
  press("Continue with Claude");
  const [url] = h.openURL.mock.calls.at(-1) as unknown as [string];
  expect(url.startsWith("https://claude.ai/new?q=")).toBe(true);
  const prompt = decodeURIComponent(url.slice("https://claude.ai/new?q=".length));
  expect(prompt).toContain("create_finance_budget for 2026-12");
  expect(prompt).toContain("Don’t approve it.");
  expect(h.api.createFinanceBudget).not.toHaveBeenCalled();
});

it("finds a budget made with Claude on return and approves that one", async () => {
  const fromClaude = {
    id: id(60),
    version: 1,
    status: "proposed",
    profileVersionId: id(8),
    createdByActorType: "agent",
    effectiveFrom: "2026-12",
    createdAt: "2026-12-06T21:12:00.000Z",
    allocations: [
      { key: "Rent", kind: "spending", categoryId: id(20), amount: 1200, group: "fixed" },
      { key: "Groceries", kind: "spending", categoryId: id(21), amount: 900, group: "flexible" },
      { key: "Gifts", kind: "spending", amount: 50, group: "flexible" },
      { key: "Big trip", kind: "goal", goalId: id(72), amount: 190, group: "saving" },
      { key: "Buffer", kind: "buffer", amount: 1993.33 },
    ],
  };
  // Nothing from Claude at first; it appears when the app comes back to the front.
  let latest: typeof fromClaude | null = null;
  h.api.getFinanceBudget.mockImplementation(async () => result(latest));
  h.api.approveFinanceBudget.mockResolvedValue(
    result({ id: id(60), version: 1, status: "active" }),
  );
  mount();
  await skipToBudget();
  press("Continue with Claude");
  latest = fromClaude;
  const [, onChange] = h.appState.mock.calls.at(-1) as unknown as [string, (s: string) => void];
  onChange("active");
  await screen.findByText("Use the budget you made with Claude?");
  screen.getByText("Big trip");
  screen.getByText("2 lines");
  press("Start over");
  await screen.findByText("Does this budget for December look right?");
  expect(screen.queryByText("Use the budget you made with Claude?")).toBeNull();
  press("Back");
  await screen.findByText("How your budget works");
  press("Next");
  await screen.findByText("Does this budget for December look right?");
}, 10_000);

it("continues a budget made with Claude without making another", async () => {
  h.api.getFinanceBudget.mockResolvedValue(
    result({
      id: id(60),
      version: 2,
      status: "proposed",
      profileVersionId: id(8),
      createdByActorType: "agent",
      effectiveFrom: "2026-12",
      createdAt: "2026-12-06T21:12:00.000Z",
      allocations: [
        { key: "Rent", kind: "spending", categoryId: id(20), amount: 1200, group: "fixed" },
        { key: "Gifts", kind: "spending", amount: 50, group: "flexible" },
        { key: "Big trip", kind: "goal", goalId: id(72), amount: 190, group: "saving" },
      ],
    }),
  );
  h.api.approveFinanceBudget.mockResolvedValue(
    result({ id: id(60), version: 2, status: "active" }),
  );
  mount();
  await screen.findByText("Draft");
  confirmDraftBills();
  await screen.findByText("How your budget works");
  press("Next");
  await screen.findByText("Use the budget you made with Claude?");
  press("Continue");
  await screen.findByText("Approve this budget?");
  screen.getByText("Approving makes this your budget from December. Change it any time from Plan.");
  screen.getByText("Rent");
  screen.getByText("Has no category, so nohmi can’t follow it from bank data");
  press("Approve budget");
  await screen.findByText("Moves money, pays bills, or signs in to your bank.");
  expect(h.api.createFinanceBudget).not.toHaveBeenCalled();
  expect(h.api.approveFinanceBudget).toHaveBeenCalledWith({
    budgetVersionId: id(60),
    expectedVersion: 2,
    expectedProfileVersionId: id(8),
    approvalSource: "user_instruction",
    idempotencyKey: expect.any(String),
  });
  expect(h.success).toHaveBeenCalledWith("Your budget is approved", { id: "feedback" });
  expectResultSaidOnce();
});

it("ignores an agent's proposal for another month", async () => {
  h.api.getFinanceBudget.mockResolvedValue(
    result({
      id: id(61),
      version: 1,
      status: "proposed",
      profileVersionId: id(8),
      createdByActorType: "agent",
      effectiveFrom: "2026-10",
      createdAt: "2026-10-02T09:00:00.000Z",
      allocations: [
        { key: "Rent", kind: "spending", categoryId: id(20), amount: 1200, group: "fixed" },
      ],
    }),
  );
  mount();
  await screen.findByText("Draft");
  confirmDraftBills();
  await screen.findByText("How your budget works");
  press("Next");
  await screen.findByText("Does this budget for December look right?");
  expect(screen.queryByText("Use the budget you made with Claude?")).toBeNull();
});

it("won't approve a budget it can't split into categories", async () => {
  const uncategorized = { ...draft, plan: { ...draft.plan, categories: [] } };
  h.api.getFinanceSetupDraft.mockResolvedValue(uncategorized);
  h.api.confirmFinanceSetupDraft.mockResolvedValue({ draft: uncategorized, profileVersion: 1 });
  mount();
  await skipToBudget();
  expect(button("Looks good").disabled).toBe(true);
  expect(screen.getByText(/Can’t tell yet: nohmi needs categorized spending/)).toBeTruthy();
  expect(h.api.createFinanceBudget).not.toHaveBeenCalled();
});

const fixed = (key: string, categoryId: string, amount: number) => ({
  key,
  kind: "spending",
  categoryId,
  amount,
  description: "Your confirmed bills",
  group: "fixed",
});
const flexible = (key: string, categoryId: string, amount: number) => ({
  key,
  kind: "spending",
  categoryId,
  amount,
  description: "Your average over 3 months",
  group: "flexible",
});

/** From the draft through bills, transfers and How it works to the budget. */
async function skipToBudget() {
  await screen.findByText("Draft");
  confirmDraftBills();
  await screen.findByText("How your budget works");
  press("Next");
  await screen.findByText("Does this budget for December look right?");
}

const undoOf = (_toast: typeof h.success, call: number) =>
  (h.success.mock.calls[call] as unknown as [string, { action: { onClick: () => void } }])[1].action
    .onClick;

it("asks about you, goals and what to keep in mind, saving each with an Undo", async () => {
  h.api.getFinancialProfile.mockResolvedValue(result(null));
  h.api.getFinanceProfile.mockResolvedValue(null);
  h.api.listFinanceGoals.mockResolvedValue(result([]));
  const aboutSaved = {
    ...knownProfile,
    householdSize: 2,
    preferences: { ...knownProfile.preferences, notes: [] },
    version: 1,
  };
  h.api.updateFinancialProfile
    .mockResolvedValueOnce(result(aboutSaved))
    .mockResolvedValueOnce(result({ ...aboutSaved, version: 2 }))
    .mockResolvedValueOnce(result({ ...aboutSaved, version: 3 }))
    .mockResolvedValueOnce(result({ ...aboutSaved, version: 4 }));
  h.api.updateFinanceProfile
    .mockResolvedValueOnce({ ...knownPayroll, updatedAt: "2026-12-06T10:00:00.000Z" })
    .mockResolvedValueOnce(knownPayroll);
  const car = { ...knownGoal, id: id(80), name: "A car", version: 1 };
  h.api.manageFinanceGoal.mockResolvedValueOnce(result(car)).mockResolvedValueOnce(result(car));
  mount();

  await screen.findByText("A few things about you");
  expect(screen.getByText("Your history · 3 of 12 months")).toBeTruthy();
  expect((screen.getByLabelText("Where you live") as HTMLInputElement).value).toBe("Durham, NC");
  expect(
    screen.getByText(
      "Filled in from your phone. City and state are enough. nohmi uses it for taxes and local prices.",
    ),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole("radio", { name: "Me and a partner" }));
  fireEvent.click(screen.getByRole("radio", { name: "Rent" }));
  press("Continue");
  await screen.findByText("What are you saving for?");
  expect(h.api.updateFinancialProfile).toHaveBeenCalledWith({
    expectedVersion: 0,
    idempotencyKey: expect.any(String),
    changes: { jurisdiction: "Durham, NC", householdSize: 2, dependents: 0 },
  });
  expect(h.api.updateFinanceProfile).toHaveBeenCalledWith(
    expect.objectContaining({ housingStatus: "renting", expectedUpdatedAt: null }),
  );
  expect(h.success).toHaveBeenCalledWith("Saved about you", expect.objectContaining({}));
  undoOf(h.success, 0)();
  await waitFor(() =>
    expect(h.api.updateFinancialProfile).toHaveBeenLastCalledWith({
      expectedVersion: 1,
      idempotencyKey: expect.any(String),
      changes: { jurisdiction: null, householdSize: null, dependents: null },
    }),
  );
  await waitFor(() =>
    expect(h.api.updateFinanceProfile).toHaveBeenLastCalledWith(
      expect.objectContaining({
        housingStatus: null,
        expectedUpdatedAt: "2026-12-06T10:00:00.000Z",
      }),
    ),
  );

  expect(button("Skip")).toBeTruthy();
  fireEvent.click(screen.getByRole("checkbox", { name: "A car" }));
  expect(button("Save goals").disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("A car amount"), { target: { value: "8000" } });
  press("Save goals");
  await screen.findByText("What should nohmi keep in mind?");
  expect(h.api.manageFinanceGoal).toHaveBeenCalledWith({
    operation: "create",
    name: "A car",
    targetAmount: 8000,
    deadline: null,
    priority: "medium",
    idempotencyKey: expect.any(String),
  });
  undoOf(h.success, 2)();
  await waitFor(() =>
    expect(h.api.manageFinanceGoal).toHaveBeenLastCalledWith({
      operation: "remove",
      goalId: id(80),
      expectedVersion: 1,
      idempotencyKey: expect.any(String),
    }),
  );

  fireEvent.click(screen.getByRole("checkbox", { name: "My income changes" }));
  fireEvent.change(screen.getByLabelText("Write your own"), {
    target: { value: "Saving for a move" },
  });
  press("Save");
  await screen.findByText("Draft");
  // The Undo above saved version 2; keep in mind writes on top of it.
  expect(h.api.updateFinancialProfile).toHaveBeenLastCalledWith({
    expectedVersion: 2,
    idempotencyKey: expect.any(String),
    changes: {
      preferences: {
        bufferTarget: null,
        debtPriority: null,
        emergencyReserveMonths: null,
        notes: ["My income changes", "Saving for a move"],
      },
    },
  });
  expectResultSaidOnce();
});

it("skips each ask without saving anything", async () => {
  h.api.getFinancialProfile.mockResolvedValue(result(null));
  h.api.getFinanceProfile.mockResolvedValue(null);
  h.api.listFinanceGoals.mockResolvedValue(result([]));
  mount();
  await screen.findByText("A few things about you");
  fireEvent.change(screen.getByLabelText("Where you live"), { target: { value: "" } });
  press("Continue");
  await screen.findByText("What are you saving for?");
  press("Skip");
  await screen.findByText("What should nohmi keep in mind?");
  press("Skip");
  await screen.findByText("Draft");
  expect(h.api.updateFinancialProfile).not.toHaveBeenCalled();
  expect(h.api.updateFinanceProfile).not.toHaveBeenCalled();
  expect(h.api.manageFinanceGoal).not.toHaveBeenCalled();
});

it("keeps a family's size, refuses a size under two, and says which part of about you saved", async () => {
  const family = { ...knownProfile, householdSize: 4, dependents: 2 };
  h.api.getFinancialProfile.mockResolvedValue(result(family));
  h.api.getFinanceProfile.mockResolvedValue(null);
  h.api.listFinanceGoals.mockResolvedValue(result([]));
  h.api.updateFinancialProfile
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(result({ ...family, householdSize: 3, version: 2 }));
  h.api.updateFinanceProfile.mockRejectedValueOnce(new Error("offline"));
  mount(<FinanceSetupFlow />);
  await screen.findByText("A few things about you");
  // A stored household of four with dependents reads back as a family of four.
  expect(screen.getByRole("radio", { name: "A family" }).getAttribute("aria-checked")).toBe("true");
  const size = screen.getByLabelText("How many people, you included") as HTMLInputElement;
  expect(size.value).toBe("4");
  fireEvent.change(size, { target: { value: "1" } });
  expect(screen.getByText("Enter how many people, 2 or more.")).toBeTruthy();
  expect(button("Continue").disabled).toBe(true);
  fireEvent.change(size, { target: { value: "3" } });
  expect(screen.queryByText("Enter how many people, 2 or more.")).toBeNull();
  fireEvent.change(screen.getByLabelText("Where you live"), { target: { value: "Raleigh, NC" } });
  expect(
    screen.getByText("City and state are enough. nohmi uses it for taxes and local prices."),
  ).toBeTruthy();
  press("Continue");
  await waitFor(() => expect(h.error).toHaveBeenCalledTimes(1));
  expect(String(h.error.mock.calls[0]?.[0])).not.toContain("The rest was saved.");
  expect(screen.getByText("A few things about you")).toBeTruthy();
  fireEvent.click(screen.getByRole("radio", { name: "Own" }));
  press("Continue");
  await waitFor(() => expect(h.error).toHaveBeenCalledTimes(2));
  expect(String(h.error.mock.calls[1]?.[0])).toContain("The rest was saved.");
  // The retry reuses the first attempt's key and sends only what changed; dependents stay as known.
  const [first, retry] = h.api.updateFinancialProfile.mock.calls.map(([input]) => input);
  expect(retry).toEqual(first);
  expect(retry.changes).toEqual({ jurisdiction: "Raleigh, NC", householdSize: 3 });
  expectResultSaidOnce();
});

it("adds goals typed in, checks their dates, and removes both on Undo", async () => {
  h.api.listFinanceGoals.mockResolvedValue(result([]));
  const boat = { ...knownGoal, id: id(83), name: "A boat", version: 1 };
  const school = { ...knownGoal, id: id(84), name: "School", version: 1 };
  h.api.manageFinanceGoal
    .mockResolvedValueOnce(result(boat))
    .mockResolvedValueOnce(result(school))
    .mockResolvedValueOnce(result(boat))
    .mockResolvedValueOnce(result(school));
  mount();
  await screen.findByText("What are you saving for?");
  const own = screen.getByLabelText("Add your own goal");
  fireEvent.change(own, { target: { value: "  A boat " } });
  fireEvent.click(screen.getByRole("checkbox", { name: "Add" }));
  expect((own as HTMLInputElement).value).toBe("");
  fireEvent.change(own, { target: { value: "School" } });
  fireEvent.keyDown(own, { key: "Enter" });
  fireEvent.submit(own);
  fireEvent.change(screen.getByLabelText("A boat amount"), { target: { value: "5000" } });
  fireEvent.change(screen.getByLabelText("School amount"), { target: { value: "20000" } });
  fireEvent.change(screen.getByLabelText("A boat date"), { target: { value: "2027-13-45" } });
  expect(
    screen.getByText("Each goal needs an amount. A date is optional, like 2027-06-01."),
  ).toBeTruthy();
  fireEvent.change(screen.getByLabelText("A boat date"), { target: { value: "2027-02-29" } });
  expect(screen.getByRole("button", { name: "Save goals" })).toHaveProperty("disabled", true);
  expect(h.api.manageFinanceGoal).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("A boat date"), { target: { value: " 2028-02-29 " } });
  press("Save goals");
  await waitFor(() => expect(h.success).toHaveBeenCalledWith("2 goals added", expect.anything()));
  expect(h.api.manageFinanceGoal).toHaveBeenNthCalledWith(
    1,
    expect.objectContaining({ name: "A boat", targetAmount: 5000, deadline: "2028-02-29" }),
  );
  undoOf(h.success, 0)();
  await waitFor(() =>
    expect(h.api.manageFinanceGoal).toHaveBeenLastCalledWith(
      expect.objectContaining({ operation: "remove", goalId: id(84) }),
    ),
  );
  expectResultSaidOnce();
});

it("creates each setup goal once after a lost response and a rate-limited retry", async () => {
  h.api.listFinanceGoals.mockResolvedValue(result([]));
  const trip = { ...knownGoal, id: id(81), name: "A big trip", version: 1 };
  const cars = new Map<string, FinanceGoal>();
  function createCar({ idempotencyKey }: { idempotencyKey: string }) {
    const car = cars.get(idempotencyKey) ?? { ...knownGoal, id: id(82 + cars.size), name: "A car" };
    cars.set(idempotencyKey, car);
    return result(car);
  }
  h.api.manageFinanceGoal
    .mockResolvedValueOnce(result(trip))
    .mockImplementationOnce(async (input) => {
      createCar(input);
      throw new Error("lost response");
    })
    .mockRejectedValueOnce(rejection(429))
    .mockImplementationOnce(async (input) => createCar(input));
  mount();
  await screen.findByText("What are you saving for?");
  fireEvent.click(screen.getByRole("checkbox", { name: "A big trip" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "A car" }));
  fireEvent.change(screen.getByLabelText("A big trip amount"), { target: { value: "3000" } });
  fireEvent.change(screen.getByLabelText("A car amount"), { target: { value: "8000" } });
  press("Save goals");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Couldn’t confirm goal was saved. Try again; it won’t be saved twice. 1 was added; saving again adds only the rest.",
      { id: "feedback" },
    ),
  );
  expect(screen.getByText("What are you saving for?")).toBeTruthy();
  expect(h.api.manageFinanceGoal).toHaveBeenCalledTimes(2);
  press("Save goals");
  await waitFor(() => expect(h.error).toHaveBeenCalledTimes(2));
  press("Save goals");
  await screen.findByText("Draft");
  const calls = h.api.manageFinanceGoal.mock.calls.map(([input]) => input);
  expect(calls.map((input) => input.name)).toEqual(["A big trip", "A car", "A car", "A car"]);
  expect(calls[1].idempotencyKey).toEqual(expect.any(String));
  expect(calls.slice(2)).toEqual([calls[1], calls[1]]);
  expect(cars.size).toBe(1);
  expect(h.error).toHaveBeenLastCalledWith(expect.stringMatching(/confirm/i), { id: "feedback" });
  expect(h.success).toHaveBeenCalledWith("2 goals added", expect.anything());
  expectResultSaidOnce();
});

it("shows the history read so far while the bank is still syncing", async () => {
  h.api.getFinanceSetupDraft.mockResolvedValue({
    ...draft,
    source: "syncing",
    history: { months: 7 },
  });
  h.api.listFinanceGoals.mockResolvedValue(result([]));
  mount();
  await screen.findByText("Reading your history · 7 of 12 months");
  expect(screen.queryByText("That’s all your bank has shared so far.")).toBeNull();
});

const charge = (n: number, values: Record<string, unknown>) => ({
  id: id(n),
  accountId: id(5),
  amount: 45,
  category: null,
  categoryConfidence: null,
  categoryId: null,
  createdAt: "2026-12-01T00:00:00.000Z",
  currencyCode: "USD",
  date: "2026-11-03",
  direction: "expense",
  merchant: "Peak Gym",
  merchantId: null,
  needsReview: false,
  notes: null,
  pending: false,
  ...values,
});

it("adds a missed bill from a searched charge, with an Undo that removes it", async () => {
  h.api.listFinanceAccounts.mockResolvedValue({
    accounts: [
      synced(5, { name: "Checking", confirmedRole: "checking", ownershipType: "individual" }),
      synced(6, { name: "Cash jar", provider: "manual", confirmedRole: "checking" }),
    ],
  });
  h.api.getFinanceCategories.mockResolvedValue([{ id: id(22), name: "Fitness" }]);
  h.api.listFinanceTransactions.mockResolvedValue({
    nextCursor: null,
    items: [
      charge(30, { categoryId: id(22) }),
      charge(31, { merchant: "PEAK GYM #2231", date: "2026-10-03" }),
      charge(32, { merchant: "Paycheck", direction: "income", amount: 2000 }),
      charge(33, { merchant: "Cash jar spend", accountId: id(6) }),
      charge(34, { merchant: "Pending pizza", pending: true }),
    ],
  });
  const bill = {
    id: id(40),
    revision: 1,
    name: "Peak Gym",
    kind: "bill" as const,
    amountCents: 4_500,
    cadence: "monthly" as const,
    nextDate: "2027-01-03",
    status: "active" as const,
  };
  const withBill = { ...draft, bills: [...draft.bills, bill] };
  h.api.addFinanceSetupBill.mockResolvedValue({
    bill,
    linkedCharges: 1,
    categoryName: "Fitness",
    restored: false,
    draft: withBill,
  });
  h.api.updateFinanceRecurringObligation.mockResolvedValue({ id: id(40), status: "cancelled" });
  mount();
  await screen.findByText("Draft");
  press("Review bills");
  await screen.findByText("Are these 2 bills you still pay?");
  press("Add another one");

  await screen.findByText("Which charge is a bill?");
  await screen.findByRole("button", { name: "Peak Gym, $45.00 on Nov 3" });
  expect(screen.getByText("Nov 3 · Fitness · 2 charges")).toBeTruthy();
  // Income, pending charges and manual accounts are never offered.
  expect(screen.queryByText("Paycheck")).toBeNull();
  expect(screen.queryByText("Pending pizza")).toBeNull();
  expect(screen.queryByText("Cash jar spend")).toBeNull();
  fireEvent.change(screen.getByLabelText("Search your charges"), { target: { value: "gym" } });
  await waitFor(() =>
    expect(h.api.listFinanceTransactions).toHaveBeenLastCalledWith({
      search: "gym",
      from: "2025-12-05",
      limit: 200,
    }),
  );
  fireEvent.click(await screen.findByRole("button", { name: "Peak Gym, $45.00 on Nov 3" }));

  await screen.findByText("How often does Peak Gym charge you?");
  expect(button("Add bill").disabled).toBe(true);
  expect(screen.getByText("1 this year")).toBeTruthy();
  fireEvent.click(screen.getByRole("radio", { name: "Every month" }));
  expect(screen.getByText("Jan 3")).toBeTruthy();
  press("Add bill");

  await screen.findByText("Are these 3 bills you still pay?");
  expect(h.api.addFinanceSetupBill).toHaveBeenCalledWith({
    idempotencyKey: expect.any(String),
    transactionId: id(30),
    cadence: "monthly",
  });
  expect(h.loading).toHaveBeenCalledWith("Adding Peak Gym…");
  const [title, options] = h.success.mock.calls.at(-1) as unknown as [
    string,
    { duration: number; action: { label: string; onClick: () => void } },
  ];
  expect(title).toBe("Added Peak Gym as a bill");
  expect(options).toMatchObject({ action: { label: "Undo" } });
  expectResultSaidOnce();

  h.api.getFinanceSetupDraft.mockRejectedValueOnce(rejection(503)).mockResolvedValue(draft);
  options.action.onClick();
  options.action.onClick();
  await waitFor(() =>
    expect(h.success).toHaveBeenLastCalledWith("Peak Gym is no longer a bill", {
      id: "feedback",
    }),
  );
  expect(h.api.updateFinanceRecurringObligation).toHaveBeenCalledTimes(1);
  expect(h.api.updateFinanceRecurringObligation).toHaveBeenCalledWith(id(40), {
    expectedRevision: 1,
    status: "cancelled",
  });
  await screen.findByText(/Setup couldn’t be loaded/);
  expect(screen.queryByText("Peak Gym")).toBeNull();
  expect(screen.queryByText("All correct")).toBeNull();
  expect(h.api.confirmFinanceSetupDraft).not.toHaveBeenCalled();
  press("Try again");
  await screen.findByText("Are these 2 bills you still pay?");

  // Moving on saves the bills again, so the profile hears about what changed.
  press("All correct");
  await screen.findByText("nohmi won’t count 1 transfer as spending. Correct?");
  press("Correct");
  await waitFor(() => expect(h.api.confirmFinanceSetupDraft).toHaveBeenCalled());
  expectResultSaidOnce();
});

it("rechecks changed bill revisions across all pages after adding and undoing another bill", async () => {
  const extra = Array.from({ length: 49 }, (_, index) => ({
    ...draft.bills[1],
    id: id(100 + index),
    name: `Bill ${index}`,
  }));
  const bill = { ...draft.bills[1], id: id(40), name: "Peak Gym" };
  const rent = { ...draft.bills[0], revision: 2, amountCents: 145000 };
  const account = synced(5, { confirmedRole: "checking", ownershipType: "individual" });
  h.api.listFinanceAccounts.mockResolvedValue({ accounts: [account] });
  h.api.listFinanceTransactions.mockResolvedValue({ nextCursor: null, items: [charge(30, {})] });
  h.api.getFinanceSetupDraft.mockResolvedValue({ ...draft, bills: [...draft.bills, ...extra] });
  h.api.addFinanceSetupBill.mockResolvedValue({
    bill,
    linkedCharges: 1,
    draft: {
      ...draft,
      reviewRevision: "b".repeat(64),
      bills: [rent, draft.bills[1], ...extra, bill],
    },
  });
  h.api.updateFinanceRecurringObligation.mockResolvedValue({ id: bill.id, status: "cancelled" });

  mount();
  await screen.findByText("Draft");
  press("Review bills");
  press("Fix Rent");
  enterCorrection("Amount", "1350");
  fireEvent.click(screen.getByRole("checkbox", { name: "Gym is a bill" }));
  press("Review next bill");
  fireEvent.click(screen.getByRole("checkbox", { name: "Bill 48 is a bill" }));
  press("Add another one");
  fireEvent.click(await screen.findByRole("button", { name: "Peak Gym, $45.00 on Nov 3" }));
  fireEvent.click(await screen.findByRole("radio", { name: "Every month" }));
  press("Add bill");

  await screen.findByText("Are these 52 bills you still pay?");
  expect(button("Review next 2 bills")).toBeDisabled();
  expect(screen.getByText(/\$1,450.00 every month/)).toBeTruthy();
  expect(screen.getByRole("checkbox", { name: "Gym is a bill" })).not.toBeChecked();
  press("Use updated Rent");
  press("Review next 2 bills");
  expect(screen.getByRole("checkbox", { name: "Bill 48 is a bill" })).not.toBeChecked();
  press("Continue");
  await screen.findByText("nohmi won’t count 1 transfer as spending. Correct?");
  const undo = h.success.mock.calls.at(-1)?.[1] as unknown as { action: { onClick: () => void } };
  h.api.getFinanceSetupDraft.mockResolvedValue({
    ...draft,
    reviewRevision: "c".repeat(64),
    bills: [rent, draft.bills[1], ...extra.slice(0, -1), { ...extra[48], revision: 5 }],
  });
  undo.action.onClick();
  await screen.findByText("Are these 51 bills you still pay?");
  press("Review next bill");
  expect(button("Continue")).toBeDisabled();
  expect(screen.getByRole("checkbox", { name: "Bill 48 is a bill" })).toBeChecked();
  expect(h.api.confirmFinanceSetupDraft).not.toHaveBeenCalled();
  press("Use updated Bill 48");
  press("Continue");
  press("Correct");
  await waitFor(() => expect(h.api.confirmFinanceSetupDraft).toHaveBeenCalledOnce());
  const input = h.api.confirmFinanceSetupDraft.mock.calls[0][0];
  expect(input.reviewRevision).toBe("c".repeat(64));
  expect(input.bills).toHaveLength(51);
  expect(input.bills[0]).toEqual({ id: id(2), revision: 2, keep: true });
  expect(input.bills[1]).toEqual({ id: id(3), revision: 4, keep: false });
  expect(input.bills[50]).toEqual({ id: id(148), revision: 5, keep: true });
  expectResultSaidOnce();
});

it("keeps the charge picked when a bill can't be added", async () => {
  h.api.listFinanceAccounts.mockResolvedValue({
    accounts: [synced(5, { confirmedRole: "checking", ownershipType: "individual" })],
  });
  h.api.listFinanceTransactions.mockResolvedValue({ nextCursor: null, items: [charge(30, {})] });
  h.api.addFinanceSetupBill.mockRejectedValue(rejection(409, "Peak Gym is already a bill."));
  mount();
  await screen.findByText("Draft");
  press("Review bills");
  press("Add another one");
  fireEvent.click(await screen.findByRole("button", { name: "Peak Gym, $45.00 on Nov 3" }));
  fireEvent.click(await screen.findByRole("radio", { name: "Every year" }));
  expect(screen.getAllByText("Nov 3").length).toBeGreaterThan(0);
  press("Add bill");
  await waitFor(() => expect(h.error).toHaveBeenCalled());
  expect(String(h.error.mock.calls.at(-1)?.[0])).toMatch(/^Not added\./);
  expect(screen.getByText("How often does Peak Gym charge you?")).toBeTruthy();
  h.api.addFinanceSetupBill.mockRejectedValueOnce(new TypeError("Network request failed"));
  press("Add bill");
  await waitFor(() =>
    expect(h.error).toHaveBeenLastCalledWith(
      "Couldn’t confirm it was added. Try again; it won’t be added twice.",
      { id: "feedback" },
    ),
  );
  expectResultSaidOnce();
  press("Back");
  await screen.findByText("Which charge is a bill?");
  h.api.listFinanceTransactions.mockRejectedValue(new TypeError("Network request failed"));
  fireEvent.change(screen.getByLabelText("Search your charges"), { target: { value: "x" } });
  await screen.findByText("Couldn’t search your charges. Check your connection and try again.");
  press("Cancel");
  await screen.findByText("Are these 2 bills you still pay?");
});

it("offers Add another one when no bills were found", async () => {
  h.api.getFinanceSetupDraft.mockResolvedValue({ ...draft, bills: [] });
  mount();
  await screen.findByText("Draft");
  press("Review bills");
  await screen.findByText("No bills found yet.");
  expect(button("Add another one")).toBeTruthy();
});

it("groups charges by merchant identity with the latest charge first", () => {
  const items = [
    charge(30, { date: "2026-10-01", merchantId: id(50), merchant: "Old name" }),
    charge(31, { date: "2026-11-01", merchantId: id(50), merchant: "New name" }),
    charge(32, { date: "2026-11-02", merchant: "SQ *CAFE #1001" }),
    charge(33, { date: "2026-10-02", merchant: "sq cafe" }),
  ] as unknown as Parameters<typeof chargeGroups>[0];
  expect(
    chargeGroups(items, new Set([id(5)])).map((group) => [group.latest.merchant, group.count]),
  ).toEqual([
    ["SQ *CAFE #1001", 2],
    ["New name", 2],
  ]);
  expect(chargeGroups(items, new Set())).toEqual([]);
});

it("says when Undo of an added bill wasn't confirmed, and when a search finds nothing", async () => {
  h.api.listFinanceAccounts.mockResolvedValue({
    accounts: [synced(5, { confirmedRole: "checking", ownershipType: "individual" })],
  });
  h.api.listFinanceTransactions.mockImplementation(async (query: { search?: string }) => ({
    nextCursor: null,
    items: query.search ? [] : [charge(30, {})],
  }));
  const bill = { ...draft.bills[0], id: id(40), name: "Peak Gym" };
  h.api.addFinanceSetupBill.mockResolvedValue({
    bill,
    linkedCharges: 0,
    categoryName: null,
    restored: true,
    draft: { ...draft, bills: [...draft.bills, bill] },
  });
  mount();
  await screen.findByText("Draft");
  press("Review bills");
  press("Add another one");
  fireEvent.change(await screen.findByLabelText("Search your charges"), {
    target: { value: "zzz" },
  });
  await screen.findByText("No charges match “zzz”.");
  fireEvent.change(screen.getByLabelText("Search your charges"), { target: { value: "" } });
  fireEvent.click(await screen.findByRole("button", { name: "Peak Gym, $45.00 on Nov 3" }));
  await screen.findByText("None found");
  fireEvent.click(screen.getByRole("radio", { name: "Every week" }));
  press("Add bill");
  await screen.findByText("Are these 3 bills you still pay?");
  const [title, options] = h.success.mock.calls.at(-1) as unknown as [
    string,
    { action: { onClick: () => void } },
  ];
  expect(title).toBe("Brought back Peak Gym as a bill");

  h.api.updateFinanceRecurringObligation.mockResolvedValueOnce({ status: "pending_review" });
  options.action.onClick();
  await waitFor(() =>
    expect(h.error).toHaveBeenLastCalledWith("Not undone. It needs your review in Finances.", {
      id: "feedback",
    }),
  );
  expectResultSaidOnce();
});

const mailFind = (n: number, overrides: Partial<FinanceMailAccountFind> = {}) => ({
  id: id(n),
  revision: 1,
  institution: "Chase",
  kind: "credit_card" as const,
  last4: "9911",
  sender: "alerts@chase.com",
  receivedAt: "2026-11-09T12:00:00.000Z",
  mailAccountId: id(90),
  answer: null,
  ...overrides,
});

it("looks in Mail for missed accounts, links one and marks another with an Undo", async () => {
  const card = mailFind(80);
  const savings = mailFind(81, {
    institution: "Ally",
    kind: "savings",
    last4: null,
    sender: "no-reply@ally.com",
  });
  h.api.getFinanceMailAccounts.mockResolvedValueOnce({
    mailConnected: true,
    finds: [card, savings],
  });
  let finish: (value: unknown) => void = () => {};
  h.api.scanFinanceMailAccounts.mockReturnValue(new Promise((resolve) => (finish = resolve)));
  mount();
  await screen.findByText("Check Mail");
  screen.getByText(/sender, mailbox, date, a thread reference/);
  expect(h.api.scanFinanceMailAccounts).not.toHaveBeenCalled();
  press("Check Mail");
  await screen.findByText("Looking in Mail…");
  expect(button("Continue").disabled).toBe(true);
  finish({ mailConnected: true, finds: [card, savings] });
  await screen.findByText("2 possible accounts to check.");
  screen.getByText("Chase ••9911");
  screen.getByText("Credit card · from alerts@chase.com on Nov 9");

  // Linking a bank answers its own find: the list is read again after Plaid.
  h.api.getFinanceMailAccounts.mockResolvedValueOnce({ mailConnected: true, finds: [savings] });
  fireEvent.click(screen.getAllByRole("button", { name: "Link it" })[0] as HTMLElement);
  await screen.findByText("1 possible account to check.");
  expect(h.link).toHaveBeenCalledWith();
  expect(h.api.answerFinanceMailAccount).not.toHaveBeenCalled();

  h.api.answerFinanceMailAccount.mockResolvedValueOnce({
    find: { ...savings, revision: 2, answer: "closed" },
  });
  press("Closed");
  await screen.findByText("No more accounts found in the mail we checked.");
  expect(h.api.answerFinanceMailAccount).toHaveBeenCalledWith(id(81), {
    revision: 1,
    answer: "closed",
  });
  const [message, options] = h.success.mock.calls.at(-1) as unknown as [
    string,
    { duration: number; action: { label: string; onClick: () => void } },
  ];
  expect(message).toBe("Noted: Ally savings is closed");
  expect(options).toMatchObject({ id: "feedback", action: { label: "Undo" } });

  h.api.answerFinanceMailAccount.mockResolvedValueOnce({ find: { ...savings, revision: 3 } });
  h.api.getFinanceMailAccounts.mockResolvedValueOnce({
    mailConnected: true,
    finds: [{ ...savings, revision: 3 }],
  });
  options.action.onClick();
  options.action.onClick();
  await screen.findByText("1 possible account to check.");
  expect(h.api.answerFinanceMailAccount).toHaveBeenLastCalledWith(id(81), {
    revision: 2,
    answer: null,
  });
  expect(h.api.answerFinanceMailAccount).toHaveBeenCalledTimes(2);
  expect(h.success).toHaveBeenLastCalledWith("Ally savings is back on the list", {
    id: "feedback",
  });

  press("Done");
  await screen.findByText("Draft");
  expect(h.api.scanFinanceMailAccounts).toHaveBeenCalledTimes(1);
  expectResultSaidOnce();
});

it("offers a retry or a skip when Mail can't be searched, and skips the page without Mail", async () => {
  h.api.getFinanceMailAccounts.mockResolvedValueOnce({ mailConnected: true, finds: [] });
  h.api.scanFinanceMailAccounts
    .mockRejectedValueOnce(rejection(503, "Couldn’t search Mail right now."))
    .mockResolvedValueOnce({ mailConnected: true, finds: [] });
  mount();
  await screen.findByText("Check Mail");
  press("Check Mail");
  await screen.findByText("Look in Mail for accounts you haven’t linked?");
  expect(h.error).toHaveBeenCalledWith(
    "Couldn’t look in Mail. Check your connection and try again.",
  );
  press("Try again");
  await screen.findByText("No more accounts found in the mail we checked.");
  press("Continue");
  await screen.findByText("Draft");
  expectResultSaidOnce();
  cleanup();

  h.api.getFinanceMailAccounts.mockResolvedValueOnce({
    mailConnected: true,
    finds: [mailFind(80)],
  });
  h.api.scanFinanceMailAccounts.mockRejectedValueOnce(rejection(409, "Busy."));
  mount();
  await screen.findByText("Check Mail");
  press("Check Mail");
  await screen.findByText("Look in Mail for accounts you haven’t linked?");
  expect(h.error).toHaveBeenLastCalledWith("Couldn’t look in Mail. Busy.");
  press("Skip");
  await screen.findByText("Draft");
  cleanup();

  // Without a connected mailbox, setup never searches Mail.
  mount();
  await screen.findByText("Draft");
  expect(h.api.scanFinanceMailAccounts).toHaveBeenCalledTimes(3);
});

it("keeps a find whose answer wasn't confirmed and re-reads after a conflict", async () => {
  const card = mailFind(80);
  h.api.getFinanceMailAccounts.mockResolvedValue({ mailConnected: true, finds: [card] });
  h.api.scanFinanceMailAccounts.mockResolvedValue({ mailConnected: true, finds: [card] });
  h.api.answerFinanceMailAccount
    .mockRejectedValueOnce(new TypeError("Network request failed"))
    .mockRejectedValueOnce(rejection(409, "This changed since it was shown. Check again."));
  mount();
  await screen.findByText("Check Mail");
  press("Check Mail");
  await screen.findByText("Chase ••9911");
  press("Not mine");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Couldn’t confirm this was saved. Try again.", {
      id: "feedback",
    }),
  );
  screen.getByText("Chase ••9911");
  const reads = h.api.getFinanceMailAccounts.mock.calls.length;
  press("Not mine");
  await waitFor(() =>
    expect(h.error).toHaveBeenLastCalledWith(
      "Not saved. This changed since it was shown. Check again.",
      { id: "feedback" },
    ),
  );
  await waitFor(() => expect(h.api.getFinanceMailAccounts.mock.calls.length).toBe(reads + 1));
  expectResultSaidOnce();
});

const mailbox = (
  n: number,
  provider: "google" | "icloud",
  overrides: Record<string, unknown> = {},
) => ({
  mailAccountId: id(n),
  provider,
  address: provider === "google" ? "me@gmail.com" : "me@icloud.com",
  state: "running",
  examined: 0,
  total: null,
  failure: null,
  ...overrides,
});
const look = (state: string, mailboxes: unknown[], found = 0) => ({
  id: id(95),
  state,
  startedAt: "2026-12-07T12:00:00.000Z",
  finishedAt: state === "done" || state === "failed" ? "2026-12-07T12:05:00.000Z" : null,
  found,
  mailboxes,
});

/** Holds the page's progress reads so a test runs each one when it chooses. */
function heldPolls() {
  const polls: Array<() => void> = [];
  const realSetTimeout = globalThis.setTimeout;
  const spy = vi.spyOn(globalThis, "setTimeout").mockImplementation(((
    callback: () => void,
    ms?: number,
    ...rest: unknown[]
  ) => {
    if (ms === mailScanPollMs) {
      polls.push(callback);
      return 0 as unknown as ReturnType<typeof setTimeout>;
    }
    return realSetTimeout(callback, ms, ...rest);
  }) as typeof setTimeout);
  return {
    polls,
    async poll() {
      await waitFor(() => expect(polls.length).toBeGreaterThan(0));
      await act(async () => polls.shift()?.());
    },
    restore: () => spy.mockRestore(),
  };
}

it("shows a running look's progress, adds finds as they arrive and names a failed mailbox once", async () => {
  const held = heldPolls();
  try {
    const card = mailFind(80);
    h.api.getFinanceMailAccounts.mockResolvedValueOnce({
      mailConnected: true,
      finds: [],
      scan: null,
    });
    h.api.scanFinanceMailAccounts.mockResolvedValueOnce({
      mailConnected: true,
      finds: [],
      scan: look("running", [
        mailbox(90, "google", { state: "queued" }),
        mailbox(91, "icloud", { examined: 340, total: 1_200 }),
      ]),
    });
    mount();
    await screen.findByText("Check Mail");
    press("Check Mail");
    await screen.findByText("Looked through 340 of about 1,200 emails in iCloud Mail");
    screen.getByText("Looking in Mail…");
    screen.getByText("Starting on Gmail…");
    screen.getByText("You can continue while nohmi looks. Anything it finds waits for you here.");
    expect(button("Continue").disabled).toBe(false);

    const failed = mailbox(90, "google", { state: "failed", failure: "reconnect", examined: 100 });
    h.api.getFinanceMailAccounts.mockResolvedValueOnce({
      mailConnected: true,
      finds: [card],
      scan: look("running", [failed, mailbox(91, "icloud", { examined: 700, total: 1_200 })], 1),
    });
    await held.poll();
    await screen.findByText("1 possible account to check.");
    screen.getByText("Chase ••9911");
    screen.getByText("Looked through 700 of about 1,200 emails in iCloud Mail");
    expect(screen.queryByText(/emails in Gmail/)).toBeNull();
    expect(h.error).toHaveBeenCalledWith("Couldn’t look in Gmail. Reconnect it in Settings.");

    h.api.getFinanceMailAccounts.mockResolvedValueOnce({
      mailConnected: true,
      finds: [card],
      scan: look(
        "done",
        [failed, mailbox(91, "icloud", { state: "done", examined: 1_180, total: 1_180 })],
        1,
      ),
    });
    await held.poll();
    await screen.findByText("Leave one for now and nohmi asks again next time.");
    screen.getByText("Gmail (me@gmail.com) · Reconnect in Settings");
    expect(screen.queryByRole("button", { name: "Check Mail again" })).toBeNull();
    expect(screen.queryByText(/Looked through/)).toBeNull();
    expect(h.error).toHaveBeenCalledTimes(1);
    // A finished look isn't read again.
    await act(async () => {});
    expect(held.polls).toHaveLength(0);
    expect(h.api.scanFinanceMailAccounts).toHaveBeenCalledTimes(1);
    expectResultSaidOnce();
  } finally {
    held.restore();
  }
});

it("tells a lone mailbox's failure once, not again when the whole look then fails", async () => {
  const held = heldPolls();
  try {
    h.api.getFinanceMailAccounts.mockResolvedValueOnce({
      mailConnected: true,
      finds: [],
      scan: null,
    });
    h.api.scanFinanceMailAccounts.mockResolvedValueOnce({
      mailConnected: true,
      finds: [],
      scan: look("running", [mailbox(90, "google")]),
    });
    mount();
    await screen.findByText("Check Mail");
    press("Check Mail");
    await screen.findByText("Starting on Gmail…");
    const failed = mailbox(90, "google", { state: "failed", failure: "reconnect" });
    h.api.getFinanceMailAccounts.mockResolvedValueOnce({
      mailConnected: true,
      finds: [],
      scan: look("running", [failed]),
    });
    await held.poll();
    await waitFor(() =>
      expect(h.error).toHaveBeenCalledWith("Couldn’t look in Gmail. Reconnect it in Settings."),
    );
    h.api.getFinanceMailAccounts.mockResolvedValueOnce({
      mailConnected: true,
      finds: [],
      scan: look("failed", [failed]),
    });
    await held.poll();
    await screen.findByText("Look in Mail for accounts you haven’t linked?");
    expect(h.error).toHaveBeenCalledTimes(1);
    expectResultSaidOnce();
  } finally {
    held.restore();
  }
});

it("lets setup continue while the look runs and retains all unavailable mailbox states", async () => {
  const held = heldPolls();
  try {
    const both = [mailbox(90, "google"), mailbox(91, "google", { address: "work@gmail.com" })];
    h.api.getFinanceMailAccounts.mockResolvedValueOnce({
      mailConnected: true,
      finds: [],
      scan: null,
    });
    h.api.scanFinanceMailAccounts.mockResolvedValue({
      mailConnected: true,
      finds: [],
      scan: look("running", both),
    });
    mount();
    await screen.findByText("Check Mail");
    press("Check Mail");
    // Two of the same kind are told apart by address.
    await screen.findByText("Starting on Gmail (me@gmail.com)…");
    screen.getByText("Starting on Gmail (work@gmail.com)…");
    // A missed read is tried again on the next tick.
    h.api.getFinanceMailAccounts.mockRejectedValueOnce(new TypeError("Network request failed"));
    await held.poll();
    h.api.getFinanceMailAccounts.mockResolvedValueOnce({
      mailConnected: true,
      finds: [],
      scan: look(
        "failed",
        both.map((row) => ({ ...row, state: "failed", failure: "unavailable" })),
      ),
    });
    await held.poll();
    await screen.findByText("Look in Mail for accounts you haven’t linked?");
    expect(h.error).toHaveBeenCalledTimes(1);
    expect(h.error).toHaveBeenCalledWith(
      "Mail check incomplete",
      expect.objectContaining({ description: expect.stringContaining("Check each account") }),
    );
    screen.getByText("Gmail (me@gmail.com) · Verification or Mail access unavailable");
    screen.getByText("Gmail (work@gmail.com) · Verification or Mail access unavailable");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Check Mail again" })).toBeNull();
    press("Skip");
    await screen.findByText("Draft");
    expect(h.api.scanFinanceMailAccounts).toHaveBeenCalledTimes(1);
    expectResultSaidOnce();
  } finally {
    held.restore();
  }
});

it.each(["reconnect", "unavailable"] as const)(
  "retains account-specific Mail recovery for all-failed %s plus unavailable",
  async (failure) => {
    h.api.getFinanceMailAccounts.mockResolvedValueOnce({
      mailConnected: true,
      finds: [],
      scan: null,
    });
    h.api.scanFinanceMailAccounts.mockResolvedValueOnce({
      mailConnected: true,
      finds: [],
      scan: look("failed", [
        mailbox(90, "google", { state: "failed", failure }),
        mailbox(91, "icloud", {
          state: "failed",
          failure: "unavailable",
          address: "work@icloud.com",
        }),
      ]),
    });
    mount();
    await screen.findByText("Check Mail");
    press("Check Mail");
    await screen.findByText(
      `Gmail (me@gmail.com) · ${failure === "reconnect" ? "Reconnect in Settings" : "Verification or Mail access unavailable"}`,
    );
    screen.getByText("iCloud Mail (work@icloud.com) · Verification or Mail access unavailable");
    expect(h.error).toHaveBeenCalledTimes(1);
    expect(h.error).toHaveBeenCalledWith(
      "Mail check incomplete",
      expect.objectContaining({ description: expect.stringContaining("Check each account") }),
    );
    expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Check Mail again" })).toBeNull();
    expectResultSaidOnce();
    const backs = h.back.mock.calls.length;
    press("Finish later");
    expect(h.back).toHaveBeenCalledTimes(backs + 1);
    expect(screen.queryByText("Draft")).toBeNull();
    press("Skip");
    await screen.findByText("Draft");
  },
);

it("answers and undoes retained verified finds after a failed Mail scan without losing recovery state", async () => {
  const card = mailFind(80),
    other = mailFind(81, { institution: "Ally", kind: "savings" });
  const failed = look("failed", [
    mailbox(90, "google", { state: "failed", failure: "reconnect" }),
    mailbox(91, "icloud", { state: "failed", failure: "unavailable", address: "work@icloud.com" }),
  ]);
  h.api.getFinanceMailAccounts.mockResolvedValueOnce({
    mailConnected: true,
    finds: [],
    scan: null,
  });
  h.api.scanFinanceMailAccounts.mockResolvedValueOnce({
    mailConnected: true,
    finds: [card, other],
    scan: failed,
  });
  mount();
  await screen.findByText("Check Mail");
  press("Check Mail");
  await screen.findByText("2 possible accounts to check.");
  screen.getByText("Gmail (me@gmail.com) · Reconnect in Settings");
  screen.getByText("iCloud Mail (work@icloud.com) · Verification or Mail access unavailable");
  expect(h.error).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  h.api.answerFinanceMailAccount.mockResolvedValueOnce({
    find: { ...card, revision: 2, answer: "not_mine" },
  });
  fireEvent.click(screen.getAllByRole("button", { name: "Not mine" })[1] as HTMLElement);
  await screen.findByText("1 possible account to check.");
  expect(screen.queryByText("Chase ••9911")).toBeNull();
  screen.getByText("Ally ••9911");
  const options = h.success.mock.calls.at(-1)?.[1];
  expect(options).toMatchObject({ action: { label: "Undo" } });
  h.api.answerFinanceMailAccount.mockResolvedValueOnce({
    find: { ...card, revision: 3, answer: null },
  });
  h.api.getFinanceMailAccounts.mockResolvedValueOnce({
    mailConnected: true,
    finds: [{ ...card, revision: 3 }, other],
    scan: failed,
  });
  await act(async () => {
    options.action.onClick();
    options.action.onClick();
  });
  await screen.findByText("2 possible accounts to check.");
  expect(h.api.answerFinanceMailAccount.mock.calls).toEqual([
    [card.id, { revision: 1, answer: "not_mine" }],
    [card.id, { revision: 2, answer: null }],
  ]);
  expect(h.api.scanFinanceMailAccounts).toHaveBeenCalledTimes(1);
  expect(h.error).toHaveBeenCalledTimes(1);
  screen.getByText("Gmail (me@gmail.com) · Reconnect in Settings");
  expectResultSaidOnce();
  const backs = h.back.mock.calls.length;
  press("Finish later");
  expect(h.back).toHaveBeenCalledTimes(backs + 1);
  expect(screen.queryByText("Draft")).toBeNull();
  press("Done");
  await screen.findByText("Draft");
});

it("ignores a stale Mail scan response after setup leaves the page", async () => {
  let finish!: (value: unknown) => void;
  h.api.getFinanceMailAccounts.mockResolvedValueOnce({
    mailConnected: true,
    finds: [],
    scan: null,
  });
  h.api.scanFinanceMailAccounts.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  mount();
  await screen.findByText("Check Mail");
  press("Check Mail");
  await screen.findByText("Looking in Mail…");
  cleanup();
  await act(async () =>
    finish({
      mailConnected: true,
      finds: [],
      scan: look("failed", [mailbox(90, "google", { state: "failed", failure: "reconnect" })]),
    }),
  );
  expect(h.error).not.toHaveBeenCalled();
  expect(screen.queryByText(/Reconnect in Settings/)).toBeNull();
  expectResultSaidOnce();
});

const withSetAside: FinanceSetupDraft = {
  ...draft,
  plan: {
    ...draft.plan,
    billsMonthlyCents: 134_000,
    categories: [
      ...draft.plan.categories,
      { categoryId: id(23), name: "Dining", billsMonthlyCents: 0, flexibleMonthlyCents: 50_000 },
    ],
    setAsides: [
      {
        billId: id(30),
        name: "Car insurance",
        cadence: "yearly",
        amountCents: 120_000,
        nextDate: "2027-03-14",
        monthlyCents: 10_000,
        categoryId: null,
      },
    ],
  },
};

it("describes the rules by the person's own rollover settings", () => {
  const trip = { ...knownGoal, id: id(77), name: "Trip", status: "active" as const };
  const rows = budgetRuleRows(
    workspacePreferenceSchemas.finances.parse({
      financeRolloverFlexible: "carry_over",
      financeRolloverGoals: "reset",
      financeRolloverSetAsides: "reset",
      financeRolloverLeftover: "goal",
      financeRolloverLeftoverGoalId: trip.id,
      financeRolloverOverrun: "protect_goals",
      financeCheckInDay: "friday",
    }),
    [trip],
  );
  expect(rows.map(({ title, value }) => [title, value])).toEqual([
    ["Everyday money left over", "Carries over"],
    ["Goals", "Reset"],
    ["Set-asides", "Reset"],
    ["Everything else left over", "Trip"],
    ["If a month runs over", "Goals safe"],
    ["Weekly check-in", "Friday"],
  ]);
  expect(rows[0]?.detail).toBe("Adds to the same line next month");
  expect(rows[4]?.detail).toBe(
    "Taken from the buffer, then everyday spending. Goals are never touched.",
  );
  // A goal that's gone falls back to savings and says so.
  const gone = budgetRuleRows(
    workspacePreferenceSchemas.finances.parse({
      financeRolloverLeftover: "goal",
      financeRolloverLeftoverGoalId: id(78),
    }),
    [trip],
  )[3];
  expect(gone).toEqual({
    title: "Everything else left over",
    detail: "Your goal is gone, so it goes to savings for now",
    value: "Savings",
  });
});

it("says when the rollover settings didn't load, with Sonner only", async () => {
  h.api.getWorkspaceSettings.mockRejectedValue(new Error("offline"));
  mount();
  await screen.findByText("Draft");
  confirmDraftBills();
  await screen.findByText("How your budget works");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Your rollover settings didn’t load",
      expect.objectContaining({ id: "budget-rules" }),
    ),
  );
  expect(screen.queryByText("Starts fresh each month")).toBeNull();
  expectResultSaidOnce();
});

it("sets yearly bills aside monthly and changes lines only by what the person asked to keep in mind", () => {
  const numbers = { income: 433_333, bills: 134_000, flexible: 200_000, buffer: 99_333 };
  const plain = budgetLines(withSetAside, numbers, []);
  expect(plain?.lines.map(({ key, group, cents }) => ({ key, group, cents }))).toEqual([
    { key: "Car insurance set-aside", group: "fixed", cents: 10_000 },
    // The rest of the bills are spread as before; the set-aside isn't counted twice.
    { key: "Housing", group: "fixed", cents: 120_000 },
    { key: "Fitness bills", group: "fixed", cents: 4_000 },
    { key: "Groceries", group: "flexible", cents: 100_000 },
    { key: "Fitness", group: "flexible", cents: 50_000 },
    { key: "Dining", group: "flexible", cents: 50_000 },
  ]);
  expect(plain?.lines[0]?.reason).toBe(
    "$1,200.00 a year, next due Mar 2027. Set aside each month so it’s ready.",
  );
  expect(plain?.lines[0]?.categoryId).toBeUndefined();
  expect(plain?.buffer).toBe(99_333);
  expect(plain?.bufferReason).toBe("What’s left after bills, spending and goals");

  const noted = budgetLines(withSetAside, numbers, [], {
    notes: ["I overspend on food delivery", " i forget yearly renewals ", "My income changes"],
  });
  expect(noted?.lines[0]?.reason).toBe(
    "$1,200.00 a year, next due Mar 2027. Set aside each month so it’s ready. You said you forget yearly renewals.",
  );
  // Only delivery and dining lose 10%; it goes to the buffer, so the plan still balances.
  expect(noted?.lines.find((line) => line.key === "Dining")).toMatchObject({
    cents: 45_000,
    reason:
      "Your share of the flexible amount you set was $500.00. You said you overspend on food delivery, so this is 10% less; the rest goes to goals or the buffer.",
  });
  expect(noted?.lines.find((line) => line.key === "Groceries")?.cents).toBe(100_000);
  expect(noted?.buffer).toBe(104_333);
  expect(noted?.bufferReason).toBe(
    "What’s left after bills, spending and goals. You said your income changes, so keep this as a cushion.",
  );
  // A note nohmi has no rule for changes nothing.
  expect(budgetLines(withSetAside, numbers, [], { notes: ["Dining out is fine"] })).toEqual(plain);
});

it("paces goals from the month the budget starts", () => {
  const trip = {
    id: id(80),
    name: "A big trip",
    status: "active",
    priority: "medium",
    currentAmount: 0,
    progress: progress(),
    targetAmount: 3000,
    deadline: "2027-09-01",
    version: 1,
  } as FinanceGoal;
  const numbers = { income: 433_333, bills: 124_000, flexible: 150_000, buffer: 159_333 };
  expect(budgetLines(draft, numbers, [trip])?.lines.at(-1)?.cents).toBe(33_334);
  expect(budgetLines(draft, numbers, [trip], { start: "2027-01" })?.lines.at(-1)?.cents).toBe(
    37_500,
  );
});

it("suggests next month late in a month, lets the person pick, and starts the budget then", async () => {
  h.api.getFinanceSetupDraft.mockResolvedValue({
    ...withSetAside,
    asOf: "2026-12-28",
    pay: withSetAside.pay.map((row) => ({ ...row, nextDate: "2027-01-08" })),
  });
  h.api.confirmFinanceSetupDraft.mockResolvedValue({
    draft: {
      ...withSetAside,
      asOf: "2026-12-28",
      pay: withSetAside.pay.map((row) => ({ ...row, nextDate: "2027-01-08" })),
    },
    profileVersion: 1,
  });
  h.api.createFinanceBudget.mockResolvedValue(result({ id: id(60), version: 1 }));
  h.api.approveFinanceBudget.mockResolvedValue(result({ id: id(60), status: "active" }));
  mount();
  await screen.findByText("Draft");
  confirmDraftBills();
  await screen.findByText("How your budget works");
  press("Next");
  await screen.findByText("Does this budget for January look right?");
  screen.getByText("December is almost over, so nohmi suggests starting in January.");
  expect(screen.getByRole("radio", { name: "Next month, January" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  screen.getByText("Car insurance set-aside");
  screen.getByText(
    "$1,200.00 a year, next due Mar 2027. Set aside each month so it’s ready. You said you forget yearly renewals.",
  );
  fireEvent.click(screen.getByRole("radio", { name: "This month, December" }));
  await screen.findByText("Does this budget for December look right?");
  fireEvent.click(screen.getByRole("radio", { name: "Next month, January" }));
  await screen.findByText("Does this budget for January look right?");
  press("Looks good");
  await screen.findByText("Approve this budget?");
  press("Approve budget");
  await waitFor(() =>
    expect(h.api.createFinanceBudget).toHaveBeenCalledWith(
      expect.objectContaining({
        effectiveFrom: "2027-01",
        allocations: expect.arrayContaining([
          {
            key: "Car insurance set-aside",
            kind: "spending",
            amount: 100,
            description:
              "$1,200.00 a year, next due Mar 2027. Set aside each month so it’s ready. You said you forget yearly renewals.",
            group: "fixed",
            setAside: true,
            obligationId: id(30),
          },
        ]),
      }),
    ),
  );
  expectResultSaidOnce();
});

it("words a short, syncing draft with two pays, irregular pay and every kind of move", async () => {
  const short = {
    ...draft,
    source: "syncing",
    verdict: {
      ...draft.verdict,
      amountCents: -20_000,
      billsBeforePaydayCount: 2,
      cardBalancesExcluded: true,
    },
    pay: [
      { ...draft.pay[0], steady: false },
      {
        ...draft.pay[0],
        id: id(5),
        name: "Side gig",
        cadence: "irregular",
        steady: false,
        nextDate: null,
      },
    ],
    bills: [{ ...draft.bills[0], nextDate: null }],
    plan: { ...draft.plan, incomeMonthlyCents: null, basisMonths: 1 },
    notSpending: {
      items: [
        { id: id(6), kind: "card_payment", name: "Card", amountCents: 9_000, date: "2026-11-21" },
        { id: id(7), kind: "refund", name: "Shop", amountCents: 1_000, date: "2026-11-22" },
      ],
      transferCount: 2,
      cardPaymentCount: 1,
      refundCount: 1,
    },
  } as FinanceSetupDraft;
  h.api.getFinanceSetupDraft.mockResolvedValue(short);
  h.api.confirmFinanceSetupDraft.mockResolvedValue({ draft: short, profileVersion: 1 });
  mount();
  await screen.findByText("Draft");
  expect(screen.getByText("2 bills through payday, $1,200.00")).toBeTruthy();
  expect(
    screen.getByText("4 moves between accounts, card payments or refunds left out of spending"),
  ).toBeTruthy();
  expect(
    screen.getByText("Payments through payday are $200.00 more than your checking balance."),
  ).toBeTruthy();
  expect(screen.getByText("Your bank is still syncing, so this may change.")).toBeTruthy();
  expect(
    screen.getByText("Your pay looks irregular, so the plan can’t be filled in from it yet."),
  ).toBeTruthy();
  expect(
    screen.getByText("This doesn’t subtract what you owe on your credit cards yet."),
  ).toBeTruthy();
  press("Review pay");
  await screen.findByText("Which deposits are your pay?");
  expect(screen.getByText("Upcoming payday unknown")).toBeTruthy();
  expect(screen.getByText("Expected payday Dec 11")).toBeTruthy();
  press("Confirm selected pay");
  await screen.findByText("Draft");
  press("Review bills");
  await screen.findByText("Is this a bill you still pay?");
  press("All correct");
  await screen.findByText(
    "nohmi won’t count 2 transfers, 1 card payment, 1 refund as spending. Correct?",
  );
  expect(screen.getByText(/^Card payment ·/)).toBeTruthy();
  expect(screen.getByText(/^Refund ·/)).toBeTruthy();
  press("Correct");
  await screen.findByText("How your budget works");
  press("Next");
  await screen.findByText(/^Does this budget for/);
  expect(screen.getByText("Your average over 1 month")).toBeTruthy();
  expect(
    screen.getByText(
      "Can’t tell yet: nohmi hasn’t found steady pay, so there’s nothing to budget against. Skip for now; you can make one later.",
    ),
  ).toBeTruthy();
});

it("reads a partner household back, saves Just me with a new home, and fills where from the phone", async () => {
  h.api.getFinancialProfile.mockResolvedValue(
    result({ ...knownProfile, householdSize: 2, dependents: 0, jurisdiction: null }),
  );
  h.api.getFinanceProfile.mockResolvedValue({ ...knownPayroll, housingStatus: "other" });
  h.api.listFinanceGoals.mockResolvedValue(result([knownGoal]));
  h.api.updateFinancialProfile.mockResolvedValue(
    result({ ...knownProfile, householdSize: 1, dependents: 0, version: 2 }),
  );
  h.api.updateFinanceProfile.mockResolvedValue({ ...knownPayroll, housingStatus: "renting" });
  mount();
  await screen.findByText("A few things about you");
  expect(screen.getByRole("radio", { name: "Me and a partner" }).getAttribute("aria-checked")).toBe(
    "true",
  );
  expect((screen.getByLabelText("Where you live") as HTMLInputElement).value).toBe("Durham, NC");
  fireEvent.click(screen.getByRole("radio", { name: "Just me" }));
  fireEvent.click(screen.getByRole("radio", { name: "Rent" }));
  press("Continue");
  await waitFor(() => expect(h.api.updateFinanceProfile).toHaveBeenCalled());
  expect(h.api.updateFinancialProfile).toHaveBeenCalledWith(
    expect.objectContaining({
      changes: expect.objectContaining({ householdSize: 1, jurisdiction: "Durham, NC" }),
    }),
  );
});

it("sets the household only from a whole answer", () => {
  expect(householdFor("family", 1, null)).toBeNull();
  expect(householdFor("family", 3, null)).toEqual({ householdSize: 3, dependents: null });
  expect(householdFor("partner", null, null)).toEqual({ householdSize: 2, dependents: 0 });
  expect(householdFor(null, null, null)).toBeNull();
});

it("toggles what to keep in mind and stays put when saving it fails", async () => {
  h.api.getFinancialProfile.mockResolvedValue(
    result({ ...knownProfile, preferences: { ...knownProfile.preferences, notes: [] } }),
  );
  h.api.updateFinancialProfile.mockRejectedValueOnce(new Error("offline"));
  mount();
  await screen.findByText("What should nohmi keep in mind?");
  const chip = () => screen.getByRole("checkbox", { name: "I forget yearly renewals" });
  fireEvent.click(chip());
  fireEvent.click(chip());
  expect(button("Skip")).toBeTruthy();
  fireEvent.click(chip());
  press("Save");
  await waitFor(() => expect(h.error).toHaveBeenCalled());
  expect(screen.getByText("What should nohmi keep in mind?")).toBeTruthy();
  expectResultSaidOnce();
});

it("reads a saved budget's lines by group, kind and buffer", () => {
  const a = (allocation: Record<string, unknown>) =>
    ({ amount: 10, description: null, ...allocation }) as never;
  const allocations = [
    a({ key: "Groceries", kind: "spending", categoryId: id(1), setAside: true }),
    a({ key: "Gym", kind: "spending" }),
    a({ key: "Card", kind: "debt", accountId: id(2) }),
    a({ key: "Trip", kind: "goal", goalId: id(3) }),
    a({ key: "Savings", kind: "savings" }),
    a({ key: "Rent", kind: "spending", group: "fixed" }),
    a({ key: "Buffer", kind: "buffer", description: "Room for surprises" }),
    a({ key: "Spare", kind: "buffer", amount: 5 }),
  ];
  expect(allocations.map(groupOf)).toEqual([
    "flexible",
    "flexible",
    "fixed",
    "saving",
    "saving",
    "fixed",
    null,
    null,
  ]);
  const read = versionLines({ allocations } as never);
  expect(read.buffer).toBe(1_500);
  expect(read.bufferReason).toBe("Room for surprises");
  expect(read.lines.map((line) => line.key)).toEqual([
    "Groceries",
    "Gym",
    "Card",
    "Trip",
    "Savings",
    "Rent",
  ]);
  expect(read.lines[0]).toMatchObject({ categoryId: id(1), setAside: true });
  expect(read.lines[3]).toMatchObject({ goalId: id(3) });
  expect(read.lines[1]).not.toHaveProperty("categoryId");
});

it("budgets nothing flexible, numbers repeated names, and orders same-priority goals by date", () => {
  const numbers = { income: 433_333, bills: 124_000, flexible: 0, buffer: 309_333 };
  const goal = (n: number, name: string, deadline: string | null) =>
    ({
      id: id(n),
      name,
      status: "active",
      priority: "medium",
      currentAmount: 0,
      progress: progress(),
      targetAmount: 1200,
      deadline,
      version: 1,
    }) as FinanceGoal;
  const named = {
    ...draft,
    plan: {
      ...draft.plan,
      categories: draft.plan.categories.map((row) => ({ ...row, name: "Housing" })),
      setAsides: [
        {
          name: "Insurance",
          amountCents: 60_000,
          cadence: "quarterly",
          monthlyCents: 20_000,
          nextDate: null,
          categoryId: null,
        },
      ],
    },
  } as FinanceSetupDraft;
  const result = budgetLines(named, numbers, [
    goal(90, "Later", "2027-12-01"),
    goal(91, "Sooner", "2027-06-01"),
  ]);
  expect(result?.lines.filter((line) => line.group === "flexible")).toEqual([]);
  expect(result?.lines.map((line) => line.key)).toEqual([
    "Insurance set-aside",
    "Housing",
    "Housing 2",
    "Sooner",
    "Later",
  ]);
  expect(result?.lines[0]?.reason).toBe(
    "$600.00 every 3 months. Set aside each month so it’s ready.",
  );
  expect(result?.lines[0]).not.toHaveProperty("categoryId");
});

it("lists a retirement account whose balance isn't in yet", async () => {
  h.api.listFinanceAccounts.mockResolvedValue({
    accounts: [
      synced(9, {
        name: "Work 401k",
        kind: "investment",
        providerType: "investment",
        providerSubtype: "401k",
        balance: null,
      }),
    ],
  });
  mount();
  await screen.findByText("Work 401k");
  expect(screen.getByText("Retirement account")).toBeTruthy();
  expect(screen.getByText("Balance not in yet")).toBeTruthy();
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

async function toDoes() {
  await skipToBudget();
  press("Skip for now");
  await screen.findByText("Moves money, pays bills, or signs in to your bank.");
}

it("says setup couldn't load and reads everything again on Try again", async () => {
  h.api.getFinanceSetupDraft.mockRejectedValueOnce(rejection(503));
  mount();
  await screen.findByText("Setup couldn’t be loaded. Your bank data is safe; try again.");
  expect(button("Try again").disabled).toBe(false);
  press("Try again");
  await screen.findByText("Draft");
  expect(h.api.getFinanceSetupDraft).toHaveBeenCalledTimes(2);
  expect(h.api.getFinanceOnboarding).toHaveBeenCalledTimes(2);
  expect(h.api.listFinanceAccounts).toHaveBeenCalledTimes(2);
});

it("keeps Try again closed while setup is still loading", async () => {
  h.api.getFinanceSetupDraft.mockReturnValue(new Promise(() => {}));
  mount();
  await screen.findByRole("progressbar");
  expect(button("Try again").disabled).toBe(true);
  press("Finish later");
  expect(h.back).toHaveBeenCalled();
});

it("looks for a budget made with Claude only when the app becomes active again", async () => {
  mount();
  await screen.findByText("Draft");
  await waitFor(() => expect(h.api.getFinanceBudget).toHaveBeenCalledTimes(1));
  const listener = (h.appState.mock.calls.at(-1) as unknown[] | undefined)?.[1] as (
    state: string,
  ) => void;
  act(() => listener("background"));
  expect(h.api.getFinanceBudget).toHaveBeenCalledTimes(1);
  act(() => listener("active"));
  await waitFor(() => expect(h.api.getFinanceBudget).toHaveBeenCalledTimes(2));
});

it("gives the server's reason when the confirmed answers are refused", async () => {
  mount();
  await screen.findByText("Draft");
  h.api.confirmFinanceSetupDraft.mockRejectedValueOnce(rejection(422, "Pay changed."));
  confirmDraftBills();
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Not saved. Pay changed.", { id: "feedback" }),
  );
  expect(screen.getByText("nohmi won’t count 1 transfer as spending. Correct?")).toBeTruthy();
  expectResultSaidOnce();
});

it("only dismisses its toast when a confirm lands after setup was left", async () => {
  const saving = deferred<{ draft: FinanceSetupDraft; profileVersion: number }>();
  h.api.confirmFinanceSetupDraft.mockReturnValueOnce(saving.promise);
  const view = mount();
  await screen.findByText("Draft");
  confirmDraftBills();
  await waitFor(() => expect(h.api.confirmFinanceSetupDraft).toHaveBeenCalled());
  view.unmount();
  await act(async () => saving.resolve({ draft, profileVersion: 1 }));
  expect(h.dismiss).toHaveBeenCalledWith("feedback");
  expect(h.success).not.toHaveBeenCalled();
});

it("only dismisses its toast when a refused confirm lands after setup was left", async () => {
  const saving = deferred<never>();
  h.api.confirmFinanceSetupDraft.mockReturnValueOnce(saving.promise);
  const view = mount();
  await screen.findByText("Draft");
  confirmDraftBills();
  await waitFor(() => expect(h.api.confirmFinanceSetupDraft).toHaveBeenCalled());
  view.unmount();
  await act(async () => saving.reject(rejection(409)));
  expect(h.dismiss).toHaveBeenCalledWith("feedback");
  expect(h.error).not.toHaveBeenCalled();
});

it("saves once when Correct is pressed twice while saving", async () => {
  const saving = deferred<{ draft: FinanceSetupDraft; profileVersion: number }>();
  h.api.confirmFinanceSetupDraft.mockReturnValueOnce(saving.promise);
  mount();
  await screen.findByText("Draft");
  confirmDraftBills();
  press("Correct");
  await act(async () => saving.resolve({ draft, profileVersion: 1 }));
  await screen.findByText("How your budget works");
  expect(h.api.confirmFinanceSetupDraft).toHaveBeenCalledTimes(1);
});

it("finishes without reviewing or saving answers again when setup was already completed", async () => {
  h.api.getFinanceOnboarding.mockResolvedValue(done);
  mount();
  await toDoes();
  press("Got it");
  await screen.findByText("Finances is set up");
  expect(screen.queryByText("Review your setup")).toBeNull();
  expect(h.api.saveFinanceOnboardingAnswers).not.toHaveBeenCalled();
  expect(h.api.completeFinanceOnboarding).not.toHaveBeenCalled();
});

it("gives the server's reason for a refused finish and stays on the review", async () => {
  h.api.completeFinanceOnboarding.mockRejectedValueOnce(rejection(422, "Answers changed."));
  openSetupReview(saved);
  await screen.findByText("Review your setup");
  press("Finish setup");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Setup not finished. Answers changed.", {
      id: "feedback",
    }),
  );
  expect(screen.getByText("Review your setup")).toBeTruthy();
  // A refusal wrote nothing, so finishing stays open without a reload.
  expect(button("Finish setup")).toBeEnabled();
  expectResultSaidOnce();
});

it("only dismisses its toast when finishing lands after setup was left", async () => {
  for (const settle of ["resolve", "reject"] as const) {
    const finishing = deferred<FinanceOnboardingSnapshot>();
    h.api.completeFinanceOnboarding.mockReturnValueOnce(finishing.promise);
    const view = openSetupReview(saved);
    await screen.findByText("Review your setup");
    press("Finish setup");
    await waitFor(() => expect(h.loading).toHaveBeenCalledWith("Finishing setup…"));
    view.unmount();
    await act(async () =>
      settle === "resolve" ? finishing.resolve(done) : finishing.reject(new Error("offline")),
    );
    expect(h.dismiss).toHaveBeenCalledWith("feedback");
    expect(h.success).not.toHaveBeenCalledWith("Finance setup finished", expect.anything());
    expect(h.error).not.toHaveBeenCalled();
    vi.clearAllMocks();
  }
});

it("finishes from Not now without turning notifications on", async () => {
  h.notifications = { enabled: false, pending: false, mailEnabled: false, change: vi.fn() };
  mount();
  await toDoes();
  press("Got it");
  await screen.findByText("Should nohmi notify you about your money?");
  press("Not now");
  await reviewAndSave();
  await screen.findByText("Finances is set up");
  expect(h.notifications.change).not.toHaveBeenCalled();
});

it("counts card payments and refunds left out of spending", async () => {
  h.api.getFinanceSetupDraft.mockResolvedValue({
    ...draft,
    notSpending: {
      items: [
        { id: id(4), kind: "card_payment", name: "Card", amountCents: 1_000, date: "2026-11-20" },
      ],
      transferCount: 0,
      cardPaymentCount: 2,
      refundCount: 3,
    },
  });
  mount();
  await screen.findByText("Draft");
  press("Review bills");
  await screen.findByText("Are these 2 bills you still pay?");
  press("All correct");
  await screen.findByText("nohmi won’t count 2 card payments, 3 refunds as spending. Correct?");
});

it("says an existing budget still waits for approval", async () => {
  h.api.getFinanceBudget.mockResolvedValue(
    result({ id: id(7), status: "proposed", createdByActorType: "user" }),
  );
  mount();
  await skipToBudget().catch(() => undefined);
  await screen.findByText("You already have a budget.");
  screen.getByText("It hasn’t been approved yet. Review it from Plan when you’re ready.");
});

it("reports a budget the server didn't save, with its headline or a fallback", async () => {
  h.api.createFinanceBudget.mockResolvedValueOnce(result(null, "failed", ""));
  mount();
  await skipToBudget();
  press("Looks good");
  await screen.findByText("Approve this budget?");
  press("Approve budget");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Your budget wasn’t saved.", { id: "feedback" }),
  );
  h.api.createFinanceBudget.mockResolvedValueOnce(
    result(null, "needs_review", "Check your categories first."),
  );
  press("Approve budget");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Check your categories first.", { id: "feedback" }),
  );
  expect(h.api.approveFinanceBudget).not.toHaveBeenCalled();
  expect(screen.getByText("Approve this budget?")).toBeTruthy();
});

it("gives the server's reason for a refused approval", async () => {
  h.api.createFinanceBudget.mockRejectedValueOnce(rejection(422, "Over budget."));
  mount();
  await skipToBudget();
  press("Looks good");
  await screen.findByText("Approve this budget?");
  press("Approve budget");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Budget not approved. Over budget.", { id: "feedback" }),
  );
  expect(h.api.approveFinanceBudget).not.toHaveBeenCalled();
  expect(screen.getByText("Approve this budget?")).toBeTruthy();
});

it("only dismisses its toast when an approval lands after setup was left", async () => {
  const approving = deferred<unknown>();
  h.api.createFinanceBudget.mockResolvedValue(
    result({ id: id(9), version: 1, status: "proposed", profileVersionId: id(8) }),
  );
  h.api.approveFinanceBudget.mockReturnValueOnce(approving.promise);
  const view = mount();
  await skipToBudget();
  press("Looks good");
  await screen.findByText("Approve this budget?");
  press("Approve budget");
  await waitFor(() => expect(h.api.approveFinanceBudget).toHaveBeenCalled());
  view.unmount();
  await act(async () => approving.resolve(result({ id: id(9), version: 1, status: "active" })));
  expect(h.dismiss).toHaveBeenCalledWith("feedback");
  expect(h.success).not.toHaveBeenCalledWith("Your budget is approved", expect.anything());
});

it("only dismisses its toast when a failed approval lands after setup was left", async () => {
  const creating = deferred<unknown>();
  h.api.createFinanceBudget.mockReturnValueOnce(creating.promise);
  const view = mount();
  await skipToBudget();
  press("Looks good");
  await screen.findByText("Approve this budget?");
  press("Approve budget");
  await waitFor(() => expect(h.api.createFinanceBudget).toHaveBeenCalled());
  view.unmount();
  await act(async () => creating.reject(new Error("offline")));
  expect(h.dismiss).toHaveBeenCalledWith("feedback");
  expect(h.error).not.toHaveBeenCalled();
});

it("only dismisses its toast when an unsaved budget lands after setup was left", async () => {
  const creating = deferred<unknown>();
  h.api.createFinanceBudget.mockReturnValueOnce(creating.promise);
  const view = mount();
  await skipToBudget();
  press("Looks good");
  await screen.findByText("Approve this budget?");
  press("Approve budget");
  await waitFor(() => expect(h.api.createFinanceBudget).toHaveBeenCalled());
  view.unmount();
  await act(async () => creating.resolve(result(null, "failed", "No.")));
  expect(h.dismiss).toHaveBeenCalledWith("feedback");
  expect(h.error).not.toHaveBeenCalled();
});

it("explains a plan whose spending outruns pay, after the person raises flexible spending", async () => {
  const oneMonth = { ...draft, plan: { ...draft.plan, basisMonths: 1 } };
  h.api.getFinanceSetupDraft.mockResolvedValue(oneMonth);
  h.api.confirmFinanceSetupDraft.mockResolvedValue({ draft: oneMonth, profileVersion: 1 });
  mount();
  await skipToBudget();
  expect(screen.getAllByText("Your average over 1 month").length).toBeGreaterThan(0);
  fireEvent.click(screen.getByRole("button", { name: /Flexible spending/ }));
  fireEvent.change(screen.getByLabelText("Flexible spending"), { target: { value: "lots" } });
  // An amount that can't be read is never approved.
  expect(button("Looks good").disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Flexible spending"), { target: { value: "5000" } });
  await screen.findByText(
    "Your bills and flexible spending are $1,906.67 more than your pay. Lower flexible spending, or skip for now.",
  );
  expect(button("Looks good").disabled).toBe(true);
});

it("says there isn't a month of spending to average yet", async () => {
  const noHistory = {
    ...draft,
    plan: { ...draft.plan, basisMonths: 0, flexibleMonthlyCents: null },
  };
  h.api.getFinanceSetupDraft.mockResolvedValue(noHistory);
  h.api.confirmFinanceSetupDraft.mockResolvedValue({ draft: noHistory, profileVersion: 1 });
  mount();
  await skipToBudget();
  screen.getByText("Not enough history yet");
  screen.getByText(
    "Can’t tell yet: there isn’t a full month of spending to average. Skip for now; you can make one later.",
  );
  expect(screen.queryByRole("button", { name: /Flexible spending/ })).toBeNull();
});

it("says what a bill is and why each one is listed", async () => {
  h.api.getFinanceSetupDraft.mockResolvedValue({
    ...draft,
    bills: [
      {
        ...draft.bills[0],
        accountLabel: "Checking",
        recentCharges: ["2026-11-08", "2026-10-08", "2026-09-08"].map((date) => ({
          date,
          amountCents: 120_000,
        })),
      },
      {
        ...draft.bills[1],
        recentCharges: [{ date: "2026-11-20", amountCents: 4_000 }],
      },
    ],
  });
  mount();
  await screen.findByText("Draft");
  press("Review bills");
  await screen.findByText("Are these 2 bills you still pay?");
  expect(screen.getByText(/A bill is something you’re charged for on a schedule/)).toBeTruthy();
  expect(screen.getByText("Charged Nov 8, Oct 8 and Sep 8 · Checking")).toBeTruthy();
  expect(screen.getByText("Charged Nov 20")).toBeTruthy();
});

it("unticks a bill and ticks it back, keeping a fix only while it's a bill", async () => {
  mount();
  await screen.findByText("Draft");
  press("Review bills");
  await screen.findByText("Are these 2 bills you still pay?");
  fireEvent.click(screen.getByRole("button", { name: "Fix Rent" }));
  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "1250" } });
  fireEvent.change(screen.getByLabelText("Next due"), { target: { value: "2026-13-40" } });
  fireEvent.click(screen.getByRole("checkbox", { name: "Rent is a bill" }));
  expect(screen.queryByLabelText("Amount")).toBeNull();
  fireEvent.click(screen.getByRole("checkbox", { name: "Rent is a bill" }));
  press("Continue");
  await screen.findByText("nohmi won’t count 1 transfer as spending. Correct?");
  press("Correct");
  await screen.findByText("How your budget works");
  expect(h.api.confirmFinanceSetupDraft).toHaveBeenCalledWith({
    reviewRevision: "a".repeat(64),
    idempotencyKey: expect.any(String),
    pay: [],
    bills: [
      { id: id(2), revision: 1, keep: true },
      { id: id(3), revision: 4, keep: true },
    ],
  });
});

it("words an overdrawn draft, card balances left out and a mixed-currency verdict", async () => {
  h.api.getFinanceSetupDraft.mockResolvedValueOnce({
    ...draft,
    verdict: {
      ...draft.verdict,
      state: "estimate",
      amountCents: -20_000,
      cardBalancesExcluded: true,
      billsBeforePaydayCount: 2,
    } as FinanceSetupDraft["verdict"],
  });
  const view = mount();
  await screen.findByText(/\$200.00 short by/);
  expect(screen.queryByText(/About \$0.00 left/)).toBeNull();
  screen.getByText("Payments through payday are $200.00 more than your checking balance.");
  screen.getByText("2 bills through payday, $1,200.00");
  screen.getByText("This doesn’t subtract what you owe on your credit cards yet.");
  view.unmount();
  h.api.getFinanceSetupDraft.mockResolvedValueOnce({
    ...draft,
    bills: draft.bills.slice(0, 1),
    verdict: { state: "unknown", reason: "mixed_currency" },
  });
  mount();
  await screen.findByText("Choose planning accounts and charges in one currency.");
  screen.getByText("1 bill found");
});

it("says flexible spending is the person's own amount when there was no history to average", async () => {
  const unaveraged = { ...draft, plan: { ...draft.plan, basisMonths: 0 } };
  h.api.getFinanceSetupDraft.mockResolvedValue(unaveraged);
  h.api.confirmFinanceSetupDraft.mockResolvedValue({ draft: unaveraged, profileVersion: 1 });
  h.api.createFinanceBudget.mockResolvedValue(
    result({ id: id(9), version: 1, status: "proposed", profileVersionId: id(8) }),
  );
  h.api.approveFinanceBudget.mockResolvedValue(result({ id: id(9), version: 1, status: "active" }));
  mount();
  await skipToBudget();
  press("Looks good");
  await screen.findByText("Approve this budget?");
  press("Approve budget");
  await screen.findByText("Moves money, pays bills, or signs in to your bank.");
  expect(h.api.createFinanceBudget).toHaveBeenCalledWith(
    expect.objectContaining({
      assumptions: expect.arrayContaining([
        "Pay is the steady pay you confirmed during setup.",
        "Flexible spending is the amount you set during setup.",
      ]),
    }),
  );
});

it("reads one person back as Just me and says why a home answer wasn't saved", async () => {
  h.api.getFinancialProfile.mockResolvedValue(result({ ...knownProfile, householdSize: 1 }));
  h.api.getFinanceProfile.mockResolvedValue({ ...knownPayroll, housingStatus: null });
  h.api.updateFinanceProfile
    .mockResolvedValueOnce({ status: "pending_review", result: null })
    .mockResolvedValueOnce({ status: "needs_input", result: null })
    .mockResolvedValueOnce({
      status: "applied",
      result: { ...knownPayroll, housingStatus: "shared", updatedAt: "2026-12-06T13:00:00.000Z" },
    });
  mount();
  await screen.findByText("A few things about you");
  expect(screen.getByRole("radio", { name: "Just me" }).getAttribute("aria-checked")).toBe("true");
  // Nothing about the household changed, so only the home is written.
  press("Continue");
  await screen.findByText("Draft");
  expect(h.api.updateFinanceProfile).not.toHaveBeenCalled();
  cleanup();
  mount();
  await screen.findByText("A few things about you");
  fireEvent.click(screen.getByRole("radio", { name: "Live with family" }));
  press("Continue");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("About you not saved. Your home is waiting for review.", {
      id: "feedback",
    }),
  );
  press("Continue");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "About you not saved. nohmi needs more before it can save your home.",
      { id: "feedback" },
    ),
  );
  press("Continue");
  await screen.findByText("Draft");
  expect(h.api.updateFinancialProfile).not.toHaveBeenCalled();
  expect(h.success).toHaveBeenCalledWith("Saved about you", expect.anything());
});

const unknownAbout = () => {
  h.api.getFinancialProfile.mockResolvedValue(result(null));
  h.api.getFinanceProfile.mockResolvedValue(null);
};

it("gives the server's reason when about you is refused", async () => {
  unknownAbout();
  h.api.updateFinancialProfile
    .mockResolvedValueOnce(result(null, "needs_review", "Check where you live."))
    .mockRejectedValueOnce(rejection(422, "Too long."))
    .mockRejectedValueOnce(rejection(422, ""));
  mount();
  await screen.findByText("A few things about you");
  press("Continue");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("About you not saved. Check where you live.", {
      id: "feedback",
    }),
  );
  press("Continue");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("About you not saved. Too long.", { id: "feedback" }),
  );
  press("Continue");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("About you not saved.", { id: "feedback" }),
  );
  // Each refusal is final, so each try uses a new key.
  const keys = h.api.updateFinancialProfile.mock.calls.map(([input]) => input.idempotencyKey);
  expect(new Set(keys).size).toBe(3);
  expect(screen.getByText("A few things about you")).toBeTruthy();
  expectResultSaidOnce();
});

it("says why an Undo of about you didn't happen, and runs it only once", async () => {
  unknownAbout();
  const aboutSaved = { ...knownProfile, version: 1 };
  h.api.updateFinancialProfile
    .mockResolvedValueOnce(result(aboutSaved))
    .mockResolvedValueOnce(result(null, "needs_review", "Profile changed since."));
  mount();
  await screen.findByText("A few things about you");
  press("Continue");
  await screen.findByText("What should nohmi keep in mind?");
  const undo = undoOf(h.success, 0);
  undo();
  undo();
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Not undone. Profile changed since.", {
      id: "feedback",
    }),
  );
  expect(h.api.updateFinancialProfile).toHaveBeenCalledTimes(2);
});

it("says when an Undo was refused by the server or not confirmed", async () => {
  unknownAbout();
  const aboutSaved = { ...knownProfile, version: 1 };
  h.api.updateFinancialProfile
    .mockResolvedValueOnce(result(aboutSaved))
    .mockRejectedValueOnce(rejection(409, "Stale."));
  h.api.listFinanceGoals.mockResolvedValue(result([]));
  h.api.manageFinanceGoal
    .mockResolvedValueOnce(result({ ...knownGoal, id: id(85), name: "A car", version: 1 }))
    .mockRejectedValueOnce(new Error("offline"));
  mount();
  await screen.findByText("A few things about you");
  press("Continue");
  await screen.findByText("What are you saving for?");
  undoOf(h.success, 0)();
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Not undone. Stale.", { id: "feedback" }),
  );
  fireEvent.click(screen.getByRole("checkbox", { name: "A car" }));
  fireEvent.change(screen.getByLabelText("A car amount"), { target: { value: "100" } });
  press("Save goals");
  await screen.findByText("What should nohmi keep in mind?");
  expect(h.success).toHaveBeenCalledWith("Goal added", expect.anything());
  undoOf(h.success, 1)();
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Couldn’t confirm it was undone. Check Settings › Finances.",
      { id: "feedback" },
    ),
  );
});

it("says why a goal wasn't added and how many others were", async () => {
  h.api.listFinanceGoals.mockResolvedValue(result([]));
  const trip = { ...knownGoal, id: id(81), name: "A big trip", version: 1 };
  const car = { ...knownGoal, id: id(82), name: "A car", version: 1 };
  h.api.manageFinanceGoal
    .mockResolvedValueOnce(result(null, "needs_review", "Pick a smaller amount."))
    .mockResolvedValueOnce(result(trip))
    .mockResolvedValueOnce(result(car))
    .mockRejectedValueOnce(rejection(422, "Duplicate."))
    .mockResolvedValueOnce(result({ ...knownGoal, id: id(83), name: "A home" }));
  mount();
  await screen.findByText("What are you saving for?");
  for (const name of ["A big trip", "A car", "A home"]) {
    fireEvent.click(screen.getByRole("checkbox", { name }));
    fireEvent.change(screen.getByLabelText(`${name} amount`), { target: { value: "100" } });
  }
  press("Save goals");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Goal not saved. Pick a smaller amount.", {
      id: "feedback",
    }),
  );
  press("Save goals");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Goal not saved. Duplicate. 2 were added; saving again adds only the rest.",
      { id: "feedback" },
    ),
  );
  press("Save goals");
  await screen.findByText("Draft");
  const calls = h.api.manageFinanceGoal.mock.calls.map(([input]) => input);
  expect(calls[1].idempotencyKey).not.toBe(calls[0].idempotencyKey);
  expect(calls[4].name).toBe("A home");
  expect(calls[4].idempotencyKey).not.toBe(calls[3].idempotencyKey);
});

it("unpicks a goal, ignores the same goal typed twice, and names an existing goal", async () => {
  h.api.listFinanceGoals
    .mockResolvedValueOnce(result([]))
    .mockResolvedValue(result([{ ...knownGoal, name: "A boat" }]));
  h.api.manageFinanceGoal
    .mockResolvedValueOnce(result({ ...knownGoal, id: id(86), name: "A boat", version: 1 }))
    .mockRejectedValueOnce(new Error("offline"));
  mount();
  await screen.findByText("What are you saving for?");
  fireEvent.click(screen.getByRole("checkbox", { name: "A car" }));
  expect(button("Save goals")).toBeTruthy();
  fireEvent.click(screen.getByRole("checkbox", { name: "A car" }));
  expect(button("Skip")).toBeTruthy();
  const own = screen.getByLabelText("Add your own goal");
  for (let i = 0; i < 2; i += 1) {
    fireEvent.change(own, { target: { value: "A boat" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Add" }));
    fireEvent.change(own, { target: { value: "School" } });
    fireEvent.keyDown(own, { key: "Enter" });
  }
  expect(screen.getAllByLabelText("A boat amount")).toHaveLength(1);
  expect(screen.getAllByLabelText("School amount")).toHaveLength(1);
  fireEvent.change(screen.getByLabelText("A boat amount"), { target: { value: "50" } });
  fireEvent.change(screen.getByLabelText("School amount"), { target: { value: "50" } });
  press("Save goals");
  await screen.findByText("Already saving for A boat.");
});

it("says a linked retirement account means no second retirement goal", async () => {
  h.api.listFinanceGoals.mockResolvedValue(result([]));
  h.api.listFinanceAccounts.mockResolvedValue({
    accounts: [
      synced(9, {
        name: "Work 401k",
        kind: "investment",
        providerType: "investment",
        providerSubtype: "401k",
        confirmedRole: "retirement",
        ownershipType: "individual",
      }),
    ],
  });
  mount();
  await screen.findByText("What are you saving for?");
  screen.getByText("Work 401k is linked, so nohmi won’t suggest saving for retirement twice.");
});

it("keeps the person on keep in mind when notes are refused", async () => {
  h.api.getFinancialProfile.mockResolvedValue(
    result({ ...knownProfile, preferences: { ...knownProfile.preferences, notes: [] } }),
  );
  h.api.updateFinancialProfile.mockRejectedValueOnce(rejection(422, "Too many notes."));
  mount();
  await screen.findByText("What should nohmi keep in mind?");
  fireEvent.click(screen.getByRole("checkbox", { name: "I’m good at saving" }));
  press("Save");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Notes not saved. Too many notes.", { id: "feedback" }),
  );
  expect(screen.getByText("What should nohmi keep in mind?")).toBeTruthy();
});

it("only dismisses toasts for about, goal and note saves that land after setup was left", async () => {
  unknownAbout();
  h.api.listFinanceGoals.mockResolvedValue(result([]));
  for (const [step, fill, call, settle] of [
    ["A few things about you", () => {}, h.api.updateFinancialProfile, "resolve"],
    ["A few things about you", () => {}, h.api.updateFinancialProfile, "reject"],
  ] as const) {
    const pending = deferred<unknown>();
    call.mockReturnValueOnce(pending.promise);
    const view = mount();
    await screen.findByText(step);
    fill();
    press("Continue");
    await waitFor(() => expect(call).toHaveBeenCalled());
    view.unmount();
    await act(async () =>
      settle === "resolve"
        ? pending.resolve(result({ ...knownProfile, version: 1 }))
        : pending.reject(new Error("offline")),
    );
    expect(h.dismiss).toHaveBeenCalledWith("feedback");
    expect(h.success).not.toHaveBeenCalled();
    expect(h.error).not.toHaveBeenCalled();
    h.dismiss.mockClear();
    call.mockClear();
  }
});

it("only dismisses toasts for goal saves that land after setup was left", async () => {
  h.api.listFinanceGoals.mockResolvedValue(result([]));
  for (const settle of ["resolve", "reject"] as const) {
    const pending = deferred<unknown>();
    h.api.manageFinanceGoal.mockReturnValueOnce(pending.promise);
    const view = mount();
    await screen.findByText("What are you saving for?");
    fireEvent.click(screen.getByRole("checkbox", { name: "A car" }));
    fireEvent.change(screen.getByLabelText("A car amount"), { target: { value: "100" } });
    press("Save goals");
    await waitFor(() => expect(h.api.manageFinanceGoal).toHaveBeenCalled());
    view.unmount();
    await act(async () =>
      settle === "resolve"
        ? pending.resolve(result({ ...knownGoal, id: id(87), name: "A car" }))
        : pending.reject(new Error("offline")),
    );
    expect(h.dismiss).toHaveBeenCalledWith("feedback");
    expect(h.success).not.toHaveBeenCalled();
    expect(h.error).not.toHaveBeenCalled();
    h.dismiss.mockClear();
    h.api.manageFinanceGoal.mockClear();
  }
});

it("only dismisses toasts for notes that land after setup was left", async () => {
  h.api.getFinancialProfile.mockResolvedValue(
    result({ ...knownProfile, preferences: { ...knownProfile.preferences, notes: [] } }),
  );
  for (const settle of ["resolve", "reject"] as const) {
    const pending = deferred<unknown>();
    h.api.updateFinancialProfile.mockReturnValueOnce(pending.promise);
    const view = mount();
    await screen.findByText("What should nohmi keep in mind?");
    fireEvent.click(screen.getByRole("checkbox", { name: "I’m good at saving" }));
    press("Save");
    await waitFor(() => expect(h.api.updateFinancialProfile).toHaveBeenCalled());
    view.unmount();
    await act(async () =>
      settle === "resolve"
        ? pending.resolve(result({ ...knownProfile, version: 9 }))
        : pending.reject(new Error("offline")),
    );
    expect(h.dismiss).toHaveBeenCalledWith("feedback");
    expect(h.success).not.toHaveBeenCalled();
    expect(h.error).not.toHaveBeenCalled();
    h.dismiss.mockClear();
    h.api.updateFinancialProfile.mockClear();
  }
});

const oneAccount = (values: Record<string, unknown>) => {
  h.api.listFinanceAccounts.mockResolvedValue({
    accounts: [synced(5, { name: "Everyday checking", ...values })],
  });
};
async function openAccount() {
  mount();
  await screen.findByText("1 account found. Right?");
  press("Check each one");
  await screen.findByText("Account 1 of 1");
}
const undoAt = (call: number) =>
  (h.success.mock.calls[call] as unknown as [string, { action: { onClick: () => void } }])[1].action
    .onClick;

it("sends people to Accounts when a bank can't be linked from here", async () => {
  h.canLink = false;
  h.api.getFinanceSetupDraft.mockResolvedValue({ ...draft, source: "none" });
  mount();
  await screen.findByText("Connect your accounts");
  press("Open Accounts");
  expect(h.push).toHaveBeenCalledWith("/finances/accounts");
  expect(h.link).not.toHaveBeenCalled();
});

it("goes on without saving an account that's left out and already confirmed", async () => {
  oneAccount({ confirmedRole: "checking", includeInPlanning: false });
  await openAccount();
  press("Done");
  await screen.findByText("Draft");
  expect(h.api.updateFinanceAccount).not.toHaveBeenCalled();
});

it("says what the server did with an account that wasn't saved", async () => {
  oneAccount({});
  h.api.updateFinanceAccount
    .mockResolvedValueOnce(result(null, "failed", "That account is closed."))
    .mockResolvedValueOnce(result(null, "needs_review", "Waiting for your bank."))
    .mockRejectedValueOnce(rejection(422, "Pick a kind."));
  await openAccount();
  press("Done");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("That account is closed.", { id: "feedback" }),
  );
  press("Done");
  await waitFor(() =>
    expect(h.info).toHaveBeenCalledWith("Waiting for your bank.", { id: "feedback" }),
  );
  press("Done");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Everyday checking not saved. Pick a kind.", {
      id: "feedback",
    }),
  );
  expect(screen.getByText("Account 1 of 1")).toBeTruthy();
  expect(h.success).not.toHaveBeenCalled();
});

it("only dismisses its toast when an account save lands after setup was left", async () => {
  oneAccount({});
  for (const settle of ["resolve", "reject"] as const) {
    const pending = deferred<unknown>();
    h.api.updateFinanceAccount.mockReturnValueOnce(pending.promise);
    await openAccount();
    press("Done");
    await waitFor(() => expect(h.api.updateFinanceAccount).toHaveBeenCalled());
    cleanup();
    await act(async () =>
      settle === "resolve"
        ? pending.resolve(await savedAccount(id(5)))
        : pending.reject(new Error("x")),
    );
    expect(h.dismiss).toHaveBeenCalledWith("feedback");
    expect(h.success).not.toHaveBeenCalled();
    expect(h.error).not.toHaveBeenCalled();
    h.dismiss.mockClear();
    h.api.updateFinanceAccount.mockClear();
  }
});

it("undoes an account once and says when the Undo didn't happen", async () => {
  oneAccount({ confirmedRole: "savings" });
  h.api.updateFinanceAccount
    .mockImplementationOnce(savedAccount)
    .mockResolvedValueOnce(result(null, "failed", "Changed since."));
  await openAccount();
  fireEvent.click(screen.getByRole("radio", { name: "Checking" }));
  press("Done");
  await screen.findByText("Draft");
  const undo = undoAt(0);
  undo();
  undo();
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Not undone. Changed since.", { id: "feedback" }),
  );
  // A confirmed role goes back to the role it was, never to a kind.
  expect(h.api.updateFinanceAccount).toHaveBeenLastCalledWith(id(5), {
    role: "savings",
    ownershipType: "unknown",
    ownershipShare: null,
    expectedUpdatedAt: savedUpdatedAt,
    idempotencyKey: expect.any(String),
  });
  expect(h.api.updateFinanceAccount).toHaveBeenCalledTimes(2);
});

it("says an account Undo was refused or not confirmed", async () => {
  oneAccount({ confirmedRole: "checking" });
  h.api.updateFinanceAccount
    .mockImplementationOnce(savedAccount)
    .mockRejectedValueOnce(rejection(409, "Stale."));
  await openAccount();
  fireEvent.click(screen.getByRole("checkbox", { name: "Bills come out of here" }));
  press("Done");
  await screen.findByText("Draft");
  undoAt(0)();
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Not undone. Stale.", { id: "feedback" }),
  );
  // The confirmed role wasn't sent, so Undo leaves it alone.
  expect(h.api.updateFinanceAccount).toHaveBeenLastCalledWith(id(5), {
    notes: null,
    ownershipType: "unknown",
    ownershipShare: null,
    expectedUpdatedAt: savedUpdatedAt,
    idempotencyKey: expect.any(String),
  });
  cleanup();
  h.success.mockClear();
  h.api.updateFinanceAccount
    .mockImplementationOnce(savedAccount)
    .mockRejectedValueOnce(new Error("offline"))
    .mockImplementationOnce(savedAccount);
  await openAccount();
  fireEvent.click(screen.getByRole("checkbox", { name: "Bills come out of here" }));
  press("Done");
  await screen.findByText("Draft");
  undoAt(0)();
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Couldn’t confirm it was undone. Check the account.", {
      id: "feedback",
    }),
  );
});

it("takes a picked note back off and asks for a kind nohmi couldn't guess", async () => {
  oneAccount({ providerType: "other", providerSubtype: null, ownershipType: "individual" });
  await openAccount();
  screen.getByText("nohmi couldn’t tell from your bank. Pick one.");
  fireEvent.click(screen.getByRole("checkbox", { name: "Shared with my partner" }));
  expect(
    (screen.getByLabelText("Notes for nohmi about Everyday checking") as HTMLInputElement).value,
  ).toBe("Shared with my partner");
  fireEvent.click(screen.getByRole("checkbox", { name: "Shared with my partner" }));
  expect(
    (screen.getByLabelText("Notes for nohmi about Everyday checking") as HTMLInputElement).value,
  ).toBe("");
  fireEvent.click(screen.getByRole("radio", { name: "A vault inside another account" }));
  screen.getByText("No account to put it in yet. Pick another kind or add the bank it’s at.");
  expect(button("Done").disabled).toBe(true);
});

it("searches a long category list for a card's purpose and keeps the picked one shown", async () => {
  oneAccount({
    kind: "debt",
    providerType: "credit",
    providerSubtype: "credit card",
    ownershipType: "individual",
    purposeCategoryId: id(40),
  });
  const category = (n: number, name: string, group: string) => ({
    id: id(n),
    name,
    slug: name.toLowerCase(),
    group,
    color: null,
    isSystem: false,
  });
  h.api.getFinanceCategories.mockResolvedValue([
    category(40, "Travel", "Lifestyle"),
    category(41, "Groceries", "Essential"),
    category(42, "Dining", "Spending"),
    category(43, "Gifts", "Lifestyle"),
    category(44, "Pets", "Lifestyle"),
    category(45, "Kids", "Lifestyle"),
    category(46, "Health", "Essential"),
    category(47, "Fun", "Spending"),
    category(48, "Books", "Lifestyle"),
    category(49, "Hobbies", "Lifestyle"),
  ]);
  h.api.updateFinanceAccount.mockImplementation(savedAccount);
  await openAccount();
  const options = () =>
    screen
      .getAllByRole("radio")
      .map((radio) => radio.textContent)
      .filter((name) =>
        ["Dining", "Fun", "Groceries", "Health", "Travel", "Books", "Hobbies"].includes(name ?? ""),
      );
  // Everyday spending first, then essentials, then the person's own; the picked one stays.
  expect(options().slice(0, 5)).toEqual(["Dining", "Fun", "Groceries", "Health", "Travel"]);
  fireEvent.change(screen.getByLabelText("Search your categories"), { target: { value: "gro" } });
  expect(options()).toEqual(["Travel", "Groceries"]);
  fireEvent.click(screen.getByRole("radio", { name: "A mix" }));
  press("Done");
  await waitFor(() =>
    expect(h.api.updateFinanceAccount).toHaveBeenCalledWith(
      id(5),
      expect.objectContaining({ role: "credit_card", purposeCategoryId: null }),
    ),
  );
});

it("words how far a finished look got in each mailbox", () => {
  const gmail = mailbox(90, "google", { state: "done", examined: 500, total: 4_000, capped: true });
  expect(mailboxProgress(gmail as never, [gmail as never])).toBe(
    "Looked through the newest 500 of about 4,000 emails in Gmail",
  );
  const one = mailbox(91, "icloud", { state: "done", examined: 1, total: null, capped: true });
  expect(mailboxProgress(one as never, [one as never])).toBe(
    "Looked through 1 email in iCloud Mail",
  );
  const all = mailbox(91, "icloud", { state: "done", examined: 2, total: 2, capped: false });
  expect(mailboxProgress(all as never, [all as never])).toBe(
    "Looked through 2 emails in iCloud Mail",
  );
});

const withMail = (finds: unknown[]) => {
  h.api.getFinanceMailAccounts.mockResolvedValue({ mailConnected: true, finds });
};
async function checkMail() {
  await screen.findByText("Look in your Mail for accounts you haven’t connected?");
  press("Check Mail");
}

it("names a mailbox that couldn't be read right now", async () => {
  withMail([]);
  h.api.scanFinanceMailAccounts.mockResolvedValueOnce({
    mailConnected: true,
    finds: [],
    scan: look("done", [
      mailbox(90, "google", { state: "failed", failure: "timeout" }),
      mailbox(91, "icloud", { state: "done", examined: 3, total: 3 }),
    ]),
  });
  mount();
  await checkMail();
  await screen.findByText("No more accounts found in the mail we checked.");
  expect(h.error).toHaveBeenCalledWith(
    "Mail check incomplete",
    expect.objectContaining({
      description: expect.stringContaining("Mail access or sender verification may be unavailable"),
    }),
  );
  expect(screen.queryByText("Mail check incomplete")).toBeNull();
  // Coverage state names the affected account without promising a repeat scan can fix it.
  screen.getByText(/· Verification or Mail access unavailable/);
  expect(screen.queryByRole("button", { name: "Check Mail again" })).toBeNull();
});

it("answers one find at a time and gives the server's reason for a refusal", async () => {
  const card = mailFind(80);
  withMail([card, mailFind(81, { institution: "Ally", last4: "1234" })]);
  h.api.scanFinanceMailAccounts.mockResolvedValue({
    mailConnected: true,
    finds: [card, mailFind(81, { institution: "Ally", last4: "1234" })],
  });
  const answering = deferred<never>();
  h.api.answerFinanceMailAccount.mockReturnValueOnce(answering.promise);
  mount();
  await checkMail();
  await screen.findByText("Chase ••9911");
  fireEvent.click(screen.getAllByRole("button", { name: "Not mine" })[0] as HTMLElement);
  fireEvent.click(screen.getAllByRole("button", { name: "Closed" })[1] as HTMLElement);
  await act(async () => answering.reject(rejection(422, "Already linked.")));
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Not saved. Already linked.", { id: "feedback" }),
  );
  expect(h.api.answerFinanceMailAccount).toHaveBeenCalledTimes(1);
  screen.getByText("Chase ••9911");
});

it("says when an Undo of a Mail answer was refused or not confirmed", async () => {
  const card = mailFind(80);
  withMail([card]);
  h.api.scanFinanceMailAccounts.mockResolvedValue({ mailConnected: true, finds: [card] });
  h.api.answerFinanceMailAccount
    .mockResolvedValueOnce({ find: { ...card, revision: 2, answer: "not_mine" } })
    .mockRejectedValueOnce(rejection(409, "Changed."))
    .mockResolvedValueOnce({ find: { ...card, revision: 2, answer: "not_mine" } })
    .mockRejectedValueOnce(new Error("offline"));
  mount();
  await checkMail();
  await screen.findByText("Chase ••9911");
  press("Not mine");
  await screen.findByText("No more accounts found in the mail we checked.");
  undoAt(0)();
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Not undone. Changed.", { id: "feedback" }),
  );
  await screen.findByText("Chase ••9911");
  press("Not mine");
  await waitFor(() => expect(h.success).toHaveBeenCalledTimes(2));
  undoAt(1)();
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Couldn’t confirm it was undone. Check again in setup.", {
      id: "feedback",
    }),
  );
});

it("drops a Mail look or answer that lands after setup was left", async () => {
  withMail([mailFind(80)]);
  for (const settle of ["resolve", "reject"] as const) {
    const scanning = deferred<unknown>();
    h.api.scanFinanceMailAccounts.mockReturnValueOnce(scanning.promise);
    mount();
    await checkMail();
    await screen.findByText("Looking in Mail…");
    cleanup();
    await act(async () =>
      settle === "resolve"
        ? scanning.resolve({ mailConnected: true, finds: [] })
        : scanning.reject(new Error("offline")),
    );
    expect(h.error).not.toHaveBeenCalled();
  }
  h.api.scanFinanceMailAccounts.mockResolvedValue({ mailConnected: true, finds: [mailFind(80)] });
  for (const settle of ["resolve", "reject"] as const) {
    const answering = deferred<unknown>();
    h.api.answerFinanceMailAccount.mockReturnValueOnce(answering.promise);
    mount();
    await checkMail();
    await screen.findByText("Chase ••9911");
    press("Closed");
    await waitFor(() => expect(h.api.answerFinanceMailAccount).toHaveBeenCalled());
    cleanup();
    await act(async () =>
      settle === "resolve"
        ? answering.resolve({ find: mailFind(80, { revision: 2 }) })
        : answering.reject(new Error("offline")),
    );
    expect(h.dismiss).toHaveBeenCalledWith("feedback");
    expect(h.success).not.toHaveBeenCalled();
    expect(h.error).not.toHaveBeenCalled();
    h.dismiss.mockClear();
    h.api.answerFinanceMailAccount.mockClear();
  }
});

async function toCadence(items: unknown[] = [charge(30, {})]) {
  h.api.listFinanceAccounts.mockResolvedValue({
    accounts: [synced(5, { confirmedRole: "checking", ownershipType: "individual" })],
  });
  h.api.listFinanceTransactions.mockResolvedValue({ nextCursor: null, items });
  mount();
  await screen.findByText("Draft");
  press("Review bills");
  press("Add another one");
  fireEvent.click(await screen.findByRole("button", { name: "Peak Gym, $45.00 on Nov 3" }));
  fireEvent.click(await screen.findByRole("radio", { name: "Every month" }));
}
const addedBill = () => ({
  bill: { ...draft.bills[0], id: id(40), name: "Peak Gym" },
  linkedCharges: 1,
  categoryName: null,
  restored: false,
  draft,
});

it("says no settled charges were found before anything is searched", async () => {
  h.api.listFinanceAccounts.mockResolvedValue({
    accounts: [synced(5, { confirmedRole: "checking", ownershipType: "individual" })],
  });
  h.api.listFinanceTransactions.mockResolvedValue({ nextCursor: null, items: [] });
  mount();
  await screen.findByText("Draft");
  press("Review bills");
  press("Add another one");
  await screen.findByText("No settled charges yet.");
});

it("adds a bill once however often Add bill is pressed", async () => {
  const adding = deferred<unknown>();
  h.api.addFinanceSetupBill.mockReturnValueOnce(adding.promise);
  await toCadence();
  press("Add bill");
  press("Add bill");
  await act(async () => adding.resolve(addedBill()));
  await screen.findByText("Are these 2 bills you still pay?");
  expect(h.api.addFinanceSetupBill).toHaveBeenCalledTimes(1);
});

it("says when the Undo of an added bill was refused", async () => {
  h.api.addFinanceSetupBill.mockResolvedValueOnce(addedBill());
  h.api.updateFinanceRecurringObligation.mockRejectedValueOnce(rejection(409, "Already paid."));
  await toCadence();
  press("Add bill");
  await screen.findByText("Are these 2 bills you still pay?");
  undoAt(0)();
  undoAt(0)();
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Not undone. Already paid.", { id: "feedback" }),
  );
  expect(h.api.updateFinanceRecurringObligation).toHaveBeenCalledTimes(1);
});

it("drops an added bill's result when it lands after setup was left", async () => {
  for (const settle of ["resolve", "reject"] as const) {
    const adding = deferred<unknown>();
    h.api.addFinanceSetupBill.mockReturnValueOnce(adding.promise);
    await toCadence();
    press("Add bill");
    await waitFor(() => expect(h.api.addFinanceSetupBill).toHaveBeenCalled());
    cleanup();
    await act(async () =>
      settle === "resolve" ? adding.resolve(addedBill()) : adding.reject(new Error("offline")),
    );
    expect(h.dismiss).toHaveBeenCalledWith("feedback");
    expect(h.success).not.toHaveBeenCalled();
    expect(h.error).not.toHaveBeenCalled();
    h.dismiss.mockClear();
    h.api.addFinanceSetupBill.mockClear();
  }
});

it("celebrates with motion and names every confirmed part, notifications included", async () => {
  h.reduced = false;
  h.notifications = { enabled: true, pending: false, mailEnabled: false, change: vi.fn() };
  mount(
    <FinanceSetupFinished
      summary={{
        verdict: { state: "unknown", reason: "no_payday" },
        currencyCode: "USD",
        payCount: 2,
        billCount: 3,
        planApproved: false,
      }}
    />,
  );
  screen.getByText("2 paychecks confirmed");
  screen.getByText("3 bills");
  screen.getByText("No plan yet");
  screen.getByText("Notifications on");
  expect(screen.queryByText(/left until/)).toBeNull();
  expect(h.haptic).toHaveBeenCalledWith("success");
});

it("turns goal lines into goal allocations and leaves out an empty buffer", () => {
  expect(
    budgetAllocations(
      [
        {
          key: "Trip",
          name: "Trip",
          group: "saving",
          cents: 25_000,
          reason: "For the trip",
          goalId: id(77),
        },
        {
          key: "Insurance set-aside",
          name: "Insurance set-aside",
          group: "fixed",
          setAside: true,
          cents: 10_000,
          reason: "Yearly",
          categoryId: id(23),
        },
      ],
      0,
    ),
  ).toEqual([
    {
      key: "Trip",
      kind: "goal",
      goalId: id(77),
      amount: 250,
      description: "For the trip",
      group: "saving",
    },
    {
      key: "Insurance set-aside",
      kind: "spending",
      categoryId: id(23),
      amount: 100,
      description: "Yearly",
      group: "fixed",
      setAside: true,
    },
  ]);
});

it("requires a deliberate choice to omit goals when a read fails", async () => {
  h.api.listFinanceGoals.mockRejectedValue(new Error("Offline"));
  mount();
  await skipToBudget();
  expect(button("Looks good").disabled).toBe(true);
  fireEvent.click(screen.getByRole("radio", { name: "Continue without funding goals" }));
  press("Looks good");
  await screen.findByText("Approve this budget?");
  expect(
    screen.getByText("Goals couldn’t load. This plan sets nothing aside for goals."),
  ).toBeTruthy();
  press("Approve budget");
  await waitFor(() =>
    expect(h.api.createFinanceBudget).toHaveBeenCalledWith(
      expect.objectContaining({
        resources: [expect.objectContaining({ setupGoals: { mode: "without_goals" } })],
        assumptions: expect.arrayContaining([
          "Goals couldn’t load. This plan sets nothing aside for goals.",
        ]),
      }),
    ),
  );
});

it("shows why a goal is unverified and can reload before approving", async () => {
  const goal = {
    ...knownGoal,
    targetAmount: 500,
    currentAmount: 0,
    deadline: "2027-06-01",
    priority: "medium",
  };
  h.api.listFinanceGoals.mockResolvedValue(
    result([{ ...goal, progress: { ...progress(), currencyCode: "EUR" } }]),
  );
  mount();
  await skipToBudget();
  expect(button("Looks good").disabled).toBe(true);
  expect(
    screen.getByText(/No contribution for Emergency fund because progress is in another currency/),
  ).toBeTruthy();
  h.api.listFinanceGoals.mockResolvedValue(result([{ ...goal, progress: progress() }]));
  press("Check goals again");
  await waitFor(() => expect(button("Looks good").disabled).toBe(false));
  expect(screen.queryByText(/No contribution for Emergency fund/)).toBeNull();
  expect(h.success).toHaveBeenCalledWith("Goals refreshed.", expect.any(Object));
});

it("never funds a missing, future, stale or mismatched goal statement as confirmed zero", () => {
  const goal = { ...knownGoal, targetAmount: 500, currentAmount: 0, deadline: "2027-06-01" };
  for (const statement of [
    undefined,
    { ...progress(), asOf: "2026-12-07" },
    { ...progress(), version: 2 },
    { ...progress(), currencyCode: "EUR" },
  ]) {
    expect(goalMonthlyCents({ ...goal, progress: statement }, "2026-12-06")).toBeNull();
  }
  expect(goalMonthlyCents({ ...goal, progress: progress() }, "2026-12-06")).toBe(8334);
});

it("keeps gross salary separate from net pay and retains an unsaved correction through failure", async () => {
  h.api.getFinanceSetupDraft.mockResolvedValue({
    ...draft,
    pay: [{ ...draft.pay[0], reviewed: false }],
  });
  h.api.updateFinanceProfile.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({
    ...knownPayroll,
    updatedAt: "2026-12-06T00:00:00.000Z",
    grossAnnualIncome: 146012.34,
  });
  mount();
  await screen.findByText("Your pay");
  press("Enter salary before tax");
  const field = screen.getByLabelText("Annual gross salary before tax");
  fireEvent.change(field, { target: { value: "0" } });
  expect(button("Save salary")).toBeDisabled();
  fireEvent.change(field, { target: { value: "146012.34" } });
  expect(button("Continue")).toBeDisabled();
  press("Save salary");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Couldn’t save gross salary. Reload or try again.", {
      id: "feedback",
    }),
  );
  expect(field).toHaveValue("146012.34");
  expect(h.api.confirmFinanceSetupDraft).not.toHaveBeenCalled();
  press("Save salary");
  await screen.findByText("$145,000 a year");
  expect(h.api.updateFinanceProfile).toHaveBeenLastCalledWith(
    expect.objectContaining({
      employer: "Harbor",
      grossAnnualIncome: 146012.34,
      expectedNetPay: null,
      expectedUpdatedAt: knownPayroll.updatedAt,
    }),
  );
  expect(h.success).toHaveBeenCalledWith("Gross salary saved", { id: "feedback" });
  expect(screen.getByText("Still estimating")).toBeTruthy();
  press("Edit salary before tax");
  expect(screen.getByLabelText("Annual gross salary before tax")).toHaveValue("146012.34");
  press("Cancel");
  expect(button("Continue")).toBeEnabled();
  expectResultSaidOnce();
});

it("requires the selected deposit account, a future day and both anchors for manually entered semimonthly pay", async () => {
  h.api.getFinanceSetupDraft.mockResolvedValue({
    ...draft,
    pay: [],
    fundingAccounts: [
      { id: id(7), name: "Bank A" },
      { id: id(8), name: "Bank B" },
    ],
  });
  mount();
  await screen.findByText("Review pay");
  press("Review pay");
  press("Add pay nohmi missed");
  const type = (name: string, value: string) =>
    fireEvent.change(screen.getByLabelText(name), { target: { value } });
  type("Job or pay source", " Job ");
  type("Take-home per paycheck", "4764.81");
  fireEvent.click(screen.getByRole("radio", { name: "Twice a month" }));
  type("Next payday (YYYY-MM-DD)", "2026-12-01");
  expect(screen.getByText(/Use an upcoming date/)).toBeTruthy();
  type("Next payday (YYYY-MM-DD)", "2026-12-15");
  type("First payday of the month", "15");
  type("Second payday of the month", "31");
  expect(button("Continue")).toBeDisabled();
  fireEvent.click(screen.getByRole("radio", { name: "Bank B" }));
  type("Second payday of the month", "15");
  expect(button("Continue")).toBeDisabled();
  type("Second payday of the month", "31");
  press("Confirm selected pay");
  await waitFor(() =>
    expect(h.api.confirmFinanceSetupDraft).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        pay: [],
        payReview: {
          manual: {
            name: "Job",
            accountId: id(8),
            amountCents: 476481,
            nextDate: "2026-12-15",
            cadence: "semimonthly",
            semimonthlyDays: [15, 31],
          },
        },
      }),
    ),
  );
});

it("corrects pay read as every two weeks to twice a month", async () => {
  h.api.getFinanceSetupDraft.mockResolvedValue({
    ...draft,
    pay: [{ ...draft.pay[0], cadence: "biweekly", reviewed: false }],
  });
  mount(<FinanceSetupFlow payOnly />);
  await screen.findByText("Your pay");
  fireEvent.click(screen.getByRole("radio", { name: "This is my pay" }));
  press("Fix amount or day");
  press("I’m paid twice a month");
  expect(button("Confirm selected pay")).toBeDisabled();
  fireEvent.change(screen.getByLabelText("First monthly payday"), { target: { value: "15" } });
  fireEvent.change(screen.getByLabelText("Second monthly payday"), { target: { value: "31" } });
  fireEvent.change(screen.getByLabelText("Next payday"), { target: { value: "2026-12-15" } });
  expect(screen.getByText(/twice a month/)).toBeTruthy();
  press("Confirm selected pay");
  await waitFor(() =>
    expect(h.api.confirmFinanceSetupDraft).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        pay: [expect.objectContaining({ semimonthlyDays: [15, 31], nextDate: "2026-12-15" })],
      }),
    ),
  );
});

it("requires the person to distinguish a new job from a processor switch on the same pair of deposits", async () => {
  const current = { ...draft.pay[0], name: "Current", lastDate: "2026-12-04", reviewed: false };
  const prior = {
    ...current,
    id: id(84),
    name: "Earlier",
    lastDate: "2026-10-20",
    nextDate: null,
    status: "paused",
    reviewed: true,
  };
  h.api.getFinanceSetupDraft.mockResolvedValue({ ...draft, pay: [current], pastPay: [prior] });
  mount();
  await screen.findByText("Your pay");
  press("View excluded deposits");
  expect(screen.getByText("Earlier")).toBeTruthy();
  press("Hide excluded deposits");
  press("Did your pay change?");
  expect(button("Confirm pay change")).toBeDisabled();
  fireEvent.click(screen.getByRole("radio", { name: "Same paycheck, split deposits" }));
  expect(screen.getByText(/Use separate accounts/)).toBeTruthy();
  press("Cancel change");
  press("Did your pay change?");
  expect(button("Confirm pay change")).toBeDisabled();
  fireEvent.click(screen.getByRole("radio", { name: "New job, old job ended" }));
  const date = screen.getByLabelText("Effective date (YYYY-MM-DD)");
  fireEvent.change(date, { target: { value: "2026-12-07" } });
  expect(button("Confirm pay change")).toBeDisabled();
  fireEvent.change(date, { target: { value: "2026-11-02" } });
  press("Confirm pay change");
  await waitFor(() =>
    expect(h.api.confirmFinanceSetupDraft).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        pay: [
          { id: current.id, revision: 1, keep: true },
          { id: prior.id, revision: 1, keep: false },
        ],
        payReview: {
          transition: {
            currentId: current.id,
            previousId: prior.id,
            kind: "job_change",
            effectiveDate: "2026-11-02",
          },
        },
      }),
    ),
  );
});

function openSetupReview(initial: FinanceOnboardingSnapshot) {
  h.api.getFinanceSetupDraft.mockRejectedValue(
    new ApiClientError({ code: "not_found", status: 404, message: "Endpoint unavailable" }),
  );
  h.api.getFinanceOnboarding.mockResolvedValue(initial);
  return mount();
}

function unanswered(
  questionId: FinanceOnboardingSnapshot["questions"][number]["questionId"],
  allowsNone = false,
) {
  return {
    questionId,
    label: "Review this answer",
    disposition: "unreviewed" as const,
    answerSummary: null,
    allowsNone,
  };
}

it("retries a profile read and saves only each reviewed answer against the latest version", async () => {
  let profile: FinanceProfileVersion | null = null;
  h.api.getFinancialProfile.mockRejectedValue(rejection(503));
  h.api.updateFinancialProfile.mockImplementation(async ({ changes }) => {
    profile = { ...(profile ?? knownProfile), ...changes, version: (profile?.version ?? 0) + 1 };
    return result(profile);
  });
  openSetupReview({
    ...saved,
    questions: [
      unanswered("profile:location"),
      unanswered("profile:monthly_take_home"),
      unanswered("profile:income_stability"),
      unanswered("profile:household_size"),
      unanswered("profile:debts", true),
      unanswered("planning:obligations", true),
    ],
  });
  await screen.findByText("Couldn’t load your answer.");
  h.api.getFinancialProfile.mockImplementation(async () => result(profile));
  press("Retry");
  fireEvent.change(await screen.findByLabelText("Country and state or region"), {
    target: { value: "US-NC" },
  });
  press("Save and continue");
  const income = await screen.findByLabelText("Monthly income");
  expect(button("Continue")).toBeDisabled();
  fireEvent.change(income, { target: { value: "4523.25" } });
  press("Save and continue");
  fireEvent.click(await screen.findByRole("button", { name: /Income pattern/ }));
  fireEvent.click(screen.getByRole("radio", { name: "Variable" }));
  press("Save and continue");
  await screen.findByLabelText("Household size");
  press("Continue");
  await screen.findByText("I have no debts");
  press("I pay my cards in full and owe nothing else");
  await screen.findByText("I have no bills");
  press("I have no bills");
  await screen.findByText("6 of 6 reviewed");
  expect(h.api.updateFinancialProfile.mock.calls.map(([input]) => input)).toEqual([
    { expectedVersion: 0, idempotencyKey: expect.any(String), changes: { jurisdiction: "US-NC" } },
    {
      expectedVersion: 1,
      idempotencyKey: expect.any(String),
      changes: { expectedMonthlyTakeHome: 4523.25 },
    },
    {
      expectedVersion: 2,
      idempotencyKey: expect.any(String),
      changes: { incomeStability: "variable" },
    },
  ]);
  press("Finish setup");
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Setup review saved", { id: "feedback" }),
  );
  expect(h.api.saveFinanceOnboardingAnswers).toHaveBeenCalledExactlyOnceWith({
    expectedRevision: saved.revision,
    idempotencyKey: expect.any(String),
    displayPreferencesReviewed: true,
    automationChoice: "later",
    answers: [
      { questionId: "profile:location", disposition: "answered" },
      { questionId: "profile:monthly_take_home", disposition: "answered" },
      { questionId: "profile:income_stability", disposition: "answered" },
      { questionId: "profile:household_size", disposition: "answered" },
      { questionId: "profile:debts", disposition: "none" },
      { questionId: "planning:obligations", disposition: "none" },
    ],
  });
  expectResultSaidOnce();
});

it("requires a fresh answer before editing again after a rejected change", async () => {
  h.api.updateFinancialProfile.mockRejectedValueOnce(rejection(409));
  openSetupReview({ ...saved, questions: [unanswered("profile:liquid_reserves")] });
  fireEvent.change(await screen.findByLabelText("Cash reserves"), { target: { value: "970" } });
  press("Save and continue");
  await screen.findByText("Reload saved answer");
  expect(button("Save and continue")).toBeDisabled();
  expect(h.error).toHaveBeenCalledOnce();
  expectResultSaidOnce();
  h.api.getFinancialProfile.mockResolvedValue(
    result({ ...knownProfile, version: 5, liquidReserves: 380 }),
  );
  press("Reload saved answer");
  await screen.findByText("0 of 1 reviewed");
  press(/^Cash reserves/);
  expect(await screen.findByLabelText("Cash reserves")).toHaveValue("380");
  press("Back");
  await screen.findByText("0 of 1 reviewed");
  expect(h.api.updateFinancialProfile).toHaveBeenCalledOnce();
  expect(h.api.saveFinanceOnboardingAnswers).not.toHaveBeenCalled();
});

it("keeps goals unanswered when unavailable, then opens only active goals for editing", async () => {
  h.api.listFinanceGoals
    .mockResolvedValueOnce(result([], "failed"))
    .mockResolvedValue(
      result([knownGoal, { ...knownGoal, id: id(73), name: "Old trip", status: "removed" }]),
    );
  openSetupReview({ ...saved, questions: [unanswered("profile:goals", true)] });
  await screen.findByText("Retry loading goals");
  expect(button("No goals")).toBeDisabled();
  expect(button("Add goal")).toBeDisabled();
  press("Retry loading goals");
  await screen.findByText(knownGoal.name);
  expect(screen.queryByText("Old trip")).toBeNull();
  press(knownGoal.name);
  expect(h.push).toHaveBeenCalledWith({
    pathname: "/finance-goal-edit",
    params: { id: knownGoal.id },
  });
  press("Add goal");
  expect(h.push).toHaveBeenCalledWith("/finance-goal-edit");
  press("Continue");
  await screen.findByText("1 of 1 reviewed");
  press(/^Financial goals/);
  press("Not sure yet");
  expect(await screen.findByText("Unsaved · Not sure")).toBeTruthy();
  expect(h.api.saveFinanceOnboardingAnswers).not.toHaveBeenCalled();
});

it("accepts an explicit empty goals answer after removed goals are filtered", async () => {
  h.api.listFinanceGoals.mockResolvedValue(result([{ ...knownGoal, status: "removed" }]));
  openSetupReview({ ...saved, questions: [unanswered("profile:goals", true)] });
  await waitFor(() => expect(button("No goals")).toBeEnabled());
  press("No goals");
  expect(await screen.findByText("Unsaved · None")).toBeTruthy();
  press("Finish setup");
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Setup review saved", { id: "feedback" }),
  );
  expect(h.api.saveFinanceOnboardingAnswers.mock.calls[0][0].answers).toEqual([
    { questionId: "profile:goals", disposition: "none" },
  ]);
  expectResultSaidOnce();
});

it("pins the review after an unknown completion, retries reload and never infers completion", async () => {
  h.api.completeFinanceOnboarding
    .mockRejectedValueOnce(new Error("Lost response"))
    .mockResolvedValueOnce(saved);
  openSetupReview(saved);
  await screen.findByText("Review your setup");
  press("Finish setup");
  await screen.findByText("Reload setup review");
  expect(button("Finish setup")).toBeDisabled();
  expect(h.error).toHaveBeenCalledWith(expect.stringContaining("Couldn’t confirm setup finished"), {
    id: "feedback",
  });
  h.api.getFinanceOnboarding.mockRejectedValueOnce(rejection(503));
  press("Reload setup review");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(expect.stringContaining("Couldn’t reload"), {
      id: "feedback",
    }),
  );
  expect(button("Finish setup")).toBeDisabled();
  press("Reload setup review");
  await waitFor(() => expect(button("Finish setup")).toBeEnabled());
  expect(h.success).toHaveBeenCalledWith("Setup review reloaded", { id: "feedback" });
  press("Finish setup");
  await waitFor(() =>
    expect(h.info).toHaveBeenCalledWith("Setup is still pending", { id: "feedback" }),
  );
  const [first, retry] = h.api.completeFinanceOnboarding.mock.calls;
  expect(retry).toEqual(first);
  expect(screen.queryByText(/Setup is complete/)).toBeNull();
  expectResultSaidOnce();
});

it("reloads a changed review on conflict before another completion attempt", async () => {
  h.api.completeFinanceOnboarding.mockRejectedValueOnce(rejection(409));
  openSetupReview(saved);
  await screen.findByText("Review your setup");
  h.api.getFinanceOnboarding.mockResolvedValue({ ...saved, revision: 22 });
  press("Finish setup");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(expect.stringContaining("latest review is shown"), {
      id: "feedback",
    }),
  );
  press("Finish setup");
  await screen.findByText(/Setup is complete/);
  expect(h.api.completeFinanceOnboarding.mock.calls[1][0].expectedRevision).toBe(22);
  expectResultSaidOnce();
});

it("reloads completed setup read-only and links to automation registration for an unfinished review", async () => {
  openSetupReview(done);
  await screen.findByText(/Setup is complete/);
  h.api.getFinanceOnboarding.mockResolvedValue({ ...saved, automationChoice: "now", revision: 5 });
  press("Reload review");
  await screen.findByText("Finance automations");
  press(/^Finance automations/);
  expect(h.push).toHaveBeenCalledWith("/finance-automations");
  expect(button("Finish setup")).toBeDisabled();
  expect(h.api.completeFinanceOnboarding).not.toHaveBeenCalled();
  expect(h.success).toHaveBeenCalledWith("Setup review reloaded", { id: "feedback" });
  expectResultSaidOnce();
});

it("retries preferences and saves only selected accounts in Spending after reloading a stale edit", async () => {
  h.api.getWorkspaceSettings.mockRejectedValueOnce(rejection(503));
  h.api.listFinanceAccounts.mockResolvedValue({
    accounts: [
      { id: id(6), name: "Zeta" },
      { id: id(7), name: "Alpha" },
    ],
  });
  h.api.updateWorkspaceSettings.mockRejectedValueOnce(rejection(409)).mockResolvedValueOnce({
    workspace: "finances",
    revision: 10,
    preferences: workspacePreferenceSchemas.finances.parse({ spendAccountIds: [id(7)] }),
  });
  openSetupReview({ ...saved, displayPreferences: snapshot.displayPreferences });
  await screen.findByText("Couldn’t load preferences.");
  press("Retry");
  await screen.findByText("Transaction view");
  press("Continue");
  const all = await screen.findByRole("switch", { name: "Include all eligible accounts" });
  await waitFor(() => expect(all).toBeEnabled());
  fireEvent.click(all);
  const alpha = await screen.findByRole("switch", { name: "Alpha" });
  const zeta = screen.getByRole("switch", { name: "Zeta" });
  expect(alpha.compareDocumentPosition(zeta) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.click(zeta);
  press("Save and continue");
  await screen.findByText("Reload preferences");
  expect(button("Save and continue")).toBeDisabled();
  expect(h.error).toHaveBeenCalledOnce();
  h.api.getWorkspaceSettings.mockResolvedValue({
    workspace: "finances",
    revision: 9,
    preferences: workspacePreferenceSchemas.finances.parse({ spendAccountIds: [id(6)] }),
  });
  press("Reload preferences");
  await waitFor(() => expect(button("Continue")).toBeEnabled());
  fireEvent.click(screen.getByRole("switch", { name: "Zeta" }));
  fireEvent.click(screen.getByRole("switch", { name: "Alpha" }));
  press("Save and continue");
  await screen.findByText("Review your setup");
  expect(h.api.updateWorkspaceSettings).toHaveBeenLastCalledWith("finances", {
    expectedRevision: 9,
    preferences: { spendAccountIds: [id(7)] },
  });
  press(/^Spending preferences/);
  await screen.findByText("Spending view");
  press("Back");
  expect(await screen.findByText("Review your setup")).toBeTruthy();
  expect(h.success).toHaveBeenCalledWith("Preferences saved", { id: "feedback" });
  expectResultSaidOnce();
});

it("blocks an unmatched twice-monthly payday until both anchors match the corrected date", async () => {
  h.api.getFinanceSetupDraft.mockResolvedValue({
    ...draft,
    pay: [
      {
        ...draft.pay[0],
        cadence: "semimonthly",
        payCalendarDays: null,
        reviewed: false,
        currencyCode: null,
      },
    ],
  });
  mount(<FinanceSetupFlow payOnly />);
  await screen.findByText("Your pay");
  fireEvent.click(screen.getByRole("radio", { name: "This is my pay" }));
  expect(button("Confirm selected pay")).toBeDisabled();
  expect(screen.getByText(/enter both monthly paydays/)).toBeTruthy();
  press("Fix amount or day");
  const first = screen.getByLabelText("First monthly payday"),
    second = screen.getByLabelText("Second monthly payday");
  fireEvent.change(first, { target: { value: "100" } });
  expect(first).toHaveValue("");
  for (const [a, b] of [
    ["28", "31"],
    ["15", "15"],
    ["15", "32"],
    ["15", "31"],
  ]) {
    fireEvent.change(first, { target: { value: a } });
    fireEvent.change(second, { target: { value: b } });
    expect(button("Confirm selected pay")).toBeDisabled();
  }
  fireEvent.change(screen.getByLabelText("Next payday"), { target: { value: "2026-12-15" } });
  expect(button("Confirm selected pay")).toBeEnabled();
  press("Confirm selected pay");
  await waitFor(() => expect(h.back).toHaveBeenCalledOnce());
  expect(h.api.confirmFinanceSetupDraft.mock.calls[0][0].pay).toEqual([
    { id: id(1), revision: 1, keep: true, semimonthlyDays: [15, 31], nextDate: "2026-12-15" },
  ]);
  expect(h.api.recoverFinanceSetupBudget).not.toHaveBeenCalled();
  expect(h.success).toHaveBeenCalledWith("Saved what you confirmed", { id: "feedback" });
  expectResultSaidOnce();
});

it("removes a payroll link without bringing the old deposit back into the forecast", async () => {
  const previous = {
    ...draft.pay[0],
    id: id(33),
    name: "Earlier payroll",
    status: "paused",
    nextDate: null,
  };
  h.api.getFinanceSetupDraft.mockResolvedValue({
    ...draft,
    pay: [
      {
        ...draft.pay[0],
        transition: {
          kind: "payroll_switch",
          previousId: previous.id,
          effectiveDate: "2026-11-10",
        },
      },
    ],
    pastPay: [previous],
  });
  mount(<FinanceSetupFlow payOnly />);
  await screen.findByText(/Payroll provider change confirmed/);
  press("Unlink Harbor payroll from Earlier payroll");
  expect(screen.getByText(/Confirm to remove the link/)).toBeTruthy();
  press("Keep pay link");
  expect(screen.queryByText(/Confirm to remove the link/)).toBeNull();
  press("Unlink Harbor payroll from Earlier payroll");
  press("View excluded deposits");
  fireEvent.click(screen.getAllByRole("radio", { name: "This is my pay" })[1]);
  press("Keep excluded");
  expect(screen.queryByText("Keep excluded")).toBeNull();
  press("Confirm selected pay");
  await waitFor(() => expect(h.back).toHaveBeenCalledOnce());
  expect(h.api.confirmFinanceSetupDraft).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      payReview: { unlinkId: id(1) },
      pay: [{ id: id(1), revision: 1, keep: true }],
    }),
  );
  expectResultSaidOnce();
});

it("returns from pay-only review without writing when no deposit was changed", async () => {
  h.api.getFinanceProfile.mockResolvedValue({ ...knownPayroll, grossAnnualIncome: 145000 });
  h.api.getFinanceSetupDraft.mockResolvedValue({
    ...draft,
    currencyCode: null,
    fundingAccounts: [],
  });
  mount(<FinanceSetupFlow payOnly />);
  await screen.findByText("Currency unavailable");
  press("Add pay nohmi missed");
  expect(screen.getByText(/Connect a current checking account/)).toBeTruthy();
  expect(button("Confirm selected pay")).toBeDisabled();
  press("Cancel new pay");
  press("Confirm selected pay");
  expect(h.back).toHaveBeenCalledOnce();
  expect(h.api.confirmFinanceSetupDraft).not.toHaveBeenCalled();
  expect(h.api.createFinanceBudget).not.toHaveBeenCalled();
});

it("retains the salary draft and requires comparison after a concurrent edit", async () => {
  const newer = {
    ...knownPayroll,
    updatedAt: "2026-12-04T00:00:00.000Z",
    grossAnnualIncome: 132400,
  };
  h.api.updateFinanceProfile
    .mockRejectedValueOnce(rejection(409))
    .mockResolvedValueOnce({ ...newer, grossAnnualIncome: 147400 });
  mount(<FinanceSetupFlow payOnly />);
  await screen.findByText("Enter salary before tax");
  press("Enter salary before tax");
  const gross = screen.getByLabelText("Annual gross salary before tax");
  fireEvent.change(gross, { target: { value: "147400" } });
  h.api.getFinanceProfile.mockRejectedValueOnce(rejection(503)).mockResolvedValueOnce(newer);
  press("Save salary");
  await screen.findByText("Reload salary");
  press("Reload salary");
  await screen.findByText(/Currently saved: .132,400 a year/);
  expect(gross).toHaveValue("147400");
  expect(h.api.updateFinanceProfile).toHaveBeenCalledTimes(1);
  expect(h.error).toHaveBeenCalledWith(expect.stringContaining("changed elsewhere"), {
    id: "feedback",
  });
  expectResultSaidOnce();
  press("Replace saved salary");
  await waitFor(() =>
    expect(h.api.updateFinanceProfile).toHaveBeenLastCalledWith(
      expect.objectContaining({ expectedUpdatedAt: newer.updatedAt, grossAnnualIncome: 147400 }),
    ),
  );
  await screen.findByText("Edit salary before tax");
});

it("keeps a first salary unsaved while approval is pending, then accepts the applied profile", async () => {
  h.api.getFinanceProfile.mockResolvedValue(null);
  h.api.updateFinanceProfile
    .mockResolvedValueOnce({ status: "pending", result: null })
    .mockResolvedValueOnce({
      status: "applied",
      result: { ...knownPayroll, grossAnnualIncome: 147400 },
    });
  mount(<FinanceSetupFlow payOnly />);
  await screen.findByText("Enter salary before tax");
  press("Enter salary before tax");
  const gross = screen.getByLabelText("Annual gross salary before tax");
  fireEvent.change(gross, { target: { value: "147400" } });
  press("Save salary");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Couldn’t confirm the salary was saved.", {
      id: "feedback",
    }),
  );
  expect(gross).toHaveValue("147400");
  expect(h.success).not.toHaveBeenCalled();
  expectResultSaidOnce();
  press("Save salary");
  await screen.findByText("$145,000 a year");
  expect(h.api.updateFinanceProfile).toHaveBeenLastCalledWith(
    expect.objectContaining({
      expectedUpdatedAt: null,
      effectiveDate: draft.asOf,
      grossAnnualIncome: 147400,
    }),
  );
  expect(h.success).toHaveBeenCalledWith("Gross salary saved", { id: "feedback" });
  expectResultSaidOnce();
});

it("pages uncertain deposits without treating unreviewed rows as pay", async () => {
  const pay = Array.from({ length: 51 }, (_, index) => ({
    ...draft.pay[0],
    id: id(300 + index),
    name: `Deposit ${index}`,
    reviewed: false,
    steady: false,
    nextDate: null,
  }));
  h.api.getFinanceSetupDraft.mockResolvedValue({ ...draft, pay });
  mount(<FinanceSetupFlow payOnly />);
  await screen.findByText("Other deposits (51)");
  press("Other deposits (51)");
  expect(screen.queryByText("Deposit 50")).toBeNull();
  press("Show more deposits");
  expect(screen.getByText("Deposit 50")).toBeTruthy();
  fireEvent.click(screen.getAllByRole("radio", { name: "Not my pay" })[50]);
  press("Hide other deposits");
  expect(screen.queryByText("Deposit 50")).toBeNull();
  press("Continue");
  await waitFor(() => expect(h.api.confirmFinanceSetupDraft).toHaveBeenCalledOnce());
  expect(h.api.confirmFinanceSetupDraft.mock.calls[0][0].pay).toEqual(
    pay.map((row, i) => ({ id: row.id, revision: 1, keep: i === 50 ? false : null })),
  );
});

it("pages likely pay and never submits the first page as a complete review", async () => {
  const pay = Array.from({ length: 51 }, (_, index) => ({
    ...draft.pay[0],
    id: id(300 + index),
    name: `Pay ${index}`,
  }));
  h.api.getFinanceSetupDraft.mockResolvedValue({ ...draft, pay });
  mount(<FinanceSetupFlow payOnly />);
  await screen.findByText("Review more pay sources");
  expect(screen.queryByText("Pay 50")).toBeNull();
  press("Review more pay sources");
  expect(screen.getByText("Pay 50")).toBeTruthy();
  expect(button("Confirm selected pay")).toBeEnabled();
  expect(h.api.confirmFinanceSetupDraft).not.toHaveBeenCalled();
});

it("shows all payments in the calculation and preserves bill changes across review pages", async () => {
  const bills = Array.from({ length: 52 }, (_, index) => ({
    ...draft.bills[0],
    id: id(300 + index),
    name: `Bill ${index}`,
    amountCents: 100,
  }));
  const remainingBills = bills.map(({ id: key, name, amountCents, nextDate: date }) => ({
    key,
    name,
    amountCents,
    date,
  }));
  h.api.getFinanceSetupDraft.mockResolvedValue({
    ...draft,
    bills,
    verdict: {
      ...draft.verdict,
      spendingAccounts: [],
      remainingBills,
      billsBeforePaydayCount: 52,
      billsBeforePaydayCents: 5200,
    },
    notSpending: { ...draft.notSpending, cardPaymentCount: 1, refundCount: 2 },
  });
  mount();
  await screen.findByText("Review later");
  expect(screen.queryByText("Use these bills")).toBeNull();
  press("How was this calculated?");
  expect(screen.queryByText(/Dec 8 · Bill 12 ·/)).toBeNull();
  press("Show more payments");
  expect(screen.getByText(/Dec 8 · Bill 12 ·/)).toBeTruthy();
  press("Review bills");
  press("Fix Bill 0");
  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "12.35" } });
  fireEvent.change(screen.getByLabelText("Next due"), { target: { value: "2026-12-09" } });
  fireEvent.click(screen.getByRole("checkbox", { name: "Bill 1 is a bill" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Bill 1 is a bill" }));
  press("Review next 2 bills");
  expect(h.api.confirmFinanceSetupDraft).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("checkbox", { name: "Bill 51 is a bill" }));
  press("Continue");
  await screen.findByText(/1 transfer, 1 card payment, 2 refunds/);
  press("Correct");
  await screen.findByText("How your budget works");
  const sent = h.api.confirmFinanceSetupDraft.mock.calls[0][0].bills;
  expect(sent).toHaveLength(52);
  expect(sent[0]).toEqual({
    id: id(300),
    revision: 1,
    keep: true,
    amountCents: 1235,
    nextDate: "2026-12-09",
  });
  expect(sent[1]).toEqual({ id: id(301), revision: 1, keep: true });
  expect(sent[51]).toEqual({ id: id(351), revision: 1, keep: false });
});

it("redirects oversized payment reviews to Cash Flow without submitting a partial review", async () => {
  h.api.getFinanceSetupDraft.mockResolvedValue({
    ...draft,
    bills: Array.from({ length: 1001 }, (_, index) => ({ ...draft.bills[0], id: id(300 + index) })),
  });
  mount();
  await screen.findByText("Open Cash Flow");
  press("Open Cash Flow");
  expect(h.push).toHaveBeenCalledWith({
    pathname: "/finance-cashflow",
    params: { view: "bills" },
  });
  expect(h.api.confirmFinanceSetupDraft).not.toHaveBeenCalled();
});

it("keeps a selected card purpose visible during search and restores its notes on one Undo", async () => {
  const account = synced(5, {
    name: "Travel card",
    kind: "debt",
    providerType: "credit",
    providerSubtype: "credit card",
    confirmedRole: "credit_card",
    purposeCategoryId: id(92),
    notes: "Keep receipts",
  });
  h.api.listFinanceAccounts.mockResolvedValue({ accounts: [account] });
  h.api.getFinanceCategories.mockResolvedValue(
    Array.from({ length: 10 }, (_, i) => ({
      name: `Travel ${i}`,
      id: id(83 + i),
      group: i === 1 ? "Spending" : "Travel",
      slug: `travel-${i}`,
    })),
  );
  h.api.updateFinanceAccount.mockImplementation(savedAccount);
  mount();
  await screen.findByText("1 account found. Right?");
  press("Missing one? Add another bank");
  expect(h.link).toHaveBeenCalledOnce();
  press("Check each one");
  const search = await screen.findByLabelText("Search your categories");
  fireEvent.change(search, { target: { value: "TRAVEL 2" } });
  expect(screen.getByRole("radio", { name: "Travel 9" })).toHaveAttribute("aria-checked", "true");
  expect(screen.queryByRole("radio", { name: "Travel 1" })).toBeNull();
  fireEvent.click(screen.getByRole("radio", { name: "Travel 2" }));
  fireEvent.click(screen.getByRole("radio", { name: "A mix" }));
  press("Shared with someone?");
  expect(h.push).toHaveBeenCalledWith({ pathname: "/finance-account", params: { id: id(5) } });
  const notes = screen.getByLabelText("Notes for nohmi about Travel card");
  fireEvent.change(notes, { target: { value: "Trips only" } });
  const chip = screen.getByRole("checkbox", { name: "Autopay in full" });
  fireEvent.click(chip);
  expect(chip).toHaveAttribute("aria-checked", "true");
  fireEvent.click(chip);
  expect(notes).toHaveValue("Trips only");
  press("Done");
  await waitFor(() => expect(h.success).toHaveBeenCalledOnce());
  expect(h.api.updateFinanceAccount).toHaveBeenCalledWith(
    account.id,
    expect.objectContaining({ purposeCategoryId: null, notes: "Trips only" }),
  );
  const undo = undoOf(h.success, 0);
  act(() => {
    undo();
    undo();
  });
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Travel card is back as it was", { id: "feedback" }),
  );
  expect(h.api.updateFinanceAccount).toHaveBeenCalledTimes(2);
  expect(h.api.updateFinanceAccount).toHaveBeenLastCalledWith(
    account.id,
    expect.objectContaining({
      purposeCategoryId: id(92),
      notes: "Keep receipts",
      expectedUpdatedAt: savedUpdatedAt,
    }),
  );
  expectResultSaidOnce();
});

it("discards a rejected account key and waits for a completed result before moving on", async () => {
  h.api.listFinanceAccounts.mockResolvedValue({
    accounts: [synced(5, { name: "Current account" })],
  });
  h.api.updateFinanceAccount
    .mockRejectedValueOnce(rejection(409))
    .mockResolvedValueOnce(result(null, "failed", "Could not apply this change"))
    .mockResolvedValueOnce(result(null, "pending_review", "Account review requested"));
  mount();
  await screen.findByText("1 account found. Right?");
  press("Check each one");
  await screen.findByText("Account 1 of 1");
  press("Done");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(expect.stringContaining("Current account not saved."), {
      id: "feedback",
    }),
  );
  press("Done");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Could not apply this change", { id: "feedback" }),
  );
  press("Done");
  await waitFor(() =>
    expect(h.info).toHaveBeenCalledWith("Account review requested", { id: "feedback" }),
  );
  expect(screen.getByText("Account 1 of 1")).toBeTruthy();
  expect(h.success).not.toHaveBeenCalled();
  expect(
    new Set(h.api.updateFinanceAccount.mock.calls.map(([, payload]) => payload.idempotencyKey))
      .size,
  ).toBe(3);
  expectResultSaidOnce();
});

it("keeps an excluded account outside planning without inferring ownership or rewriting its role", async () => {
  h.api.listFinanceAccounts.mockResolvedValue({
    accounts: [
      synced(5, {
        name: "Current account",
        confirmedRole: "checking",
        includeInPlanning: false,
      }),
    ],
  });
  mount();
  await screen.findByText("1 account found. Right?");
  press("Check each one");
  await screen.findByText("Account 1 of 1");
  press("Done");
  await screen.findByText("Draft");
  expect(h.api.updateFinanceAccount).not.toHaveBeenCalled();
});

function enterCorrection(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

it("holds a cleared pay amount and an impossible date until the visible values are corrected", async () => {
  mount(<FinanceSetupFlow payOnly />);
  await screen.findByText("Fix amount or day");
  press("Fix amount or day");
  for (const value of ["1200", "120", "12", "1", ""]) enterCorrection("Amount", value);
  for (const value of ["", "12.", "0", "123.123", "21474836.48", "oops"]) {
    enterCorrection("Amount", value);
    expect(button("Confirm selected pay")).toBeDisabled();
    press("Confirm selected pay");
  }
  enterCorrection("Amount", "4567.89");
  for (const value of ["2026-12-19", "", "2026-12", "2026-12-06", "2027-02-29"]) {
    enterCorrection("Next payday", value);
    if (value !== "2026-12-19") expect(button("Confirm selected pay")).toBeDisabled();
  }
  expect(h.api.confirmFinanceSetupDraft).not.toHaveBeenCalled();
  enterCorrection("Next payday", "2026-12-18");
  press("Confirm selected pay");
  await waitFor(() => expect(h.api.confirmFinanceSetupDraft).toHaveBeenCalledOnce());
  expect(h.api.confirmFinanceSetupDraft.mock.calls[0][0].pay).toEqual([
    { id: id(1), revision: 1, keep: true, amountCents: 456789, nextDate: "2026-12-18" },
  ]);
});

it("requires a future date when resuming regular pay and leaves irregular pay undated", async () => {
  const paused = { ...draft.pay[0], status: "paused", nextDate: null };
  h.api.getFinanceSetupDraft.mockResolvedValue({
    ...draft,
    pay: [],
    pastPay: [paused, { ...paused, id: id(23), name: "Occasional", cadence: "irregular" }],
  });
  mount(<FinanceSetupFlow payOnly />);
  await screen.findByText("View excluded deposits");
  press("View excluded deposits");
  fireEvent.click(screen.getAllByRole("radio", { name: "This is my pay" })[0]);
  expect(button("Confirm selected pay")).toBeDisabled();
  expect(screen.getByLabelText("Next payday")).toHaveValue("");
  enterCorrection("Next payday", "2026-12-03");
  expect(button("Confirm selected pay")).toBeDisabled();
  enterCorrection("Next payday", "2026-12-14");
  fireEvent.click(screen.getAllByRole("radio", { name: "This is my pay" })[1]);
  press("Confirm selected pay");
  await waitFor(() => expect(h.api.confirmFinanceSetupDraft).toHaveBeenCalledOnce());
  expect(h.api.confirmFinanceSetupDraft.mock.calls[0][0].pay).toEqual([
    { id: id(1), revision: 1, keep: true, nextDate: "2026-12-14" },
    { id: id(23), revision: 1, keep: true },
  ]);
});

it("never confirms unseen bills from the draft after deferring pay", async () => {
  const bills = ["Rent", "Con Edison", "Verizon", "Figma"].map((name, i) => ({
    ...draft.bills[0],
    id: id(41 + i),
    name,
  }));
  h.api.getFinanceSetupDraft.mockResolvedValue({
    ...draft,
    pay: [{ ...draft.pay[0], reviewed: false }],
    bills,
  });
  const { client } = mount();
  await screen.findByText("Your pay");
  press("Review pay later");
  expect(screen.getByText("4 bills found")).toBeTruthy();
  expect(screen.queryByText("Use these bills")).toBeNull();
  expect(h.api.confirmFinanceSetupDraft).not.toHaveBeenCalled();
  press("Review bills");
  for (const bill of bills) expect(screen.getByText(bill.name)).toBeTruthy();
  expect(screen.getAllByText(/\$1,200.00 every month.*Dec 8/)).toHaveLength(4);
  press("All correct");
  await act(async () => {
    client.setQueryData(["finances", h.owner, "setup-draft"], {
      ...draft,
      reviewRevision: "b".repeat(64),
      bills: [...bills, draft.bills[1]],
    });
  });
  press("Correct");
  await waitFor(() => expect(h.api.confirmFinanceSetupDraft).toHaveBeenCalledOnce());
  expect(h.api.confirmFinanceSetupDraft.mock.calls[0][0]).toMatchObject({
    reviewRevision: draft.reviewRevision,
    pay: [],
    bills: bills.map(({ id, revision }) => ({ id, revision, keep: true })),
  });
});

it("keeps independent bill edits when returning to confirm pay before continuing", async () => {
  const updated = {
    ...draft,
    reviewRevision: "b".repeat(64),
    bills: [{ ...draft.bills[0], revision: 2, amountCents: 142_000 }, draft.bills[1]],
  };
  h.api.confirmFinanceSetupDraft.mockResolvedValueOnce({ draft: updated, profileVersion: 1 });
  mount();
  await screen.findByText("Review bills");
  press("Review bills");
  press("Fix Rent");
  enterCorrection("Amount", "1300");
  fireEvent.click(screen.getByRole("checkbox", { name: "Gym is a bill" }));
  press("Back");
  press("Review pay");
  press("Fix amount or day");
  enterCorrection("Amount", "2100");
  press("Confirm selected pay");
  await screen.findByText("Review bills");
  press("Review bills");
  expect(screen.getByRole("checkbox", { name: "Gym is a bill" })).not.toBeChecked();
  expect(button("Continue")).toBeDisabled();
  press("Use updated Rent");
  press("Continue");
  press("Correct");
  await waitFor(() => expect(h.api.confirmFinanceSetupDraft).toHaveBeenCalledTimes(2));
  expect(h.api.confirmFinanceSetupDraft.mock.calls[1][0]).toMatchObject({
    reviewRevision: updated.reviewRevision,
    bills: [
      { id: id(2), revision: 2, keep: true },
      { id: id(3), revision: 4, keep: false },
    ],
  });
});

it("holds invalid bill corrections through navigation and never sends a previous valid prefix", async () => {
  mount();
  await screen.findByText("Review bills");
  press("Review bills");
  press("Fix Rent");
  enterCorrection("Amount", "1");
  enterCorrection("Amount", "");
  expect(button("Continue")).toBeDisabled();
  press("Back");
  press("Review bills");
  expect(button("Continue")).toBeDisabled();
  expect(screen.getByLabelText("Amount")).toHaveValue("");
  enterCorrection("Amount", "200");
  enterCorrection("Next due", "2026-12-20");
  enterCorrection("Next due", "2026-12-");
  expect(button("Continue")).toBeDisabled();
  enterCorrection("Next due", "2027-02-29");
  expect(button("Continue")).toBeDisabled();
  expect(h.api.confirmFinanceSetupDraft).not.toHaveBeenCalled();
  enterCorrection("Next due", "2026-12-22");
  press("Continue");
  press("Correct");
  await waitFor(() => expect(h.api.confirmFinanceSetupDraft).toHaveBeenCalledOnce());
  expect(h.api.confirmFinanceSetupDraft.mock.calls[0][0].bills[0]).toEqual({
    id: id(2),
    revision: 1,
    keep: true,
    amountCents: 20000,
    nextDate: "2026-12-22",
  });
});

it("will not approve flexible spending after an incomplete edit", async () => {
  mount();
  await skipToBudget();
  press(/Flexible spending/);
  enterCorrection("Flexible spending", "20");
  enterCorrection("Flexible spending", "");
  expect(button("Looks good")).toBeDisabled();
  enterCorrection("Flexible spending", "20.012");
  expect(button("Looks good")).toBeDisabled();
  expect(h.api.createFinanceBudget).not.toHaveBeenCalled();
  enterCorrection("Flexible spending", "0");
  expect(button("Looks good")).toBeEnabled();
});

it("keeps changed planning exclusions when returning to setup from account details", async () => {
  const initial = synced(15, { name: "Main", confirmedRole: "checking" });
  h.api.listFinanceAccounts.mockResolvedValue({ accounts: [initial] });
  const { client } = mount();
  await screen.findByText("Check each one");
  press("Check each one");
  press("Shared with someone?");
  act(() => {
    client.setQueryData(["finances", h.owner, "accounts"], {
      accounts: [{ ...initial, updatedAt: savedUpdatedAt, includeInPlanning: false }],
    });
  });
  await waitFor(() =>
    expect(screen.getByRole("switch", { name: "This money is yours" })).not.toBeChecked(),
  );
  press("Done");
  await screen.findByText("Draft");
  expect(h.api.updateFinanceAccount).not.toHaveBeenCalled();
});

it("holds local edits on a changed account until the owner reviews the latest details", async () => {
  const initial = synced(15, { name: "Main", confirmedRole: "checking" });
  h.api.listFinanceAccounts.mockResolvedValue({ accounts: [initial] });
  const { client } = mount();
  await screen.findByText("Check each one");
  press("Check each one");
  enterCorrection("Notes for nohmi about Main", "Draft correction");
  act(() => {
    client.setQueryData(["finances", h.owner, "accounts"], {
      accounts: [
        {
          ...initial,
          updatedAt: savedUpdatedAt,
          includeInPlanning: false,
          notes: "Updated elsewhere",
        },
      ],
    });
  });
  await waitFor(() => expect(button("Done")).toBeDisabled());
  expect(screen.getByRole("switch", { name: "This money is yours" })).not.toBeChecked();
  expect(screen.getByLabelText("Notes for nohmi about Main")).toHaveValue("Draft correction");
  press("Use latest details");
  expect(screen.getByLabelText("Notes for nohmi about Main")).toHaveValue("Updated elsewhere");
  press("Done");
  await screen.findByText("Draft");
  expect(h.api.updateFinanceAccount).not.toHaveBeenCalled();
});

it("disambiguates and naturally sorts pay accounts, and requires reselection after removal", async () => {
  const options = ["Checking 10", "Checking", "Checking 2", "Checking"].map((name, i) => ({
    id: id(i + 5),
    name,
    currencyCode: "USD",
  }));
  const source = { ...draft, pay: [], fundingAccounts: options };
  h.api.getFinanceSetupDraft.mockResolvedValue(source);
  h.api.listFinanceAccounts.mockResolvedValue({
    accounts: options.map((row, i) =>
      synced(i + 5, {
        ...row,
        confirmedRole: "checking",
        ownershipType: "individual",
        ownershipShare: 1,
        institution: "Bank",
        accountMask: String(1100 + i),
      }),
    ),
  });
  const { client } = mount(<FinanceSetupFlow payOnly />);
  await screen.findByText("Add pay nohmi missed");
  press("Add pay nohmi missed");
  enterCorrection("Job or pay source", "Job");
  enterCorrection("Take-home per paycheck", "1450.72");
  enterCorrection("Next payday (YYYY-MM-DD)", "2026-12-11");
  const labels = screen.getAllByRole("radio", { name: /Checking/ }).map((node) => node.textContent);
  expect(labels).toEqual([
    "Checking · Bank ••1101",
    "Checking · Bank ••1103",
    "Checking 2 · Bank ••1102",
    "Checking 10 · Bank ••1100",
  ]);
  fireEvent.click(screen.getByRole("radio", { name: /Checking · Bank ••1101/ }));
  expect(button("Confirm selected pay")).toBeEnabled();
  act(() => {
    client.setQueryData(["finances", h.owner, "setup-draft"], {
      ...source,
      fundingAccounts: [options[3]],
    });
  });
  await waitFor(() =>
    expect(screen.queryByRole("radio", { name: /Checking · Bank ••1101/ })).toBeNull(),
  );
  expect(button("Continue")).toBeDisabled();
  expect(h.api.confirmFinanceSetupDraft).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("radio", { name: /Checking · Bank ••1103/ }));
  press("Confirm selected pay");
  await waitFor(() => expect(h.api.confirmFinanceSetupDraft).toHaveBeenCalledOnce());
  expect(h.api.confirmFinanceSetupDraft.mock.calls[0][0].payReview.manual.accountId).toBe(
    options[3].id,
  );
});

it("explains why a confirmed savings payday cannot fund a checking budget", async () => {
  h.api.confirmFinanceSetupDraft.mockResolvedValue({
    draft: { ...draft, fundingAccounts: [{ id: id(15), name: "Checking", currencyCode: "USD" }] },
    profileVersion: 1,
  });
  mount();
  await skipToBudget();
  expect(screen.getByText(/Confirm a payday in a spending account/)).toBeTruthy();
  expect(button("Looks good")).toBeDisabled();
  expect(button("Skip for now")).toBeEnabled();
});

it("keeps a resumed pay date visible when hiding other excluded deposits and resetting a correction", async () => {
  const paused = { ...draft.pay[0], status: "paused", nextDate: null };
  h.api.getFinanceSetupDraft.mockResolvedValue({ ...draft, pay: [], pastPay: [paused] });
  mount(<FinanceSetupFlow payOnly />);
  await screen.findByText("View excluded deposits");
  press("View excluded deposits");
  fireEvent.click(screen.getByRole("radio", { name: "This is my pay" }));
  enterCorrection("Amount", "0");
  press("Hide excluded deposits");
  expect(screen.getByLabelText("Amount")).toHaveValue("0");
  press("Reset changes");
  expect(screen.getByLabelText("Amount")).toHaveValue("2000.00");
  expect(button("Confirm selected pay")).toBeDisabled();
  enterCorrection("Next payday", "2026-12-13");
  press("Confirm selected pay");
  await waitFor(() => expect(h.api.confirmFinanceSetupDraft).toHaveBeenCalledOnce());
  expect(h.api.confirmFinanceSetupDraft.mock.calls[0][0].pay).toEqual([
    { id: id(1), revision: 1, keep: true, nextDate: "2026-12-13" },
  ]);
});

it("allows review of later sources before correcting a missing payday on the last page", async () => {
  const pay = Array.from({ length: 51 }, (_, i) => ({
    ...draft.pay[0],
    id: id(i + 300),
    name: `Pay ${i}`,
    nextDate: i === 50 ? null : draft.pay[0].nextDate,
  }));
  h.api.getFinanceSetupDraft.mockResolvedValue({ ...draft, pay });
  mount(<FinanceSetupFlow payOnly />);
  await screen.findByText("Review more pay sources");
  press("Review more pay sources");
  expect(button("Confirm selected pay")).toBeDisabled();
  enterCorrection("Next payday", "2026-12-12");
  expect(button("Confirm selected pay")).toBeEnabled();
  expect(h.api.confirmFinanceSetupDraft).not.toHaveBeenCalled();
});

it("requires a replacement deposit date when both jobs continue after a payroll change", async () => {
  const current = { ...draft.pay[0], reviewed: false, lastDate: "2026-12-05" };
  const prior = {
    ...current,
    id: id(89),
    name: "Earlier",
    status: "paused",
    reviewed: true,
    nextDate: null,
    lastDate: "2026-11-09",
  };
  h.api.getFinanceSetupDraft.mockResolvedValue({ ...draft, pay: [current], pastPay: [prior] });
  mount(<FinanceSetupFlow payOnly />);
  await screen.findByText("Did your pay change?");
  press("Did your pay change?");
  fireEvent.click(screen.getByRole("radio", { name: "Both jobs are current" }));
  expect(button("Confirm pay change")).toBeDisabled();
  enterCorrection("Next payday", "2026-12-11");
  expect(button("Confirm pay change")).toBeEnabled();
  press("Confirm pay change");
  await waitFor(() => expect(h.api.confirmFinanceSetupDraft).toHaveBeenCalledOnce());
  expect(h.api.confirmFinanceSetupDraft.mock.calls[0][0].pay).toEqual([
    { id: id(1), revision: 1, keep: true },
    { id: id(89), revision: 1, keep: true, nextDate: "2026-12-11" },
  ]);
});

it.each([true, false])(
  "offers bill review after direct pay confirmation without silently accepting bills (review %s)",
  async (review) => {
    h.api.getFinanceSetupDraft.mockResolvedValue({
      ...draft,
      pay: [{ ...draft.pay[0], reviewed: false }],
    });
    h.api.confirmFinanceSetupDraft.mockResolvedValueOnce({
      draft: { ...draft, verdict: { ...draft.verdict, billReviewRequired: true } },
      profileVersion: 1,
    });
    const { client } = mount(<FinanceSetupFlow payOnly />);
    const invalidate = vi.spyOn(client, "invalidateQueries");
    await screen.findByText("Your pay");
    fireEvent.click(screen.getByRole("radio", { name: "This is my pay" }));
    press("Confirm selected pay");
    await screen.findByText("Review bills");
    expect(h.back).not.toHaveBeenCalled();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["today", h.owner, "glance"] });
    expect(h.api.confirmFinanceSetupDraft.mock.calls[0][0].bills).toEqual([]);
    expect(screen.getByText(/Review the bills due by payday/)).toBeTruthy();
    if (review) {
      press("Review bills");
      await screen.findByText("Rent");
      press("All correct");
    } else press("Review later");
    await waitFor(() => expect(h.back).toHaveBeenCalledOnce());
    expect(h.api.confirmFinanceSetupDraft).toHaveBeenCalledTimes(review ? 2 : 1);
    if (review)
      expect(h.api.confirmFinanceSetupDraft.mock.calls[1][0]).toMatchObject({
        pay: [],
        bills: draft.bills.map((row) => ({ id: row.id, revision: row.revision, keep: true })),
      });
  },
);

it("explains a later selected payday using the lowest balance when earlier income covers a bill", async () => {
  h.api.getFinanceSetupDraft.mockResolvedValue({
    ...draft,
    verdict: { ...draft.verdict, spendingAccounts: [], amountCents: 250_000 },
  });
  mount();
  await screen.findByText(/lowest projected balance through payday/);
  expect(screen.queryByText(/less payments through payday/)).toBeNull();
});

it("keeps the reviewed shortfall visible when setup finishes", async () => {
  const short = {
    ...draft,
    verdict: { ...draft.verdict, amountCents: -30_000, billsBeforePaydayCents: 280_000 },
  };
  h.api.getFinanceBudget.mockResolvedValue(result({ id: id(7), status: "active" }));
  h.api.getFinanceSetupDraft.mockResolvedValue(short);
  h.api.confirmFinanceSetupDraft.mockResolvedValue({ draft: short, profileVersion: 1 });
  mount();
  const headline = (await screen.findByText(/\$300.00 short by/)).textContent;
  confirmDraftBills();
  await screen.findByText("How your budget works");
  press("Next");
  await screen.findByText("You already have a budget.");
  press("Continue");
  await screen.findByText("Moves money, pays bills, or signs in to your bank.");
  press("Got it");
  await reviewAndSave();
  await screen.findByText("Finances is set up");
  expect(screen.getByText(headline ?? "")).toBeTruthy();
  expect(screen.queryByText(/About \$0.00 left/)).toBeNull();
});

it.each([
  [-5_000, "Your lowest projected balance is $50.00. Your protected minimum is $100.00."],
  [
    -15_000,
    "Your balance could drop $50.00 below zero. That’s $150.00 below your $100.00 protected minimum.",
  ],
] as const)(
  "explains protected room of %i without confusing the checking balance",
  async (amountCents, explanation) => {
    h.api.getFinanceSetupDraft.mockResolvedValue({
      ...draft,
      verdict: { ...draft.verdict, spendingAccounts: [], amountCents, protectedFloorCents: 10_000 },
    });
    mount();
    await screen.findByText(explanation);
    expect(screen.queryByText(/more than your checking balance/)).toBeNull();
  },
);
