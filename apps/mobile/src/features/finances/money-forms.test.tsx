// @vitest-environment jsdom
/** The New sheets on iPhone. The browser keeps the full editors, which have their own tests. */
import { ApiClientError } from "@personal-os/api-client";
import type { FinanceBudgetVersion, FinanceSpendingDashboard } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren, ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { approveBudget, withBucketAmount } from "./budget-amounts";
import { FinanceBudgetPlanScreen } from "./budget-plan";
import { balanceWords, budgetCompared } from "./budget-plan-phone";
import { FinanceCashflowRoute } from "./cashflow";
import { CategoryCreate } from "./category-create";
import { billMatches, billMonths, onDay } from "./new-bill";
import { usualSpending } from "./usual-spending";

vi.mock("../../components/workspace-chrome", () => import("../../../test/workspace-chrome"));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({
  params: {} as Record<string, string>,
  finger: [20, 0] as [number, number],
  back: vi.fn(),
  push: vi.fn(),
  replace: vi.fn(),
  navigate: vi.fn(),
  setParams: vi.fn(),
  alert: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  loading: vi.fn(() => "toast"),
  dismiss: vi.fn(),
  api: {} as Record<string, ReturnType<typeof vi.fn>>,
}));
vi.mock("react-native", async () => {
  const native = await import("../../../test/native");
  type Touch = { nativeEvent: { locationX: number } };
  type Point = { nativeEvent: { pageX: number; pageY: number } };
  return {
    ...native,
    Platform: { OS: "ios" },
    Alert: { alert: h.alert },
    AppState: { currentState: "active", addEventListener: () => ({ remove: () => {} }) },
    // A bar dragged to 3/4 of a width of 100.
    View: ({
      onAccessibilityAction,
      onResponderMove,
      onResponderRelease,
      onResponderGrant,
      onResponderTerminate,
      onResponderTerminationRequest,
      onTouchStart,
      onMoveShouldSetResponder,
      onLayout,
      ...props
    }: Parameters<typeof native.View>[0] & {
      onAccessibilityAction?: (event: { nativeEvent: { actionName: string } }) => void;
      onResponderMove?: (event: Touch) => void;
      onResponderRelease?: () => void;
      onResponderGrant?: () => void;
      onResponderTerminate?: () => void;
      onResponderTerminationRequest?: () => boolean;
      onTouchStart?: (event: Point) => void;
      onMoveShouldSetResponder?: (event: Point) => boolean;
      onLayout?: (event: { nativeEvent: { layout: { width: number } } }) => void;
    }) => (
      <>
        <native.View {...props} />
        {onAccessibilityAction && (
          <>
            <button
              type="button"
              onClick={() => onLayout?.({ nativeEvent: { layout: { width: 100 } } })}
            >
              {`Lay out ${props.accessibilityLabel}`}
            </button>
            <button
              type="button"
              // Where the finger went from its first touch; straight across unless a test says.
              onClick={() => {
                onTouchStart?.({ nativeEvent: { pageX: 100, pageY: 100 } });
                const [x, y] = h.finger;
                if (
                  !onMoveShouldSetResponder?.({ nativeEvent: { pageX: 100 + x, pageY: 100 + y } })
                )
                  return;
                onResponderGrant?.();
                onResponderMove?.({ nativeEvent: { locationX: 75 } });
              }}
            >
              {`Drag ${props.accessibilityLabel}`}
            </button>
            <button type="button" onClick={() => onResponderRelease?.()}>
              {`Let go of ${props.accessibilityLabel}`}
            </button>
            <button
              type="button"
              onClick={() => onResponderTerminationRequest?.() && onResponderTerminate?.()}
            >
              {`Scroll away from ${props.accessibilityLabel}`}
            </button>
            {["increment", "decrement"].map((actionName) => (
              <button
                key={actionName}
                type="button"
                onClick={() => onAccessibilityAction({ nativeEvent: { actionName } })}
              >
                {`${actionName} ${props.accessibilityLabel}`}
              </button>
            ))}
          </>
        )}
      </>
    ),
  };
});
vi.mock("react-native-reanimated", () => ({}));
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: PropsWithChildren) => <div>{children}</div>,
  useSafeAreaInsets: () => ({ bottom: 20, top: 0 }),
}));
vi.mock("expo-glass-effect", () => ({
  isLiquidGlassAvailable: () => false,
  GlassView: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("../../components/screen", () => ({
  Screen: ({ children }: PropsWithChildren) => <main>{children}</main>,
}));
vi.mock("../../components/header-page", () => ({ useWorkspaceHeader: () => {} }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/app-toaster", () => ({ AppToaster: () => null }));
vi.mock("../../components/forms/use-dirty-dismiss", () => ({ useDirtyDismiss: () => () => {} }));
vi.mock("expo-crypto", () => ({ randomUUID: () => crypto.randomUUID() }));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { status: "signedIn", user: { id: "owner", planningTimezone: "America/New_York" } },
    session: { api: () => h.api, epoch: () => 1 },
  }),
}));
vi.mock("expo-router", () => ({
  router: h,
  useLocalSearchParams: () => h.params,
  useFocusEffect: () => {},
  Stack: { Screen: () => null },
}));
vi.mock("sonner-native", () => ({ toast: h }));

const GROCERIES = "30000000-0000-4000-8000-000000000001";
const DINING = "30000000-0000-4000-8000-000000000002";
const COFFEE = "30000000-0000-4000-8000-000000000003";
const NEW = "30000000-0000-4000-8000-000000000009";
const FOOD = "60000000-0000-4000-8000-000000000001";
const category = (id: string, name: string) => ({ id, name, group: "Food", slug: name });
const categories = [
  category(GROCERIES, "Groceries"),
  category(DINING, "Dining"),
  category(COFFEE, "Coffee"),
];
const bucket = (id: string, name: string, ids: string[]) => ({
  id,
  name,
  description: null,
  categories: ids,
  position: 0,
  version: 4,
});
const taxonomy = (buckets: unknown[]) => ({ taxonomy: { id: "t", buckets, rollups: [] } });
const plan = {
  id: "20000000-0000-4000-8000-000000000002",
  planId: "10000000-0000-4000-8000-000000000001",
  version: 2,
  status: "active",
  effectiveFrom: "2026-12",
  rationale: "Covers the month.",
  assumptions: ["Income is steady."],
  resources: [{ key: "Paycheck", kind: "income", amount: 3000 }],
  allocations: [
    { key: "Groceries", kind: "spending", amount: 600, categoryId: GROCERIES },
    { key: "Coffee", kind: "spending", amount: 200, categoryId: COFFEE },
    { key: "Dining", kind: "spending", amount: 400, categoryId: DINING },
    { key: "Trip", kind: "savings", amount: 500 },
    { key: "Reserve", kind: "buffer", amount: 1300 },
  ],
  expectedResources: 3000,
  allocatedTotal: 3000,
  balanceDelta: 0,
  profileVersionId: null,
} as unknown as FinanceBudgetVersion;
const completed = (data: unknown) => ({
  outcome: "completed",
  data,
  communication: { headline: "" },
});
const month = (netCents: number, contributions: unknown[] = []) =>
  ({
    snapshot: { coverage: "complete", netCents, contributions },
    currency: { unsupported: [] },
  }) as unknown as FinanceSpendingDashboard;
const spent = [
  { categoryId: DINING, date: "2026-11-05", netCents: 40_000 },
  { categoryId: DINING, date: "2026-11-28", netCents: 10_000 },
  { categoryId: GROCERIES, date: "2026-11-02", netCents: 60_000 },
  { categoryId: null, date: "2026-11-02", netCents: 20_000 },
];

/** Saves a version the way the server does: the next read has it, ready to approve. */
const proposal = async (input: object) => {
  const data = { ...plan, ...input, status: "proposed" };
  h.api.getFinanceBudget?.mockResolvedValue({ data, approvalReadiness: { ready: true } });
  return completed(data);
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-22T17:00:00Z"));
  h.params = {};
  h.finger = [20, 0];
  h.api = {
    getFinanceBudget: vi.fn().mockResolvedValue({ data: plan }),
    reviseFinanceBudget: vi.fn((input: object) => proposal({ ...input, id: "v3", version: 3 })),
    createFinanceBudget: vi.fn((input: object) => proposal({ ...input, id: "v1", version: 1 })),
    approveFinanceBudget: vi.fn(async ({ budgetVersionId }: { budgetVersionId: string }) =>
      completed({ ...plan, id: budgetVersionId, status: "active" }),
    ),
    getFinanceCategories: vi.fn().mockResolvedValue(categories),
    createFinanceCategory: vi.fn(async ({ name }: { name: string }) => category(NEW, name)),
    listFinanceAccounts: vi.fn().mockResolvedValue({
      accounts: [
        {
          id: "checking",
          name: "Checking",
          provider: "plaid",
          status: "connected",
          kind: "cash",
          currencyCode: "USD",
          includeInPlanning: true,
        },
      ],
    }),
    listFinanceGoals: vi.fn().mockResolvedValue(completed([])),
    listFinanceIncomeStreams: vi.fn().mockResolvedValue([]),
    listFinanceBudgetBuckets: vi
      .fn()
      .mockResolvedValue(taxonomy([bucket(FOOD, "Food", [GROCERIES, COFFEE])])),
    createFinanceBudgetBucket: vi.fn(
      async ({ name }: { name: string }) => taxonomy([bucket("made", name, [])]).taxonomy,
    ),
    updateFinanceBudgetBucket: vi.fn(async () => taxonomy([]).taxonomy),
    getFinanceSpending: vi.fn().mockResolvedValue(month(130_000, spent)),
    getWorkspaceSettings: vi.fn(async (workspace: string) => ({
      workspace,
      revision: 1,
      preferences: workspace === "calendar" ? { weekStartsOn: "sunday" } : {},
    })),
    listAppearances: vi.fn().mockResolvedValue([]),
    setAppearance: vi.fn().mockResolvedValue({}),
    listFinanceTransactions: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
    applyFinanceCategorizations: vi.fn(async ({ decisions }: { decisions: object[] }) =>
      decisions.map((item) => ({ ...item, status: "applied" })),
    ),
    addFinanceSetupBill: vi.fn().mockResolvedValue(addedBill),
    listFinanceRecurringObligations: vi.fn().mockResolvedValue([{ id: "bill", revision: 2 }]),
    listFinanceRecurringSchedules: vi.fn().mockResolvedValue([]),
    confirmFinanceRecurringSchedule: vi.fn().mockResolvedValue(completed({})),
    updateFinanceRecurringObligation: vi.fn().mockResolvedValue({ id: "bill" }),
  };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function mount(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const openPlan = (view: string) => {
  h.params = { view };
  return mount(<FinanceBudgetPlanScreen />);
};
const lines = (mock = "reviseFinanceBudget") =>
  h.api[mock]?.mock.lastCall?.[0].allocations.map(
    ({ key, kind, amount }: { key: string; kind: string; amount: number }) => [key, kind, amount],
  );

// Budget

it("puts the month's budget in use after a drag, with the cushion making up the difference", async () => {
  openPlan("edit");
  expect(await screen.findByText("December budget")).toBeTruthy();
  expect(screen.getByText("$1,200")).toBeTruthy();
  expect(await screen.findByText("$100 less than you usually spend")).toBeTruthy();
  // The bucket is one bar for its two lines.
  await screen.findByRole("adjustable", { name: "Food" });
  expect(screen.queryByRole("adjustable", { name: "Groceries" })).toBeNull();
  expect(screen.getByText("Another $1,800 is for savings and a cushion.")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Use this budget" })).toBeDisabled();
  press("Drag Food");
  expect(screen.getByText("$1,200")).toBeTruthy();
  press("Lay out Food");
  press("increment Food");
  press("decrement Food");
  press("decrement Food");
  expect(screen.getByText("$1,190")).toBeTruthy();
  press("Lay out Dining");
  press("Drag Dining");
  expect(screen.getByText("$1,430")).toBeTruthy();
  press("Let go of Dining");
  press("Add a note");
  type("Note", "A lighter month.");
  press("Use this budget");
  await waitFor(() => expect(h.back).toHaveBeenCalledOnce());
  expect(lines()).toEqual([
    ["Groceries", "spending", 592.5],
    ["Coffee", "spending", 197.5],
    ["Dining", "spending", 640],
    ["Trip", "savings", 500],
    ["Reserve", "buffer", 1070],
  ]);
  expect(h.api.reviseFinanceBudget).toHaveBeenCalledWith(
    expect.objectContaining({
      planId: plan.planId,
      expectedVersion: 2,
      effectiveFrom: "2026-12",
      rationale: "A lighter month.",
    }),
  );
});

it("opens on the part of the plan that was tapped, with its goals and debts to drag", async () => {
  const mixed = {
    ...plan,
    allocations: [
      ...plan.allocations.slice(0, 3),
      { key: "Trip", kind: "goal", goalId: NEW, amount: 500 },
      { key: "Loan", kind: "debt", accountId: FOOD, amount: 300 },
      { key: "Reserve", kind: "buffer", amount: 1000 },
    ],
  };
  h.api.getFinanceBudget?.mockResolvedValue({ data: mixed });
  h.api.listFinanceGoals?.mockResolvedValue(completed([{ id: NEW, name: "Summer trip" }]));
  const open = async (band: string) => {
    cleanup();
    h.params = { view: "edit", band };
    mount(<FinanceBudgetPlanScreen />);
    await screen.findByRole("adjustable", { name: "Food" });
  };
  const bars = () => screen.getAllByRole("adjustable").map((bar) => bar.getAttribute("aria-label"));
  await open("debt");
  expect(screen.getByRole("heading", { name: "Debt" })).toBeTruthy();
  expect(bars()).toEqual(["Loan", "Food", "Dining"]);
  await open("everyday");
  expect(screen.queryByText("Everything else")).toBeNull();
  // The cushion is what the rest leaves, so there is nothing of its own to drag.
  await open("extra");
  expect(screen.queryByRole("heading", { name: "Extra" })).toBeNull();
  expect(bars()).toEqual(["Food", "Dining"]);
  await open("goals");
  expect(await screen.findByRole("adjustable", { name: "Summer trip" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Everything else" })).toBeTruthy();
  press("increment Summer trip");
  // The big number is still the spending, which did not change.
  expect(screen.getByText("$1,200")).toBeTruthy();
  press("Use this budget");
  await waitFor(() => expect(h.back).toHaveBeenCalledOnce());
  expect(lines()).toContainEqual(["Trip", "goal", 510]);
  expect(lines()).toContainEqual(["Reserve", "buffer", 990]);
});

it("changes and uses the plan it was opened for, not the one that comes first", async () => {
  const other = { ...plan, id: "20000000-0000-4000-8000-00000000000b", planId: NEW, version: 7 };
  let saved: unknown = other;
  h.api.getFinanceBudget = vi.fn(async (id?: string) => ({
    data: id === NEW ? saved : plan,
    approvalReadiness: { ready: true },
  }));
  h.api.reviseFinanceBudget = vi.fn(async (input: object) => {
    saved = { ...other, ...input, id: "v8", version: 8, status: "proposed" };
    return completed(saved);
  });
  const open = (versionId: string, planId = NEW) => {
    cleanup();
    h.params = { view: "edit", planId, versionId };
    return mount(<FinanceBudgetPlanScreen />);
  };
  open(other.id);
  await screen.findByRole("adjustable", { name: "Dining" });
  press("increment Dining");
  press("Use this budget");
  await waitFor(() => expect(h.back).toHaveBeenCalledOnce());
  expect(h.api.reviseFinanceBudget).toHaveBeenCalledWith(
    expect.objectContaining({ planId: NEW, expectedVersion: 7 }),
  );
  expect(h.api.approveFinanceBudget).toHaveBeenCalledWith(
    expect.objectContaining({ budgetVersionId: "v8" }),
  );
  expect(h.api.getFinanceBudget.mock.calls.every(([id]) => id === NEW)).toBe(true);
  // It moved on since the review, so the newer version is opened only when asked for.
  open(other.id);
  expect(await screen.findByText("This plan changed since you looked at it.")).toBeTruthy();
  expect(screen.queryByRole("adjustable")).toBeNull();
  press("Open the latest version");
  expect(await screen.findByRole("adjustable", { name: "Dining" })).toBeTruthy();
  // A plan that is gone never turns into a new one.
  saved = null;
  open(other.id);
  expect(await screen.findByText(/^This plan isn’t here anymore/)).toBeTruthy();
  press("Close");
  expect(h.back).toHaveBeenCalledTimes(2);
});

it("reloads the plan it was opened for after a conflict", async () => {
  h.params = { view: "edit", planId: plan.planId, versionId: plan.id };
  h.api.reviseFinanceBudget?.mockRejectedValue(
    new ApiClientError({ code: "conflict", message: "changed", status: 409 }),
  );
  mount(<FinanceBudgetPlanScreen />);
  await screen.findByRole("adjustable", { name: "Dining" });
  press("increment Dining");
  h.api.getFinanceBudget?.mockResolvedValue({ data: { ...plan, id: "newer", version: 3 } });
  press("Use this budget");
  // The draft stays while the newer version loads behind it.
  expect(await screen.findByRole("button", { name: "Reload latest version" })).toBeTruthy();
  expect(screen.getByText("$1,210")).toBeTruthy();
  press("Reload latest version");
  h.alert.mock.lastCall?.[2]?.find((item: { text: string }) => item.text === "Reload")?.onPress();
  expect(await screen.findByText("$1,200")).toBeTruthy();
  expect(h.api.getFinanceBudget?.mock.calls.every(([id]) => id === plan.planId)).toBe(true);
});

it("keeps what the server would not approve as a proposal to review", async () => {
  h.api.approveFinanceBudget?.mockResolvedValue({ ...completed(null), outcome: "needs_input" });
  openPlan("edit");
  await screen.findByRole("adjustable", { name: "Dining" });
  press("increment Dining");
  press("Use this budget");
  await waitFor(() =>
    expect(h.replace).toHaveBeenCalledWith({
      pathname: "/finance-chat-reference",
      params: { kind: "budget_plan", id: plan.planId, versionId: "v3" },
    }),
  );
  expect(h.back).not.toHaveBeenCalled();
});

it("says when the bars run past the income, and keeps the full editor one tap away", async () => {
  h.api.getFinanceBudget?.mockResolvedValue({
    data: { ...plan, allocations: [{ ...plan.allocations[2], amount: 3000 }] },
  });
  openPlan("edit");
  await screen.findByRole("adjustable", { name: "Dining" });
  press("increment Dining");
  expect(screen.getByText(/^That’s \$10 more than you have coming in/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Use this budget" })).toBeDisabled();
  press("More options");
  expect(screen.getByText("Money coming in")).toBeTruthy();
  expect(screen.getByLabelText("Amount of income 1")).toBeTruthy();
  type("Amount of income 1", "3010");
  expect(screen.getByRole("button", { name: "Use this budget" })).toBeEnabled();
  press("Close");
  expect(h.alert).toHaveBeenCalled();
});

it("fills a first budget in from real pay and spending", async () => {
  h.api.getFinanceBudget?.mockResolvedValue({ data: null });
  const stream = (displayName: string, extra = {}) => ({
    displayName,
    status: "active",
    expectedAmount: 2000,
    cadence: "monthly",
    ...extra,
  });
  h.api.listFinanceIncomeStreams?.mockResolvedValue([
    stream("Harbor payroll"),
    stream("Harbor payroll", { expectedAmount: 500 }),
    stream("Old job", { status: "paused" }),
    stream("Tips", { cadence: "irregular" }),
  ]);
  openPlan("edit");
  expect(await screen.findByText("$1,300")).toBeTruthy();
  expect(screen.getByText("What you usually spend")).toBeTruthy();
  press("Use this budget");
  await waitFor(() => expect(h.back).toHaveBeenCalledOnce());
  expect(lines("createFinanceBudget")).toEqual([
    ["Groceries", "spending", 600],
    ["Dining", "spending", 500],
    ["Everything else", "spending", 200],
    ["Cushion", "buffer", 1200],
  ]);
  expect(h.api.createFinanceBudget?.mock.lastCall?.[0].resources).toEqual([
    { key: "Harbor payroll", kind: "income", amount: 2000 },
    { key: "Harbor payroll 2", kind: "income", amount: 500 },
  ]);
});

it("asks for the income it doesn't know instead of guessing", async () => {
  h.api.getFinanceBudget?.mockResolvedValue({ data: null });
  h.api.getFinanceSpending?.mockResolvedValue(month(0));
  openPlan("edit");
  expect(await screen.findByText("Drag a bar to change it")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Use this budget" })).toBeDisabled();
  type("What you bring home each month", "3000");
  press("increment Spending");
  expect(screen.getByText("Another $2,990 is for a cushion.")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Use this budget" })).toBeEnabled();
});

it("says how spending compares and what the rest is for", () => {
  const usual = { months: 2, byCategory: new Map(), byNow: new Map(), totalCents: 100_000 };
  expect(budgetCompared(130_000, usual)).toBe("$300 more than you usually spend");
  const line = (kind: "savings" | "goal" | "debt" | "buffer", amount = "10.00") => ({
    rowId: 1,
    key: kind,
    kind,
    amount,
    categoryId: "",
  });
  expect(balanceWords([line("goal"), line("savings"), line("debt")], 3000, 3000)).toBe(
    "Another $30 is for savings, goals and debt.",
  );
  expect(balanceWords([line("buffer", "0.00")], 3000, 3000)).toBeNull();
  expect(balanceWords([], 0, 3000)).toBeNull();
});

it("needs two whole months before it calls anything usual", () => {
  expect(usualSpending([month(100, []), month(0)], "2026-12-22")).toBeNull();
  const usual = usualSpending([month(130_000, spent), month(130_000, spent)], "2026-12-22");
  expect(usual?.byCategory.get(DINING)).toBe(50_000);
  expect(usual?.byNow.get(DINING)).toBe(40_000);
});

// Bucket

it("makes a bucket, fills it and gives it money from the cushion", async () => {
  openPlan("bucket");
  // The way out is there before the form is.
  expect(screen.getByRole("heading", { name: "New bucket" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Close" })).toBeEnabled();
  expect(await screen.findByRole("button", { name: "Add bucket" })).toBeDisabled();
  type("Name", "Eating out");
  fireEvent.click(await screen.findByRole("button", { name: "Dining" }));
  expect(await screen.findByText("You usually spend $400 by now")).toBeTruthy();
  expect(await screen.findByText("$400")).toBeTruthy();
  press("$10 more");
  press("$10 more");
  press("$10 less");
  expect(screen.getByText("$410")).toBeTruthy();
  fireEvent.click(screen.getByRole("radio", { name: "Coffee" }));
  press("More options");
  type("Description", "Restaurants and delivery");
  press("Add bucket");
  await waitFor(() => expect(h.back).toHaveBeenCalledOnce());
  expect(h.api.createFinanceBudgetBucket).toHaveBeenCalledWith(
    expect.objectContaining({ name: "Eating out", description: "Restaurants and delivery" }),
  );
  expect(h.api.updateFinanceBudgetBucket).toHaveBeenCalledWith(
    "made",
    expect.objectContaining({ categoryIds: [DINING], expectedVersion: 4 }),
  );
  expect(lines()).toEqual([
    ["Groceries", "spending", 600],
    ["Coffee", "spending", 200],
    ["Trip", "savings", 500],
    ["Dining", "spending", 410],
    ["Reserve", "buffer", 1290],
  ]);
  expect(h.api.setAppearance).toHaveBeenCalled();
  expect(h.success).toHaveBeenCalledWith("Eating out added", { id: "toast" });
});

it("changes this month's budget, never the one from a month that is over", async () => {
  h.api.getFinanceBudget?.mockResolvedValue({ data: { ...plan, effectiveFrom: "2026-11" } });
  openPlan("bucket");
  fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "Eating out" } });
  fireEvent.click(await screen.findByRole("button", { name: "Dining" }));
  await screen.findByRole("adjustable", { name: "A month" });
  press("$10 more");
  press("Add bucket");
  await waitFor(() => expect(h.back).toHaveBeenCalledOnce());
  expect(h.api.reviseFinanceBudget).toHaveBeenCalledWith(
    expect.objectContaining({ effectiveFrom: "2026-12" }),
  );
});

it("leaves the budget alone until an amount is chosen, and can choose nothing", async () => {
  // All of it is spoken for, and the cents round apart.
  const allocations = [{ ...plan.allocations[2], amount: 20.6 }];
  h.api.getFinanceBudget?.mockResolvedValue({ data: { ...plan, allocations } });
  const open = async () => {
    openPlan("bucket");
    fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "Eating out" } });
    fireEvent.click(await screen.findByRole("button", { name: "Dining" }));
    await screen.findByRole("adjustable", { name: "A month" });
  };
  await open();
  press("Add bucket");
  await waitFor(() => expect(h.success).toHaveBeenCalledWith("Eating out added", { id: "toast" }));
  expect(h.api.reviseFinanceBudget).not.toHaveBeenCalled();
  cleanup();
  h.success.mockClear();
  await open();
  press("$10 less");
  press("$10 less");
  press("Add bucket");
  await waitFor(() => expect(h.success).toHaveBeenCalledWith("Eating out added", { id: "toast" }));
  expect(lines()).toEqual([["Cushion", "buffer", 20.6]]);
});

it("lets the page scroll over a bar, and keeps the amount when a scroll takes the finger", async () => {
  openPlan("edit");
  await screen.findByRole("adjustable", { name: "Dining" });
  press("Lay out Dining");
  for (const finger of [
    [12, 40],
    [6, 0],
  ] as [number, number][]) {
    h.finger = finger;
    press("Drag Dining");
    expect(screen.getByText("$1,200")).toBeTruthy();
  }
  h.finger = [20, 5];
  press("Drag Dining");
  expect(screen.queryByText("$1,200")).toBeNull();
  press("Scroll away from Dining");
  expect(screen.getByText("$1,200")).toBeTruthy();
});

it("says which part of a new bucket was not saved", async () => {
  h.api.reviseFinanceBudget?.mockRejectedValue(new Error("offline"));
  openPlan("bucket");
  fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "Coffee runs" } });
  fireEvent.click(await screen.findByRole("button", { name: "Coffee" }));
  // Moving a category out of another bucket is said before it happens.
  expect(await screen.findByText("Coffee moves here from Food.")).toBeTruthy();
  await screen.findByRole("adjustable", { name: "A month" });
  press("$10 more");
  press("Add bucket");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(expect.stringContaining("isn’t in your budget yet"), {
      id: "toast",
    }),
  );
  cleanup();
  vi.mocked(h.back).mockClear();
  h.api.updateFinanceBudgetBucket?.mockRejectedValue(new Error("offline"));
  openPlan("bucket");
  fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "Coffee runs" } });
  fireEvent.click(await screen.findByRole("button", { name: "Coffee" }));
  press("Add bucket");
  await waitFor(() =>
    expect(h.error).toHaveBeenLastCalledWith(
      "Bucket added, but not its categories. Open it to choose them.",
      { id: "toast" },
    ),
  );
  cleanup();
  h.api.createFinanceBudgetBucket?.mockRejectedValue(new Error("offline"));
  openPlan("bucket");
  fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "Coffee runs" } });
  h.back.mockClear();
  press("Add bucket");
  await waitFor(() =>
    expect(h.error).toHaveBeenLastCalledWith(expect.stringMatching(/^Couldn’t confirm the save/), {
      id: "toast",
    }),
  );
  expect(h.back).not.toHaveBeenCalled();
});

it("offers no amount without a budget to take it from", async () => {
  h.api.getFinanceBudget?.mockResolvedValue({ data: null });
  h.api.createFinanceBudgetBucket?.mockResolvedValue({ status: "needs_input" });
  openPlan("bucket");
  fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "Fun" } });
  fireEvent.click(await screen.findByRole("button", { name: "Dining" }));
  expect(await screen.findByText("Make a budget to give this an amount.")).toBeTruthy();
  expect(screen.queryByRole("adjustable")).toBeNull();
  press("Add bucket");
  await waitFor(() => expect(h.info).toHaveBeenCalled());
});

// Category

const openCategory = async (onCreated = vi.fn()) => {
  mount(<CategoryCreate categories={categories as never} onCreated={onCreated} />);
  press(/^New category/);
  await screen.findByLabelText("New category name");
  return onCreated;
};
const pastCharge = (id: string) => ({
  id,
  merchant: "Pottery studio",
  date: "2026-12-01",
  amount: 40,
  currencyCode: "USD",
  direction: "expense",
  pending: false,
  editRevision: 1,
  updatedAt: "2026-12-01T00:00:00Z",
});

it("makes a category, puts it in a bucket and moves the charges the person kept", async () => {
  h.api.listFinanceTransactions?.mockResolvedValue({
    items: [pastCharge("a"), pastCharge("b"), { ...pastCharge("c"), pending: true }],
    nextCursor: null,
  });
  const onCreated = await openCategory();
  type("New category name", "Pottery");
  type("Description", "Classes and clay");
  fireEvent.click(await screen.findByRole("button", { name: /^Bucket/ }));
  press("Food");
  fireEvent.click(await screen.findByRole("button", { name: /^Move past charges/ }));
  expect(screen.getByText("2 look like this")).toBeTruthy();
  fireEvent.click(screen.getAllByRole("button", { name: /^Leave out Pottery studio/ })[1] as never);
  expect(screen.getByText("1 chosen")).toBeTruthy();
  press(/^Move Pottery studio/);
  fireEvent.click(screen.getAllByRole("button", { name: /^Leave out Pottery studio/ })[1] as never);
  press("Add category");
  await waitFor(() => expect(onCreated).toHaveBeenCalledWith(category(NEW, "Pottery")));
  expect(h.api.updateFinanceBudgetBucket).toHaveBeenCalledWith(
    FOOD,
    expect.objectContaining({ categoryIds: [GROCERIES, COFFEE, NEW] }),
  );
  const { decisions } = h.api.applyFinanceCategorizations?.mock.lastCall?.[0] ?? {};
  expect(decisions).toEqual([
    expect.objectContaining({ transactionId: "a", categoryId: NEW, learnMerchant: "never" }),
  ]);
  expect(screen.queryByLabelText("New category name")).toBeNull();
});

it("selects a category that already exists, and keeps the form after a failure", async () => {
  const onCreated = await openCategory();
  type("New category name", " dining ");
  press("Add category");
  expect(onCreated).toHaveBeenCalledWith(categories[1]);
  expect(h.api.createFinanceCategory).not.toHaveBeenCalled();
  cleanup();
  h.api.createFinanceCategory?.mockRejectedValue(new Error("offline"));
  await openCategory();
  type("New category name", "Pottery");
  press("Add category");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(expect.stringContaining("will not create a duplicate"), {
      id: "toast",
    }),
  );
  press("Close");
  expect(h.alert).toHaveBeenCalledWith("Discard changes?", expect.any(String), expect.any(Array));
  h.alert.mock.lastCall?.[2][1].onPress();
  await waitFor(() => expect(screen.queryByLabelText("New category name")).toBeNull());
  cleanup();
  await openCategory();
  press("Close");
  expect(screen.queryByLabelText("New category name")).toBeNull();
});

it("says when a new category did not reach its bucket", async () => {
  h.api.updateFinanceBudgetBucket?.mockRejectedValue(new Error("offline"));
  await openCategory();
  type("New category name", "Pottery");
  fireEvent.click(await screen.findByRole("button", { name: /^Bucket/ }));
  press("Food");
  press("Add category");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Pottery added, but not to Food.", { id: "toast" }),
  );
});

// Bill

const charge = (id: string, date: string, amount: number, extra = {}) => ({
  id,
  accountId: "checking",
  merchant: "CITY ELECTRIC",
  merchantId: null,
  amount,
  currencyCode: "USD",
  direction: "expense",
  pending: false,
  date,
  ...extra,
});
const power = [
  charge("nov", "2026-11-24", 84),
  charge("oct", "2026-10-24", 79),
  charge("cafe", "2026-12-20", 5, { merchant: "Corner Coffee" }),
];
const addBill = async () => {
  await screen.findByText(/^Found|^I couldn’t read its/);
  press("Add bill");
};
const openBill = async () => {
  h.params = { view: "add-bill" };
  mount(<FinanceCashflowRoute />);
  fireEvent.click(await screen.findByRole("button", { name: /^City Electric/ }));
};

it("adds a bill from real charges and saves that its amount changes", async () => {
  h.api.listFinanceTransactions?.mockResolvedValue({ items: power, nextCursor: null });
  await openBill();
  expect(screen.getByText("$84")).toBeTruthy();
  expect(screen.getByText("on the 24th")).toBeTruthy();
  await screen.findByText(/^Found 2 charges in the last year/);
  expect(screen.getByText("Checking")).toBeTruthy();
  expect(
    screen.getByRole("image", {
      name: "Jul nothing, Aug nothing, Sep nothing, Oct $79, Nov $84, Dec nothing",
    }),
  ).toBeTruthy();
  press("Add bill");
  await waitFor(() => expect(h.back).toHaveBeenCalledOnce());
  expect(h.api.addFinanceSetupBill).toHaveBeenCalledWith({
    idempotencyKey: expect.any(String),
    transactionId: "nov",
    cadence: "monthly",
  });
  expect(h.api.confirmFinanceRecurringSchedule).toHaveBeenCalledWith(
    expect.objectContaining({
      amountBasis: "variable",
      amountCents: 8400,
      anchorLocalDate: "2026-12-24",
      timezone: "America/New_York",
    }),
  );
  const { action } = h.success.mock.lastCall?.[1] ?? {};
  action.onClick();
  await waitFor(() =>
    expect(h.success).toHaveBeenLastCalledWith("Electric is no longer a bill", { id: "toast" }),
  );
  // Saving how exact it is raised the bill's revision after it was added.
  expect(h.api.updateFinanceRecurringObligation).toHaveBeenCalledWith("bill", {
    expectedRevision: 2,
    status: "cancelled",
  });
});

it("counts every charge the shop made, not only the ones the search found first", async () => {
  const old = charge("sep", "2026-09-24", 81);
  h.api.listFinanceTransactions?.mockImplementation(
    async ({ accountId, cursor }: { accountId?: string; cursor?: string }) =>
      !accountId
        ? { items: power, nextCursor: "more" }
        : cursor
          ? { items: [old], nextCursor: null }
          : { items: power, nextCursor: "older" },
  );
  h.params = { view: "add-bill" };
  mount(<FinanceCashflowRoute />);
  // A count from part of the year isn't given.
  fireEvent.click(await screen.findByRole("button", { name: /^City Electric.*Nov 24/ }));
  expect(screen.getByText("Looking through its charges…")).toBeTruthy();
  expect(screen.queryByRole("image")).toBeNull();
  expect(screen.getByRole("button", { name: "Add bill" })).toBeDisabled();
  expect(await screen.findByText(/^Found 3 charges in the last year/)).toBeTruthy();
  expect(screen.getByRole("image", { name: /Sep \$81, Oct \$79, Nov \$84/ })).toBeTruthy();
});

it("says when a shop's earlier charges can't be read, and finds a known shop by its id", async () => {
  const known = power.slice(0, 2).map((item) => ({ ...item, merchantId: "shop" }));
  h.api.listFinanceTransactions?.mockImplementation(
    async ({ accountId }: { accountId?: string }) => {
      if (accountId) throw new Error("offline");
      return { items: known, nextCursor: null };
    },
  );
  await openBill();
  expect(await screen.findByText("I couldn’t read its earlier charges.")).toBeTruthy();
  expect(screen.queryByRole("image")).toBeNull();
  expect(screen.getByRole("button", { name: "Add bill" })).toBeEnabled();
  expect(h.api.listFinanceTransactions).toHaveBeenLastCalledWith(
    expect.objectContaining({ merchantIds: ["shop"], accountId: "checking" }),
  );
});

it("lets the person change how often it repeats and how exact it is", async () => {
  h.api.listFinanceTransactions?.mockResolvedValue({ items: power, nextCursor: null });
  h.api.confirmFinanceRecurringSchedule?.mockRejectedValue(new Error("offline"));
  await openBill();
  press(/^Every month/);
  press("Every 3 months");
  press("Exactly");
  expect(screen.getByText("$84")).toBeTruthy();
  await addBill();
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith(
      "Added Electric. I couldn’t save that it’s exactly this much.",
      expect.anything(),
    ),
  );
  expect(h.api.addFinanceSetupBill).toHaveBeenCalledWith(
    expect.objectContaining({ cadence: "quarterly" }),
  );
});

it("retries an unconfirmed bill as the same request, and says why there is nothing to pick", async () => {
  h.api.listFinanceTransactions?.mockResolvedValue({ items: power, nextCursor: null });
  h.api.addFinanceSetupBill?.mockRejectedValue(new Error("offline"));
  await openBill();
  await addBill();
  await waitFor(() => expect(h.error).toHaveBeenCalledTimes(1));
  press("Add bill");
  await waitFor(() => expect(h.error).toHaveBeenCalledTimes(2));
  const keys = h.api.addFinanceSetupBill?.mock.calls.map(([input]) => input.idempotencyKey);
  expect(keys?.[1]).toBe(keys?.[0]);
  h.api.listFinanceTransactions?.mockResolvedValue({ items: [], nextCursor: null });
  type("Bill", "Water");
  expect(await screen.findByText("No charge in the last year says “Water”.")).toBeTruthy();
  h.api.listFinanceTransactions?.mockRejectedValue(new Error("offline"));
  type("Bill", "Gas");
  expect(await screen.findByText(/^I couldn’t read your charges/)).toBeTruthy();
});

it("groups a shop's charges whatever they cost, and draws only months that had one", () => {
  const matches = billMatches(
    [
      ...power,
      charge("x", "2026-12-01", 9, { accountId: "manual" }),
      charge("y", "2026-12-01", 9, { pending: true }),
    ] as never,
    new Set(["checking"]),
  );
  expect(matches.map(({ name, charges }) => [name, charges.length])).toEqual([
    ["Corner Coffee", 1],
    ["City Electric", 2],
  ]);
  expect(billMonths(matches[1]?.charges ?? [], "2027-01-02").map((item) => item.label)).toEqual([
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
    "Jan",
  ]);
  expect(onDay("monthly", "2026-12-01")).toBe("on the 1st");
  expect(onDay("monthly", "2026-12-12")).toBe("on the 12th");
  expect(onDay("monthly", "2026-12-22")).toBe("on the 22nd");
  expect(onDay("monthly", "2026-12-03")).toBe("on the 3rd");
  expect(onDay("yearly", "2026-12-03")).toBe("next Dec 3");
  expect(onDay("yearly", null)).toBeUndefined();
});

it.each([
  ["edit", "Budget"],
  ["bucket", "New bucket"],
])("keeps the title and the way out while %s waits, or can't be read", async (view, title) => {
  h.api.getFinanceBudget?.mockReturnValue(new Promise(() => undefined));
  h.api.listFinanceBudgetBuckets?.mockReturnValue(new Promise(() => undefined));
  openPlan(view);
  expect(screen.getAllByRole("heading").map((node) => node.textContent)).toEqual([title]);
  press("Close");
  expect(h.back).toHaveBeenCalledOnce();
});

it("keeps the way out of a new bill when no bank is linked", async () => {
  h.api.listFinanceAccounts?.mockResolvedValue({ accounts: [] });
  h.params = { view: "add-bill" };
  mount(<FinanceCashflowRoute />);
  expect(await screen.findByText("Link a bank or card first")).toBeTruthy();
  expect(screen.getByRole("heading", { name: "New bill" })).toBeTruthy();
  press("Close");
  expect(h.back).toHaveBeenCalledOnce();
});

// Failures, and saves that finish after the page is gone

const addedBill = {
  restored: false,
  bill: {
    id: "bill",
    revision: 1,
    name: "Electric",
    accountId: "checking",
    amountCents: 8400,
    currencyCode: "USD",
    cadence: "monthly",
    nextDate: "2026-12-24",
  },
};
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
const refused = (message: string, status = 422) =>
  new ApiClientError({ code: "invalid_request", message, status });
/** The page is gone, so nothing may be said on whatever the person is looking at now. */
const saysNothing = async () => {
  await waitFor(() => expect(h.dismiss).toHaveBeenCalledWith("toast"));
  expect(h.success).not.toHaveBeenCalled();
  expect(h.error).not.toHaveBeenCalled();
  expect(h.back).not.toHaveBeenCalled();
  h.dismiss.mockClear();
};

it("starts a new request after a bill was refused, with the server's reason", async () => {
  h.api.listFinanceTransactions?.mockResolvedValue({ items: power, nextCursor: null });
  h.api.addFinanceSetupBill?.mockRejectedValue(refused("That charge was refunded."));
  await openBill();
  await addBill();
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Not added. That charge was refunded.", { id: "toast" }),
  );
  await addBill();
  await waitFor(() => expect(h.api.addFinanceSetupBill).toHaveBeenCalledTimes(2));
  const keys = h.api.addFinanceSetupBill?.mock.calls.map(([input]) => input.idempotencyKey);
  expect(keys?.[1]).not.toBe(keys?.[0]);
  expect(h.back).not.toHaveBeenCalled();
});

it("says nothing about a bill once its page is gone", async () => {
  h.api.listFinanceTransactions?.mockResolvedValue({ items: power, nextCursor: null });
  for (const finish of ["answer", "refuse"] as const) {
    const request = held();
    h.api.addFinanceSetupBill?.mockReturnValue(request.promise);
    await openBill();
    await addBill();
    cleanup();
    if (finish === "answer") request.answer(addedBill);
    else request.refuse(new Error("offline"));
    await saysNothing();
  }
});

it("records how exact a restored bill is only when that is new", async () => {
  h.api.listFinanceTransactions?.mockResolvedValue({ items: power, nextCursor: null });
  h.api.addFinanceSetupBill?.mockResolvedValue({ ...addedBill, restored: true });
  const schedule = (id: string, amountBasis: string, supersedesId: string | null) => ({
    id,
    amountBasis,
    supersedesId,
    source: { kind: "obligation", id: "bill" },
  });
  h.api.listFinanceRecurringSchedules?.mockResolvedValue([
    schedule("old", "fixed", null),
    schedule("now", "variable", "old"),
    { ...schedule("pay", "fixed", null), source: { kind: "income", id: "bill" } },
  ]);
  await openBill();
  await addBill();
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Brought back Electric", expect.anything()),
  );
  expect(h.api.confirmFinanceRecurringSchedule).not.toHaveBeenCalled();
  cleanup();
  h.success.mockClear();
  await openBill();
  press("Exactly");
  await addBill();
  await waitFor(() => expect(h.success).toHaveBeenCalled());
  // The one in use is replaced, never the one it had already replaced.
  expect(h.api.confirmFinanceRecurringSchedule).toHaveBeenCalledWith(
    expect.objectContaining({ amountBasis: "fixed", supersedesId: "now" }),
  );
});

it.each([
  ["no next date", { nextDate: null }],
  ["no currency", { currencyCode: null }],
  ["no steady rhythm", { cadence: "irregular" }],
])("adds a bill with %s without claiming its amount was saved", async (_, missing) => {
  h.api.listFinanceTransactions?.mockResolvedValue({ items: power, nextCursor: null });
  h.api.addFinanceSetupBill?.mockResolvedValue({
    ...addedBill,
    bill: { ...addedBill.bill, ...missing },
  });
  await openBill();
  await addBill();
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith(
      "Added Electric. I couldn’t save that the amount changes.",
      expect.anything(),
    ),
  );
  expect(h.api.confirmFinanceRecurringSchedule).not.toHaveBeenCalled();
});

it("says what became of undoing a bill", async () => {
  h.api.listFinanceTransactions?.mockResolvedValue({ items: power, nextCursor: null });
  await openBill();
  await addBill();
  await waitFor(() => expect(h.success).toHaveBeenCalled());
  const undo = h.success.mock.lastCall?.[1].action.onClick;
  h.api.listFinanceRecurringObligations?.mockResolvedValue([]);
  h.api.updateFinanceRecurringObligation?.mockResolvedValue({ status: "needs_input" });
  undo();
  await waitFor(() =>
    expect(h.error).toHaveBeenLastCalledWith("Not undone. It needs your review in Finances.", {
      id: "toast",
    }),
  );
  // A bill that can't be found again is cancelled at the version that was added.
  expect(h.api.updateFinanceRecurringObligation).toHaveBeenLastCalledWith("bill", {
    expectedRevision: 1,
    status: "cancelled",
  });
  h.api.updateFinanceRecurringObligation?.mockRejectedValue(refused("It was already paid."));
  undo();
  await waitFor(() =>
    expect(h.error).toHaveBeenLastCalledWith("Not undone. It was already paid.", { id: "toast" }),
  );
  h.api.updateFinanceRecurringObligation?.mockRejectedValue(new Error("offline"));
  undo();
  await waitFor(() =>
    expect(h.error).toHaveBeenLastCalledWith(expect.stringMatching(/^Couldn’t confirm it was/), {
      id: "toast",
    }),
  );
});

it("writes one uneven charge with its cents, and says when there are none at all", async () => {
  const one = charge("gym", "2026-11-03", 24.5, { merchant: "City Electric" });
  h.api.listFinanceTransactions?.mockResolvedValue({ items: [one], nextCursor: null });
  await openBill();
  expect(await screen.findByText("Found one charge, on Nov 3.")).toBeTruthy();
  expect(screen.getByText("$24.50")).toBeTruthy();
  press("About");
  expect(screen.queryByText("$24.50")).toBeNull();
  cleanup();
  h.api.listFinanceTransactions?.mockResolvedValue({ items: [], nextCursor: null });
  h.params = { view: "add-bill" };
  mount(<FinanceCashflowRoute />);
  expect(await screen.findByText("No settled charges yet.")).toBeTruthy();
});

const nameBucket = async (name: string, chip: string) => {
  openPlan("bucket");
  fireEvent.change(await screen.findByLabelText("Name"), { target: { value: name } });
  fireEvent.click(await screen.findByRole("button", { name: chip }));
};

it("says nothing about a bucket once its page is gone", async () => {
  const made = taxonomy([bucket("made", "Eating out", [])]).taxonomy;
  const creating = held();
  h.api.createFinanceBudgetBucket?.mockReturnValueOnce(creating.promise);
  await nameBucket("Eating out", "Dining");
  press("Add bucket");
  cleanup();
  creating.answer(made);
  await saysNothing();
  const revising = held();
  h.api.reviseFinanceBudget?.mockReturnValue(revising.promise);
  await nameBucket("Eating out", "Dining");
  await screen.findByRole("adjustable", { name: "A month" });
  press("$10 more");
  press("Add bucket");
  await waitFor(() => expect(h.api.reviseFinanceBudget).toHaveBeenCalled());
  cleanup();
  revising.refuse(new Error("offline"));
  await saysNothing();
});

it("tries a refused bucket again as a new request, an unconfirmed one as the same", async () => {
  await nameBucket("Eating out", "Dining");
  const keys = () =>
    h.api.createFinanceBudgetBucket?.mock.calls.map(([input]) => input.idempotencyKey) ?? [];
  const attempt = async (error: Error, count: number) => {
    h.api.createFinanceBudgetBucket?.mockRejectedValue(error);
    press("Add bucket");
    await waitFor(() => expect(h.error).toHaveBeenCalledTimes(count));
    await waitFor(() => expect(screen.getByRole("button", { name: "Add bucket" })).toBeEnabled());
  };
  await attempt(new Error("offline"), 1);
  await attempt(refused("No."), 2);
  await attempt(refused("No."), 3);
  expect(keys()[1]).toBe(keys()[0]);
  expect(keys()[2]).not.toBe(keys()[1]);
});

it("gives a bucket nothing when every dollar has a job, and all that is left at most", async () => {
  const budget = (cushion: number) =>
    h.api.getFinanceBudget?.mockResolvedValue({
      data: {
        ...plan,
        allocations: [
          ...plan.allocations.slice(0, 2),
          ...(cushion ? [{ key: "Reserve", kind: "buffer", amount: cushion }] : []),
        ],
      },
    });
  budget(0);
  await nameBucket("Eating out", "Dining");
  expect(await screen.findByText(/^Every dollar in your budget already has a job/)).toBeTruthy();
  expect(screen.queryByRole("adjustable")).toBeNull();
  cleanup();
  budget(15);
  await nameBucket("Eating out", "Dining");
  await screen.findByRole("adjustable", { name: "A month" });
  press("$10 more");
  press("$10 more");
  expect(screen.getByText("That’s all the money without another job.")).toBeTruthy();
  expect(screen.getByRole("button", { name: "$10 more" })).toBeDisabled();
  press("Add bucket");
  await waitFor(() => expect(h.back).toHaveBeenCalled());
  // The whole cushion went into it, so there is no empty one left behind.
  expect(lines()).toEqual([
    ["Groceries", "spending", 600],
    ["Coffee", "spending", 200],
    ["Dining", "spending", 15],
  ]);
});

it("splits a bucket's amount over its categories to the cent", () => {
  const line = (categoryId: string, amount: number) =>
    ({ key: categoryId, kind: "spending", categoryId, amount }) as const;
  const budget = {
    allocations: [line("a", 10), line("b", 20), { key: "Spare", kind: "buffer", amount: 5 }],
  } as unknown as FinanceBudgetVersion;
  const both = [
    { id: "a", name: "A" },
    { id: "b", name: "B" },
  ];
  expect(withBucketAmount(budget, both, 3100)?.map(({ amount }) => amount)).toEqual([
    10.33, 20.67, 4,
  ]);
  expect(withBucketAmount(budget, both, 0)?.map(({ key, amount }) => [key, amount])).toEqual([
    ["Spare", 35],
  ]);
  expect(withBucketAmount(budget, both, 3501)).toBeNull();
  expect(withBucketAmount(budget, both, -1)).toBeNull();
  expect(withBucketAmount(budget, [], 0)).toBeNull();
});

it("calls a budget used only when the server says that version is", async () => {
  const api = (data: object | null, ready = true) => ({
    getFinanceBudget: vi.fn().mockResolvedValue({ data, approvalReadiness: { ready } }),
    approveFinanceBudget: vi.fn().mockResolvedValue({ data: { ...plan, status: "active" } }),
  });
  const use = (value: ReturnType<typeof api>) => approveBudget(value as never, plan, "key");
  const active = api(plan);
  expect(await use(active)).toBe(true);
  expect(active.approveFinanceBudget).not.toHaveBeenCalled();
  expect(await use(api({ ...plan, id: "newer" }))).toBe(false);
  expect(await use(api(null))).toBe(false);
  const blocked = api({ ...plan, status: "proposed" }, false);
  expect(await use(blocked)).toBe(false);
  expect(blocked.approveFinanceBudget).not.toHaveBeenCalled();
  expect(await use(api({ ...plan, status: "proposed" }))).toBe(true);
});

it("explains a refused category, and adds nothing twice while one is being added", async () => {
  const request = held();
  h.api.createFinanceCategory?.mockReturnValue(request.promise);
  await openCategory();
  type("New category name", "Pottery");
  press("Add category");
  expect(screen.getByRole("button", { name: "Add category" })).toBeDisabled();
  press("Add category");
  request.refuse(refused("Too long."));
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Couldn’t add this category. Check the name and try again.",
      { id: "toast" },
    ),
  );
  expect(h.api.createFinanceCategory).toHaveBeenCalledOnce();
  expect(screen.getByLabelText("New category name")).toHaveValue("Pottery");
});

it("closes the past charges again without moving any", async () => {
  h.api.listFinanceTransactions?.mockResolvedValue({ items: [pastCharge("a")], nextCursor: null });
  const onCreated = await openCategory();
  type("New category name", "Pottery");
  fireEvent.click(await screen.findByRole("button", { name: /^Move past charges/ }));
  expect(screen.getByText("1 looks like this")).toBeTruthy();
  press(/^Move past charges/);
  expect(screen.queryByRole("button", { name: /^Leave out/ })).toBeNull();
  press("Add category");
  await waitFor(() => expect(onCreated).toHaveBeenCalled());
  expect(h.api.applyFinanceCategorizations).not.toHaveBeenCalled();
});

it("puts what is spent most first, and the rest behind More", async () => {
  const many = Array.from({ length: 9 }, (_, index) =>
    category(`31000000-0000-4000-8000-00000000000${index}`, `Kind ${index}`),
  );
  h.api.getFinanceCategories?.mockResolvedValue([...many, category(DINING, "Dining")]);
  openPlan("bucket");
  await waitFor(() =>
    expect(screen.getAllByRole("button", { name: /^(Kind|Dining)/ })[0]).toHaveTextContent(
      "Dining",
    ),
  );
  expect(screen.queryByRole("button", { name: "Kind 8" })).toBeNull();
  press("More");
  press("Kind 8");
  expect(screen.queryByRole("button", { name: "More" })).toBeNull();
  // Taken out again, it leaves nothing to give an amount to.
  expect(await screen.findByText("A month")).toBeTruthy();
  press("Kind 8");
  expect(screen.queryByText("A month")).toBeNull();
});
