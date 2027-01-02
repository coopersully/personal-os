// @vitest-environment jsdom
import type {
  FinanceAccountList,
  FinanceBalanceHistory,
  FinanceBudgetStatus,
  FinanceBudgetVersion,
  FinanceRecurringOccurrence,
  FinanceSpendingDashboard,
} from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren, ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { HeaderPage } from "../../components/header-page";
import { Picture, type PictureProps } from "../../components/picture";
import { picturePalette } from "../../components/picture-palette";
import { FinanceAccountsScreen } from "./accounts";
import { CashBlocks, NetWorthLayers } from "./accounts-picture";
import { FinanceBudgetCategoryScreen } from "./budget-category";
import { BudgetOverview } from "./budget-overview";
import { categoryPicture } from "./budget-picture";
import { Conversation } from "./conversation";
import { bandTargets } from "./money-pictures";
import { cashPicture, netWorthPicture } from "./net-worth";
import { onboardingFixture } from "./onboarding-fixture";
import { FinancePlanScreen } from "./plan";
import { PaycheckStream } from "./plan-picture";
import { cashflowPicture, planPicture } from "./plan-summary";
import { FinanceSpendingScreen } from "./spending";
import { BucketTile, SpendingClimb, SpendingWater } from "./spending-picture";
import { SpendingBuckets, SpendingShops, spendingPicture } from "./spending-summary";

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
const h = vi.hoisted(() => ({
  toast: Object.assign(vi.fn(), {
    loading: vi.fn(() => "toast"),
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    dismiss: vi.fn(),
  }),
  link: vi.fn(),
  window: { width: 390, height: 844, fontScale: 1, scale: 3 },
  canLink: true,
  timezone: "America/New_York" as string | undefined,
  params: {} as Record<string, string>,
  router: { navigate: vi.fn(), push: vi.fn(), setParams: vi.fn(), back: vi.fn() },
  api: {} as Record<string, ReturnType<typeof vi.fn>>,
  page: undefined as HeaderPage | undefined,
}));
vi.mock("../../components/header-page", () => ({
  useWorkspaceHeader: (page: HeaderPage) => {
    h.page = page;
  },
}));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Platform: { OS: "ios" },
  useWindowDimensions: () => h.window,
  Alert: { alert: vi.fn() },
  AppState: { currentState: "active", addEventListener: () => ({ remove: vi.fn() }) },
}));
vi.mock("react-native-svg", () => ({
  default: "svg",
  Circle: "circle",
  ClipPath: "clipPath",
  Defs: "defs",
  G: "g",
  Line: "line",
  LinearGradient: "linearGradient",
  Path: "path",
  RadialGradient: "radialGradient",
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
  Screen: ({ children }: PropsWithChildren) => <main>{children}</main>,
}));
vi.mock("../appearance/look-editor", () => ({ LookRow: () => null }));
vi.mock("./plaid-link", () => ({ canLinkBank: () => h.canLink }));
vi.mock("./bank-link", () => ({
  useBankLink: () => ({ pending: false, start: h.link }),
  ConnectBank: ({ connect }: { connect: boolean }) => (connect ? <p>Loose link</p> : null),
}));
vi.mock("./cashflow", () => ({ FinanceCashflow: () => <p>Cash flow plan</p> }));
vi.mock("./budget-pace", () => ({ BudgetPace: () => null }));
vi.mock("./statement-coverage", () => ({ StatementCoverage: () => null }));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { status: "signedIn", user: { id: "owner", planningTimezone: h.timezone } },
    session: { api: () => h.api, epoch: () => 1 },
  }),
}));

const month = { from: "2026-11-01", through: "2026-11-30" };
const before = { from: "2026-10-01", through: "2026-10-18" };
/** November to the 18th, with an even amount spent each day. */
function dashboard(
  daily = 5000,
  extra: Record<string, unknown> = {},
  scope = month,
  through = "2026-11-18",
) {
  const count = (Date.parse(scope.through) - Date.parse(scope.from)) / 86_400_000 + 1;
  const bins = Array.from({ length: count }, (_, index) => {
    const date = new Date(Date.parse(scope.from) + index * 86_400_000).toISOString().slice(0, 10);
    const future = date > through;
    return {
      date,
      netCents: future ? 0 : daily,
      future,
      coverage: "complete",
      drillDown: { contributionIds: [], transactionIds: [] },
    };
  });
  return {
    referenceRevision: "revision",
    snapshot: {
      scope,
      coverage: "complete",
      bins,
      contributions: [],
      netCents: bins.reduce((sum, bin) => sum + bin.netCents, 0),
    },
    effectiveGrouping: "buckets",
    groups: [
      { id: "food", label: "Food", netCents: 60_000, drillDown: { contributionIds: [] } },
      { id: "fun", label: "Fun", netCents: 30_000, drillDown: { contributionIds: [] } },
    ],
    excludedUncategorizedCents: 0,
    transactions: [],
    source: { freshness: "current" },
    currency: { unsupported: [] },
    ...extra,
  } as unknown as FinanceSpendingDashboard;
}
const budget = (extra: Record<string, unknown> = {}) => ({
  monthlyBudget: {
    state: "qualified",
    month: "2026-11",
    coverage: "complete",
    period: month,
    totals: { budgetCents: 320_000, usedCents: 90_000 },
    groups: [
      { groupId: "food", budgetCents: 80_000, usedCents: 60_000 },
      { groupId: "fun", budgetCents: 31_000, usedCents: 30_000 },
    ],
    ...extra,
  },
});
type SpendingInput = Parameters<typeof spendingPicture>[0];
const spendingWords = (input: Partial<SpendingInput>): PictureProps =>
  spendingPicture({
    dashboard: dashboard(),
    previous: undefined,
    compared: undefined,
    period: "month",
    groupId: null,
    today: "2026-11-18",
    state: "loading",
    ...input,
  });
const compared = (input: Partial<SpendingInput> = {}) =>
  spendingWords({
    previous: dashboard(6000, {}, before),
    compared: before,
    ...input,
  });
const show = (picture: PictureProps) => {
  cleanup();
  return render(<Picture {...picture} />).container;
};

function mount(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
/** Taps a row of the header's "…" menu. */
const menu = (label: string) =>
  act(async () => {
    const row = h.page?.menu?.find((item) => item.label === label);
    if (!row) throw new Error(`No ${label} in ${h.page?.menu?.map((item) => item.label)}`);
    row.onPress();
  });
const heading = (name: string | RegExp) => screen.findByRole("heading", { name });

const account = (value: Record<string, unknown>) => ({
  id: "checking",
  name: "Everyday checking",
  institution: "Example bank",
  currencyCode: "USD",
  balance: 4000,
  includeInPlanning: true,
  kind: "cash",
  provider: "manual",
  ownershipType: "individual",
  ownershipShare: 1,
  synchronization: { state: "current", lastSuccessAt: null },
  status: "manual",
  accountMask: null,
  ...value,
});
const checking = account({});
const savings = account({ id: "savings", name: "Rainy day", balance: 2000 });
const brokerage = account({ id: "broker", name: "Brokerage", kind: "investment", balance: 9000 });
const card = account({ id: "card", name: "Travel card", kind: "debt", balance: 1500 });
const dropped = account({
  id: "dropped",
  name: "Closing A",
  provider: "plaid",
  balance: null,
  status: "needs_reauth",
  synchronization: {
    failureCode: "plaid_account_missing_from_item",
    recovery: "reconnect",
    state: "blocked",
  },
});
const accountList = (accounts: unknown[]) =>
  ({
    accounts,
    totals: {},
    accountSemantics: {
      possibleDuplicateGroups: [],
      unresolvedOwnershipAccountIds: [],
      excludedAccountIds: [],
      trustworthy: true,
    },
  }) as unknown as FinanceAccountList;

const plan = {
  status: "active",
  effectiveFrom: "2026-10",
  allocatedTotal: 4000,
  balanceDelta: 0,
  version: 2,
  rationale: "Bills are covered first.",
  allocations: [
    { key: "rent", kind: "spending", group: "fixed", amount: 1500, description: "Rent" },
    { key: "food", kind: "spending", group: "flexible", amount: 500, description: "Food" },
    { key: "trip", kind: "goal", amount: 2000, description: "Trip" },
  ],
  resources: [{ key: "pay", kind: "income", amount: 4000, description: "Paychecks" }],
  assumptions: [],
} as unknown as FinanceBudgetVersion;

const expected = (kind: string, cents: number | null, extra: Record<string, unknown> = {}) =>
  ({
    source: { kind, id: kind },
    inCurrentSchedule: true,
    matchState: "expected",
    localDate: "2026-11-20",
    currencyCode: "USD",
    remainingExpectedCents: cents,
    ...extra,
  }) as unknown as FinanceRecurringOccurrence;

const status = (value: Record<string, unknown> = {}, category = "Dining") =>
  ({
    budget: { id: category, category, limit: 300, month: "2026-11" },
    spent: 100,
    remaining: 200,
    evidence: { through: "2026-11-18", coverage: "complete", unsupportedCurrencies: [] },
    ...value,
  }) as unknown as FinanceBudgetStatus;

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-18T17:00:00Z"));
  h.params = {};
  h.canLink = true;
  h.timezone = "America/New_York";
  h.api = {
    getFinanceOnboarding: vi.fn().mockResolvedValue(onboardingFixture()),
    getWorkspaceSettings: vi.fn(async (workspace: string) => ({
      workspace,
      revision: 1,
      preferences: workspace === "calendar" ? { weekStartsOn: "sunday" } : {},
    })),
    getFinanceSpending: vi.fn(async ({ scope }: { scope: { from: string; through: string } }) =>
      scope.from === month.from ? dashboard() : dashboard(6000, {}, scope),
    ),
    listFinanceSpendingTransactions: vi
      .fn()
      .mockResolvedValue({ items: [], nextCursor: null, netCents: 60_000 }),
    listFinanceTransactions: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
    listFinanceAccounts: vi
      .fn()
      .mockResolvedValue(accountList([checking, savings, brokerage, card])),
    getFinanceBudget: vi.fn().mockResolvedValue({ data: plan }),
    getFinanceBudgetStatus: vi.fn().mockResolvedValue([]),
    listFinanceRecurringOccurrences: vi.fn().mockResolvedValue({
      occurrences: [expected("income", 250_000), expected("obligation", 4000)],
      unavailableSources: [],
    }),
    getFinancePayday: vi.fn().mockResolvedValue({ nextPayday: "2026-11-27" }),
    listFinanceGoals: vi.fn().mockResolvedValue({ outcome: "completed", data: [] }),
    getFinanceCategories: vi.fn().mockResolvedValue([]),
    listAppearances: vi.fn().mockResolvedValue([]),
  };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

// Spending

it("compares the month so far with the same days last month", () => {
  const picture = compared();
  expect(picture.title).toBe("$180 less than last month by now");
  expect(picture.detail).toBe("$900 spent so far");
  expect(picture.palette).toBe(picturePalette.spending);
  const art = show(picture);
  expect(art.textContent).toContain("Last month by Oct 18");
  expect(
    screen.getByRole("image", { name: /^\$900 so far\. Last month by Oct 18.*, \$1,080$/ }),
  ).toBeTruthy();
  expect(compared({ previous: dashboard(5000, {}, before) }).title).toBe(
    "The same as last month by now",
  );
  expect(compared({ previous: dashboard(100, {}, before) })).toMatchObject({
    title: "$882 more than last month by now",
    palette: picturePalette.spending,
  });
});

it("draws the days adding up when there is nothing complete to compare", () => {
  const partial = dashboard(5000, {
    source: { freshness: "stale" },
    currency: { unsupported: ["EUR"] },
  });
  const picture = compared({ dashboard: partial });
  expect(picture.title).toBe("$900 spent in November");
  expect(picture.detail).toBe(
    "Some spending is still missing, so this may be low. Some accounts need an update.",
  );
  expect(show(picture).textContent).toContain("Nov 18");
  expect(show(picture).textContent).not.toContain("Last month");
});

it("measures against the approved budget once all of its spending is in", () => {
  const within = compared({ dashboard: dashboard(5000, budget()) });
  expect(within.detail).toMatch(/\$2,300 left/);
  expect(show(within).textContent).toContain("$900 of $3,200");
  const over = spendingWords({
    dashboard: dashboard(20_000, budget({ totals: { budgetCents: 320_000, usedCents: 360_000 } })),
  });
  expect(over.title).toBe("$400 over your November budget");
  // An incomplete month or another month's budget sets no limit.
  for (const other of [{ coverage: "partial" }, { period: before }])
    expect(spendingWords({ dashboard: dashboard(5000, budget(other)) }).title).toBe(
      "$900 spent in November",
    );
});

it("opens one bucket as its own page", () => {
  const limited = dashboard(5000, budget());
  const food = spendingWords({ dashboard: limited, groupId: "food" });
  expect(food.title).toMatch(/\$200 left/);
  expect(food.detail).toBe("About $15 a day until December");
  expect(show(food).textContent).toContain("$600 of $800");
  // With no limit it is shown as its part of everything spent.
  const open = compared({ groupId: "food" });
  expect(open.title).toBe("$600 spent on Food");
  expect(open.detail).toBe(
    "About two thirds of November’s spending. The same as last month by now.",
  );
  expect(show(open).textContent).toContain("$600, about two thirds");
  // "$600 of $900" would read as a limit.
  expect(show(open).textContent).not.toContain("of $900");
  expect(open.artLabel).toContain("$600, about two thirds of November’s spending");
  const none = spendingWords({
    dashboard: dashboard(0, { groups: [{ id: "food", label: "Food", netCents: 0 }] }),
    groupId: "food",
  });
  expect(none).toMatchObject({ title: "Nothing spent on Food in November yet", art: null });
});

it.each([
  ["today", { from: "2026-11-18", through: "2026-11-18" }, "all of yesterday"],
  ["week", { from: "2026-11-15", through: "2026-11-21" }, "last week by now"],
  ["week", { from: "2026-11-01", through: "2026-11-07" }, "the week before"],
  ["custom", { from: "2026-11-03", through: "2026-11-03" }, "the day before"],
  ["custom", { from: "2026-11-03", through: "2026-11-05" }, "the 3 days before"],
] as const)("names what a %s is compared with", (period, scope, words) => {
  const length = Date.parse(scope.through) - Date.parse(scope.from);
  const earlier = {
    from: new Date(Date.parse(scope.from) - length - 86_400_000).toISOString().slice(0, 10),
    through: new Date(Date.parse(scope.from) - 86_400_000).toISOString().slice(0, 10),
  };
  const input = { dashboard: dashboard(1000, {}, scope), period };
  expect(
    spendingWords({ ...input, previous: dashboard(10, {}, earlier), compared: earlier }).title,
  ).toMatch(new RegExp(`more than ${words}$`));
  expect(spendingWords(input).title).toMatch(
    period === "today" ? /today$/ : period === "week" ? /(this|that) week$/ : /on these dates$/,
  );
});

it("says money came back, and says plainly why there is nothing to draw", () => {
  expect(spendingWords({ dashboard: dashboard(-100) }).title).toBe("$18 came back in November");
  for (const [state, title] of [
    ["loading", "Adding up your spending"],
    ["failed", "I couldn’t load your spending"],
    ["timezone", "I need your timezone first"],
    ["dates", "I need two dates to add up"],
  ] as const)
    expect(spendingWords({ dashboard: undefined, state })).toMatchObject({
      title,
      art: null,
      // Gray only once it is known that there is no answer.
      palette: state === "loading" ? picturePalette.checking : picturePalette.fog,
    });
});

it("fills a tile for each bucket and opens what it was spent on", () => {
  const onOpen = vi.fn();
  const buckets = (value: FinanceSpendingDashboard) => (
    <QueryClientProvider client={new QueryClient()}>
      <SpendingBuckets dashboard={value} {...month} onOpen={onOpen} />
    </QueryClientProvider>
  );
  const view = render(buckets(dashboard(5000, budget())));
  // The fill sits below the words, never behind them.
  const [fill] = screen.getAllByTestId("bucket-fill");
  expect(fill?.textContent).toBe("");
  press("Food, $200 left");
  expect(onOpen).toHaveBeenCalledWith("Food", month.from, month.through, "food");
  expect(screen.getByRole("button", { name: "Fun, $10 left, Almost gone" })).toBeTruthy();
  press("Edit budget buckets");
  expect(h.router.push).toHaveBeenCalledWith({
    pathname: "/finance-budget-plan",
    params: { view: "buckets", month: "2026-11" },
  });
  view.rerender(
    buckets(
      dashboard(5000, {
        ...budget({ coverage: "partial" }),
        effectiveGrouping: "categories",
        excludedUncategorizedCents: 500,
        groups: Array.from({ length: 8 }, (_, index) => ({
          id: `group-${index}`,
          label: `Group ${index}`,
          netCents: 1000,
        })),
      }),
    ),
  );
  expect(screen.getByText("Where it went")).toBeTruthy();
  expect(screen.getAllByRole("button", { name: /^Group/ })).toHaveLength(6);
  press(/Show 2 more/);
  expect(screen.getAllByRole("button", { name: /^Group \d, \$10 · 13%/ })).toHaveLength(8);
  press(/Show fewer/);
  expect(screen.getAllByRole("button", { name: /^Group/ })).toHaveLength(6);
  expect(screen.getByText(/can’t say how much room each one has/)).toBeTruthy();
  expect(screen.getByText(/Uncategorized spending left out/).textContent).toContain("$5.00");
  view.rerender(buckets(dashboard(0, { groups: [] })));
  expect(screen.getByText("No spending in this period.")).toBeTruthy();
});

it("lists an open bucket by shop and adds up the small ones", () => {
  const charges = Array.from({ length: 8 }, (_, index) => ({
    id: `c${index}`,
    transactionId: `t${index}`,
    date: "2026-11-05",
    netCents: 1000 - index,
  }));
  const value = dashboard();
  value.snapshot.contributions = charges as never;
  value.transactions = charges.map((item, index) => ({
    id: item.transactionId,
    merchant: `Shop ${index}`,
  })) as never;
  const reference = { groupId: null, ...month } as never;
  const shops = (reference: never) => (
    <QueryClientProvider client={new QueryClient()}>
      <SpendingShops title="Food" dashboard={value} reference={reference} />
    </QueryClientProvider>
  );
  const view = render(shops(reference));
  expect(screen.getByText("Shop 0")).toBeTruthy();
  expect(screen.getAllByText("1 visit")).toHaveLength(5);
  expect(screen.queryByText("Shop 7")).toBeNull();
  press(/^3 more/);
  expect(screen.getByText("Shop 7")).toBeTruthy();
  press(/^Shop 0/);
  press(/^Nov 5/);
  expect(h.router.push).toHaveBeenCalledWith({
    pathname: "/finance-transaction",
    params: { id: "t0" },
  });
  press(/^Shop 0/);
  expect(screen.queryByRole("button", { name: /^Nov 5/ })).toBeNull();
  value.groups = [
    { id: "food", label: "Food", netCents: 1000, drillDown: { contributionIds: ["c1"] } },
  ] as never;
  view.rerender(shops({ groupId: "food", ...month } as never));
  expect(screen.getByText("Shop 1")).toBeTruthy();
  expect(screen.queryByText("Shop 0")).toBeNull();
  value.snapshot.contributions = [];
  value.snapshot.netCents = 0;
  view.rerender(shops({ groupId: null, ...month } as never));
  expect(screen.getByText("No spending in this period.")).toBeTruthy();
});

it("draws a usual month from three real ones, and never from fewer", () => {
  const two = [dashboard(6000, {}, before), dashboard(9000, {}, before)];
  const usual = compared({ earlier: two });
  expect(usual.title).toBe("$360 under your usual pace");
  expect(show(usual).textContent).toContain("Usual by Nov 18");
  expect(compared({ earlier: [undefined, dashboard(0, {}, before)] }).title).toBe(
    "$180 less than last month by now",
  );
  expect(
    compared({
      earlier: two,
      dashboard: dashboard(20_000, {}, month, month.through),
      today: "2026-12-02",
    }).title,
  ).toMatch(/over your usual pace$/);
});

it("opens Spending on the drawing and keeps everything else in the menu", async () => {
  h.params = { period: "month" };
  mount(<FinanceSpendingScreen />);
  expect(await heading(/under your usual pace$|less than last month by now$/)).toBeTruthy();
  fireEvent.click(await screen.findByRole("button", { name: /^Food/ }));
  expect(await heading("$600 spent on Food")).toBeTruthy();
  expect(h.page?.detail?.title).toBe("Food");
  await menu("Show every charge");
  expect(await screen.findByText(/Spending contribution/)).toBeTruthy();
  await menu("Show shops");
  expect(screen.queryByText(/Spending contribution/)).toBeNull();
  await menu("Edit buckets");
  expect(h.router.push).toHaveBeenLastCalledWith({
    pathname: "/finance-budget-plan",
    params: { view: "buckets" },
  });
  act(() => h.page?.detail?.onBack?.());
  expect(await screen.findByRole("button", { name: /^Food/ })).toBeTruthy();
  expect(h.page?.detail).toBeUndefined();
  await menu("Trends");
  expect(await screen.findByText(/Previous month/)).toBeTruthy();
  act(() => h.page?.detail?.onBack?.());
  await menu("Add transaction");
  expect(h.router.push).toHaveBeenCalledWith("/finance-transaction-edit");
  await menu("Tidy up");
  expect(h.router.setParams).toHaveBeenLastCalledWith({ mode: "Tidy" });
  await menu("Check a statement");
  expect(h.page?.detail?.title).toBe("Statements");
  act(() => h.page?.detail?.onBack?.());
  await menu("All transactions");
  // The list is only its rows until a command in the menu asks for more.
  await menu("Search transactions");
  expect(await screen.findByPlaceholderText("Search transactions")).toBeTruthy();
  await menu("Close search");
  expect(screen.queryByPlaceholderText("Search transactions")).toBeNull();
  await menu("Change dates");
  fireEvent.click(await screen.findByRole("radio", { name: "Today" }));
  expect(h.router.setParams).toHaveBeenLastCalledWith({ period: "today" });
});

it("opens on the month when the saved period is the weekly default", async () => {
  mount(<FinanceSpendingScreen />);
  expect(await heading(/by now$|usual pace$/)).toBeTruthy();
  expect(h.api.getFinanceSpending).toHaveBeenCalledWith(
    expect.objectContaining({ scope: expect.objectContaining(month) }),
  );
});

it("keeps the budget's verdict in every view", async () => {
  h.params = { period: "month" };
  h.api.getFinanceSpending.mockImplementation(
    async ({ scope }: { scope: { from: string; through: string } }) =>
      dashboard(
        20_005,
        scope.through === month.through
          ? budget({ totals: { budgetCents: 320_000, usedCents: 360_090 } })
          : {},
        scope,
      ),
  );
  mount(<FinanceSpendingScreen />);
  expect(await heading("$401 over your November budget")).toBeTruthy();
  for (const view of ["Trends", "Rhythm"]) {
    await menu(view);
    await waitFor(() => expect(screen.queryByRole("progressbar")).toBeNull());
    expect(await heading("$401 over your November budget")).toBeTruthy();
    act(() => h.page?.detail?.onBack?.());
  }
});

it("treats the last day of a period as still running", () => {
  const week = { from: "2026-11-15", through: "2026-11-21" };
  const input = {
    dashboard: dashboard(1000, {}, week, week.through),
    period: "week",
    today: week.through,
  } as const;
  expect(spendingWords(input).title).toBe("$70 spent this week");
  const earlier = { from: "2026-11-08", through: "2026-11-14" };
  expect(
    spendingWords({ ...input, previous: dashboard(2000, {}, earlier), compared: earlier }),
  ).toMatchObject({ title: "$70 less than last week", detail: "$70 spent so far" });
  expect(spendingWords({ ...input, today: "2026-11-22" }).title).toBe("$70 spent that week");
});

it("says so when Spending can't be read", async () => {
  h.params = { period: "month" };
  h.api.getFinanceSpending.mockRejectedValue(new Error("offline"));
  mount(<FinanceSpendingScreen />);
  expect(await heading("I couldn’t load your spending")).toBeTruthy();
  cleanup();
  h.timezone = undefined;
  mount(<FinanceSpendingScreen />);
  expect(await heading("I need your timezone first")).toBeTruthy();
});

it("draws the ends of the range without losing a label", () => {
  const water = { usualLabel: "Even pace", spentLabel: "Spent" };
  const climb = { from: "Nov 1", through: "Nov 3" };
  const day = (netCents: number, future = false) => ({ netCents, future });
  const text = (node: ReactNode) => {
    cleanup();
    return render(node).container.textContent;
  };
  expect(text(<SpendingWater {...water} spent={285} limit={300} usual={100} tight />)).toBe(
    "Even paceSpent",
  );
  expect(text(<SpendingWater {...water} spent={5} limit={300} usual={null} />)).toBe("Spent");
  expect(text(<SpendingWater {...water} spent={5} limit={null} usual={null} />)).toBe("");
  // On the first days there is only room for today's date, beside the climb.
  const early = [day(500), day(100), ...Array.from({ length: 28 }, () => day(0, true))];
  expect(text(<SpendingClimb {...climb} bins={early} />)).toBe("Nov 3");
  expect(text(<SpendingClimb {...climb} bins={[day(500), day(100)]} />)).toBe("Nov 1Nov 3");
  expect(text(<SpendingClimb {...climb} bins={[day(0)]} />)).toBe("");
  render(<BucketTile name="Gifts" icon="grid" color="#1d63d8" spent={300} limit={250} />);
  expect(screen.getByRole("button", { name: "Gifts, $50 over, Over" })).toBeDisabled();
});

// Plan

it("parts the plan's money into what it is for", () => {
  const input = { plan, month: "2026-11", nextPayday: "2026-11-27", failed: false };
  const picture = planPicture(input);
  expect(picture).toMatchObject({
    title: "November’s money has a job",
    figure: "$4,000",
    artLabel: "Bills $1,500, Everyday $500, Goals $2,000",
  });
  expect(picture.detail).toBe("Bills first, then you. The next paycheck lands November 27.");
  const drawn = show(picture).textContent;
  for (const word of ["Bills", "Everyday", "Goals"]) expect(drawn).toContain(word);
  const words = (value: Record<string, unknown>) =>
    planPicture({
      ...input,
      nextPayday: null,
      plan: { ...plan, ...value } as FinanceBudgetVersion,
    });
  expect(words({ balanceDelta: 250 }).detail).toBe("$250 still needs a job.");
  expect(words({ balanceDelta: -250 })).toMatchObject({
    detail: "That’s $250 more than comes in.",
    palette: picturePalette.tight,
  });
  expect(words({ status: "proposed", allocations: [] })).toMatchObject({
    title: "A plan for October is ready to review",
    detail: undefined,
    artLabel: undefined,
  });
  expect(planPicture({ ...input, plan: null }).title).toBe("Your money has no plan yet");
  expect(planPicture({ ...input, plan: undefined }).title).toBe("Getting your plan");
  expect(planPicture({ ...input, plan: undefined, failed: true }).title).toBe(
    "I couldn’t load your plan",
  );
});

it("shows Plan and its goals, with every other part a page of its own", async () => {
  mount(<FinancePlanScreen />);
  expect(await heading("November’s money has a job")).toBeTruthy();
  press("Edit plan");
  expect(h.router.push).toHaveBeenCalledWith({
    pathname: "/finance-budget-plan",
    params: { view: "edit" },
  });
  for (const [label, view] of [
    ["Plan details", "Details"],
    ["Payday", "Payday"],
    ["Coming up", "Cash flow"],
    ["What you own and owe", "Wealth"],
  ] as const) {
    await menu(label);
    expect(h.router.setParams).toHaveBeenLastCalledWith({ view });
  }
  const page = async (view: string, title: string) => {
    cleanup();
    h.params = { view };
    mount(<FinancePlanScreen />);
    expect(h.page?.detail?.title).toBe(title);
    h.page?.detail?.onBack?.();
    expect(h.router.setParams).toHaveBeenLastCalledWith({ view: "" });
  };
  await page("Details", "Plan details");
  expect((await screen.findAllByText("Rent")).length).toBeGreaterThan(0);
  expect(screen.getByText("Paychecks")).toBeTruthy();
  await page("Cash flow", "Coming up");
  expect(screen.getByText("Cash flow plan")).toBeTruthy();
  // Cash flow says its own thing, not the budget's.
  expect(await screen.findByText("$2,500 expected in and $40 expected out.")).toBeTruthy();
  expect(screen.queryByText("$4,000")).toBeNull();
  await page("Wealth", "What you own and owe");
  expect(await screen.findByText("$13,500")).toBeTruthy();
  // The drawing already says it, so there is no second total.
  expect(screen.queryByText("$13,500.00")).toBeNull();
  expect(screen.getByText("Investments")).toBeTruthy();
  cleanup();
  h.params = { view: "Payday" };
  mount(<FinancePlanScreen />);
  await menu("Your plan");
  expect(h.router.setParams).toHaveBeenLastCalledWith({ view: "" });
});

it("offers a proposed plan for review", async () => {
  h.api.getFinanceBudget.mockResolvedValue({
    data: { ...plan, status: "proposed", planId: "plan", id: "version" },
  });
  mount(<FinancePlanScreen />);
  fireEvent.click(await screen.findByRole("button", { name: /^Review this plan/ }));
  expect(h.router.push).toHaveBeenCalledWith({
    pathname: "/finance-chat-reference",
    params: { kind: "budget_plan", id: "plan", versionId: "version" },
  });
});

it("opens the budget at the band that was tapped", async () => {
  mount(<FinancePlanScreen />);
  const [band] = await screen.findAllByRole("button", { name: /^Change (Bills|Everyday) \$/ });
  fireEvent.click(band as HTMLElement);
  expect(h.router.push).toHaveBeenCalledWith({
    pathname: "/finance-budget-plan",
    params: { view: "edit", band: expect.stringMatching(/^(bills|everyday)$/) },
  });
});

it("gives each band its own place to tap, without overlap, on tall and short phones", () => {
  const bands = [
    { key: "bills", label: "Bills", amount: 2000 },
    { key: "debt", label: "Debt", amount: 20 },
    { key: "goals", label: "Goals", amount: 600 },
  ] as const;
  for (const height of [262, 168]) {
    const targets = bandTargets(bands, height);
    expect(targets.map(({ key }) => key)).toEqual(["bills", "debt", "goals"]);
    targets.forEach((target, index) => {
      expect(target.height).toBeGreaterThan(20);
      const next = targets[index + 1];
      if (next) expect(target.y + target.height).toBeCloseTo(next.y);
      else expect(target.y + target.height).toBe(height - 26);
    });
  }
  expect(bandTargets([], 262)).toEqual([]);
});

it("says what the next 30 days hold without guessing amounts", () => {
  const words = (occurrences?: FinanceRecurringOccurrence[], failed = false) =>
    cashflowPicture({ occurrences, failed });
  expect(words().title).toBe("The next 30 days");
  expect(words(undefined, true).title).toBe("I couldn’t load your cash flow");
  expect(words([expected("income", 100, { matchState: "matched" })]).title).toBe(
    "Nothing is scheduled in the next 30 days",
  );
  expect(words([expected("income", 10_000), expected("obligation", null)]).detail).toBe(
    "$100 expected in and $0 expected out. 1 item has no expected amount yet.",
  );
  const mixed = [expected("income", 100), expected("obligation", 100, { currencyCode: "EUR" })];
  expect(words(mixed).detail).toBeUndefined();
  expect(words([expected("obligation", null), expected("obligation", null)]).detail).toBe(
    "2 items have no expected amount yet.",
  );
});

it("says once why room is unknown and writes dates in words", async () => {
  const partial = {
    evidence: { through: "2026-11-18", coverage: "partial", unsupportedCurrencies: [] },
  };
  h.api.getFinanceBudgetStatus.mockResolvedValue([status(partial), status(partial, "Groceries")]);
  mount(<BudgetOverview />);
  expect(await screen.findAllByText(/spending is still missing, so I can’t say/)).toHaveLength(1);
  expect(screen.getAllByText(/Partial spending through Nov/)).toHaveLength(1);
  expect(screen.queryByText(/2026-11|Room unavailable|Observed/)).toBeNull();
  expect(
    screen.getByRole("button", {
      name: /^Dining, \$100\.00 spent so far\. Room left is unknown\./,
    }),
  ).toBeTruthy();
  expect(screen.getAllByText("$100.00 so far of $300.00")).toHaveLength(2);
});

it("keeps what is true of one category on its own row", async () => {
  h.api.getFinanceBudgetStatus.mockResolvedValue([
    status({ spent: 350, remaining: -50 }),
    status(
      {
        remaining: 200,
        carry: {
          confirmed: 0,
          provisional: 25,
          state: "provisional",
          provisionalMonths: ["2026-10"],
        },
      },
      "Groceries",
    ),
  ]);
  mount(<BudgetOverview />);
  expect(await screen.findByText("$50.00 over")).toBeTruthy();
  expect(screen.getByText("$25.00 provisional carry excluded. Check October.")).toBeTruthy();
  expect(screen.queryByText(/can’t say/)).toBeNull();
});

it("fills a category's page to its limit and marks an even pace", async () => {
  const words = (item: FinanceBudgetStatus | undefined, extra = {}) =>
    categoryPicture({ item, today: "2026-11-18", failed: false, ...extra });
  const picture = words(status());
  expect(picture.title).toMatch(/\$200 left/);
  expect(picture.detail).toBe("About $15 a day until December");
  expect(show(picture).textContent).toMatch(/\$100 of \$300/);
  expect(picture.artLabel).toMatch(/Even pace for .*18.*, \$180$/);
  expect(words(status({ spent: 350, remaining: -50 }), { today: null })).toMatchObject({
    detail: "In November",
    artLabel: "$350 of $300",
    palette: picturePalette.spending,
  });
  const unknown = (evidence: Record<string, unknown>) =>
    words(
      status({
        evidence: {
          through: "2026-11-18",
          coverage: "partial",
          unsupportedCurrencies: [],
          ...evidence,
        },
      }),
    );
  expect(unknown({})).toMatchObject({ title: "$100 spent on Dining", art: null });
  expect(unknown({ unsupportedCurrencies: ["EUR"] }).detail).toMatch(/another currency/);
  expect(unknown({ through: null }).detail).toMatch(/hasn’t started/);
  expect(
    words(status({ budget: { ...status().budget, limit: 0 }, spent: 20, remaining: -20 })).detail,
  ).toBe("Set a monthly limit to see what’s left.");
  expect(words(undefined).title).toBe("Checking this budget");
  expect(words(undefined, { failed: true }).title).toBe("I couldn’t load this budget");

  cleanup();
  h.params = { id: "Dining", month: "2026-11" };
  h.api.getFinanceBudgetStatus.mockResolvedValue([status()]);
  mount(<FinanceBudgetCategoryScreen />);
  expect(await heading(/\$200 left/)).toBeTruthy();
  expect(screen.getByRole("button", { name: /Monthly limit/ })).toBeTruthy();
  expect(screen.getByPlaceholderText("Search transactions")).toBeTruthy();
});

it("keeps the words of thin bands and layers clear of them", () => {
  const { container, rerender } = render(
    <PaycheckStream
      bands={[
        { key: "bills", label: "Bills", amount: 50_000 },
        { key: "extra", label: "Extra", amount: 1 },
      ]}
    />,
  );
  expect(container.textContent).toBe("Bills$50,000Extra$1");
  rerender(<PaycheckStream bands={[]} />);
  expect(container.textContent).toBe("");
  const cash = { key: "cash", label: "Cash", amount: 5 } as const;
  rerender(
    <NetWorthLayers
      layers={[cash, { key: "other", label: "Other assets", amount: 9000 }]}
      owed={{ amount: 8000 }}
      currency="USD"
    />,
  );
  // The sliver of cash is drawn; its amount is in the drawing's spoken label and the list.
  expect(container.textContent).not.toContain("Cash");
  expect(container.textContent).toContain("Other assets");
  rerender(<NetWorthLayers layers={[]} owed={{ amount: 0 }} currency="USD" />);
  expect(container.textContent).toBe("");
});

// Accounts

it("puts the largest account first and one with no balance last", () => {
  const block = (id: string, amount: number | null) => ({
    id,
    name: id,
    detail: "Example bank",
    amount,
    value: amount === null ? "Unavailable" : `$${amount}`,
    icon: "wallet" as const,
  });
  const onOpen = vi.fn();
  render(
    <CashBlocks
      onOpen={onOpen}
      blocks={[block("Unknown", null), block("Small", 10), block("Large", 900), block("Low", -5)]}
    />,
  );
  expect(screen.getAllByRole("button").map((item) => item.getAttribute("aria-label"))).toEqual([
    "Large, $900, Example bank",
    "Small, $10, Example bank",
    "Low, $-5, Example bank",
    "Unknown, Unavailable, Example bank",
  ]);
  press(/^Unknown/);
  expect(onOpen).toHaveBeenCalledWith("Unknown");
});

it("draws what is owned in layers and what is owed below them, and claims no change", () => {
  const retirement = account({
    id: "retire",
    name: "401(k)",
    kind: "investment",
    balance: 3000,
    confirmedRole: "retirement",
  });
  const picture = netWorthPicture(
    accountList([checking, brokerage, retirement, card, account({ id: "o", kind: "other" })]),
    false,
  );
  expect(picture).toMatchObject({
    title: "Net worth",
    figure: "$18,500",
    detail: "You own $20,000 and owe $1,500.",
  });
  expect(picture.artLabel).toBe(
    "Cash $4,000, Investing $9,000, Retirement $3,000, Other assets $4,000, Owed −$1,500",
  );
  const drawn = show(picture).textContent;
  expect(drawn).toContain("$1,500");
  expect(drawn).not.toMatch(/last month|since|up |down /);
  expect(netWorthPicture(accountList([checking]), false).detail).toBe(
    "You own $4,000 and owe nothing.",
  );
});

it("shows each amount rounded the way Cash and the rows do", () => {
  const picture = netWorthPicture(
    accountList([
      { ...checking, balance: 1000.4 },
      { ...brokerage, balance: 2000.5 },
      account({ id: "o", kind: "other", balance: 3000.3 }),
      { ...card, balance: 1247.5 },
    ]),
    false,
  );
  expect(picture).toMatchObject({
    figure: "$4,754",
    detail: "You own $6,001 and owe $1,248.",
    artLabel: "Cash $1,000, Investing $2,001, Other assets $3,000, Owed −$1,248",
  });
  expect(show(picture).textContent).toContain("−$1,248");
});

it("counts a card's credit as owned, so the sentence adds up to the total", () => {
  const credit = { ...card, balance: -50 };
  expect(
    netWorthPicture(accountList([{ ...checking, balance: 1000 }, credit]), false),
  ).toMatchObject({
    figure: "$1,050",
    detail: "You own $1,050 and owe nothing.",
    artLabel: "Cash $1,000, Other assets $50",
  });
  // An overdrawn account is owed.
  expect(
    netWorthPicture(accountList([{ ...checking, balance: -40 }, brokerage]), false),
  ).toMatchObject({ figure: "$8,960", detail: "You own $9,000 and owe $40." });
});

it("leaves a missing account out by name, and says when nothing can be added", () => {
  expect(netWorthPicture(accountList([checking, dropped]), false)).toMatchObject({
    title: "Net worth, without one account",
    artLabel: "Cash $4,000",
  });
  // Once the bank gave an amount for it, its place is drawn and still not counted.
  const history = {
    points: [{ accountId: "dropped", date: "2026-11-01", balanceCents: 80_000 }],
  } as unknown as FinanceBalanceHistory;
  const kept = netWorthPicture(accountList([checking, dropped]), false, history);
  expect(kept).toMatchObject({
    figure: "$4,000",
    artLabel: "Cash $4,000, Closing A, not counted",
  });
  const two = accountList([checking, dropped, { ...dropped, id: "b", name: "Closing B" }]);
  expect(netWorthPicture(two, false).title).toBe("Net worth, without 2 accounts");
  expect(netWorthPicture(accountList([]), false).title).toBe("No accounts yet");
  expect(
    netWorthPicture(accountList([{ ...checking, includeInPlanning: false }]), false).title,
  ).toBe("No accounts are counted");
  expect(
    netWorthPicture(accountList([checking, { ...savings, currencyCode: "EUR" }]), false),
  ).toMatchObject({ title: "Can’t add this up yet", detail: "Currencies cannot be combined." });
  expect(netWorthPicture(undefined, true).title).toBe("I couldn’t load your accounts");
  expect(netWorthPicture(undefined, false).title).toBe("Adding up what you have");
});

it("says how long the cash would last only from an approved plan", () => {
  const detail = (balance: number, value: Partial<FinanceBudgetVersion> | null = plan) =>
    cashPicture(accountList([{ ...checking, balance }]), false, value as FinanceBudgetVersion)
      .detail;
  expect(detail(12_000)).toBe("About 6 months of bills and everyday money");
  expect(detail(2000)).toMatch(/^About a month/);
  expect(detail(1000)).toMatch(/^Less than a month/);
  expect(detail(1000, { ...plan, status: "proposed" })).toBeUndefined();
  expect(detail(1000, { ...plan, allocations: [] })).toBeUndefined();
  expect(cashPicture(undefined, false, null).title).toBe("Adding up your cash");
  expect(cashPicture(accountList([]), false, null).title).toBe("No accounts yet");
});

it("puts Connect beside the Accounts heading, with nothing floating over the page", async () => {
  mount(<FinanceAccountsScreen />);
  expect(await heading("Net worth")).toBeTruthy();
  press("Connect a bank or card with Plaid");
  expect(h.link).toHaveBeenCalled();
  expect(screen.queryByText("Loose link")).toBeNull();
  expect(screen.queryByRole("button", { name: "Add account" })).toBeNull();
  await menu("Add account by hand");
  expect(h.router.push).toHaveBeenCalledWith("/finance-account-edit");
  for (const name of ["Everyday checking", "Rainy day", "Brokerage", "Travel card"])
    expect(screen.getByText(name)).toBeTruthy();
  expect(screen.getByText("−$1,500")).toBeTruthy();
  await menu("What you own and owe");
  expect(h.router.navigate).toHaveBeenCalledWith({
    pathname: "/finances/plan",
    params: { view: "Wealth" },
  });
  await menu("Cash");
  expect(h.router.setParams).toHaveBeenCalledWith({ view: "Cash" });
  cleanup();

  h.params = { view: "Cash" };
  mount(<FinanceAccountsScreen />);
  expect(await screen.findByText("$6,000")).toBeTruthy();
  expect(await screen.findByText("About 3 months of bills and everyday money")).toBeTruthy();
  press(/^Rainy day/);
  expect(h.router.push).toHaveBeenCalledWith({
    pathname: "/finance-account",
    params: { id: "savings" },
  });
  h.page?.detail?.onBack?.();
  expect(h.router.setParams).toHaveBeenLastCalledWith({ view: "" });
});

it("says what a lone spending account has left after bills", async () => {
  h.params = { view: "Cash" };
  h.api.listFinanceAccounts.mockResolvedValue(accountList([checking]));
  h.api.getFinanceGlance = vi
    .fn()
    .mockResolvedValue({ currencyCode: "USD", leftToSpend: { amountCents: 120_050 } });
  mount(<FinanceAccountsScreen />);
  expect(await screen.findByText("$1,200 left after bills")).toBeTruthy();
});

it("lists cash in two currencies without drawing them on one scale", async () => {
  h.params = { view: "Cash" };
  h.api.listFinanceAccounts.mockResolvedValue(
    accountList([checking, { ...savings, currencyCode: "EUR" }]),
  );
  mount(<FinanceAccountsScreen />);
  expect(await screen.findByRole("button", { name: /^Rainy day/ })).toBeTruthy();
  expect(screen.queryByText(/of your cash/)).toBeNull();
  cleanup();
  h.api.listFinanceAccounts.mockResolvedValue(accountList([brokerage]));
  mount(<FinanceAccountsScreen />);
  expect(await screen.findByText("No cash accounts yet.")).toBeTruthy();
});

it("adds by hand from the heading where a bank can't be linked", async () => {
  h.canLink = false;
  h.api.listFinanceAccounts.mockResolvedValue(accountList([]));
  mount(<FinanceAccountsScreen />);
  expect(await heading("No accounts yet")).toBeTruthy();
  press("Add account");
  expect(h.router.push).toHaveBeenCalledWith("/finance-account-edit");
  expect(screen.queryByText("Add an account by hand")).toBeNull();
});

it("asks about a missing account above the list, and keeps search as a plain list", async () => {
  h.api.listFinanceAccounts.mockResolvedValue(accountList([checking, dropped]));
  h.params = { accountSearch: "everyday" };
  mount(<FinanceAccountsScreen />);
  expect(await heading("Net worth, without one account")).toBeTruthy();
  expect(screen.getByText("Did you close Closing A?")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /^Closing A.*Example bank/ })).toBeNull();
  expect(screen.getByText("Everyday checking")).toBeTruthy();
  cleanup();
  h.params = { accountSearch: "nothing like it" };
  mount(<FinanceAccountsScreen />);
  expect(await screen.findByText("No matching accounts.")).toBeTruthy();
});

it("says only what it knows when debts can't be read, and keeps other currencies out of the plan", () => {
  const unread = { ...card, balance: null };
  expect(netWorthPicture(accountList([checking, unread]), false).detail).toBe(undefined);
  expect(netWorthPicture(accountList([checking, unread]), false).title).toBe(
    "Net worth, without one account",
  );
  const euros = cashPicture(accountList([{ ...checking, currencyCode: "EUR" }]), false, plan);
  expect(euros.figure).toMatch(/4,000/);
  expect(euros.detail).toBeUndefined();
});

it("lists an account kept out of planning without giving it a share of the cash", async () => {
  h.api.listAppearances.mockResolvedValue([
    { kind: "finance_account", recordId: "savings", icon: "umbrella", color: null },
  ]);
  h.api.listFinanceAccounts.mockResolvedValue(
    accountList([
      checking,
      { ...savings, balance: 50_000, includeInPlanning: false },
      { ...checking, id: "vague", name: "Joint", ownershipShare: null, ownershipType: "unknown" },
    ]),
  );
  h.params = { view: "Cash" };
  mount(<FinanceAccountsScreen />);
  const names = (await screen.findAllByRole("button", { name: /Example bank/ })).map(
    (item) => item.getAttribute("aria-label")?.split(",")[0],
  );
  // The larger one is not part of the total, so it does not lead.
  expect(names[0]).toBe("Everyday checking");
  expect(names).toEqual(expect.arrayContaining(["Rainy day", "Joint"]));
  expect(screen.getByRole("button", { name: /Rainy day.*Not in your totals/ })).toBeTruthy();
});

it("asks for usable custom dates before it draws, then draws a single day", async () => {
  h.params = { period: "custom" };
  mount(<FinanceSpendingScreen />);
  expect(
    await heading(/spent on these dates|than the day before|same as the day before/),
  ).toBeTruthy();
  fireEvent.change(screen.getByLabelText(/^From/), { target: { value: "2026-11-20" } });
  expect(await heading("I need two dates to add up")).toBeTruthy();
});

it("opens a bucket the last period didn't have", () => {
  const picture = compared({
    previous: dashboard(6000, { groups: [] }, before),
    groupId: "food",
  });
  expect(picture.detail).toContain("$600 more than last month by now");
  // A bucket with no limit in an approved budget is a part of all spending.
  const loose = dashboard(5000, budget({ groups: [] }));
  expect(show(spendingWords({ dashboard: loose, groupId: "food" })).textContent).toContain(
    "$600, about two thirds",
  );
  expect(spendingWords({ dashboard: dashboard(0) }).title).toBe("Nothing spent in November yet");
  expect(spendingWords({ dashboard: dashboard(0), today: "2026-12-02" }).title).toBe(
    "Nothing spent in November",
  );
});

it("turns a category amber only when it runs ahead of the month", () => {
  const amber = (spent: number, today: string | null = "2026-11-18") => {
    const picture = categoryPicture({
      item: status({ spent, remaining: 300 - spent }),
      today,
      failed: false,
    });
    return show(picture).innerHTML.includes("#ab5a14");
  };
  expect(amber(100)).toBe(false);
  expect(amber(290)).toBe(true);
  expect(amber(290, "2026-11-30")).toBe(false);
  expect(amber(310, null)).toBe(true);
});

it("shows carried money and an invalid limit on the category page", async () => {
  h.params = { id: "Dining", month: "2026-11" };
  h.api.getFinanceBudgetStatus.mockResolvedValue([
    status({
      spent: 350,
      remaining: -25,
      carry: { confirmed: 25, provisional: 0, state: "confirmed", provisionalMonths: [] },
    }),
  ]);
  mount(<FinanceBudgetCategoryScreen />);
  expect(await screen.findByText("$25.00 over · includes $25.00 carried over")).toBeTruthy();
  press(/Monthly limit/);
  fireEvent.change(await screen.findByDisplayValue("300"), { target: { value: "-1" } });
  fireEvent.click(screen.getByRole("button", { name: /Save/ }));
  expect(
    screen.getByText("Enter a limit greater than $0, with up to two decimal places."),
  ).toBeTruthy();
  cleanup();
  h.api.getFinanceBudgetStatus.mockResolvedValue([
    status({ budget: { ...status().budget, limit: 0 }, spent: 20, remaining: -20 }),
  ]);
  mount(<FinanceBudgetCategoryScreen />);
  expect(await screen.findByText("Set a monthly limit to see what’s left.")).toBeTruthy();
});

it("opens Plan without a plan or a timezone", async () => {
  h.timezone = undefined;
  mount(<FinancePlanScreen />);
  expect(await heading("October’s money has a job")).toBeTruthy();
  cleanup();
  h.api.getFinanceBudget.mockResolvedValue({ data: null });
  mount(<FinancePlanScreen />);
  expect(await heading("Your money has no plan yet")).toBeTruthy();
});

it("draws a lower picture on a short phone, with every amount still written", () => {
  const picture = netWorthPicture(accountList([checking, card, brokerage]), false);
  const drawing = () => {
    const view = render(<Picture {...picture} />);
    const art = view.container.querySelectorAll("svg")[1];
    const result = { height: Number(art?.getAttribute("height")), words: art?.textContent };
    view.unmount();
    return result;
  };
  const tall = drawing();
  h.window = { ...h.window, width: 375, height: 667 };
  const short = drawing();
  h.window = { ...h.window, width: 390, height: 844 };
  expect(tall.height).toBe(236);
  // At least 75 points lower, which lifts the filters under it clear of the round button.
  expect(short.height).toBeLessThan((236 * 375) / 390 - 75);
  expect(short.words).toBe(tall.words);
});

it("shows each goal under the plan with only its confirmed progress", async () => {
  const goal = (id: string, name: string, extra = {}) => ({
    id,
    name,
    status: "active",
    targetAmount: 1200,
    deadline: null,
    version: 1,
    ...extra,
  });
  h.api.listFinanceGoals.mockResolvedValue({
    outcome: "completed",
    data: [
      goal("car", "Car", { deadline: "2026-12-31" }),
      goal("trip", "Trip", { deadline: "2027-05-31", status: "paused" }),
      goal("done", "Bike", { status: "completed" }),
    ],
  });
  mount(<FinancePlanScreen />);
  expect(await screen.findByText("Car by December")).toBeTruthy();
  expect(screen.getByText("$1,200 to save. Progress isn’t confirmed yet.")).toBeTruthy();
  expect(screen.getByText(/· Paused$/)).toBeTruthy();
  expect(screen.queryByText("Bike")).toBeNull();
  press(/^Trip by May 2027/);
  expect(h.router.push).toHaveBeenLastCalledWith({
    pathname: "/finance-goal",
    params: { id: "trip" },
  });
  cleanup();
  h.api.listFinanceGoals.mockResolvedValue({ outcome: "completed", data: [] });
  mount(<FinancePlanScreen />);
  fireEvent.click(await screen.findByText("Save for something"));
  expect(h.router.push).toHaveBeenLastCalledWith("/finance-goal-edit");
});

it("answers in bubbles, with what the newest reply points at as the quick answers", async () => {
  const message = (id: string, authorKind: "user" | "agent", text: string, refs: unknown[]) => ({
    id,
    authorKind,
    text,
    sequence: id,
    createdAt: "2026-11-18T12:00:00Z",
    recordRefs: refs,
  });
  h.api.getFinanceConversationReadiness = vi.fn().mockResolvedValue({ canSend: true });
  h.api.getFinanceConversationHistory = vi.fn().mockResolvedValue({
    messages: [
      message("1", "agent", "Checking went down.", [{ kind: "account", id: "checking" }]),
      message("2", "user", "Can I afford a jacket?", []),
      message("3", "agent", "Yes, from Shopping.", [{ kind: "budget_plan", id: "plan" }]),
    ],
    nextCursor: null,
  });
  mount(<Conversation />);
  expect(await screen.findByText("Can I afford a jacket?")).toBeTruthy();
  const answers = screen.getAllByRole("button").map((button) => button.textContent);
  expect(answers.indexOf("View account")).toBeLessThan(answers.indexOf("View budget proposal"));
  press("View budget proposal");
  expect(h.router.push).toHaveBeenLastCalledWith(
    expect.objectContaining({ pathname: "/finance-chat-reference" }),
  );
  // Nothing is drawn for an answer that carries only words.
  expect(screen.queryByRole("image")).toBeNull();
});

it("distinguishes an unverified zero from a refund that offsets a recorded charge", () => {
  const { snapshot } = dashboard(0);
  const offset = [{ grossCents: 2000, refundAdjustmentCents: 2000, netCents: 0 }];
  const totals = (coverage: "partial" | "complete", contributions: typeof offset) =>
    spendingWords({
      dashboard: dashboard(0, { snapshot: { ...snapshot, coverage, contributions } }),
    });
  expect(totals("partial", [])).toMatchObject({
    title: "Spending unavailable",
    detail: "Spending history is incomplete.",
    art: null,
  });
  expect(totals("partial", offset).title).toBe("Partial total · $0.00 recorded");
  expect(totals("complete", offset).title).toBe("Spending and adjustments balance out");
  expect(totals("complete", []).title).toBe("Nothing spent in November yet");
});
