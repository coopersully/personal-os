// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren, ReactNode } from "react";
import { Alert } from "react-native";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WorkspaceHeaderInset } from "../../components/workspace-header-inset";
import { NetWorthLayers } from "./accounts-picture";
import { FinanceAssistantScreen } from "./assistant";
import { bucketsPicture } from "./budget-buckets";
import { FinanceBudgetPlanScreen } from "./budget-plan";
import { FinanceConversationReference } from "./conversation-reference";
import { accountPicture, FinanceAccountScreen } from "./details";
import { FinanceGoalScreen, goalPicture } from "./goals";
import { netWorthLayers } from "./money-pictures";

// The iPhone pages opened from Finances: an account, a goal, the buckets and the conversation.
vi.mock("../../components/keyboard-avoiding-page", () => ({
  KeyboardAvoidingPage: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("../../components/workspace-chrome", () => import("../../../test/workspace-chrome"));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
type ScrollProps = PropsWithChildren<{
  accessibilityLabel?: string;
  contentContainerStyle?: { paddingTop?: number };
  scrollIndicatorInsets?: { top?: number };
}>;
const h = vi.hoisted(() => ({
  toast: Object.assign(vi.fn(), {
    loading: vi.fn(() => "toast"),
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    dismiss: vi.fn(),
  }),
  canLink: true,
  canShare: true,
  link: vi.fn(),
  timezone: "America/New_York" as string | undefined,
  params: {} as Record<string, string>,
  scroll: undefined as ScrollProps | undefined,
  screen: undefined as Record<string, unknown> | undefined,
  router: {
    navigate: vi.fn(),
    push: vi.fn(),
    replace: vi.fn(),
    setParams: vi.fn(),
    back: vi.fn(),
    canGoBack: () => true,
  },
  api: {} as Record<string, ReturnType<typeof vi.fn>>,
}));
vi.mock("../../components/header-page", () => ({ useWorkspaceHeader: vi.fn() }));
vi.mock("react-native", async () => {
  const native = await import("../../../test/native");
  return {
    ...native,
    Platform: { OS: "ios" },
    Alert: { alert: vi.fn() },
    AppState: { currentState: "active", addEventListener: () => ({ remove: vi.fn() }) },
    ScrollView: ({ children, ...props }: ScrollProps) => {
      if (props.accessibilityLabel) h.scroll = props;
      return <div>{children}</div>;
    },
  };
});
vi.mock("react-native-svg", () => ({
  default: "svg",
  Circle: "circle",
  ClipPath: "clipPath",
  Defs: "defs",
  G: "g",
  LinearGradient: "linearGradient",
  Path: "path",
  Rect: "rect",
  Stop: "stop",
  Text: "text",
}));
vi.mock("expo-crypto", () => ({ randomUUID: () => crypto.randomUUID() }));
vi.mock("expo-router", () => ({
  router: h.router,
  useLocalSearchParams: () => h.params,
  useFocusEffect: vi.fn(),
  Stack: { Screen: () => null },
}));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock("../../components/app-toaster", () => ({ AppToaster: () => null }));
vi.mock("../../components/icons", () => ({
  Icon: ({ name }: { name: string }) => <i data-icon={name} />,
}));
vi.mock("../../components/glass-surface", () => ({
  GlassSurface: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("../../components/screen", () => ({
  Screen: ({ children, ...props }: PropsWithChildren) => {
    h.screen = props;
    return <main>{children}</main>;
  },
}));
vi.mock("../appearance/look-editor", () => ({ LookRow: () => null }));
vi.mock("./plaid-link", () => ({ canLinkBank: () => h.canLink }));
vi.mock("./finance-files", () => ({ canShareFiles: () => h.canShare, shareCsv: vi.fn() }));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { status: "signedIn", user: { id: "owner", planningTimezone: h.timezone } },
    session: { api: () => h.api, epoch: () => 1 },
  }),
}));

const account = (value: Record<string, unknown> = {}) => ({
  id: "checking",
  name: "Everyday checking",
  institution: "Example bank",
  currencyCode: "USD",
  balance: 1240.55,
  includeInPlanning: true,
  kind: "cash",
  provider: "plaid",
  ownershipType: "individual",
  ownershipShare: 1,
  synchronization: { state: "current", lastSuccessAt: null },
  status: "connected",
  accountMask: "0042",
  lastSyncedAt: new Date().toISOString(),
  updatedAt: "2026-12-01T12:00:00Z",
  notes: null,
  ...value,
});
const accounts = (list: unknown[], duplicates: string[] = []) => ({
  accounts: list,
  totals: {},
  accountSemantics: {
    possibleDuplicateGroups: duplicates.length ? [{ accountIds: duplicates }] : [],
    unresolvedOwnershipAccountIds: [],
    excludedAccountIds: [],
    trustworthy: true,
  },
});
const transaction = (value: Record<string, unknown> = {}) => ({
  id: "coffee",
  merchant: "Corner Coffee",
  amount: 4.5,
  currencyCode: "USD",
  category: "Dining",
  date: "2026-12-03",
  direction: "expense",
  pending: false,
  needsReview: false,
  accountId: "checking",
  updatedAt: "2026-12-03T12:00:00Z",
  ...value,
});
const goal = (value: Record<string, unknown> = {}) =>
  ({
    id: "car",
    name: "Car",
    targetAmount: 10_000,
    currentAmount: 4200,
    deadline: null,
    priority: "high",
    status: "active",
    version: 3,
    createdAt: "2026-01-01T12:00:00Z",
    updatedAt: "2026-01-05T12:00:00Z",
    planningEvidence: {
      evidenceId: "evidence",
      ownerUserId: "owner",
      actor: { type: "user", userId: "owner" },
      provenance: "explicit_user",
      currencyCode: "USD",
      asOf: "2026-01-05",
      recordedAt: "2026-01-05T12:00:00Z",
      kind: "goal",
      goalId: "car",
      goalVersion: 3,
      progressAmountCents: 420_000,
    },
    ...value,
  }) as never;
const bucket = (id: string, name: string, categories: string[] = []) => ({
  id,
  name,
  description: null,
  categories,
  position: 0,
  version: 1,
  createdAt: "2026-12-01T12:00:00Z",
  updatedAt: "2026-12-01T12:00:00Z",
});
const rollup = (bucketId: string | null, label: string, spent: number, budgeted: number) => ({
  bucketId,
  label,
  spent,
  budgeted,
  remaining: budgeted - spent,
  categoryIds: [],
});
const taxonomy = (buckets: unknown[], rollups: unknown[], uncategorizedSpent?: number) =>
  ({
    id: "taxonomy",
    name: "Budget buckets",
    description: null,
    isActive: true,
    version: 1,
    createdAt: "2026-12-01T12:00:00Z",
    updatedAt: "2026-12-01T12:00:00Z",
    buckets,
    rollups,
    uncategorizedSpent,
  }) as never;

function mount(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const heading = (name: string | RegExp) => screen.findByRole("heading", { name });
const openAccount = (list: unknown[], duplicates?: string[]) => {
  cleanup();
  h.params = { id: "checking" };
  h.api.listFinanceAccounts.mockResolvedValue(accounts(list, duplicates));
  mount(<FinanceAccountScreen />);
};

beforeEach(() => {
  vi.clearAllMocks();
  // Dates in this file are written for 2026, where they read without a year.
  vi.setSystemTime(new Date("2026-12-31T15:00:00Z"));
  h.canLink = true;
  h.canShare = true;
  h.timezone = "America/New_York";
  h.params = {};
  h.scroll = undefined;
  h.screen = undefined;
  h.api = {
    listFinanceAccounts: vi.fn().mockResolvedValue(accounts([account()])),
    listFinanceTransactions: vi
      .fn()
      .mockResolvedValue({ items: [transaction()], nextCursor: null }),
    getFinanceCategories: vi.fn().mockResolvedValue([]),
    updateFinanceAccount: vi.fn().mockReturnValue(new Promise(() => {})),
    listFinanceGoals: vi.fn().mockResolvedValue({ outcome: "completed", data: [goal()] }),
    listFinanceBudgetBuckets: vi.fn(),
    getFinanceConversationReadiness: vi.fn().mockResolvedValue({ canSend: true }),
    getFinanceConversationHistory: vi.fn().mockResolvedValue({ messages: [], nextCursor: null }),
    getFinanceConversationMessageContext: vi.fn(),
  };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

// An account

it("opens an account on its balance, with a way back and plain rows", async () => {
  openAccount([account()]);
  expect(await screen.findByText("$1,241")).toBeTruthy();
  expect(await heading("Everyday checking")).toBeTruthy();
  expect(screen.getByText("Example bank · ••0042")).toBeTruthy();
  expect(screen.getByText("$1,240.55")).toBeTruthy();
  expect(screen.getByText("From Example bank")).toBeTruthy();
  for (const old of ["Source", "Status", "Updated", "Ownership", "Planning"])
    expect(screen.queryByText(old)).toBeNull();
  press("Back");
  expect(h.router.back).toHaveBeenCalled();
  fireEvent.click(screen.getByRole("radio", { name: "No" }));
  expect(h.api.updateFinanceAccount).toHaveBeenCalledWith(
    "checking",
    expect.objectContaining({ includeInPlanning: false }),
  );
});

it("keeps an account's list commands in the menu until one is asked for", async () => {
  h.api.listFinanceTransactions.mockResolvedValue({
    items: [
      transaction(),
      transaction({
        id: "pay",
        merchant: "Paycheck",
        direction: "income",
        amount: 2000,
        pending: true,
        needsReview: true,
        category: null,
      }),
      transaction({ id: "move", merchant: "To savings", direction: "transfer" }),
    ],
    nextCursor: "next",
  });
  openAccount([account()]);
  const row = await screen.findByRole("button", { name: /Corner Coffee/ });
  expect(row.textContent).toContain("−$4.50");
  expect(screen.getByRole("button", { name: /Paycheck/ }).textContent).toMatch(
    /Pending · Needs a look\+\$2,000\.00/,
  );
  expect(screen.queryByLabelText("Search transactions")).toBeNull();
  expect(screen.queryByRole("button", { name: "Export transactions as CSV" })).toBeNull();
  fireEvent.click(row);
  expect(h.router.push).toHaveBeenLastCalledWith({
    pathname: "/finance-transaction",
    params: { id: "coffee" },
  });

  press("Search transactions");
  const field = screen.getByLabelText("Search transactions");
  fireEvent.change(field, { target: { value: "coffee" } });
  await waitFor(() =>
    expect(h.api.listFinanceTransactions).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: "coffee" }),
    ),
  );
  // Closing the search clears it, so no filter is left on that nobody can see.
  press("Close search");
  await waitFor(() =>
    expect(h.api.listFinanceTransactions).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: undefined }),
    ),
  );
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Select transactions" })).toBeEnabled(),
  );
  press("Select transactions");
  press(/^Corner CoffeeNot selected/);
  expect(await screen.findByRole("button", { name: /^Corner CoffeeSelected/ })).toBeTruthy();
  press("Cancel selection");
  press("Show more");
  await waitFor(() =>
    expect(h.api.listFinanceTransactions).toHaveBeenLastCalledWith(
      expect.objectContaining({ cursor: "next" }),
    ),
  );
  press("Export transactions");
  expect(h.toast.loading).toHaveBeenCalledWith("Preparing export…");
  press("Filter and sort");
  expect(await screen.findByRole("dialog")).toBeTruthy();
});

it("offers no export where files can’t be shared, and says when there is nothing to list", async () => {
  h.canShare = false;
  h.api.listFinanceTransactions.mockResolvedValue({ items: [], nextCursor: null });
  openAccount([account()]);
  expect(await screen.findByText("No transactions here.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Export transactions" })).toBeNull();
});

it("says where an account’s balance comes from and what is in the way", async () => {
  openAccount([account({ provider: "manual", status: "manual" })]);
  expect(await screen.findByText("Kept by hand")).toBeTruthy();
  openAccount([account({ lastSyncedAt: null })]);
  expect(await screen.findByText("Not updated yet")).toBeTruthy();
  openAccount([account({ synchronization: { state: "stale" } })]);
  expect(await screen.findByText("Waiting for an update")).toBeTruthy();
  openAccount([account({ synchronization: { failureCode: "finance_account_disconnected" } })]);
  expect(await screen.findByText("Not tracked any more")).toBeTruthy();
  openAccount([account({ provider: "venmo", balance: null })]);
  expect(await screen.findByText("Added by CSV import")).toBeTruthy();
  expect(await heading("No balance yet")).toBeTruthy();
  openAccount([
    account({
      status: "needs_reauth",
      balance: null,
      synchronization: {
        failureCode: "plaid_account_missing_from_item",
        recovery: "reconnect",
        state: "blocked",
      },
    }),
  ]);
  expect(await screen.findByText("Not shared by your bank")).toBeTruthy();
  expect(await heading(/^Did you close/)).toBeTruthy();
  openAccount([account({ status: "needs_reauth" })]);
  expect(await screen.findByText("Updates are paused")).toBeTruthy();
  expect(screen.getByRole("button", { name: /^Reconnect account/ })).toBeTruthy();
});

it("lists only what applies to the account: history, duplicates and notes", async () => {
  openAccount(
    [
      account({
        balance: 1200,
        notes: "Rent comes out of here",
        synchronization: {
          state: "current",
          failureCode: "plaid_account_history_gap",
          message: "October is missing.",
        },
      }),
    ],
    ["checking", "other"],
  );
  expect(await screen.findByText("October is missing.")).toBeTruthy();
  expect(screen.getByText("Rent comes out of here")).toBeTruthy();
  expect(screen.queryByText("Exact balance")).toBeNull();
  press("Check statements");
  expect(h.router.push).toHaveBeenLastCalledWith({
    pathname: "/finances/spending",
    params: { mode: "Statements" },
  });
  press(/^Review possible duplicate/);
  expect(h.router.push).toHaveBeenLastCalledWith({
    pathname: "/finance-account-duplicate",
    params: { id: "checking" },
  });
});

it("asks whose an account is in plain words", async () => {
  openAccount([account({ ownershipType: "joint", ownershipShare: 0.5 })]);
  expect(await screen.findByRole("radio", { name: "Shared" })).toBeChecked();
  press("Edit ownership share");
  expect(screen.getByLabelText("Ownership percentage")).toHaveValue("50");
  cleanup();
  // Until it is answered, neither is chosen.
  openAccount([account({ ownershipType: "unknown", ownershipShare: null })]);
  expect(await screen.findByRole("radio", { name: "Shared" })).not.toBeChecked();
  expect(screen.getByRole("radio", { name: "Just yours" })).not.toBeChecked();
});

it("keeps Back on an account that is loading, gone or can’t be read", async () => {
  openAccount([]);
  expect(await heading("This account is gone")).toBeTruthy();
  cleanup();
  h.api.listFinanceAccounts.mockRejectedValue(new Error("offline"));
  mount(<FinanceAccountScreen />);
  expect(await screen.findByRole("progressbar", { name: "Opening your account" })).toBeTruthy();
  expect(await heading("I couldn’t load this account")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Retry loading" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Back" })).toBeTruthy();
});

it("says a debt is owed, and a card paid past zero is in credit", () => {
  const picture = (value: Record<string, unknown>, parent?: unknown) =>
    accountPicture({ account: account(value), structure: new Map(), parent } as never, "loading");
  expect(picture({ kind: "debt", balance: 840 })).toMatchObject({
    title: "You owe",
    figure: "$840",
    detail: "Loan or card · Example bank · ••0042",
  });
  expect(picture({ kind: "debt", balance: -25 })).toMatchObject({
    title: "In credit",
    figure: "$25",
  });
  expect(picture({ balance: -12, accountMask: null })).toMatchObject({
    figure: "−$12",
    detail: "Example bank",
  });
  expect(picture({}, { name: "Savings" }).title).toBe("Vault inside Savings");
});

// A goal

it("shows how far a goal is on the mountain, and what can be changed", async () => {
  h.params = { id: "car" };
  mount(<FinanceGoalScreen />);
  expect(await screen.findByText("$4,200")).toBeTruthy();
  expect(screen.getByText("42% of the way to $10,000")).toBeTruthy();
  expect(screen.getByText("$10,000")).toBeTruthy();
  expect(screen.queryByText("Confirmed progress")).toBeNull();
  press(/^Update what you have/);
  expect(h.router.push).toHaveBeenLastCalledWith({
    pathname: "/finance-goal-progress",
    params: { id: "car" },
  });
  press(/^No date yet/);
  expect(h.router.push).toHaveBeenLastCalledWith({
    pathname: "/finance-goal-edit",
    params: { id: "car" },
  });
  for (const name of ["Edit goal", "Pause goal", "Mark complete", "Remove goal"])
    expect(screen.getByRole("button", { name })).toBeTruthy();
  press("Back");
  expect(h.router.back).toHaveBeenCalled();
});

it("draws nothing for a goal whose progress nobody confirmed", async () => {
  h.params = { id: "car" };
  h.api.listFinanceGoals.mockResolvedValue({
    outcome: "completed",
    data: [goal({ planningEvidence: null, status: "paused", deadline: "2027-06-30" })],
  });
  mount(<FinanceGoalScreen />);
  expect(await screen.findByText("Say what you have so far")).toBeTruthy();
  expect(await heading("Car by June 2027")).toBeTruthy();
  expect(screen.getByText("Paused")).toBeTruthy();
  expect(document.querySelector("circle")).toBeNull();
  cleanup();
  h.api.listFinanceGoals.mockResolvedValue({
    outcome: "completed",
    data: [goal({ planningEvidence: null, status: "completed" })],
  });
  mount(<FinanceGoalScreen />);
  expect(await screen.findByText("Completed")).toBeTruthy();
});

it("keeps Back on a goal that is loading, gone or can’t be read", async () => {
  h.params = { id: "missing" };
  mount(<FinanceGoalScreen />);
  expect(await screen.findByRole("progressbar", { name: "Finding your goal" })).toBeTruthy();
  expect(await heading("This goal is gone")).toBeTruthy();
  cleanup();
  h.api.listFinanceGoals.mockRejectedValue(new Error("offline"));
  mount(<FinanceGoalScreen />);
  expect(await heading("I couldn’t load this goal")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Back" })).toBeTruthy();
});

it("credits an agent for the progress it recorded", async () => {
  h.params = { id: "car" };
  const evidence = (goal() as { planningEvidence: object }).planningEvidence;
  h.api.listFinanceGoals.mockResolvedValue({
    outcome: "completed",
    data: [
      goal({
        planningEvidence: {
          ...evidence,
          provenance: "agent_self_approval",
          actor: { type: "agent", userId: "owner", id: "agent" },
        },
      }),
    ],
  });
  mount(<FinanceGoalScreen />);
  expect(await screen.findByText(/^Your agent recorded \$4,200\.00 on/)).toBeTruthy();
});

it("states a goal’s date without scolding, and never rounds up to reached", () => {
  const progress = {
    amount: 4200,
    currency: "USD",
    asOf: "2026-01-05",
    percent: 42,
    byAgent: false,
  };
  const detail = (deadline: string | null, extra: Partial<typeof progress> = {}) =>
    goalPicture(goal({ deadline }), { ...progress, ...extra }, "2026-12-01", "loading").detail;
  expect(detail("2026-12-31")).toBe("42% of the way to $10,000, with 4 weeks left");
  expect(detail("2026-12-01")).toBe("42% of the way to $10,000. The date is today.");
  expect(detail("2026-11-15")).toBe("42% of the way to $10,000. The date was November 15.");
  expect(detail(null, { amount: 9999, percent: 100 })).toBe("99% of the way to $10,000");
  expect(detail(null, { amount: 10_000, percent: 100 })).toBe("You reached $10,000");
  for (const currency of ["USD", "EUR"])
    expect(
      goalPicture(
        goal({ targetAmount: 2_500_000 }),
        { ...progress, percent: 0, currency },
        "2026-12-01",
        "loading",
      ).art,
    ).toBeTruthy();
});

// Budget buckets

it("lists each bucket once, with what it has used of its limit", async () => {
  h.params = { view: "buckets", month: "2026-12" };
  h.api.listFinanceBudgetBuckets.mockResolvedValue({
    taxonomy: taxonomy(
      [bucket("food", "Food"), bucket("fun", "Fun"), bucket("new", "Pets", ["a"])],
      [
        rollup("food", "Food", 652, 600),
        rollup("fun", "Fun", 80, 0),
        rollup(null, "Unmapped categories", 0, 0),
      ],
    ),
  });
  mount(<FinanceBudgetPlanScreen />);
  const food = await screen.findByRole("button", { name: /^Food/ });
  expect(food.textContent).toContain("$652 of $600 · $52 over");
  expect(screen.getAllByText("Food")).toHaveLength(1);
  expect(screen.getByText("$80 spent, no limit")).toBeTruthy();
  expect(screen.getByText("1 category")).toBeTruthy();
  // An unmapped row with nothing in it says nothing.
  expect(screen.queryByText("Not in a bucket")).toBeNull();
  expect(screen.queryByText(/Unmapped|group transaction categories/)).toBeNull();
  fireEvent.click(food);
  expect(h.router.push).toHaveBeenLastCalledWith({
    pathname: "/finance-budget-plan",
    params: { view: "bucket", id: "food", month: "2026-12" },
  });
  press("Add bucket");
  expect(h.router.push).toHaveBeenLastCalledWith({
    pathname: "/finance-budget-plan",
    params: { view: "bucket", month: "2026-12" },
  });
  press("Back");
  expect(h.router.back).toHaveBeenCalled();
});

it("keeps spending outside the buckets in sight while there is some", async () => {
  h.params = { view: "buckets", month: "2026-12" };
  h.api.listFinanceBudgetBuckets.mockResolvedValue({
    taxonomy: taxonomy(
      [bucket("food", "Food")],
      [rollup("food", "Food", 200, 600), rollup(null, "Unmapped categories", 20, 0)],
      35,
    ),
  });
  mount(<FinanceBudgetPlanScreen />);
  expect(await screen.findByText("Not in a bucket")).toBeTruthy();
  expect(screen.getByText("No category yet")).toBeTruthy();
  expect(screen.getByText("$35 spent, not counted in a bucket")).toBeTruthy();
  expect(screen.getByText("$400")).toBeTruthy();
  expect(screen.getByText("And $55 spent where there is no limit.")).toBeTruthy();
});

it("keeps Back on the buckets before there is a month to show", async () => {
  h.timezone = undefined;
  h.params = { view: "buckets" };
  mount(<FinanceBudgetPlanScreen />);
  expect(await screen.findByRole("button", { name: /^Set your timezone/ })).toBeTruthy();
  press("Back");
  expect(h.router.back).toHaveBeenCalled();
});

it("keeps Close on a new bucket before there is a month to make it in", async () => {
  h.timezone = undefined;
  h.params = { view: "bucket", month: "soon" };
  mount(<FinanceBudgetPlanScreen />);
  expect(await screen.findByRole("button", { name: /^Set your timezone/ })).toBeTruthy();
  expect(screen.queryByText("This page is unavailable.")).toBeNull();
  press("Close");
  expect(h.router.back).toHaveBeenCalled();
});

it("opens the buckets on what is left, over or spent", () => {
  const words = (rollups: unknown[], uncategorized?: number) =>
    bucketsPicture(taxonomy([bucket("food", "Food")], rollups, uncategorized), "2026-12", false);
  expect(words([rollup("food", "Food", 652, 600)])).toMatchObject({
    title: "Over your December limits",
    figure: "$52",
    artLabel: "$652 of $600 spent",
  });
  expect(words([rollup("food", "Food", 200, 600)])).toMatchObject({
    title: "Left in December",
    figure: "$400",
    detail: undefined,
  });
  expect(words([rollup("food", "Food", 80, 0)])).toMatchObject({
    title: "Spent in December",
    figure: "$80",
    art: null,
  });
  // Spending with no category counts toward what was spent, whichever way the page opens.
  expect(words([rollup("food", "Food", 80, 0)], 25).figure).toBe("$105");
  expect(words([rollup("food", "Food", 200, 600)], 25).detail).toBe(
    "And $25 spent where there is no limit.",
  );
  expect(bucketsPicture(null, "2026-12", false).title).toBe("No buckets yet");
  expect(bucketsPicture(undefined, "2026-12", false).title).toBe("Adding up your buckets");
  expect(bucketsPicture(undefined, "2026-12", true).title).toBe("I couldn’t load your buckets");
});

// The conversation

it("lets messages scroll away under the header", async () => {
  mount(
    <WorkspaceHeaderInset.Provider value={109}>
      <FinanceAssistantScreen />
    </WorkspaceHeaderInset.Provider>,
  );
  expect(await screen.findByText("Ask about your money")).toBeTruthy();
  expect(h.scroll?.contentContainerStyle?.paddingTop).toBeGreaterThan(109);
  expect(h.scroll?.scrollIndicatorInsets).toEqual({ top: 109 });
});

it("mentions connecting an assistant quietly, and only while there is none", async () => {
  mount(<FinanceAssistantScreen />);
  await screen.findByLabelText("Message Finances");
  expect(screen.queryByRole("button", { name: "Connect your agent" })).toBeNull();
  cleanup();
  h.api.getFinanceConversationReadiness.mockResolvedValue({
    canSend: false,
    reason: "registration_missing",
  });
  mount(<FinanceAssistantScreen />);
  const connect = await screen.findByRole("button", { name: "Connect your agent" });
  fireEvent.click(connect);
  expect(h.router.push).toHaveBeenCalledWith("/settings/agents");
});

it("opens the conversation at the message a link names", async () => {
  h.api.getFinanceConversationMessageContext.mockReturnValue(new Promise(() => {}));
  mount(<FinanceAssistantScreen message="message-1" />);
  await waitFor(() =>
    expect(h.api.getFinanceConversationMessageContext).toHaveBeenCalledWith("message-1"),
  );
});

// Drawings

it("leaves net worth exactly as the still drawing once it has grown", async () => {
  const layers = [
    { key: "cash" as const, label: "Cash", amount: 6000 },
    { key: "investing" as const, label: "Investing", amount: 9000 },
  ];
  const owed = { amount: 1500 };
  const still = netWorthLayers(layers, owed, 236);
  let view: ReturnType<typeof render> | undefined;
  await act(async () => {
    view = render(<NetWorthLayers layers={layers} owed={owed} currency="USD" />);
  });
  const paths = [...(view?.container.querySelectorAll("path") ?? [])];
  expect(paths.map((path) => path.getAttribute("d"))).toEqual([
    ...(still?.layers.flatMap((layer) => [layer.path, layer.edge]) ?? []),
    still?.owed?.path,
  ]);
  for (const path of paths)
    expect(path.getAttribute("transform")).toBe("translate(0 0) scale(1 1)");
  for (const words of view?.container.querySelectorAll("text") ?? [])
    expect(words.getAttribute("opacity")).toBe("1");
});

// Reviewing a proposed budget

const proposal = {
  id: "v3",
  planId: "plan",
  version: 3,
  profileVersionId: "profile",
  status: "proposed",
  effectiveFrom: "2027-01",
  rationale: "Leaves more for the trip.",
  assumptions: ["Pay stays the same.", "Pay stays the same."],
  resources: [{ key: "Paycheck", kind: "income", amount: 4200 }],
  allocations: [
    { key: "Rent", kind: "spending", group: "fixed", amount: 1800 },
    { key: "food", kind: "spending", categoryId: "groceries", amount: 600 },
    { key: "trip", kind: "goal", goalId: "trip", amount: 500 },
    { key: "loan", kind: "debt", accountId: "checking", amount: 300 },
    { key: "cushion", kind: "buffer", description: "Cushion", amount: 1000 },
  ],
  expectedResources: 4200,
  allocatedTotal: 4200,
  balanceDelta: 0,
};
const reviewPlan = (data: unknown = proposal, more: Record<string, unknown> = {}) => {
  h.params = { kind: "budget_plan", id: "plan", versionId: "v3" };
  Object.assign(h.api, {
    getFinanceBudget: vi.fn().mockResolvedValue({ data, approvalReadiness: { ready: true } }),
    getFinanceCategories: vi.fn().mockResolvedValue([{ id: "groceries", name: "Groceries" }]),
    listFinanceAccounts: vi.fn().mockResolvedValue(accounts([account()])),
    listFinanceGoals: vi.fn().mockResolvedValue({ data: [{ id: "trip", name: "Summer trip" }] }),
    listFinanceBudgetBuckets: vi.fn().mockResolvedValue({ taxonomy: null }),
    approveFinanceBudget: vi.fn().mockResolvedValue({ data: { ...proposal, status: "active" } }),
    ...more,
  });
  return mount(<FinanceConversationReference />);
};
const button = (name: string | RegExp) => screen.findByRole("button", { name });

it("reviews a plan as Plan's own drawing with a bar for each line, and uses it with one yes", async () => {
  reviewPlan();
  expect(await screen.findByText("A plan for January is ready to review")).toBeTruthy();
  expect(screen.getByText("$4,200")).toBeTruthy();
  expect(screen.getByLabelText(/^Bills \$1,800, Everyday \$600, Debt \$300/)).toBeTruthy();
  expect(await screen.findByLabelText("Groceries, $600 a month")).toBeTruthy();
  expect(screen.getByLabelText("Cushion, $1,000 a month")).toBeTruthy();
  expect(screen.getByText("$4,200.00")).toBeTruthy();
  fireEvent.click(await button("Summer trip, $500 a month"));
  expect(h.router.push).toHaveBeenLastCalledWith({
    pathname: "/finance-goal",
    params: { id: "trip" },
  });
  fireEvent.click(await button("Everyday checking, $300 a month"));
  expect(h.router.push).toHaveBeenLastCalledWith({
    pathname: "/finance-account",
    params: { id: "checking" },
  });
  fireEvent.click(await button("What this assumes"));
  expect(screen.getAllByText("Pay stays the same.")).toHaveLength(1);
  fireEvent.click(await button("Ask for changes"));
  expect(h.router.push).toHaveBeenLastCalledWith("/finances/chat");
  const use = await button("Use this budget");
  await waitFor(() => expect(use).toBeEnabled());
  fireEvent.click(use);
  await waitFor(() => expect(h.router.back).toHaveBeenCalledOnce());
  expect(h.api.approveFinanceBudget?.mock.calls[0]?.[0]).toMatchObject({
    budgetVersionId: "v3",
    expectedVersion: 3,
    expectedProfileVersionId: "profile",
  });
  expect(h.toast.success).toHaveBeenCalledWith("Budget approved", { id: "toast" });
  expect(screen.queryByText("Budget approved")).toBeNull();
});

it("stays on the plan when its approval is not confirmed, and can change it instead", async () => {
  reviewPlan(proposal, { approveFinanceBudget: vi.fn().mockRejectedValue(new Error("offline")) });
  const use = await button("Use this budget");
  await waitFor(() => expect(use).toBeEnabled());
  fireEvent.click(use);
  await waitFor(() => expect(h.toast.error).toHaveBeenCalled());
  await waitFor(() => expect(use).toBeEnabled());
  expect(h.router.back).not.toHaveBeenCalled();
  fireEvent.click(await button("Change it"));
  expect(h.router.replace).toHaveBeenCalledWith({
    pathname: "/finance-budget-plan",
    params: { view: "edit", planId: "plan", versionId: "v3" },
  });
});

it("says what a plan still needs before it can be used", async () => {
  reviewPlan(proposal, {
    getFinanceBudget: vi.fn().mockResolvedValue({
      data: proposal,
      approvalReadiness: { ready: false, message: "Refresh your financial profile first." },
    }),
    listFinanceGoals: vi.fn().mockResolvedValue({ data: [] }),
  });
  expect(await screen.findByText("Refresh your financial profile first.")).toBeTruthy();
  expect(await button("Use this budget")).toBeDisabled();
  fireEvent.click(await button(/^Check linked accounts and goals/));
  await waitFor(() => expect(h.api.listFinanceGoals).toHaveBeenCalledTimes(2));
  cleanup();
  reviewPlan({ ...proposal, status: "incomplete" });
  fireEvent.click(await button("Finish this plan"));
  expect(h.router.replace).toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: "Use this budget" })).toBeNull();
  cleanup();
  reviewPlan({ ...proposal, status: "active" });
  expect(await screen.findByText("January’s money has a job")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Change it" })).toBeNull();
});

it("leads on from a plan that was replaced, removed or could not load", async () => {
  reviewPlan({ ...proposal, id: "v4" });
  expect(await screen.findByText("A newer plan replaced this one")).toBeTruthy();
  fireEvent.click(await button("Review the newer plan"));
  expect(h.router.setParams).toHaveBeenLastCalledWith({ versionId: "v4" });
  cleanup();
  reviewPlan(null);
  expect(await screen.findByText("This plan isn’t here anymore")).toBeTruthy();
  fireEvent.click(await button("See your plan"));
  expect(h.router.replace).toHaveBeenLastCalledWith("/finances/plan");
  cleanup();
  reviewPlan(null, { getFinanceBudget: vi.fn().mockRejectedValue(new Error("offline")) });
  expect(await screen.findByText("I couldn’t load your plan")).toBeTruthy();
  fireEvent.click(await button("Back"));
  expect(h.router.back).toHaveBeenCalled();
});

// What an account's commands say

const refusal = (message: string, status = 422) =>
  new ApiClientError({ code: "invalid_request", message, status });
/** A request that answers only when the test says so. */
const held = () => {
  let answer: (value: unknown) => void = () => undefined;
  let refuse: (error: Error) => void = () => undefined;
  const promise = new Promise((resolve, reject) => {
    answer = resolve;
    refuse = reject;
  });
  return { promise, answer, refuse };
};
const accept = (label: string) => {
  const choices = vi.mocked(Alert.alert).mock.lastCall?.[2];
  act(() => choices?.find((choice) => choice.text === label)?.onPress?.());
};
const said = (kind: "success" | "error" | "info", words: string | RegExp) =>
  waitFor(() =>
    expect(h.toast[kind]).toHaveBeenLastCalledWith(
      typeof words === "string" ? words : expect.stringMatching(words),
      expect.objectContaining({ id: "toast" }),
    ),
  );
const commands = {
  "Sync account": { method: "syncFinanceAccount", provider: "plaid", run: () => {} },
  "Stop tracking account": {
    method: "disconnectFinanceAccount",
    provider: "plaid",
    run: () => accept("Stop tracking"),
  },
  "Remove account": {
    method: "deleteFinanceAccount",
    provider: "manual",
    run: () => accept("Remove"),
  },
};
const command = async (label: keyof typeof commands, answer: ReturnType<typeof vi.fn>) => {
  const { method, provider, run } = commands[label];
  h.api[method] = answer;
  openAccount([account({ provider })]);
  fireEvent.click(await screen.findByRole("button", { name: label }));
  run();
};

it.each([
  ["Sync account", vi.fn().mockResolvedValue(1), "success", /1 record updated/],
  ["Sync account", vi.fn().mockResolvedValue(0), "success", /Nothing new/],
  ["Sync account", vi.fn().mockRejectedValue(refusal("No")), "error", /couldn’t sync/],
  ["Sync account", vi.fn().mockRejectedValue(new Error("x")), "error", /^Couldn’t confirm the/],
  [
    "Stop tracking account",
    vi.fn().mockResolvedValue({ outcome: "failed", communication: { headline: "Try later" } }),
    "error",
    "Try later",
  ],
  [
    "Stop tracking account",
    vi.fn().mockResolvedValue({ outcome: "submitted", communication: { headline: "Asked" } }),
    "info",
    "Asked",
  ],
  ["Stop tracking account", vi.fn().mockRejectedValue(refusal("No")), "error", /still tracked/],
  [
    "Stop tracking account",
    vi.fn().mockRejectedValue(new Error("x")),
    "error",
    /^Couldn’t confirm/,
  ],
  ["Remove account", vi.fn().mockRejectedValue(refusal("No", 409)), "error", /depends on it/],
  ["Remove account", vi.fn().mockRejectedValue(refusal("No")), "error", /Nothing was changed/],
  ["Remove account", vi.fn().mockRejectedValue(new Error("x")), "error", /^Couldn’t confirm/],
] as const)("%s says what really happened (%#)", async (label, answer, kind, words) => {
  await command(label, answer);
  await said(kind, words);
  expect(h.router.back).not.toHaveBeenCalled();
});

it("counts an account that is already gone as removed", async () => {
  await command("Remove account", vi.fn().mockRejectedValue(refusal("Gone", 404)));
  await said("success", "Account removed");
  expect(h.router.back).toHaveBeenCalledOnce();
});

it("says nothing about an account once its page is gone", async () => {
  for (const label of Object.keys(commands) as (keyof typeof commands)[])
    for (const finish of ["answer", "refuse"] as const) {
      h.toast.dismiss.mockClear();
      const request = held();
      await command(label, vi.fn().mockReturnValue(request.promise));
      cleanup();
      if (finish === "answer") request.answer({ outcome: "completed" });
      else request.refuse(new Error("offline"));
      await waitFor(() => expect(h.toast.dismiss).toHaveBeenCalledWith("toast"));
    }
  expect(h.toast.success).not.toHaveBeenCalled();
  expect(h.toast.error).not.toHaveBeenCalled();
  expect(h.router.back).not.toHaveBeenCalled();
});

// Messages that did not arrive

const compose = async (text: string) => {
  mount(<FinanceAssistantScreen />);
  const field = await screen.findByLabelText("Message Finances");
  fireEvent.change(field, { target: { value: text } });
  await waitFor(() => expect(screen.getByRole("button", { name: "Send message" })).toBeEnabled());
  press("Send message");
  return field;
};

it.each([
  ["other words", { text: "Something else", caseId: null, recordRefs: [] }],
  ["a review's own thread", { text: "Can I go?", caseId: "case", recordRefs: [] }],
  [
    "a transaction attached",
    { text: "Can I go?", caseId: null, recordRefs: [{ kind: "transaction", id: "a" }] },
  ],
])("keeps the draft when the receipt found is for %s", async (_, receipt) => {
  h.api.sendFinanceConversationMessage = vi.fn().mockRejectedValue(new Error("lost"));
  h.api.getFinanceConversationReceipt = vi.fn().mockResolvedValue(receipt);
  const field = await compose("Can I go?");
  await waitFor(() => expect(h.api.getFinanceConversationReceipt).toHaveBeenCalled());
  await said("error", /^Couldn’t confirm delivery/);
  await waitFor(() => expect(screen.getByRole("button", { name: "Send message" })).toBeEnabled());
  expect(field).toHaveValue("Can I go?");
  press("Send message");
  await waitFor(() => expect(h.api.sendFinanceConversationMessage).toHaveBeenCalledTimes(2));
  const [first, second] = h.api.sendFinanceConversationMessage.mock.calls;
  expect(second).toEqual(first);
});

it("says nothing about a message once the conversation is gone", async () => {
  for (const finish of ["answer", "refuse"] as const) {
    h.toast.dismiss.mockClear();
    const request = held();
    h.api.sendFinanceConversationMessage = vi.fn().mockReturnValue(request.promise);
    await compose("Can I go?");
    await waitFor(() => expect(h.api.sendFinanceConversationMessage).toHaveBeenCalled());
    cleanup();
    if (finish === "answer") request.answer({ id: "sent" });
    else request.refuse(new Error("offline"));
    await waitFor(() => expect(h.toast.dismiss).toHaveBeenCalledWith("toast"));
  }
  expect(h.toast.success).not.toHaveBeenCalled();
  expect(h.toast.error).not.toHaveBeenCalled();
});

it("says nothing about a plan's approval once its page is gone", async () => {
  for (const finish of ["answer", "refuse"] as const) {
    h.toast.dismiss.mockClear();
    const request = held();
    reviewPlan(proposal, { approveFinanceBudget: vi.fn().mockReturnValue(request.promise) });
    const use = await button("Use this budget");
    await waitFor(() => expect(use).toBeEnabled());
    fireEvent.click(use);
    cleanup();
    if (finish === "answer") request.answer({ data: { ...proposal, status: "active" } });
    else request.refuse(new Error("offline"));
    await waitFor(() => expect(h.toast.dismiss).toHaveBeenCalledWith("toast"));
  }
  expect(h.toast.success).not.toHaveBeenCalled();
  expect(h.router.back).not.toHaveBeenCalled();
});

const lunch = { id: "lunch", merchant: "Corner market", amount: 42, currencyCode: "USD" };
const about = (value: Record<string, unknown> = {}) => {
  h.params = { transactionId: "lunch" };
  h.api.getFinanceTransaction = vi.fn().mockResolvedValue({ data: { ...lunch, ...value } });
};

it("clears an attached message once its receipt proves it arrived, and only then", async () => {
  about();
  const receipt = (id: string, kind = "transaction") => ({
    text: "What is this?",
    caseId: null,
    recordRefs: [{ kind, id }],
  });
  for (const other of [receipt("dinner"), receipt("lunch", "account")]) {
    h.api.sendFinanceConversationMessage = vi.fn().mockRejectedValue(new Error("lost"));
    h.api.getFinanceConversationReceipt = vi.fn().mockResolvedValue(other);
    const field = await compose("What is this?");
    await waitFor(() => expect(h.api.getFinanceConversationReceipt).toHaveBeenCalled());
    await act(async () => {});
    expect(field).toHaveValue("What is this?");
    cleanup();
  }
  h.api.getFinanceConversationReceipt = vi.fn().mockResolvedValue(receipt("lunch"));
  const field = await compose("What is this?");
  await waitFor(() => expect(field).toHaveValue(""));
  expect(h.api.sendFinanceConversationMessage).toHaveBeenCalledWith(
    expect.objectContaining({ recordRefs: [{ kind: "transaction", id: "lunch" }] }),
  );
});

it("never lets go of an attachment over another unfinished draft", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const show = () => (
    <QueryClientProvider client={client}>
      <FinanceAssistantScreen />
    </QueryClientProvider>
  );
  const view = render(show());
  const write = async (text: string) =>
    fireEvent.change(await screen.findByLabelText("Message Finances"), { target: { value: text } });
  await write("How much is left?");
  about();
  view.rerender(show());
  expect(await screen.findByText(/^Corner market/)).toBeTruthy();
  await write("What is this?");
  press("Remove transaction attachment");
  expect(h.toast.error).toHaveBeenLastCalledWith(
    "Finish your other draft before removing this attachment.",
  );
  expect(h.router.setParams).not.toHaveBeenCalled();
  await write("");
  press("Remove transaction attachment");
  expect(h.router.setParams).toHaveBeenCalled();
});

it("says when the attached transaction loads, or is not the one asked about", async () => {
  about();
  const reading = held();
  h.api.getFinanceTransaction = vi.fn().mockReturnValue(reading.promise);
  mount(<FinanceAssistantScreen />);
  expect(await screen.findByText("Loading transaction…")).toBeTruthy();
  reading.answer({ data: { ...lunch, id: "someone-else" } });
  expect(await screen.findByText("Transaction unavailable")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Message Finances"), { target: { value: "Hm" } });
  expect(screen.getByRole("button", { name: "Send message" })).toBeDisabled();
});

it("changes whose an account is only when the answer is a new one", async () => {
  openAccount([account()]);
  const choose = async (answer: string) =>
    fireEvent.click(await screen.findByRole("radio", { name: answer }));
  // Sharing asks for the part first, and going back to one owner leaves it as it was.
  await choose("Shared");
  expect(await screen.findByLabelText("Ownership percentage")).toBeTruthy();
  await choose("Just yours");
  await waitFor(() => expect(screen.queryByLabelText("Ownership percentage")).toBeNull());
  expect(h.api.updateFinanceAccount).not.toHaveBeenCalled();
  cleanup();
  openAccount([account({ ownershipType: "joint", ownershipShare: 0.5 })]);
  await choose("Just yours");
  await waitFor(() =>
    expect(h.api.updateFinanceAccount).toHaveBeenCalledWith(
      "checking",
      expect.objectContaining({ ownershipType: "individual", ownershipShare: 1 }),
    ),
  );
});
