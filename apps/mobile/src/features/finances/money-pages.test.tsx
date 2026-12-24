// @vitest-environment jsdom
import type {
  FinanceAccountList,
  FinanceBudgetStatus,
  FinanceBudgetVersion,
  FinanceRecurringOccurrence,
  FinanceSpendingDashboard,
} from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { PropsWithChildren, ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Picture, type PictureProps } from "../../components/picture";
import { picturePalette } from "../../components/picture-palette";
import { FinanceAccountsScreen } from "./accounts";
import { CashBlocks, NetWorthLayers } from "./accounts-picture";
import { FinanceBudgetCategoryScreen } from "./budget-category";
import { BudgetOverview } from "./budget-overview";
import { categoryPicture } from "./budget-picture";
import { cashPicture, netWorthPicture } from "./net-worth";
import { onboardingFixture } from "./onboarding-fixture";
import { FinancePlanScreen } from "./plan";
import { PaycheckStream } from "./plan-picture";
import { cashflowPicture, planPicture } from "./plan-summary";
import { FinanceSpendingScreen } from "./spending";
import { BucketTile, SpendingClimb, SpendingWater } from "./spending-picture";
import { SpendingBuckets, SpendingShops, spendingPicture } from "./spending-summary";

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
    dark: false,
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
  expect(picture.palette).toBe(picturePalette.mint);
  const art = show(picture);
  expect(art.textContent).toContain("Last month by Oct 18");
  expect(
    screen.getByRole("image", { name: /^\$900 so far\. Last month by Oct 18.*, \$1,080$/ }),
  ).toBeTruthy();
  expect(compared({ previous: dashboard(5000, {}, before) }).title).toBe(
    "The same as last month by now",
  );
  expect(compared({ previous: dashboard(100, {}, before), dark: true })).toMatchObject({
    title: "$882 more than last month by now",
    palette: picturePalette.mintDark,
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
      palette: picturePalette.fog,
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
  expect(screen.getByText("3 more")).toBeTruthy();
  expect(screen.getByText("3 charges")).toBeTruthy();
  value.groups = [
    { id: "food", label: "Food", netCents: 1000, drillDown: { contributionIds: ["c1"] } },
  ] as never;
  view.rerender(shops({ groupId: "food", ...month } as never));
  expect(screen.getByText("Shop 1")).toBeTruthy();
  expect(screen.queryByText("Shop 0")).toBeNull();
});

it("opens Spending on the drawing and keeps its period, views, add and transactions", async () => {
  h.params = { period: "month" };
  mount(<FinanceSpendingScreen />);
  expect(await heading("$180 less than last month by now")).toBeTruthy();
  fireEvent.click(await screen.findByRole("button", { name: /^Food/ }));
  expect(await heading("$600 spent on Food")).toBeTruthy();
  expect(await screen.findByText(/Spending contribution/)).toBeTruthy();
  // Going back is drawn as going back.
  expect(
    screen.getByRole("button", { name: "All buckets" }).querySelector('[data-testid="back-arrow"]'),
  ).not.toBeNull();
  press(/All buckets/);
  expect(await heading("$180 less than last month by now")).toBeTruthy();
  press(/^View, List/);
  fireEvent.click(within(screen.getByRole("dialog")).getByLabelText("Trends"));
  expect(await screen.findByText(/Previous month/)).toBeTruthy();
  // Trends reads only the days so far; the sentence is still about a running month.
  expect(await heading("$180 less than last month by now")).toBeTruthy();
  press("Add transaction");
  expect(h.router.push).toHaveBeenCalledWith("/finance-transaction-edit");
  press(/^Period, This month/);
  fireEvent.click(within(screen.getByRole("dialog")).getByLabelText("This week"));
  expect(h.router.setParams).toHaveBeenCalledWith({ period: "week" });
  press("Transactions");
  expect(await screen.findByPlaceholderText("Search transactions")).toBeTruthy();
  expect(document.querySelector('[data-icon="search"]')).toBeTruthy();
});

it("keeps the budget, the running period and the exact total in every view", async () => {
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
  const total = await screen.findByText("$3,600.90");
  expect(total).toBeTruthy();
  expect(screen.getByText(/^Nov 1.* – Nov 30/)).toBeTruthy();
  for (const view of ["Trends", "Rhythm"]) {
    press(/^View, /);
    fireEvent.click(within(screen.getByRole("dialog")).getByLabelText(view));
    await waitFor(() => expect(screen.queryByRole("progressbar")).toBeNull());
    expect(await heading("$401 over your November budget")).toBeTruthy();
    expect((await screen.findAllByText("$3,600.90")).length).toBeGreaterThan(0);
    expect(screen.getByText(/^Nov 1.* – Nov 30/)).toBeTruthy();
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
  expect(text(<SpendingWater {...water} spent={5} limit={300} usual={null} dark />)).toBe("Spent");
  expect(text(<SpendingWater {...water} spent={5} limit={null} usual={null} />)).toBe("");
  // On the first days there is only room for today's date, beside the climb.
  const early = [day(500), day(100), ...Array.from({ length: 28 }, () => day(0, true))];
  expect(text(<SpendingClimb {...climb} bins={early} dark />)).toBe("Nov 3");
  expect(text(<SpendingClimb {...climb} bins={[day(500), day(100)]} />)).toBe("Nov 1Nov 3");
  expect(text(<SpendingClimb {...climb} bins={[day(0)]} />)).toBe("");
  render(<BucketTile name="Gifts" icon="grid" spent={300} limit={250} />);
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
  expect(picture.detail).toMatch(/^Bills first, then you\. Next payday is .*27/);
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

it("keeps every part of Plan under the drawing", async () => {
  mount(<FinancePlanScreen />);
  expect(await heading("November’s money has a job")).toBeTruthy();
  expect(await screen.findByText("Rent")).toBeTruthy();
  expect(screen.getByText("Paychecks")).toBeTruthy();
  press("Edit plan");
  expect(h.router.push).toHaveBeenCalledWith({
    pathname: "/finance-budget-plan",
    params: { view: "edit" },
  });
  press("Cash flow");
  expect(screen.getByText("Cash flow plan")).toBeTruthy();
  // Cash flow says its own thing, not the budget's.
  expect(await screen.findByText("$2,500 expected in and $40 expected out.")).toBeTruthy();
  expect(screen.getByRole("heading", { name: "The next 30 days" })).toBeTruthy();
  expect(screen.queryByText("November’s money has a job")).toBeNull();
  expect(screen.queryByText("$4,000")).toBeNull();
  press("Wealth");
  expect(await heading("Net worth")).toBeTruthy();
  expect(screen.getByText("$13,500")).toBeTruthy();
  // The drawing already says it, so there is no second total.
  expect(screen.queryByText("$13,500.00")).toBeNull();
  expect(screen.getByText("Investments")).toBeTruthy();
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
    categoryPicture({ item, today: "2026-11-18", failed: false, dark: false, ...extra });
  const picture = words(status());
  expect(picture.title).toMatch(/\$200 left/);
  expect(picture.detail).toBe("About $15 a day until December");
  expect(show(picture).textContent).toMatch(/\$100 of \$300/);
  expect(picture.artLabel).toMatch(/Even pace for .*18.*, \$180$/);
  expect(words(status({ spent: 350, remaining: -50 }), { today: null, dark: true })).toMatchObject({
    detail: "In November",
    artLabel: "$350 of $300",
    palette: picturePalette.mintDark,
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
      owed={8000}
      currency="USD"
    />,
  );
  // The sliver of cash is drawn; its amount is in the drawing's spoken label and the list.
  expect(container.textContent).not.toContain("Cash");
  expect(container.textContent).toContain("Other assets");
  rerender(<NetWorthLayers layers={[]} owed={0} currency="USD" />);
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
    leading: null,
  });
  const onOpen = vi.fn();
  render(
    <CashBlocks
      onOpen={onOpen}
      blocks={[block("Unknown", null), block("Small", 10), block("Large", 900), block("Low", -5)]}
    />,
  );
  expect(screen.getAllByRole("button").map((item) => item.getAttribute("aria-label"))).toEqual([
    "Large, $900, 99% of this cash · Example bank",
    "Small, $10, 1% of this cash · Example bank",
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
    "Cash $4,000, Investing $9,000, Retirement $3,000, Other assets $4,000",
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
    artLabel: "Cash $1,000, Investing $2,001, Other assets $3,000",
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
    detail: expect.stringContaining("Without Closing A."),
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
  expect(detail(12_000)).toBe("About 6 months of bills and everyday money.");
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
  press(/Add an account by hand/);
  expect(h.router.push).toHaveBeenCalledWith("/finance-account-edit");
  for (const name of ["Everyday checking", "Rainy day", "Brokerage", "Travel card"])
    expect(screen.getByText(name)).toBeTruthy();

  press("Debt");
  expect(screen.queryByText("Brokerage")).toBeNull();
  press("Cash");
  expect(await screen.findByText("$6,000")).toBeTruthy();
  expect(await screen.findByText("About 3 months of bills and everyday money.")).toBeTruthy();
  press(/^Rainy day/);
  expect(h.router.push).toHaveBeenCalledWith({
    pathname: "/finance-account",
    params: { id: "savings" },
  });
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
  await waitFor(() => expect(screen.getAllByText(/Closing A/).length).toBeGreaterThan(0));
  press("Cash");
  expect(screen.getByText("Everyday checking")).toBeTruthy();
  cleanup();
  h.params = { accountSearch: "nothing like it" };
  mount(<FinanceAccountsScreen />);
  expect(await screen.findByText("No matching accounts in this tab.")).toBeTruthy();
});

it("says only what it knows when debts can't be read, and keeps other currencies out of the plan", () => {
  const unread = { ...card, balance: null };
  expect(netWorthPicture(accountList([checking, unread]), false).detail).toBe(
    "You own $4,000. Without Travel card.",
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
  mount(<FinanceAccountsScreen />);
  await heading(/^Net worth/);
  press("Cash");
  const names = (await screen.findAllByRole("button", { name: /Example bank/ })).map(
    (item) => item.getAttribute("aria-label")?.split(",")[0],
  );
  // The larger one is not part of the total, so it does not lead.
  expect(names[0]).toBe("Everyday checking");
  expect(names).toEqual(expect.arrayContaining(["Rainy day", "Joint"]));
  expect(screen.getByRole("button", { name: /Rainy day.*Excluded from planning/ })).toBeTruthy();
});

it("asks for usable custom dates before it draws, then draws a single day", async () => {
  h.params = { period: "custom" };
  mount(<FinanceSpendingScreen />);
  expect(
    await heading(/spent on these dates|than the day before|same as the day before/),
  ).toBeTruthy();
  expect(await screen.findByText("Nov 18")).toBeTruthy();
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
      dark: false,
    });
    return show(picture).innerHTML.includes("#a85a12");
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
  expect(screen.getByRole("button", { name: /Save/ })).toBeDisabled();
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
