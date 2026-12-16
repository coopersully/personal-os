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
import { FinanceSetupFinished } from "./setup-finished";
import { budgetLines, FinanceSetupFlow, goalMonthlyCents, planNumbers } from "./setup-flow";
import { mailboxProgress, mailScanPollMs } from "./setup-mail-accounts";

vi.mock("expo-crypto", () => ({ randomUUID: () => crypto.randomUUID() }));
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
  useFocusEffect: () => undefined,
  Stack: { Screen: () => null },
}));

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const draft: FinanceSetupDraft = {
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
      amountCents: 200_000,
      cadence: "biweekly",
      nextDate: "2026-12-11",
      steady: true,
      status: "needs_review",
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
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const button = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;
function expectNoInlineResult() {
  for (const toast of [h.error, h.success, h.info, h.loading])
    for (const [message] of toast.mock.calls)
      expect(screen.queryByText(String(message))).toBeNull();
}

beforeEach(() => {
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

it("opens on a marked draft verdict with what nohmi found", async () => {
  mount();
  await screen.findByText("About $1,300.00 left until Dec 11");
  expect(screen.getByText("Draft")).toBeTruthy();
  expect(screen.getByText("Pay: Harbor payroll, $2,000.00 every 2 weeks")).toBeTruthy();
  expect(screen.getByText("1 bill before payday, $1,200.00")).toBeTruthy();
  expect(
    screen.getByText("1 move between accounts, card payments or refunds left out of spending"),
  ).toBeTruthy();
  expect(button("Check these")).toBeTruthy();
  expect(button("Looks right, skip")).toBeTruthy();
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
    screen.getByText("Your spending balance, $2,500.00, less bills due before payday."),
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

it("accepts nohmi's draft as is and goes straight to the budget", async () => {
  mount();
  await screen.findByText("Draft");
  press("Looks right, skip");
  await screen.findByText("How your budget works");
  // The rules read the person's own rollover settings, here the defaults.
  await screen.findByText("Starts fresh each month");
  screen.getByText("What you’ve saved stays saved");
  screen.getByText("Yearly and quarterly bills keep building");
  screen.getByText("Goes to savings at month end");
  screen.getByText("Sunday");
  screen.getByText("Never borrows from next month. Bills and set-asides never cover an overspend.");
  screen.getByText("Change any of these in Settings › Finances.");
  expect(h.api.confirmFinanceSetupDraft).toHaveBeenCalledExactlyOnceWith({
    idempotencyKey: expect.any(String),
    pay: [{ id: id(1), revision: 1, keep: true }],
    bills: [
      { id: id(2), revision: 1, keep: true },
      { id: id(3), revision: 4, keep: true },
    ],
  });
  expect(h.success).toHaveBeenCalledWith("Saved what you confirmed", { id: "feedback" });
  expectNoInlineResult();
});

it("walks pay, bills and transfers, then approves a balanced plan and finishes", async () => {
  h.notifications = { enabled: false, pending: false, mailEnabled: false, change: vi.fn() };
  h.api.createFinanceBudget.mockResolvedValue(
    result({ id: id(9), version: 1, status: "proposed", profileVersionId: id(8) }),
  );
  h.api.approveFinanceBudget.mockResolvedValue(result({ id: id(9), version: 1, status: "active" }));
  mount();
  await screen.findByText("Draft");
  press("Check these");

  await screen.findByText("Is this your pay?");
  expect(screen.getByText("$2,000.00 every 2 weeks · Steady")).toBeTruthy();
  expect(screen.getByText("Next payday Dec 11")).toBeTruthy();
  press("Fix amount or day");
  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "2100" } });
  fireEvent.change(screen.getByLabelText("Next payday"), { target: { value: "2026-12-12" } });
  press("Continue");

  await screen.findByText("2 bills found. All correct?");
  fireEvent.click(screen.getByRole("checkbox", { name: "Gym is a bill" }));
  press("Continue");

  await screen.findByText("nohmi won’t count 1 transfer as spending. Correct?");
  press("Correct");
  await screen.findByText("How your budget works");
  press("Next");
  await screen.findByText("Your budget for December");
  expect(h.api.confirmFinanceSetupDraft).toHaveBeenCalledWith({
    idempotencyKey: expect.any(String),
    pay: [{ id: id(1), revision: 1, keep: true, amountCents: 210_000, nextDate: "2026-12-12" }],
    bills: [
      { id: id(2), revision: 1, keep: true },
      { id: id(3), revision: 4, keep: false },
    ],
  });

  expect(screen.getByText("$1,500.00 a month")).toBeTruthy();
  screen.getByText("Fixed · $1,240.00");
  screen.getByText("Flexible · $1,500.00");
  expect(screen.getAllByText("Your average over 3 months")).toHaveLength(3);
  press("Looks good");
  await screen.findByText("What nohmi can track for you");
  screen.getByText("Housing, Fitness, Groceries");
  expect(h.api.createFinanceBudget).not.toHaveBeenCalled();
  press("Approve budget");
  await screen.findByText("Moves money, pays bills, or signs in to your bank.");
  expect(h.api.createFinanceBudget).toHaveBeenCalledWith(
    expect.objectContaining({
      effectiveFrom: "2026-12",
      status: "proposed",
      resources: [{ key: "Pay", kind: "income", amount: 4333.33 }],
      allocations: [
        fixed("Housing", id(20), 1200),
        fixed("Fitness bills", id(22), 40),
        flexible("Groceries", id(21), 1000),
        flexible("Fitness", id(22), 500),
        {
          key: "Buffer",
          kind: "buffer",
          amount: 1593.33,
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
  await screen.findByText("Tell you when this changes?");

  press("Yes, tell me");
  await screen.findByText("Finances is set up");
  expect(h.notifications.change).toHaveBeenCalledWith(true);
  expect(h.api.saveFinanceOnboardingAnswers).toHaveBeenCalledWith({
    expectedRevision: 2,
    idempotencyKey: expect.any(String),
    answers: [{ questionId: "profile:debts", disposition: "unknown" }],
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
  expectNoInlineResult();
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
  expect(screen.getByText("nohmi hasn’t found a regular payday yet.")).toBeTruthy();
  press("Check these");
  await screen.findByText("No bills found yet.");
  press("Continue");
  await screen.findByText("How your budget works");
  press("Next");
  await screen.findByText("Your budget for December");
  expect(button("Looks good").disabled).toBe(true);
  expect(
    screen.getByText(/Can’t tell yet: nohmi hasn’t found steady pay, so there’s nothing to budget/),
  ).toBeTruthy();
  press("Skip for now");
  await screen.findByText("Moves money, pays bills, or signs in to your bank.");
  press("Got it");
  await waitFor(() => expect(h.api.completeFinanceOnboarding).toHaveBeenCalled());
  await screen.findByText("No plan yet");
  expect(h.api.createFinanceBudget).not.toHaveBeenCalled();
});

it("keeps an existing budget instead of approving another", async () => {
  h.api.getFinanceBudget.mockResolvedValue(result({ id: id(7), status: "active" }));
  mount();
  await screen.findByText("Draft");
  press("Looks right, skip");
  await screen.findByText("How your budget works");
  press("Next");
  await screen.findByText("You already have a budget.");
  press("Continue");
  await screen.findByText("Moves money, pays bills, or signs in to your bank.");
  press("Got it");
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
  expect(h.openURL).toHaveBeenCalledWith("https://nohmi.coopersully.me/docs/guide/#finances");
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
    expect.objectContaining({ id: "feedback", duration: 10_000 }),
  );

  // The vault is one "What is it?" answer, with its parent filled in.
  await screen.findByText("Account 2 of 4");
  expect(screen.getByRole("radio", { name: "A vault inside another account" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  screen.getByText("Inside which account?");
  // Another vault, even one nohmi only guessed, can't hold this one.
  expect(screen.queryByRole("radio", { name: "Emergency fund vault" })).toBeNull();
  fireEvent.click(screen.getByRole("checkbox", { name: "Emergency only" }));
  press("Next account");
  await waitFor(() =>
    expect(h.api.updateFinanceAccount).toHaveBeenLastCalledWith(
      id(6),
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
  expectNoInlineResult();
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
  expectNoInlineResult();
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
  press("Looks right, skip");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Something changed since this was shown. Nothing was saved; check again.",
      { id: "feedback" },
    ),
  );
  await waitFor(() => expect(h.api.getFinanceSetupDraft).toHaveBeenCalledTimes(2));
  expect(screen.getByText("Draft")).toBeTruthy();

  h.api.confirmFinanceSetupDraft.mockRejectedValueOnce(rejection(502));
  press("Looks right, skip");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Couldn’t confirm this was saved. Try again; it won’t be saved twice.",
      { id: "feedback" },
    ),
  );
  const [first] = h.api.confirmFinanceSetupDraft.mock.calls.at(-1) ?? [];
  h.api.confirmFinanceSetupDraft.mockResolvedValueOnce({ draft, profileVersion: 1 });
  press("Looks right, skip");
  await screen.findByText("How your budget works");
  const [retry] = h.api.confirmFinanceSetupDraft.mock.calls.at(-1) ?? [];
  expect(retry.idempotencyKey).toBe(first.idempotencyKey);
  expectNoInlineResult();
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
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Link a bank in Accounts to finish setup.", {
      id: "feedback",
    }),
  );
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
  await screen.findByText("What nohmi can track for you");
  press("Approve budget");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Your budget was saved but not approved. Approve it from Plan.",
      { id: "feedback" },
    ),
  );
  expect(screen.getByText("What nohmi can track for you")).toBeTruthy();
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
  await screen.findByText("It looks like you already made a budget. Continue?");
  screen.getByText("Big trip");
  screen.getByText("2 lines");
  press("Start over");
  await screen.findByText("Your budget for December");
  expect(screen.queryByText("It looks like you already made a budget. Continue?")).toBeNull();
  press("Back");
  await screen.findByText("How your budget works");
  press("Next");
  await screen.findByText("Your budget for December");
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
  press("Looks right, skip");
  await screen.findByText("How your budget works");
  press("Next");
  await screen.findByText("It looks like you already made a budget. Continue?");
  press("Continue");
  await screen.findByText("What nohmi can track for you");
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
  expectNoInlineResult();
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
  press("Looks right, skip");
  await screen.findByText("How your budget works");
  press("Next");
  await screen.findByText("Your budget for December");
  expect(screen.queryByText("It looks like you already made a budget. Continue?")).toBeNull();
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

/** From the draft's "Looks right, skip" through How it works to the budget. */
async function skipToBudget() {
  await screen.findByText("Draft");
  press("Looks right, skip");
  await screen.findByText("How your budget works");
  press("Next");
  await screen.findByText("Your budget for December");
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
  expect(screen.getByText("From your phone. For cost of living and taxes.")).toBeTruthy();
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
  expect(h.success).toHaveBeenCalledWith(
    "Saved about you",
    expect.objectContaining({ duration: 10_000 }),
  );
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
  expectNoInlineResult();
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
  expect(screen.getByText("For cost of living and taxes.")).toBeTruthy();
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
  expectNoInlineResult();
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
  fireEvent.change(screen.getByLabelText("A boat date"), { target: { value: "2027-06-01" } });
  press("Save goals");
  await waitFor(() => expect(h.success).toHaveBeenCalledWith("2 goals added", expect.anything()));
  expect(h.api.manageFinanceGoal).toHaveBeenNthCalledWith(
    1,
    expect.objectContaining({ name: "A boat", targetAmount: 5000, deadline: "2027-06-01" }),
  );
  undoOf(h.success, 0)();
  await waitFor(() =>
    expect(h.api.manageFinanceGoal).toHaveBeenLastCalledWith(
      expect.objectContaining({ operation: "remove", goalId: id(84) }),
    ),
  );
  expectNoInlineResult();
});

it("keeps the person on goals when one couldn't be added, and adds only the rest on retry", async () => {
  h.api.listFinanceGoals.mockResolvedValue(result([]));
  const trip = { ...knownGoal, id: id(81), name: "A big trip", version: 1 };
  const car = { ...knownGoal, id: id(82), name: "A car", version: 1 };
  h.api.manageFinanceGoal
    .mockResolvedValueOnce(result(trip))
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(result(car));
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
  const [, , firstCar] = h.api.manageFinanceGoal.mock.calls.map(([input]) => input);
  expect(firstCar).toBeUndefined();
  press("Save goals");
  await screen.findByText("Draft");
  const calls = h.api.manageFinanceGoal.mock.calls.map(([input]) => input);
  expect(calls.map((input) => input.name)).toEqual(["A big trip", "A car", "A car"]);
  expect(calls[2].idempotencyKey).toBe(calls[1].idempotencyKey);
  expectNoInlineResult();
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
  press("Check these");
  await screen.findByText("Is this your pay?");
  press("Continue");
  await screen.findByText("2 bills found. All correct?");
  press("Add another one");

  await screen.findByText("Which charge repeats?");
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

  await screen.findByText("How often does Peak Gym repeat?");
  expect(button("Add bill").disabled).toBe(true);
  expect(screen.getByText("1 this year")).toBeTruthy();
  fireEvent.click(screen.getByRole("radio", { name: "Every month" }));
  expect(screen.getByText("Jan 3")).toBeTruthy();
  press("Add bill");

  await screen.findByText("3 bills found. All correct?");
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
  expect(options).toMatchObject({ duration: 10_000, action: { label: "Undo" } });
  expectNoInlineResult();

  h.api.getFinanceSetupDraft.mockResolvedValue(draft);
  options.action.onClick();
  options.action.onClick();
  await waitFor(() =>
    expect(h.success).toHaveBeenLastCalledWith("Peak Gym is no longer a bill", {
      id: "feedback",
    }),
  );
  expect(h.api.updateFinanceRecurringObligation).toHaveBeenCalledTimes(1);
  expect(h.api.updateFinanceRecurringObligation).toHaveBeenCalledWith(id(40), {
    status: "cancelled",
  });
  await screen.findByText("2 bills found. All correct?");

  // Moving on saves the bills again, so the profile hears about what changed.
  press("All correct");
  await screen.findByText("nohmi won’t count 1 transfer as spending. Correct?");
  press("Correct");
  await waitFor(() => expect(h.api.confirmFinanceSetupDraft).toHaveBeenCalled());
  expectNoInlineResult();
});

it("keeps the charge picked when a bill can't be added", async () => {
  h.api.listFinanceAccounts.mockResolvedValue({
    accounts: [synced(5, { confirmedRole: "checking", ownershipType: "individual" })],
  });
  h.api.listFinanceTransactions.mockResolvedValue({ nextCursor: null, items: [charge(30, {})] });
  h.api.addFinanceSetupBill.mockRejectedValue(rejection(409, "Peak Gym is already a bill."));
  mount();
  await screen.findByText("Draft");
  press("Check these");
  await screen.findByText("Is this your pay?");
  press("Continue");
  press("Add another one");
  fireEvent.click(await screen.findByRole("button", { name: "Peak Gym, $45.00 on Nov 3" }));
  fireEvent.click(await screen.findByRole("radio", { name: "Every year" }));
  expect(screen.getAllByText("Nov 3").length).toBeGreaterThan(0);
  press("Add bill");
  await waitFor(() => expect(h.error).toHaveBeenCalled());
  expect(String(h.error.mock.calls.at(-1)?.[0])).toMatch(/^Not added\./);
  expect(screen.getByText("How often does Peak Gym repeat?")).toBeTruthy();
  h.api.addFinanceSetupBill.mockRejectedValueOnce(new TypeError("Network request failed"));
  press("Add bill");
  await waitFor(() =>
    expect(h.error).toHaveBeenLastCalledWith(
      "Couldn’t confirm it was added. Try again; it won’t be added twice.",
      { id: "feedback" },
    ),
  );
  expectNoInlineResult();
  press("Back");
  await screen.findByText("Which charge repeats?");
  h.api.listFinanceTransactions.mockRejectedValue(new TypeError("Network request failed"));
  fireEvent.change(screen.getByLabelText("Search your charges"), { target: { value: "x" } });
  await screen.findByText("Couldn’t search your charges. Check your connection and try again.");
  press("Cancel");
  await screen.findByText("2 bills found. All correct?");
});

it("offers Add another one when no bills were found", async () => {
  h.api.getFinanceSetupDraft.mockResolvedValue({ ...draft, bills: [] });
  mount();
  await screen.findByText("Draft");
  press("Check these");
  await screen.findByText("Is this your pay?");
  press("Continue");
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
  press("Check these");
  await screen.findByText("Is this your pay?");
  press("Continue");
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
  await screen.findByText("3 bills found. All correct?");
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
  expectNoInlineResult();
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
  await screen.findByText("Looking in Mail…");
  expect(button("Continue").disabled).toBe(true);
  finish({ mailConnected: true, finds: [card, savings] });
  await screen.findByText("Your Mail has 2 accounts that aren’t linked.");
  screen.getByText("Chase ••9911");
  screen.getByText("Credit card · from alerts@chase.com on Nov 9");

  // Linking a bank answers its own find: the list is read again after Plaid.
  h.api.getFinanceMailAccounts.mockResolvedValueOnce({ mailConnected: true, finds: [savings] });
  fireEvent.click(screen.getAllByRole("button", { name: "Link it" })[0] as HTMLElement);
  await screen.findByText("Your Mail has 1 account that isn’t linked.");
  expect(h.link).toHaveBeenCalledWith();
  expect(h.api.answerFinanceMailAccount).not.toHaveBeenCalled();

  h.api.answerFinanceMailAccount.mockResolvedValueOnce({
    find: { ...savings, revision: 2, answer: "closed" },
  });
  press("Closed");
  await screen.findByText("Nothing missing.");
  expect(h.api.answerFinanceMailAccount).toHaveBeenCalledWith(id(81), {
    revision: 1,
    answer: "closed",
  });
  const [message, options] = h.success.mock.calls.at(-1) as unknown as [
    string,
    { duration: number; action: { label: string; onClick: () => void } },
  ];
  expect(message).toBe("Noted: Ally savings is closed");
  expect(options).toMatchObject({ id: "feedback", duration: 10_000, action: { label: "Undo" } });

  h.api.answerFinanceMailAccount.mockResolvedValueOnce({ find: { ...savings, revision: 3 } });
  h.api.getFinanceMailAccounts.mockResolvedValueOnce({
    mailConnected: true,
    finds: [{ ...savings, revision: 3 }],
  });
  options.action.onClick();
  options.action.onClick();
  await screen.findByText("Your Mail has 1 account that isn’t linked.");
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
  expectNoInlineResult();
});

it("offers a retry or a skip when Mail can't be searched, and skips the page without Mail", async () => {
  h.api.getFinanceMailAccounts.mockResolvedValueOnce({ mailConnected: true, finds: [] });
  h.api.scanFinanceMailAccounts
    .mockRejectedValueOnce(rejection(503, "Couldn’t search Mail right now."))
    .mockResolvedValueOnce({ mailConnected: true, finds: [] });
  mount();
  await screen.findByText("Look in Mail for accounts you haven’t linked?");
  expect(h.error).toHaveBeenCalledWith(
    "Couldn’t look in Mail. Check your connection and try again.",
  );
  press("Try again");
  await screen.findByText("Nothing missing.");
  press("Continue");
  await screen.findByText("Draft");
  expectNoInlineResult();
  cleanup();

  h.api.getFinanceMailAccounts.mockResolvedValueOnce({
    mailConnected: true,
    finds: [mailFind(80)],
  });
  h.api.scanFinanceMailAccounts.mockRejectedValueOnce(rejection(409, "Busy."));
  mount();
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
  expectNoInlineResult();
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
    await screen.findByText("Your Mail has 1 account that isn’t linked.");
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
    expect(screen.queryByText(/Looked through/)).toBeNull();
    expect(h.error).toHaveBeenCalledTimes(1);
    // A finished look isn't read again.
    await act(async () => {});
    expect(held.polls).toHaveLength(0);
    expect(h.api.scanFinanceMailAccounts).toHaveBeenCalledTimes(1);
    expectNoInlineResult();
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
    expectNoInlineResult();
  } finally {
    held.restore();
  }
});

it("lets setup continue while the look runs and offers Try again when every mailbox failed", async () => {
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
      "Couldn’t look in Mail. Check the connection in Settings and try again.",
    );
    press("Try again");
    await screen.findByText("Starting on Gmail (me@gmail.com)…");
    press("Continue");
    await screen.findByText("Draft");
    expect(h.api.scanFinanceMailAccounts).toHaveBeenCalledTimes(2);
    expectNoInlineResult();
  } finally {
    held.restore();
  }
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
    ["Flexible left over", "Carries over"],
    ["Goals", "Reset"],
    ["Set-asides", "Reset"],
    ["Everything else left over", "Trip"],
    ["If a month runs over", "Goals safe"],
    ["Weekly check-in", "Friday"],
  ]);
  expect(rows[0]?.detail).toBe("Adds to the same line next month");
  expect(rows[4]?.detail).toBe("Buffer, then flexible lines. Goals are never touched.");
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
  press("Looks right, skip");
  await screen.findByText("How your budget works");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Your rollover settings didn’t load",
      expect.objectContaining({ id: "budget-rules" }),
    ),
  );
  expect(screen.queryByText("Starts fresh each month")).toBeNull();
  expectNoInlineResult();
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
  h.api.getFinanceSetupDraft.mockResolvedValue({ ...withSetAside, asOf: "2026-12-28" });
  h.api.confirmFinanceSetupDraft.mockResolvedValue({
    draft: { ...withSetAside, asOf: "2026-12-28" },
    profileVersion: 1,
  });
  h.api.createFinanceBudget.mockResolvedValue(result({ id: id(60), version: 1 }));
  h.api.approveFinanceBudget.mockResolvedValue(result({ id: id(60), status: "active" }));
  mount();
  await screen.findByText("Draft");
  press("Looks right, skip");
  await screen.findByText("How your budget works");
  press("Next");
  await screen.findByText("Your budget for January");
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
  await screen.findByText("Your budget for December");
  fireEvent.click(screen.getByRole("radio", { name: "Next month, January" }));
  await screen.findByText("Your budget for January");
  press("Looks good");
  await screen.findByText("What nohmi can track for you");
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
          },
        ]),
      }),
    ),
  );
  expectNoInlineResult();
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
      { ...draft.pay[0], steady: false, nextDate: null },
      { ...draft.pay[0], id: id(5), name: "Side gig", cadence: "irregular", steady: false },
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
  expect(screen.getByText("2 bills before payday, $1,200.00")).toBeTruthy();
  expect(
    screen.getByText("4 moves between accounts, card payments or refunds left out of spending"),
  ).toBeTruthy();
  expect(
    screen.getByText("Bills before payday are $200.00 more than your checking balance."),
  ).toBeTruthy();
  expect(screen.getByText("Your bank is still syncing, so this may change.")).toBeTruthy();
  expect(
    screen.getByText("Your pay looks irregular, so the plan can’t be filled in from it yet."),
  ).toBeTruthy();
  expect(
    screen.getByText(
      "Card balances aren’t subtracted; their payments show up as bills when nohmi finds them.",
    ),
  ).toBeTruthy();
  press("Check these");
  await screen.findByText("Are these your pay?");
  expect(screen.getAllByText("Next payday: can’t tell yet").length).toBeGreaterThan(0);
  press("Continue");
  await screen.findByText("1 bill found. All correct?");
  press("All correct");
  await screen.findByText(
    "nohmi won’t count 2 transfers, 1 card payment, 1 refund as spending. Correct?",
  );
  expect(screen.getByText(/^Card payment ·/)).toBeTruthy();
  expect(screen.getByText(/^Refund ·/)).toBeTruthy();
  press("Correct");
  await screen.findByText("How your budget works");
  press("Next");
  await screen.findByText(/^Your budget for/);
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
  expectNoInlineResult();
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
  press("Looks right, skip");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Not saved. Pay changed.", { id: "feedback" }),
  );
  expect(screen.getByText("Draft")).toBeTruthy();
  expectNoInlineResult();
});

it("only dismisses its toast when a confirm lands after setup was left", async () => {
  const saving = deferred<{ draft: FinanceSetupDraft; profileVersion: number }>();
  h.api.confirmFinanceSetupDraft.mockReturnValueOnce(saving.promise);
  const view = mount();
  await screen.findByText("Draft");
  press("Looks right, skip");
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
  press("Looks right, skip");
  await waitFor(() => expect(h.api.confirmFinanceSetupDraft).toHaveBeenCalled());
  view.unmount();
  await act(async () => saving.reject(rejection(409)));
  expect(h.dismiss).toHaveBeenCalledWith("feedback");
  expect(h.error).not.toHaveBeenCalled();
});

it("saves once when Looks right is pressed twice while saving", async () => {
  const saving = deferred<{ draft: FinanceSetupDraft; profileVersion: number }>();
  h.api.confirmFinanceSetupDraft.mockReturnValueOnce(saving.promise);
  mount();
  await screen.findByText("Draft");
  press("Looks right, skip");
  press("Looks right, skip");
  await act(async () => saving.resolve({ draft, profileVersion: 1 }));
  await screen.findByText("How your budget works");
  expect(h.api.confirmFinanceSetupDraft).toHaveBeenCalledTimes(1);
});

it("finishes without saving answers again when setup was already completed", async () => {
  mount();
  await toDoes();
  h.api.getFinanceOnboarding.mockResolvedValueOnce(done);
  press("Got it");
  await screen.findByText("Finances is set up");
  expect(h.api.saveFinanceOnboardingAnswers).not.toHaveBeenCalled();
  expect(h.api.completeFinanceOnboarding).not.toHaveBeenCalled();
  expect(h.success).toHaveBeenCalledWith("Setup finished", { id: "feedback" });
});

it("says setup is still pending when completion isn't recorded yet", async () => {
  h.api.completeFinanceOnboarding.mockResolvedValue(saved);
  mount();
  await toDoes();
  press("Got it");
  await waitFor(() =>
    expect(h.info).toHaveBeenCalledWith("Setup is still pending", { id: "feedback" }),
  );
  expect(screen.queryByText("Finances is set up")).toBeNull();
});

it("falls back to a general reason for a blocker without its own words", async () => {
  h.api.saveFinanceOnboardingAnswers.mockResolvedValue({ ...saved, contextReview: "unavailable" });
  mount();
  await toDoes();
  press("Got it");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Setup isn’t finished yet. Check your accounts and try again.",
      { id: "feedback" },
    ),
  );
  expect(h.api.completeFinanceOnboarding).not.toHaveBeenCalled();
});

it("reports a refused or unconfirmed finish and stays on the last step", async () => {
  h.api.completeFinanceOnboarding.mockRejectedValueOnce(rejection(409, "Answers changed."));
  mount();
  await toDoes();
  press("Got it");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Setup not finished. Answers changed.", {
      id: "feedback",
    }),
  );
  h.api.completeFinanceOnboarding.mockRejectedValueOnce(new Error("offline"));
  press("Got it");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Couldn’t confirm setup finished. Try again.", {
      id: "feedback",
    }),
  );
  expect(screen.getByText("Moves money, pays bills, or signs in to your bank.")).toBeTruthy();
  expectNoInlineResult();
});

it("only dismisses its toast when finishing lands after setup was left", async () => {
  const finishing = deferred<FinanceOnboardingSnapshot>();
  const view = mount();
  await toDoes();
  h.api.getFinanceOnboarding.mockReturnValueOnce(finishing.promise);
  press("Got it");
  await waitFor(() => expect(h.loading).toHaveBeenCalledWith("Finishing setup…"));
  view.unmount();
  await act(async () => finishing.resolve(done));
  expect(h.dismiss).toHaveBeenCalledWith("feedback");
  expect(h.success).not.toHaveBeenCalledWith("Setup finished", expect.anything());
});

it("only dismisses its toast when a failed finish lands after setup was left", async () => {
  const finishing = deferred<FinanceOnboardingSnapshot>();
  const view = mount();
  await toDoes();
  h.api.getFinanceOnboarding.mockReturnValueOnce(finishing.promise);
  press("Got it");
  await waitFor(() => expect(h.loading).toHaveBeenCalledWith("Finishing setup…"));
  view.unmount();
  await act(async () => finishing.reject(new Error("offline")));
  expect(h.dismiss).toHaveBeenCalledWith("feedback");
  expect(h.error).not.toHaveBeenCalled();
});

it("only dismisses its toast when a blocked finish lands after setup was left", async () => {
  const saving = deferred<FinanceOnboardingSnapshot>();
  h.api.saveFinanceOnboardingAnswers.mockReturnValueOnce(saving.promise);
  const view = mount();
  await toDoes();
  press("Got it");
  await waitFor(() => expect(h.api.saveFinanceOnboardingAnswers).toHaveBeenCalled());
  view.unmount();
  await act(async () => saving.resolve({ ...saved, contextReview: "unavailable" }));
  expect(h.dismiss).toHaveBeenCalledWith("feedback");
  expect(h.error).not.toHaveBeenCalled();
});

it("finishes from Not now without turning notifications on", async () => {
  h.notifications = { enabled: false, pending: false, mailEnabled: false, change: vi.fn() };
  mount();
  await toDoes();
  press("Got it");
  await screen.findByText("Tell you when this changes?");
  press("Not now");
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
  press("Check these");
  await screen.findByText("Is this your pay?");
  press("Continue");
  await screen.findByText("2 bills found. All correct?");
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
  await screen.findByText("What nohmi can track for you");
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
  expect(screen.getByText("What nohmi can track for you")).toBeTruthy();
});

it("reports a refused or unconfirmed approval", async () => {
  h.api.createFinanceBudget.mockRejectedValueOnce(rejection(422, "Over budget."));
  mount();
  await skipToBudget();
  press("Looks good");
  await screen.findByText("What nohmi can track for you");
  press("Approve budget");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Budget not approved. Over budget.", { id: "feedback" }),
  );
  h.api.createFinanceBudget.mockResolvedValueOnce(
    result({ id: id(9), version: 1, status: "proposed", profileVersionId: id(8) }),
  );
  h.api.approveFinanceBudget.mockRejectedValueOnce(new Error("offline"));
  press("Approve budget");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Couldn’t confirm your budget was approved. Check Plan before trying again.",
      { id: "feedback" },
    ),
  );
  expect(screen.getByText("What nohmi can track for you")).toBeTruthy();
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
  await screen.findByText("What nohmi can track for you");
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
  await screen.findByText("What nohmi can track for you");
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
  await screen.findByText("What nohmi can track for you");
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
  expect(button("Looks good").disabled).toBe(false);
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

it("turns pay off and back on, keeping a fix only while it's pay", async () => {
  h.api.getFinanceSetupDraft.mockResolvedValue({
    ...draft,
    pay: [{ ...(draft.pay[0] as FinanceSetupDraft["pay"][number]), nextDate: null }],
  });
  mount();
  await screen.findByText("Draft");
  press("Check these");
  await screen.findByText("Is this your pay?");
  screen.getByText("Next payday: can’t tell yet");
  press("Fix amount or day");
  expect(screen.queryByLabelText("Next payday")).toBeNull();
  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "0" } });
  fireEvent.click(screen.getByRole("radio", { name: "Not pay" }));
  expect(screen.queryByLabelText("Amount")).toBeNull();
  fireEvent.click(screen.getByRole("radio", { name: "Yes, my pay" }));
  press("Continue");
  await screen.findByText("2 bills found. All correct?");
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
    idempotencyKey: expect.any(String),
    pay: [{ id: id(1), revision: 1, keep: true }],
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
  await screen.findByText("About $0.00 left until Dec 11");
  screen.getByText("Bills before payday are $200.00 more than your checking balance.");
  screen.getByText("2 bills before payday, $1,200.00");
  screen.getByText(
    "Card balances aren’t subtracted; their payments show up as bills when nohmi finds them.",
  );
  view.unmount();
  h.api.getFinanceSetupDraft.mockResolvedValueOnce({
    ...draft,
    bills: draft.bills.slice(0, 1),
    verdict: { state: "unknown", reason: "mixed_currency" },
  });
  mount();
  await screen.findByText("Your accounts use more than one currency.");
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
  await screen.findByText("What nohmi can track for you");
  press("Approve budget");
  await screen.findByText("Moves money, pays bills, or signs in to your bank.");
  expect(h.api.createFinanceBudget).toHaveBeenCalledWith(
    expect.objectContaining({
      assumptions: [
        "Pay is the steady pay you confirmed during setup.",
        "Flexible spending is the amount you set during setup.",
      ],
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
  expectNoInlineResult();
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
    .mockRejectedValueOnce(rejection(422, "Duplicate."));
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
  await screen.findByText("Nothing missing.");
  expect(h.error).toHaveBeenCalledWith("Couldn’t look in Gmail right now.");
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
  await screen.findByText("Chase ••9911");
  press("Not mine");
  await screen.findByText("Nothing missing.");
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
  press("Check these");
  await screen.findByText("Is this your pay?");
  press("Continue");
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
  press("Check these");
  await screen.findByText("Is this your pay?");
  press("Continue");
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
  await screen.findByText("2 bills found. All correct?");
  expect(h.api.addFinanceSetupBill).toHaveBeenCalledTimes(1);
});

it("says when the Undo of an added bill was refused", async () => {
  h.api.addFinanceSetupBill.mockResolvedValueOnce(addedBill());
  h.api.updateFinanceRecurringObligation.mockRejectedValueOnce(rejection(409, "Already paid."));
  await toCadence();
  press("Add bill");
  await screen.findByText("2 bills found. All correct?");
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
