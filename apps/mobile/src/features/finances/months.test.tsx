// @vitest-environment jsdom

import { ApiClientError } from "@personal-os/api-client";
import type { FinanceMonths } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type PropsWithChildren, useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MonthsPhone, Spark } from "./months";
import { UsualMonthCard } from "./months-card";
import { useMonthFinished } from "./months-data";
import { categoryId, monthsFixture } from "./months-fixture";
import { MonthsWide } from "./months-wide";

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
  width: 1240,
  params: {} as Record<string, string>,
  stored: new Map<string, string>(),
  router: { navigate: vi.fn(), push: vi.fn(), setParams: vi.fn(), back: vi.fn() },
  api: {} as Record<string, ReturnType<typeof vi.fn>>,
}));
vi.mock("../../components/header-page", () => ({ useWorkspaceHeader: vi.fn() }));
vi.mock("react-native", async () => {
  const native = await import("../../../test/native");
  // Drawings wait for their width, which the browser stand-in never measures.
  const View = ({
    onLayout,
    ...props
  }: Parameters<typeof native.View>[0] & { onLayout?: (event: unknown) => void }) => {
    // biome-ignore lint/correctness/useExhaustiveDependencies: a view is measured once.
    useEffect(() => {
      onLayout?.({ nativeEvent: { layout: { width: h.width, height: 100 } } });
    }, []);
    return <native.View {...props} />;
  };
  return {
    ...native,
    View,
    Platform: { OS: "ios" },
    Alert: { alert: vi.fn() },
    AppState: { currentState: "active", addEventListener: () => ({ remove: vi.fn() }) },
  };
});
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
vi.mock("../../components/device-storage", () => ({
  getItemAsync: async (key: string) => h.stored.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => void h.stored.set(key, value),
}));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/screen", () => ({
  Screen: ({ children }: PropsWithChildren) => <main>{children}</main>,
}));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { status: "signedIn", user: { id: "owner", planningTimezone: "America/New_York" } },
    session: { api: () => h.api, epoch: () => 1 },
  }),
}));

const dining = categoryId("Dining");
const budget = (limit: number, updatedAt = "2026-12-01T00:00:00.000Z") => ({
  budget: {
    id: "00000000-0000-4000-8000-0000000000b1",
    category: "Dining",
    categoryId: dining,
    bucketId: null,
    limit,
    month: "2026-12",
    updatedAt,
  },
});
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-05T17:00:00Z"), toFake: ["Date"] });
  h.params = {};
  h.stored.clear();
  h.api = {
    getFinanceMonths: vi.fn().mockResolvedValue(monthsFixture),
    getFinanceBudgetStatus: vi.fn().mockResolvedValue([budget(450)]),
    createFinanceBudget: vi.fn().mockResolvedValue({}),
  };
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});
const wrap = (children: React.ReactNode) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}
    >
      {children}
    </QueryClientProvider>,
  );
const open = (params: Record<string, string> = {}, view?: Partial<FinanceMonths>) => {
  h.params = params;
  if (view) h.api.getFinanceMonths?.mockResolvedValue({ ...monthsFixture, ...view });
  return wrap(<MonthsPhone />);
};
const heading = (name: string | RegExp) => screen.findByRole("heading", { name });
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const monthsPath = (params: Record<string, string>) => ({ pathname: "/finances/months", params });
const spendingFor = (month: string) => {
  const [call] = h.router.navigate.mock.calls.at(-1) ?? [];
  expect(call.pathname).toBe("/finances/spending");
  expect(JSON.stringify(call.params)).toContain(month);
  return JSON.stringify(call.params);
};

describe("Months on iPhone", () => {
  it("opens on the usual month, and shows one month when it is tapped", async () => {
    open();
    await heading("You keep about $1,930 a month");
    expect(screen.getByText("Average of June to November. Tap a month.")).toBeTruthy();
    expect(button("In $8,968")).toBeTruthy();
    expect(screen.getByText("Plan on $8,250")).toBeTruthy();
    expect(screen.getByText("40% of spending")).toBeTruthy();
    fireEvent.click(button("July, $12,403 in, $6,700 out, $5,703 kept"));
    await heading("You kept $5,703 in July");
    expect(screen.getByText("Three paychecks")).toBeTruthy();
    expect(screen.getByText("$366 less")).toBeTruthy();
    expect(screen.queryByText("Worth knowing")).toBeNull();
    fireEvent.click(button("Out $6,700"));
    expect(h.router.push).toHaveBeenCalledWith(monthsPath({ view: "out", month: "2026-07" }));
    fireEvent.click(button("In $12,403"));
    expect(h.router.push).toHaveBeenLastCalledWith(monthsPath({ view: "in", month: "2026-07" }));
    fireEvent.click(button("Average"));
    await heading("You keep about $1,930 a month");
    // A second tap on the same month also goes back.
    fireEvent.click(button("July, $12,403 in, $6,700 out, $5,703 kept"));
    fireEvent.click(button("July, $12,403 in, $6,700 out, $5,703 kept"));
    await heading("You keep about $1,930 a month");
  });

  it("opens the month a link names, and the purchase and category behind it", async () => {
    open({ month: "2026-08" });
    await heading("You spent $422 more than came in");
    expect(screen.getByText("Over")).toBeTruthy();
    fireEvent.click(screen.getByText("Northside Electronics, $2,299"));
    expect(h.router.push).toHaveBeenCalledWith({
      pathname: "/finance-transaction",
      params: { id: "00000000-0000-4000-8000-000000000099" },
    });
    fireEvent.click(screen.getByText("Shopping"));
    expect(h.router.push).toHaveBeenLastCalledWith(
      monthsPath({ view: "category", category: categoryId("Shopping") }),
    );
    fireEvent.click(screen.getByText("Net worth"));
    expect(h.router.push).toHaveBeenLastCalledWith(monthsPath({ view: "worth" }));
    expect(screen.getByText("$422 over, markets −$190")).toBeTruthy();
  });

  it("shows what is still to come this month", async () => {
    open({ month: "2026-12" });
    await heading("On track to keep $6,180");
    expect(screen.getByText("Still to come")).toBeTruthy();
    expect(screen.getByText("One more paycheck")).toBeTruthy();
    expect(screen.getByText("So far")).toBeTruthy();
  });

  it("shows this month alone while the rest arrive, and nothing to tap", async () => {
    open({}, { average: null, notes: [], history: { from: "2026-12-01", loading: true } });
    await heading("Getting your past months");
    expect(button("In $8,250")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^July/ })).toBeNull();
    expect(screen.queryByText("Net worth")).toBeNull();
    fireEvent.click(button("Out $4,937"));
    expect(h.router.push).toHaveBeenCalledWith(monthsPath({ view: "out", month: "2026-12" }));
  });

  it("says which month can't be read, and never gives it numbers", async () => {
    const months = monthsFixture.months.map((item) =>
      item.month === "2026-09"
        ? { ...item, state: "unreadable" as const, totals: null, categories: [], netWorth: null }
        : item,
    );
    open({}, { months });
    fireEvent.click(await screen.findByRole("button", { name: "September, not complete" }));
    await heading("September doesn’t add up yet");
    expect(screen.queryByRole("button", { name: /^In \$/ })).toBeNull();
    expect(screen.queryByText("Net worth")).toBeNull();
  });

  it("says so when a month's balances aren't known, and lists every category on request", async () => {
    const extra = ["Pets", "Gifts"].map((name, index) => ({
      id: name,
      name,
      categoryIds: [null],
      cents: 10 + index,
      billCents: 0,
      shops: [],
    }));
    const months = monthsFixture.months.map((item) => ({
      ...item,
      netWorth: null,
      categories: [...item.categories, ...extra],
    }));
    open(
      {},
      {
        months,
        average: monthsFixture.average && {
          ...monthsFixture.average,
          netWorth: null,
          categories: [...monthsFixture.average.categories, ...extra],
        },
      },
    );
    await screen.findByText("An account’s older balance isn’t known");
    expect(screen.queryByText("Pets")).toBeNull();
    fireEvent.click(screen.getByText("Show all 10"));
    expect(screen.getByText("Pets")).toBeTruthy();
    expect(screen.getAllByText("Under 1% of spending")).toHaveLength(2);
  });

  it("offers another try when the months don't load", async () => {
    h.api.getFinanceMonths?.mockRejectedValue(new Error("offline"));
    open();
    await heading("I couldn’t load your months");
    h.api.getFinanceMonths?.mockResolvedValue(monthsFixture);
    fireEvent.click(button("Retry"));
    await heading("You keep about $1,930 a month");
  });

  it("names a new person's empty page", async () => {
    open({}, { months: [], average: null, notes: [], history: { from: null, loading: false } });
    await heading("No months yet");
    expect(screen.queryByText("Net worth")).toBeNull();
  });
});

describe("the pages under Months", () => {
  it("shows where money comes from, and what isn't income", async () => {
    open({ view: "in" });
    await heading("About $8,970 comes in a month");
    expect(screen.getByText("Most months it’s two paychecks, $8,250.")).toBeTruthy();
    expect(screen.getByText("13 paychecks in 6 months")).toBeTruthy();
    expect(screen.getByText("Paid back to you")).toBeTruthy();
    expect(screen.queryByText("Other deposits")).toBeNull();
  });
  it("shows one month's income, with a deposit nohmi doesn't recognize", async () => {
    const months = monthsFixture.months.map((item) => ({
      ...item,
      sources: [
        ...item.sources,
        { name: "Olmsted", kind: "other" as const, cents: 4_000, count: 1 },
      ],
      notIncome: { paidBackCents: 0, betweenAccountsCents: 0, unsortedCents: 25_000 },
    }));
    open({ view: "in", month: "2026-07" }, { months });
    await heading("$12,403 came in during July");
    expect(screen.getByText("Where it came from")).toBeTruthy();
    expect(screen.getByText("Olmsted")).toBeTruthy();
    expect(screen.getByText("Other deposits")).toBeTruthy();
    expect(screen.queryByText("Paid back to you")).toBeNull();
  });
  it("says a usual month isn't ready before one has finished", async () => {
    open({ view: "in" }, { average: null });
    await heading("Your usual month isn’t ready");
    cleanup();
    open({ view: "out" }, { average: null });
    await heading("Your usual month isn’t ready");
  });
  it("sizes spending by category, and opens one", async () => {
    open({ view: "out" });
    await heading("About $7,040 goes out a month");
    fireEvent.click(button("Rent, $2,800, mostly bills"));
    expect(h.router.push).toHaveBeenCalledWith(
      monthsPath({ view: "category", category: categoryId("Rent") }),
    );
  });
  it("folds the smallest categories into one tile, and opens a month's charges", async () => {
    const small = Array.from({ length: 3 }, (_, index) => ({
      id: `small-${index}`,
      name: `Small ${index}`,
      categoryIds: [null],
      cents: 5_000,
      billCents: 0,
      shops: [],
    }));
    const months = monthsFixture.months.map((item) => ({
      ...item,
      categories: [...item.categories, ...small],
    }));
    open({ view: "out", month: "2026-07" }, { months });
    await heading("$6,700 went out in July");
    expect(screen.getByLabelText("3 more, $150")).toBeTruthy();
    fireEvent.click(screen.getByText("See July’s charges"));
    expect(spendingFor("2026-07-01")).toContain("personal_cost");
  });
  it("shows how net worth moved, and leads to the accounts", async () => {
    open({ view: "worth" });
    await heading("Your net worth grows about $2,160 a month");
    expect(screen.getByText("$51,427 today. Most of the growth is saving.")).toBeTruthy();
    expect(screen.getByText("December so far")).toBeTruthy();
    expect(screen.getByText("Older balances are worked back from your transactions.")).toBeTruthy();
    fireEvent.click(screen.getByText("See your accounts"));
    expect(h.router.navigate).toHaveBeenCalledWith("/finances/accounts");
  });
  it("says net worth in the words its history allows", async () => {
    const { average, months } = monthsFixture;
    if (!average?.netWorth) throw new Error("fixture");
    const worth = average.netWorth;
    open(
      { view: "worth" },
      { average: { ...average, netWorth: { ...worth, marketsCents: worth.changeCents } } },
    );
    await screen.findByText(/Most of the growth is markets\./);
    cleanup();
    open(
      { view: "worth" },
      { average: { ...average, netWorth: { ...worth, changeCents: -5_000 } } },
    );
    await heading("Your net worth falls about $50 a month");
    cleanup();
    open({ view: "worth" }, { average: null });
    await heading("Net worth is up $3,493 so far this month");
    cleanup();
    const old = months.map((item) =>
      item.state === "current" ? { ...item, netWorth: null } : item,
    );
    open({ view: "worth" }, { average: null, months: old.slice(0, 3) });
    await heading("Net worth is down $612 in August");
    cleanup();
    open({ view: "worth" }, { months: months.map((item) => ({ ...item, netWorth: null })) });
    await heading("Not enough balances yet");
  });
});

/** The toast with these words, however it was shown. */
const said = (words: string) =>
  [h.toast, h.toast.success, h.toast.error, h.toast.info]
    .flatMap((show) => show.mock.calls as [string, Record<string, never>?][])
    .find(([title]) => title === words) as
    | [string, { action: { onClick: (event: unknown) => void } }]
    | undefined;

describe("one category", () => {
  const openDining = () => open({ view: "category", category: dining });
  it("tells its story and opens a month's charges in it", async () => {
    openDining();
    await heading("Dining has gone up every month");
    expect(screen.getByText("Why it went up")).toBeTruthy();
    fireEvent.click(button("November, $498. See the charges"));
    expect(spendingFor("2026-11-01")).toContain(dining);
  });
  it("proposes a limit that fits, saves it on Yes, and puts it back on Undo", async () => {
    openDining();
    await screen.findByText("Set Dining to $500?");
    expect(
      screen.getByText("It’s $450 now, and you’ve passed that in two of six months."),
    ).toBeTruthy();
    h.api.getFinanceBudgetStatus?.mockResolvedValue([budget(500, "2026-12-05T17:00:00.000Z")]);
    fireEvent.click(button("Set $500: Set Dining to $500?"));
    await waitFor(() =>
      expect(h.api.createFinanceBudget).toHaveBeenCalledWith({
        budgetId: "00000000-0000-4000-8000-0000000000b1",
        expectedBudgetUpdatedAt: "2026-12-01T00:00:00.000Z",
        category: "Dining",
        month: "2026-12",
        limit: 500,
      }),
    );
    await waitFor(() => expect(said("Dining is now $500 a month")).toBeTruthy());
    const undo = said("Dining is now $500 a month")?.[1].action;
    await act(async () => undo?.onClick({ preventDefault: () => {} }));
    await waitFor(() =>
      expect(h.api.createFinanceBudget).toHaveBeenLastCalledWith(
        expect.objectContaining({
          limit: 450,
          expectedBudgetUpdatedAt: "2026-12-05T17:00:00.000Z",
        }),
      ),
    );
  });
  it("remembers Keep on this device and doesn't ask again", async () => {
    openDining();
    fireEvent.click(await screen.findByRole("button", { name: "Keep $450: Set Dining to $500?" }));
    await waitFor(() => expect(h.stored.size).toBe(1));
    expect(h.api.createFinanceBudget).not.toHaveBeenCalled();
    cleanup();
    openDining();
    await heading("Dining has gone up every month");
    await waitFor(() => expect(h.api.getFinanceBudgetStatus).toHaveBeenCalledTimes(2));
    expect(screen.queryByText("Set Dining to $500?")).toBeNull();
  });
  it("keeps the question when the limit couldn't be saved", async () => {
    h.api.createFinanceBudget?.mockRejectedValue(new Error("offline"));
    openDining();
    await screen.findByText("Set Dining to $500?");
    fireEvent.click(button("Set $500: Set Dining to $500?"));
    await waitFor(() =>
      expect(said("Couldn’t confirm this decision. You can retry.")).toBeTruthy(),
    );
    expect(said("Dining is now $500 a month")).toBeUndefined();
  });
  it("says when a change waits for approval", async () => {
    h.api.createFinanceBudget?.mockResolvedValue({ status: "pending_approval" });
    openDining();
    await screen.findByText("Set Dining to $500?");
    fireEvent.click(button("Set $500: Set Dining to $500?"));
    await waitFor(() =>
      expect(said("Submitted for approval. The limit hasn’t changed.")).toBeTruthy(),
    );
  });
  it.each([
    ["conflict", 409, "The decision changed. Check the latest proposal."],
    ["forbidden", 403, null],
  ] as const)("never says it saved after a %s answer", async (code, status, words) => {
    h.api.createFinanceBudget?.mockRejectedValue(
      new ApiClientError({ code: code.toUpperCase(), message: "No", status }),
    );
    openDining();
    await screen.findByText("Set Dining to $500?");
    fireEvent.click(button("Set $500: Set Dining to $500?"));
    await waitFor(() => expect(h.api.createFinanceBudget).toHaveBeenCalledOnce());
    if (words) await waitFor(() => expect(said(words)).toBeTruthy());
    expect(said("Dining is now $500 a month")).toBeUndefined();
  });
  it("leaves a limit alone on Undo when it changed again since", async () => {
    h.api.getFinanceBudgetStatus?.mockResolvedValue([
      { budget: { ...budget(450).budget, bucketId: "bucket" } },
    ]);
    openDining();
    await screen.findByText("Set Dining to $500?");
    h.api.getFinanceBudgetStatus?.mockResolvedValue([budget(700)]);
    fireEvent.click(button("Set $500: Set Dining to $500?"));
    await waitFor(() => expect(said("Dining is now $500 a month")).toBeTruthy());
    expect(h.api.createFinanceBudget).toHaveBeenCalledWith(
      expect.objectContaining({ bucketId: "bucket" }),
    );
    await act(async () =>
      said("Dining is now $500 a month")?.[1].action.onClick({ preventDefault: () => {} }),
    );
    await waitFor(() => expect(said("It changed again since. Nothing was undone.")).toBeTruthy());
    expect(h.api.createFinanceBudget).toHaveBeenCalledOnce();
  });
  it("says so when the undo itself waits for approval", async () => {
    openDining();
    await screen.findByText("Set Dining to $500?");
    h.api.getFinanceBudgetStatus?.mockResolvedValue([budget(500)]);
    fireEvent.click(button("Set $500: Set Dining to $500?"));
    await waitFor(() => expect(said("Dining is now $500 a month")).toBeTruthy());
    h.api.createFinanceBudget?.mockResolvedValue({ status: "pending_approval" });
    await act(async () =>
      said("Dining is now $500 a month")?.[1].action.onClick({ preventDefault: () => {} }),
    );
    await waitFor(() =>
      expect(said("This change couldn’t be undone. Nothing was changed.")).toBeTruthy(),
    );
  });
  it("tells a category's average when nothing has finished, and opens one from the page of a single month", async () => {
    const [last] = monthsFixture.months.slice(-1);
    open({ view: "category", category: dining }, { average: null, months: last ? [last] : [] });
    await heading("$412 on Dining so far");
    expect(screen.queryByText("Decisions")).toBeNull();
    cleanup();
    open({}, { average: null, notes: [], months: last ? [last] : [] });
    await heading("Your usual month isn’t ready");
    expect(screen.queryByRole("button", { name: /^December so far/ })).toBeNull();
  });
  it("asks nothing about a category without one limit", async () => {
    h.api.getFinanceBudgetStatus?.mockResolvedValue([]);
    openDining();
    await heading("Dining has gone up every month");
    expect(screen.queryByText("Decisions")).toBeNull();
  });
  it("says so when the category has no spending left", async () => {
    open({ view: "category", category: "gone" });
    await heading("Nothing here now");
  });
});

describe("the card on Overview", () => {
  it("says the usual month and opens Months", () => {
    wrap(<UsualMonthCard view={monthsFixture} />);
    fireEvent.click(button("You keep about $1,930 a month. $8,970 in, $7,040 out"));
    expect(h.router.push).toHaveBeenCalledWith(monthsPath({}));
  });
  it("waits for a bank, and says when no month has finished", () => {
    const { container } = wrap(
      <UsualMonthCard view={{ ...monthsFixture, history: { from: null, loading: false } }} />,
    );
    expect(container.textContent).toBe("");
    cleanup();
    const months = monthsFixture.months.map((item, index) =>
      index ? item : { ...item, state: "gap" as const },
    );
    wrap(<UsualMonthCard view={{ ...monthsFixture, months, average: null }} />);
    expect(button(/^Your usual month isn’t ready/)).toBeTruthy();
  });
  it("draws a category's months whether or not one is picked", () => {
    wrap(
      <>
        <Spark values={[1, 2, 3]} />
        <Spark values={[1, 2, 3]} picked={1} />
      </>,
    );
    const strong = [...document.querySelectorAll("rect")].map((bar) => bar.getAttribute("opacity"));
    expect(strong).toEqual(["1", "1", "0.35", "0.35", "1", "0.35"]);
  });
});

describe("Months in the browser and on the Mac", () => {
  const openWide = (params: Record<string, string> = {}) => {
    h.params = params;
    return wrap(<MonthsWide />);
  };
  it("puts every month beside the others, and opens the charges behind a number", async () => {
    openWide();
    const table = await screen.findByRole("table", { name: "Every month" });
    expect(within(table).getByText("Dec so far")).toBeTruthy();
    expect(within(table).getByText("+$2,156")).toBeTruthy();
    fireEvent.click(button("Shopping in August, $3,011, well above usual. See the charges"));
    expect(spendingFor("2026-08-01")).toContain(categoryId("Shopping"));
    fireEvent.click(button("Out in July, $6,700. See the charges"));
    spendingFor("2026-07-01");
  });
  it("picks a month from the picture or the table, and goes back to the average", async () => {
    openWide({ month: "2026-08" });
    await heading("You spent $422 more than came in");
    fireEvent.click(button("Average"));
    await heading("You keep about $1,930 a month");
    const [inPicture, inTable] = screen.getAllByRole("button", { name: "Show July" });
    fireEvent.click(inTable as HTMLElement);
    await heading("You kept $5,703 in July");
    fireEvent.click(inTable as HTMLElement);
    await heading("You keep about $1,930 a month");
    fireEvent.click(inPicture as HTMLElement);
    await heading("You kept $5,703 in July");
    fireEvent.click(inPicture as HTMLElement);
    await heading("You keep about $1,930 a month");
  });
  it("leaves an unreadable month and a missing average blank, never zero", async () => {
    h.width = 600;
    h.api.getFinanceMonths?.mockResolvedValue({
      ...monthsFixture,
      average: null,
      months: monthsFixture.months.map((item) =>
        item.month === "2026-09"
          ? { ...item, state: "unreadable", totals: null, netWorth: null }
          : item,
      ),
    });
    openWide({ month: "2026-09" });
    await heading("September doesn’t add up yet");
    const table = screen.getByRole("table", { name: "Every month" });
    expect(within(table).getAllByText("–").length).toBeGreaterThan(3);
    expect(within(table).queryByText("Average")).toBeNull();
    h.width = 1240;
  });
});

describe("the month that just finished", () => {
  function Finished() {
    const news = useMonthFinished();
    return news ? (
      <button type="button" onClick={news.seen}>
        {news.title}
      </button>
    ) : (
      <p>No news</p>
    );
  }
  const fresh = { ...monthsFixture, asOf: "2026-12-05" };
  it("is news once, until it has been seen on this device", async () => {
    h.api.getFinanceMonths?.mockResolvedValue(fresh);
    wrap(<Finished />);
    fireEvent.click(
      await screen.findByRole("button", {
        name: "You kept $1,643 in November, $288 under your average.",
      }),
    );
    cleanup();
    wrap(<Finished />);
    await waitFor(() => expect(h.api.getFinanceMonths).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("No news")).toBeTruthy();
  });
  it("isn't even read outside the days it can be news", () => {
    vi.setSystemTime(new Date("2026-12-22T17:00:00Z"));
    wrap(<Finished />);
    expect(screen.getByText("No news")).toBeTruthy();
    expect(h.api.getFinanceMonths).not.toHaveBeenCalled();
  });
});
