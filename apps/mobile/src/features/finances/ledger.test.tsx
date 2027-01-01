// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren, ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import FinanceTransactionsRoute from "../../app/(workspaces)/finances/transactions.web";
import { HeaderRoom, useHeaderRoom } from "../../components/header-room";
import { ledgerColumns } from "./ledger";
import { onboardingFixture } from "./onboarding-fixture";

vi.mock("../../components/dropdown", () => import("../../../test/dropdown"));
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
vi.mock("expo-crypto", () => ({ randomUUID: () => crypto.randomUUID() }));
const h = vi.hoisted(() => ({
  search: "",
  width: 1280,
  navigate: vi.fn(),
  push: vi.fn(),
  back: vi.fn(),
  setParams: vi.fn(),
  error: vi.fn(),
  success: vi.fn(),
  info: vi.fn(),
  dismiss: vi.fn(),
  loading: vi.fn(() => "feedback"),
  api: {
    getFinanceOnboarding: vi.fn(),
    listFinanceAccounts: vi.fn(),
    listFinanceTransactions: vi.fn(),
    getFinanceCategories: vi.fn(),
    getFinanceTransaction: vi.fn(),
    getFinanceReviewQueue: vi.fn(),
    recoverFinanceCreation: vi.fn(),
  },
}));
vi.mock("@personal-os/web/renderer", () => ({
  useRendererLocation: () => ({ pathname: "/finances/transactions", search: h.search }),
  useRendererNavigate: () => h.navigate,
}));
vi.mock("react-native", () => {
  const Box = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    StyleSheet: { create: (value: unknown) => value, flatten: (value: unknown) => value },
    AppState: { currentState: "active", addEventListener: () => ({ remove: vi.fn() }) },
    Keyboard: { addListener: () => ({ remove: vi.fn() }) },
    useWindowDimensions: () => ({ height: 900, width: h.width }),
    Image: () => null,
    View: ({ children, accessibilityRole }: PropsWithChildren<{ accessibilityRole?: string }>) =>
      accessibilityRole === "header" ? (
        <div data-testid="ledger-header">{children}</div>
      ) : (
        <div>{children}</div>
      ),
    ScrollView: Box,
    Text: ({ children }: PropsWithChildren) => <span>{children}</span>,
    Modal: ({ children, visible = true }: PropsWithChildren<{ visible?: boolean }>) =>
      visible ? <div role="dialog">{children}</div> : null,
    ActivityIndicator: ({ accessibilityLabel }: { accessibilityLabel?: string }) => (
      <span role="progressbar" aria-label={accessibilityLabel} />
    ),
    Alert: { alert: vi.fn() },
    Platform: { OS: "web" },
    useColorScheme: () => "light",
    Pressable: ({
      children,
      onPress,
      disabled,
      accessibilityLabel,
      accessibilityState,
    }: PropsWithChildren<{
      onPress?: () => void;
      disabled?: boolean;
      accessibilityLabel?: string;
      accessibilityState?: { selected?: boolean; checked?: boolean };
    }>) => (
      <button
        type="button"
        aria-label={accessibilityLabel}
        aria-pressed={accessibilityState?.selected ?? accessibilityState?.checked}
        disabled={disabled}
        onClick={onPress}
      >
        {typeof children === "function" ? null : children}
      </button>
    ),
    TextInput: ({
      accessibilityLabel,
      value,
      onChangeText,
    }: {
      accessibilityLabel?: string;
      value: string;
      onChangeText: (value: string) => void;
    }) => (
      <input
        aria-label={accessibilityLabel}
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
    state: { user: { id: "owner-a", planningTimezone: "America/New_York" } },
    session: { api: () => h.api, epoch: () => "owner-a" },
  }),
}));
vi.mock("sonner-native", () => ({ toast: h }));
vi.mock("./details", () => ({
  FinanceTransactionDetail: function Detail({ id }: { id: string }) {
    const { up } = useHeaderRoom();
    return <p data-up={-up.marginTop}>transaction {id}</p>;
  },
}));
vi.mock("expo-router", () => ({
  router: h,
  useLocalSearchParams: () => ({}),
  useFocusEffect: () => undefined,
  Stack: {
    Screen: ({ options }: { options: { headerRight?: () => ReactNode } }) => (
      <>{options.headerRight?.() ?? null}</>
    ),
  },
}));

const account = "10000000-0000-4000-8000-000000000001";
const category = "20000000-0000-4000-8000-000000000002";
const first = "30000000-0000-4000-8000-000000000003";
const transaction = {
  editRevision: "a".repeat(64),
  id: first,
  accountId: account,
  amount: 12.5,
  category: "Groceries",
  categoryId: category,
  categoryConfidence: 1,
  createdAt: "2026-11-10T12:00:00.000Z",
  currencyCode: "USD",
  date: "2026-11-10",
  direction: "expense",
  merchant: "Corner market",
  needsReview: true,
  notes: null,
  pending: false,
  updatedAt: "2026-11-10T12:00:00.000Z",
};
const accounts = {
  accounts: [{ id: account, name: "Everyday checking", provider: "plaid" }],
  totals: { cash: 0, netWorth: 0, debt: 0, investments: 0, otherAssets: 0 },
};

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <HeaderRoom value={56}>
        <FinanceTransactionsRoute />
      </HeaderRoom>
    </QueryClientProvider>,
  );
}
const lastHref = () => h.navigate.mock.lastCall?.[0];

beforeEach(() => {
  vi.clearAllMocks();
  // Dates in this file are written for 2026, where they read without a year.
  vi.setSystemTime(new Date("2026-12-31T15:00:00Z"));
  h.search = "";
  h.width = 1280;
  h.api.getFinanceOnboarding.mockResolvedValue(onboardingFixture("show"));
  h.api.listFinanceAccounts.mockResolvedValue(accounts);
  h.api.listFinanceTransactions.mockResolvedValue({ items: [transaction], nextCursor: null });
  h.api.getFinanceCategories.mockResolvedValue([
    { id: category, name: "Groceries", color: null, group: "Living", isSystem: true, slug: "g" },
  ]);
  h.api.recoverFinanceCreation.mockResolvedValue({ state: "unknown" });
  window.history.replaceState(null, "", "/finances/transactions");
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("draws the ledger as columns on a wide window and asks the API for the written filters", async () => {
  h.search = `?search=market&accountId=${account}&reviewState=needs_review&pending=posted&sortBy=amount`;
  mount();
  expect(await screen.findByText("Corner market")).toBeInTheDocument();
  expect(screen.getByTestId("ledger-header")).toHaveTextContent("Category");
  // The account column and the account filter's chip both name the account.
  expect(await screen.findAllByText("Everyday checking")).toHaveLength(2);
  expect(screen.getAllByText("Needs review")).toHaveLength(2);
  expect(screen.getByRole("textbox", { name: "Search transactions" })).toHaveValue("market");
  expect(h.api.listFinanceTransactions).toHaveBeenCalledWith({
    search: "market",
    pending: false,
    from: undefined,
    to: undefined,
    accountIds: [account],
    categoryIds: undefined,
    uncategorized: undefined,
    flow: undefined,
    minAmount: undefined,
    maxAmount: undefined,
    hasNotes: undefined,
    review: "needs_review",
    sortBy: "amount",
    sortDirection: "desc",
    cursor: undefined,
    limit: 50,
  });
  // Each active filter is a removable chip; removing one keeps the rest of the address.
  fireEvent.click(screen.getByRole("button", { name: "Needs review" }));
  expect(lastHref()).toBe(
    `/finances/transactions?search=market&accountIds=${account}&pending=posted&sortBy=amount&sortDirection=desc`,
  );
});

it("opens a transaction over the ledger and returns to the same filtered ledger", async () => {
  h.search = "?flow=out";
  const view = mount();
  fireEvent.click(await screen.findByRole("button", { name: /^Corner market, −\$12\.50/ }));
  expect(lastHref()).toBe(`/finances/transactions?flow=out&transactionId=${first}`);
  view.unmount();
  h.search = `?flow=out&transactionId=${first}`;
  mount();
  // The detail stays below the way back instead of reaching up over it.
  expect(screen.getByText(`transaction ${first}`)).toHaveAttribute("data-up", "0");
  fireEvent.click(screen.getByRole("button", { name: "Back to transactions" }));
  // Replacing the detail keeps browser Back from reopening it.
  expect(h.navigate.mock.lastCall).toEqual(["/finances/transactions?flow=out", { replace: true }]);
});

it("sorts from the column headers and the posting state from its segments", async () => {
  mount();
  await screen.findByText("Corner market");
  fireEvent.click(screen.getByRole("button", { name: "Sort by amount, not sorted" }));
  expect(lastHref()).toBe("/finances/transactions?sortBy=amount&sortDirection=desc");
  fireEvent.click(screen.getByRole("button", { name: "Sort by date, descending" }));
  expect(lastHref()).toBe("/finances/transactions?sortBy=date&sortDirection=asc");
  fireEvent.click(screen.getByRole("button", { name: "Pending" }));
  expect(h.navigate).toHaveBeenLastCalledWith("/finances/transactions?pending=pending", {
    replace: false,
  });
});

it("writes the search after a pause, replacing the entry", async () => {
  mount();
  await screen.findByText("Corner market");
  // The field stays away until it is asked for.
  expect(screen.queryByRole("textbox", { name: "Search transactions" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Search transactions" }));
  vi.useFakeTimers();
  fireEvent.change(screen.getByRole("textbox", { name: "Search transactions" }), {
    target: { value: "rent " },
  });
  expect(h.navigate).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(300));
  expect(h.setParams).toHaveBeenLastCalledWith(expect.objectContaining({ search: "rent" }));
  expect(h.navigate).not.toHaveBeenCalled();
  const input = screen.getByRole("textbox", { name: "Search transactions" });
  fireEvent.change(input, { target: { value: "rental" } });
  act(() => vi.advanceTimersByTime(1250));
  expect(h.setParams).toHaveBeenLastCalledWith(expect.objectContaining({ search: "rental" }));
  expect(screen.getByRole("textbox", { name: "Search transactions" })).toBe(input);
});

it("keeps the search field while a returning person empties it", async () => {
  h.search = "?search=rent";
  const field = () => screen.queryByRole("textbox", { name: "Search transactions" });
  mount();
  await screen.findByText("Corner market");
  fireEvent.focus(field() as HTMLElement);
  h.search = "";
  fireEvent.change(field() as HTMLElement, { target: { value: "" } });
  expect(field()).not.toBeNull();
  fireEvent.blur(field() as HTMLElement);
});

it("applies filter sheet changes to the address and removes the date range chip", async () => {
  h.search = "?from=2026-11-01&to=2026-11-30";
  mount();
  await screen.findByText("Corner market");
  fireEvent.click(screen.getByRole("button", { name: /^Filters and sort, 1 filter active/ }));
  fireEvent.click(await screen.findByRole("button", { name: "In" }));
  expect(h.setParams).toHaveBeenLastCalledWith(
    expect.objectContaining({ flow: "in", from: "2026-11-01", to: "2026-11-30" }),
  );
  expect(h.navigate).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /to Nov 30/ }));
  expect(lastHref()).toBe("/finances/transactions");
});

it("uses the iPhone rows on a narrow window", async () => {
  h.width = 500;
  mount();
  expect(await screen.findByText("Corner market")).toBeInTheDocument();
  expect(screen.queryByTestId("ledger-header")).toBeNull();
  expect(h.api.listFinanceAccounts).not.toHaveBeenCalled();
});

it("opens the transaction editor from the shell's Add transaction address once", async () => {
  window.history.replaceState(null, "", "/finances/transactions?flow=out#finance-add-transaction");
  h.search = "?flow=out";
  mount();
  await waitFor(() => expect(h.push).toHaveBeenCalledWith("/finance-transaction-edit"));
  expect(window.location.hash).toBe("");
  expect(window.location.search).toBe("?flow=out");
  expect(h.push).toHaveBeenCalledTimes(1);
});

it("loads further pages on request", async () => {
  h.api.listFinanceTransactions
    .mockResolvedValueOnce({ items: [transaction], nextCursor: "next" })
    .mockResolvedValueOnce({
      items: [{ ...transaction, id: account, merchant: "Harbor cafe" }],
      nextCursor: null,
    });
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Load more transactions" }));
  expect(await screen.findByText("Harbor cafe")).toBeInTheDocument();
  expect(h.api.listFinanceTransactions).toHaveBeenLastCalledWith(
    expect.objectContaining({ cursor: "next", limit: 50 }),
  );
});

it("names money in, money between accounts and what still needs the person, in rows and columns", async () => {
  const items = [
    { ...transaction, id: account, merchant: "Acme payroll", direction: "income", pending: true },
    { ...transaction, id: category, merchant: "To savings", direction: "transfer" },
    { ...transaction, merchant: "Uncategorized shop", category: null, needsReview: false },
  ];
  h.api.listFinanceTransactions.mockResolvedValue({ items, nextCursor: null });
  h.api.listFinanceAccounts.mockResolvedValue({ ...accounts, accounts: [] });
  const wide = mount();
  expect(
    await screen.findByRole("button", {
      name: "Acme payroll, +$12.50, Nov 10, Groceries, Pending · Needs review",
    }),
  ).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /^To savings, \$12\.50/ })).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Uncategorized shop, −$12.50, Nov 10, Uncategorized" }),
  ).toBeInTheDocument();
  wide.unmount();
  h.width = 500;
  mount();
  expect(
    await screen.findByText("Nov 10 · Groceries · Pending · Needs review"),
  ).toBeInTheDocument();
  expect(screen.getByText("Nov 10 · Uncategorized")).toBeInTheDocument();
});

it("reverses a sort and starts merchant names from A", async () => {
  h.search = "?sortBy=amount&sortDirection=asc";
  mount();
  await screen.findByText("Corner market");
  fireEvent.click(screen.getByRole("button", { name: "Sort by amount, ascending" }));
  expect(lastHref()).toBe("/finances/transactions?sortBy=amount&sortDirection=desc");
  fireEvent.click(screen.getByRole("button", { name: "Sort by merchant, not sorted" }));
  expect(lastHref()).toBe("/finances/transactions?sortBy=merchant&sortDirection=asc");
  fireEvent.click(screen.getByRole("button", { name: /^Sorted by/ }));
  expect(lastHref()).toBe("/finances/transactions");
  fireEvent.click(screen.getByRole("button", { name: "Posted" }));
  expect(lastHref()).toContain("pending=posted");
});

it("words a range with one end, and names a category once it is known", async () => {
  h.search = `?from=2026-11-01&categoryIds=${category}`;
  const from = mount();
  expect(await screen.findByRole("button", { name: "From Nov 1" })).toBeInTheDocument();
  expect(await screen.findByRole("button", { name: "Groceries" })).toBeInTheDocument();
  from.unmount();
  h.api.getFinanceCategories.mockResolvedValue([]);
  h.search = `?to=2026-11-30&categoryIds=${category}`;
  mount();
  expect(await screen.findByRole("button", { name: "Through Nov 30" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Category" })).toBeInTheDocument();
});

it("follows a new address, keeping the earlier rows until the next ones arrive", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const page = () => (
    <QueryClientProvider client={client}>
      <FinanceTransactionsRoute />
    </QueryClientProvider>
  );
  const view = render(page());
  await screen.findByText("Corner market");
  let arrive!: (value: unknown) => void;
  h.api.listFinanceTransactions.mockReturnValue(
    new Promise((resolve) => {
      arrive = resolve;
    }),
  );
  h.search = "?search=harbor&pending=pending";
  view.rerender(page());
  expect(await screen.findByLabelText("Updating transactions")).toBeInTheDocument();
  expect(screen.getByText("Corner market")).toBeInTheDocument();
  expect(screen.getByRole("textbox", { name: "Search transactions" })).toHaveValue("harbor");
  fireEvent.click(screen.getByRole("button", { name: "All" }));
  expect(lastHref()).toBe("/finances/transactions?search=harbor");
  await act(async () => arrive({ items: [], nextCursor: null }));
  expect(await screen.findByText("Nothing matches “harbor”.")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
  expect(screen.queryByDisplayValue("harbor")).toBeNull();
});

it("holds the next page command while a page is loading", async () => {
  h.api.listFinanceTransactions
    .mockResolvedValueOnce({ items: [transaction], nextCursor: "next" })
    .mockReturnValue(new Promise(() => undefined));
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Load more transactions" }));
  fireEvent.click(await screen.findByText("Loading…"));
  expect(h.api.listFinanceTransactions).toHaveBeenCalledTimes(2);
});

it("selects ledger columns using the remaining space after navigation, chat and card padding", () => {
  const item = { ...transaction, direction: "income" as const };
  for (const width of [400, 452, 532, 316, 392, 452, 492])
    expect(ledgerColumns(width, [item])).toBeNull();
  expect(ledgerColumns(572, [item])).not.toBeNull();
  expect(ledgerColumns(572, [{ ...item, amount: 123456789.12, currencyCode: "EUR" }])).toBeNull();
  expect(
    ledgerColumns(960, [{ ...item, amount: 123456789.12, currencyCode: "EUR" }])?.amount.minWidth,
  ).toBeGreaterThan(96);
});

it("keeps decimal input mounted while applying dollar bounds, and labels legacy unitless ranges", async () => {
  const view = mount();
  await screen.findByText("Corner market");
  fireEvent.click(screen.getByRole("button", { name: /^Filters and sort/ }));
  const input = screen.getByLabelText("At least");
  for (const value of ["5", "50", "50.", "50.25"]) {
    fireEvent.change(input, { target: { value } });
    expect(screen.getByLabelText("At least")).toBe(input);
    expect(input).toHaveValue(value);
  }
  expect(h.setParams).toHaveBeenLastCalledWith(
    expect.objectContaining({ amountCurrency: "USD", minAmount: "50.25" }),
  );
  expect(h.navigate).not.toHaveBeenCalled();
  view.unmount();
  h.search = "?minAmount=50&maxAmount=50";
  mount();
  expect(
    await screen.findByRole("button", { name: "50.00 to 50.00 · All currencies" }),
  ).toBeInTheDocument();
});

it("shows the same fractional JPY amount in the ledger and its filter", async () => {
  h.search = "?amountCurrency=JPY&maxAmount=123.45";
  h.api.listFinanceTransactions.mockResolvedValue({
    items: [{ ...transaction, amount: 123.45, currencyCode: "JPY" }],
    nextCursor: null,
  });
  mount();
  expect(await screen.findByText(/^−JPY\s123\.45$/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /JPY\s123\.45 or less/ })).toBeInTheDocument();
});

it("sends one selected currency to the API and clears it with the bound", async () => {
  h.search = "?amountCurrency=EUR&maxAmount=50";
  mount();
  await screen.findByText("Corner market");
  expect(h.api.listFinanceTransactions).toHaveBeenCalledWith(
    expect.objectContaining({ maxAmount: 50, amountCurrency: "EUR" }),
  );
  fireEvent.click(screen.getByRole("button", { name: /EUR.*50.00 or less/ }));
  expect(lastHref()).toBe("/finances/transactions");
});

it("keeps the entered bounds when narrowing a legacy all-currency range and widening it again", async () => {
  h.search = "?maxAmount=50&hasNotes=false&uncategorized=true";
  mount();
  await screen.findByText("Corner market");
  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
  expect(screen.getByRole("button", { name: "No notes" })).toBeInTheDocument();
  click(/^Filters and sort/);
  click("Currency, All currencies");
  click("USD");
  expect(h.setParams).toHaveBeenLastCalledWith(
    expect.objectContaining({ amountCurrency: "USD", maxAmount: "50", hasNotes: "false" }),
  );
  click("Currency, USD");
  click("All currencies");
  expect(h.setParams).toHaveBeenLastCalledWith(
    expect.objectContaining({ amountCurrency: undefined, maxAmount: "50" }),
  );
  fireEvent.change(screen.getByLabelText("At most"), { target: { value: "25" } });
  expect(h.setParams).toHaveBeenLastCalledWith(
    expect.objectContaining({ amountCurrency: undefined, maxAmount: "25" }),
  );
  fireEvent.change(screen.getByLabelText("At most"), { target: { value: "" } });
  expect(h.setParams).toHaveBeenLastCalledWith(
    expect.objectContaining({ amountCurrency: undefined, maxAmount: undefined }),
  );
});

it("waits for a monetary bound before putting the selected currency in the address", async () => {
  mount();
  await screen.findByText("Corner market");
  fireEvent.click(screen.getByRole("button", { name: /^Filters and sort/ }));
  fireEvent.click(screen.getByRole("button", { name: "Currency, USD" }));
  fireEvent.click(screen.getByRole("button", { name: "All currencies" }));
  expect(h.setParams).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("At least"), { target: { value: "20" } });
  expect(h.setParams).toHaveBeenLastCalledWith(
    expect.objectContaining({ minAmount: "20", amountCurrency: undefined }),
  );
});
