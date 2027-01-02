// @vitest-environment jsdom

import type { FinanceGlance, FinancePayday } from "@personal-os/domain";
import { addDays } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { HeaderPage } from "../../components/header-page";
import type { OwnDecision } from "../decisions/decision-stack";
import { monthsFixture } from "./months-fixture";
import { onboardingFixture } from "./onboarding-fixture";
import { FinanceOverviewScreen } from "./overview";
import { paydayPicture } from "./payday";
import { PaydayPhone } from "./payday-phone";
import { upcomingScope } from "./presentation";

vi.mock("../../components/dropdown", () => import("../../../test/dropdown"));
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
  alert: vi.fn(),
  link: vi.fn(),
  deviceZone: null as string | null,
  finished: null as { month: string; title: string; line: string; seen: () => void } | null,
  router: { navigate: vi.fn(), push: vi.fn() },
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
  Alert: { alert: h.alert },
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
  Rect: "rect",
  Stop: "stop",
  Text: "text",
}));
vi.mock("expo-crypto", () => ({ randomUUID: () => crypto.randomUUID() }));
vi.mock("expo-router", () => ({
  router: h.router,
  useFocusEffect: vi.fn(),
  Stack: { Screen: () => null },
}));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/screen", () => ({
  Screen: ({ children, refreshScope }: PropsWithChildren<{ refreshScope?: string[] }>) => (
    <main data-refresh={refreshScope?.join()}>{children}</main>
  ),
}));
vi.mock("./months-data", async (original) => ({
  ...(await original<typeof import("./months-data")>()),
  useMonthFinished: () => h.finished,
}));
vi.mock("./setup-flow", () => ({ FinanceSetupFlow: () => null }));
vi.mock("./plaid-link", () => ({ canLinkBank: () => true }));
vi.mock("./bank-link", () => ({ useBankLink: () => ({ pending: false, start: h.link }) }));
vi.mock("../decisions/inbox-stack", async () => {
  const { DecisionStack, decideOwn } = await import("../decisions/decision-stack");
  return {
    InboxStack: ({ workspaces, lead }: { workspaces: string[]; lead: OwnDecision[] }) => (
      <>
        <DecisionStack decisions={lead} decide={decideOwn} />
        {workspaces.length > 0 && <div>Stack for {workspaces.join()}</div>}
      </>
    ),
  };
});
vi.mock("../calendar/away", async (original) => ({
  ...(await original<typeof import("../calendar/away")>()),
  deviceTimeZone: () => h.deviceZone,
}));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { status: "signedIn", user: { id: "owner", planningTimezone: "America/New_York" } },
    session: { api: () => h.api, epoch: () => 1 },
  }),
}));

const today = upcomingScope("America/New_York").from;
const until = addDays(today, 9);
const glance: FinanceGlance = {
  state: "okay",
  headline: "You’re okay",
  reason: "$900 left",
  reasonCode: "okay",
  currencyCode: "USD",
  leftToSpend: { amountCents: 90_000, untilDate: until },
  categories: [],
  nextBill: null,
  openQuestions: 0,
  goal: null,
  computedAt: `${today}T12:00:00.000Z`,
  timeZone: "America/New_York",
  lastVerdictChange: null,
};
const payday: FinancePayday = {
  asOf: today,
  state: "waiting",
  unavailableReason: null,
  paycheck: null,
  nextPayday: until,
  billsBeforePaydayCents: 8_400,
  billsBeforePaydayCount: 1,
  safeToSpendCents: 90_000,
  heldCents: 0,
  decisions: [],
  holds: [],
  settled: [],
};
const paycheck = {
  transactionId: "00000000-0000-4000-8000-000000000021",
  incomeStreamId: "00000000-0000-4000-8000-000000000031",
  name: "Harbor payroll",
  accountName: "Checking",
  amountCents: 200_000,
  receivedDate: today,
};
const suggestedPaycheck = {
  incomeStreamId: "00000000-0000-4000-8000-000000000041",
  revision: 4,
  name: "Harbor payroll",
  accountName: "Savings",
  amountCents: 300_000,
  cadence: "biweekly" as const,
  lastDate: null,
  nextDate: until,
};
const electric = {
  key: "electric",
  displayName: "Electric",
  localDate: addDays(today, 3),
  source: { kind: "obligation", id: "electric" },
  inCurrentSchedule: true,
  matchState: "expected",
  remainingExpectedCents: 8_400,
  currencyCode: "USD",
};
const account = {
  id: "account-1",
  name: "Everyday checking",
  institution: "Example bank",
  currencyCode: "USD",
  balance: 1_948,
  includeInPlanning: true,
  kind: "cash",
  provider: "manual",
  ownershipType: "individual",
  ownershipShare: 1,
  synchronization: { state: "current", lastSuccessAt: null },
  status: "manual",
  accountMask: null,
};
const dropped = {
  ...account,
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
};
const accountList = (accounts: unknown[]) => ({
  accounts,
  totals: {},
  accountSemantics: {
    possibleDuplicateGroups: [],
    unresolvedOwnershipAccountIds: [],
    excludedAccountIds: [],
    trustworthy: true,
  },
});
beforeEach(() => {
  h.deviceZone = null;
  h.api = {
    getFinanceGlance: vi.fn().mockResolvedValue(glance),
    getFinancePayday: vi.fn().mockResolvedValue(payday),
    getFinanceOnboarding: vi.fn().mockResolvedValue(onboardingFixture()),
    listFinanceAccounts: vi.fn().mockResolvedValue(accountList([account])),
    listFinanceActionReviews: vi.fn().mockResolvedValue([]),
    listFinanceQuestions: vi.fn().mockResolvedValue([]),
    listFinanceRecurringOccurrences: vi
      .fn()
      .mockResolvedValue({ occurrences: [electric], unavailableSources: [] }),
    listFinanceRecurringObligations: vi.fn().mockResolvedValue([]),
    listFinanceActivity: vi.fn().mockResolvedValue({ entries: [], nextCursor: null }),
    getFinanceSpending: vi.fn().mockResolvedValue({
      snapshot: { netCents: 4_200, coverage: "complete", bins: [] },
      currency: { unsupported: [] },
      source: { freshness: "current" },
      groups: [],
    }),
  };
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
function open(view = <FinanceOverviewScreen />) {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}
    >
      {view}
    </QueryClientProvider>,
  );
}

it("opens on the verdict and the hill, and keeps every section below", async () => {
  open();
  // It goes when the verdict lands, so it stands last and moves nothing.
  expect(screen.getAllByRole("progressbar").at(-1)).toHaveAccessibleName("Checking your money");
  await screen.findByRole("heading", { name: /^\$900 until payday/ });
  expect(screen.getByText(/^You’re okay\. That’s \$100 a day\./)).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Overview" })).toBeTruthy();
  const hill = await screen.findByRole("image", { name: /Bills on the way: Electric \$84/ });
  expect(hill.textContent).toContain("Electric $84");
  expect(hill.textContent).toContain("Payday");
  expect(screen.getByRole("main").getAttribute("data-refresh")).toBe("finances");
  expect(await screen.findByText("Next")).toBeTruthy();
  expect(screen.getByText("$84")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "See upcoming income and bills" }));
  expect(h.router.navigate).toHaveBeenLastCalledWith({
    pathname: "/finances/plan",
    params: { view: "Cash flow" },
  });
  // What left the page is in the "…" menu.
  // The summary covers the page, so the menu is a close button until it is dismissed.
  expect(h.page?.close).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "See bills" }));
  act(() => h.page?.close?.onPress());
  expect(screen.queryByRole("heading", { name: /until payday/ })).toBeNull();
  expect(h.page?.menu?.map(({ label }) => label)).toEqual([
    "Show summary",
    "Months",
    "Progress",
    "Bills & subscriptions",
    "Income",
    "What changed",
    "Reviews and approvals",
  ]);
  for (const row of h.page?.menu?.slice(1) ?? []) row.onPress();
  expect(h.router.navigate).toHaveBeenCalledTimes(4);
  expect(h.router.push).toHaveBeenCalledWith({ pathname: "/finances/months", params: {} });
  act(() => h.page?.menu?.[0]?.onPress());
  expect(await screen.findByRole("heading", { name: /until payday/ })).toBeTruthy();
  expect(screen.queryByText(/Stack for/)).toBeNull();
});

it("shows the next bills together with the payday row above them, so they are never pushed down", async () => {
  let answer = (_: FinancePayday) => {};
  h.api.getFinancePayday?.mockReturnValue(new Promise<FinancePayday>((done) => (answer = done)));
  open();
  await screen.findByRole("heading", { name: /^\$900 until payday/ });
  await screen.findByRole("image", { name: /Bills on the way/ });
  expect(screen.queryByText("$84")).toBeNull();
  await act(async () => answer(payday));
  expect(await screen.findByText("$84")).toBeTruthy();
});

it("turns amber with the server's reason when bills leave too little", async () => {
  h.api.getFinanceGlance?.mockResolvedValue({
    ...glance,
    state: "heads_up",
    headline: "Heads up",
    reason: "Bills leave you $121 short",
    leftToSpend: { amountCents: -12_100, untilDate: until },
  });
  open();
  await screen.findByRole("heading", { name: /^It’s tight until/ });
  expect(screen.getByText(/^\$121 short before payday/)).toBeTruthy();
  await screen.findByRole("image", { name: /It goes below what must stay/ });
});

it("stays in fog with the reason and the cash it can see", async () => {
  h.api.getFinanceGlance?.mockResolvedValue({
    ...glance,
    state: "cant_tell",
    headline: "Can’t tell yet",
    reason: "nohmi hasn’t found a regular payday yet",
    leftToSpend: null,
  });
  h.api.listFinanceAccounts?.mockResolvedValue(
    accountList([account, { ...account, id: "gone", name: "Savings", balance: null }]),
  );
  open();
  await screen.findByText(
    "Can’t tell yet. nohmi hasn’t found a regular payday yet. You have $1,948 in cash now, without Savings.",
  );
  expect(screen.queryByRole("image")).toBeNull();
});

it("reads bills up to a payday beyond the upcoming list, with the ones not yet scheduled", async () => {
  const far = addDays(today, 40);
  h.api.getFinanceGlance?.mockResolvedValue({
    ...glance,
    timeZone: undefined,
    leftToSpend: { amountCents: 90_000, untilDate: far },
  });
  h.api.listFinanceRecurringOccurrences?.mockResolvedValue({
    occurrences: [],
    unavailableSources: [
      { source: { kind: "obligation", id: "gym" }, reason: "unconfirmed_schedule" },
    ],
  });
  h.api.listFinanceRecurringObligations?.mockResolvedValue([
    {
      id: "gym",
      kind: "bill",
      status: "active",
      displayName: "Gym",
      cadence: "monthly",
      nextExpectedDate: addDays(today, 35),
      expectedAmount: 25,
    },
  ]);
  open();
  await screen.findByRole("image", { name: /Gym \$25/ });
  expect(h.api.listFinanceRecurringOccurrences).toHaveBeenCalledWith({ from: today, to: far });
});

it("leaves the hill out when money arrives before payday, and keeps the words", async () => {
  const income = { kind: "income", id: "pay" };
  h.api.listFinanceRecurringOccurrences?.mockResolvedValue({
    occurrences: [electric, { ...electric, key: "pay", displayName: "Side job", source: income }],
    unavailableSources: [],
  });
  open();
  await screen.findByText("Side job");
  expect(screen.getByRole("heading", { name: /^\$900 until payday/ })).toBeTruthy();
  expect(screen.queryByRole("image")).toBeNull();
  cleanup();
  // Pay without a saved schedule is checked by its next date.
  h.api.listFinanceRecurringOccurrences?.mockResolvedValue({
    occurrences: [electric],
    unavailableSources: [{ source: income, reason: "unconfirmed_schedule" }],
  });
  h.api.listFinanceIncomeStreams = vi
    .fn()
    .mockResolvedValue([{ id: "pay", nextExpectedDate: until }]);
  open();
  await screen.findByRole("image", { name: /Electric \$84/ });
});

it("keeps the verdict and says so when the bills can’t be read", async () => {
  h.api.listFinanceRecurringOccurrences?.mockRejectedValue(new Error("offline"));
  open();
  // The page has a problem to show, so nothing covers it and the words are on the sky.
  await screen.findByRole("alert");
  await screen.findByText(/^\$900 until payday.*The bills on the way can’t be shown right now\.$/);
  expect(screen.getAllByRole("heading").map((title) => title.textContent)).not.toContain("$900");
  expect(screen.queryByRole("image")).toBeNull();
});

it("never shows a verdict it couldn’t read or one whose payday has passed", async () => {
  h.api.getFinanceGlance?.mockRejectedValue(new Error("offline"));
  open();
  await screen.findByText("Can’t check your money right now.");
  h.api.getFinanceGlance?.mockResolvedValue({
    ...glance,
    leftToSpend: { amountCents: 90_000, untilDate: today },
  });
  fireEvent.click(await screen.findByRole("button", { name: "Retry loading" }));
  await screen.findByRole("progressbar", { name: "Checking your money" });
  expect(screen.queryByText(/You’re okay/)).toBeNull();
});

it("names a bill whose amount or schedule isn’t settled", async () => {
  h.api.listFinanceRecurringOccurrences?.mockResolvedValue({
    occurrences: [
      { ...electric, matchState: "partially_matched", remainingExpectedCents: null },
      { ...electric, key: "water", displayName: "Water", localDate: addDays(today, 8) },
      { ...electric, key: "paid", displayName: "Paid", matchState: "matched" },
    ],
    unavailableSources: [],
  });
  open();
  expect(await screen.findByText("Amount unknown")).toBeTruthy();
  expect(screen.getByText("Water")).toBeTruthy();
  expect(screen.queryByText("Paid")).toBeNull();
});

it("offers the savings account with the most to spare", async () => {
  h.api.getFinanceGlance?.mockResolvedValue({
    ...glance,
    state: "heads_up",
    reason: "Bills leave you $121 below zero",
    leftToSpend: { amountCents: -12_100, untilDate: until },
  });
  const savings = { ...account, confirmedRole: "savings" };
  h.api.listFinanceAccounts?.mockResolvedValue(
    accountList([
      account,
      { ...savings, id: "small", name: "Small", balance: 400 },
      { ...savings, id: "big", name: "Big", balance: 900 },
      { ...savings, id: "unread", name: "Unread", balance: null },
    ]),
  );
  open();
  expect(await screen.findByText("Move $121 from Big")).toBeTruthy();
  expect(screen.queryByText(/from (Small|Unread)/)).toBeNull();
});

it("says when the answer was read in the phone's time while away", async () => {
  open();
  expect(await screen.findByText("7:00 AM")).toBeTruthy();
  cleanup();
  h.deviceZone = "America/Chicago";
  open();
  expect(await screen.findByText("6:00 AM")).toBeTruthy();
});

it("asks one question at a time, the paycheck first", async () => {
  h.api.getFinanceGlance?.mockResolvedValue({ ...glance, openQuestions: 2 });
  h.api.listFinanceAccounts?.mockResolvedValue(accountList([account, dropped]));
  h.api.getFinancePayday?.mockResolvedValue({ ...payday, suggestedPaycheck });
  open();
  await screen.findByText("Is this your paycheck?");
  // The answer rests on it, so the words stay on the sky and the question isn't covered.
  expect(await screen.findByText(/^\$900 until payday/)).toBeTruthy();
  expect(h.page?.close).toBeUndefined();
  await waitFor(() => expect(h.api.listFinanceAccounts).toHaveBeenCalled());
  expect(screen.queryByText(/Did you close/)).toBeNull();
  expect(screen.queryByText(/Stack for/)).toBeNull();
  cleanup();
  h.api.getFinancePayday?.mockResolvedValue(payday);
  open();
  // Then everything else shares one stack, with the dropped account in front.
  await screen.findByText("Did you close Closing A?");
  expect(await screen.findByText("Stack for finances")).toBeTruthy();
  const answers = screen.getAllByRole("button", { name: /^(Reconnect|It’s closed): / });
  // The main answer is at the bottom right.
  expect(answers.map((button) => button.textContent)).toEqual(["Reconnect", "It’s closed"]);
  fireEvent.click(answers[0] as HTMLElement);
  expect(h.link).toHaveBeenCalledWith(expect.objectContaining({ id: "dropped" }));
  await waitFor(() => expect(answers[1]).toHaveProperty("disabled", false));
  fireEvent.click(answers[1] as HTMLElement);
  expect(h.alert).toHaveBeenCalledWith(
    "Is Closing A closed?",
    expect.any(String),
    expect.any(Array),
  );
  cleanup();
  h.api.listFinanceAccounts?.mockResolvedValue(accountList([account]));
  open();
  await screen.findByText("Stack for finances");
});

it("raises the sun when the paycheck arrives, with the bills and the rest below", async () => {
  h.api.getFinancePayday?.mockResolvedValue({ ...payday, state: "ready", paycheck });
  open(<PaydayPhone />);
  expect(screen.getByRole("progressbar", { name: "Checking your payday" })).toBeTruthy();
  await screen.findByRole("heading", { name: "It’s payday" });
  expect(screen.getByText("$2,000")).toBeTruthy();
  expect(screen.getByText("Landed in Checking today")).toBeTruthy();
  expect(await screen.findByText("Electric is covered")).toBeTruthy();
  expect(screen.getByText("Everyday money is set")).toBeTruthy();
  expect(screen.getByText(/^\$100 a day until/)).toBeTruthy();
  // The sky already names the paycheck, so no row repeats it.
  expect(screen.queryByText("Harbor payroll")).toBeNull();
});

it("counts the bills it can't name, and says how long the rest lasts", async () => {
  const show = async (values: Partial<FinancePayday>) => {
    cleanup();
    h.api.getFinancePayday?.mockResolvedValue({
      ...payday,
      state: "ready",
      paycheck,
      ...values,
    });
    open(<PaydayPhone />);
    await screen.findByRole("heading", { name: "It’s payday" });
  };
  await show({ billsBeforePaydayCents: 90_000, billsBeforePaydayCount: 2 });
  expect(await screen.findByText("Electric is covered")).toBeTruthy();
  expect(screen.getByText("1 more bill is covered")).toBeTruthy();
  h.api.listFinanceRecurringOccurrences?.mockRejectedValue(new Error("offline"));
  await show({ billsBeforePaydayCents: 90_000, billsBeforePaydayCount: 2 });
  expect(screen.getByText("2 bills are covered")).toBeTruthy();
  await show({ billsBeforePaydayCents: 90_000, billsBeforePaydayCount: 1 });
  expect(screen.getByText("1 bill is covered")).toBeTruthy();
  await show({ nextPayday: addDays(today, 1), safeToSpendCents: 9_000 });
  // One day isn't "a day until": the whole amount is.
  expect(screen.getByText(/^\$90 until/)).toBeTruthy();
  await show({ safeToSpendCents: 0 });
  expect(screen.queryByText("Everyday money is set")).toBeNull();
  await show({ safeToSpendCents: -5_000, heldCents: 0 });
  expect(screen.getByText("After bills")).toBeTruthy();
  await show({ safeToSpendCents: null });
  expect(screen.queryByText(/^Short before/)).toBeNull();
});

it("says plainly what the payday page knows before a paycheck, or without one", async () => {
  const title = (values: Partial<FinancePayday>) =>
    paydayPicture({ ...payday, ...values }, false).title;
  expect(title({})).toBe("Payday is in 9 days");
  expect(title({ nextPayday: addDays(today, 1) })).toBe("Payday is tomorrow");
  expect(title({ nextPayday: today })).toBe("Waiting for your paycheck");
  expect(title({ state: "unavailable", nextPayday: null })).toBe("Can’t tell yet");
  const earlier = { ...paycheck, accountName: "", receivedDate: "2026-12-11" };
  expect(paydayPicture({ ...payday, paycheck: earlier }, false)).toMatchObject({
    title: "Your paycheck arrived",
    detail: "Landed on Dec 11",
  });
  h.api.getFinancePayday?.mockRejectedValue(new Error("offline"));
  open(<PaydayPhone />);
  await screen.findByText("Can’t check your payday right now");
  await waitFor(() => expect(screen.getByText("Retry loading")).toBeTruthy());
});

it("offers what would close the gap when money is tight", async () => {
  h.api.getFinanceGlance?.mockResolvedValue({
    ...glance,
    state: "heads_up",
    reason: "Bills leave you $121 below zero",
    leftToSpend: { amountCents: -12_100, untilDate: until },
  });
  h.api.listFinanceRecurringObligations?.mockResolvedValue([
    {
      id: "stream",
      kind: "subscription",
      status: "active",
      displayName: "Streaming",
      cadence: "monthly",
      nextExpectedDate: addDays(today, 1),
      expectedAmount: 18,
    },
  ]);
  h.api.listFinanceAccounts?.mockResolvedValue(
    accountList([
      account,
      { ...account, id: "savings", name: "Savings", balance: 900, confirmedRole: "savings" },
    ]),
  );
  open();
  fireEvent.click(await screen.findByText("Pause Streaming"));
  expect(screen.getByText("Renews tomorrow")).toBeTruthy();
  fireEvent.click(await screen.findByText("Move $121 from Savings"));
  expect(screen.getByText("You’d still have $779. Move it at your bank.")).toBeTruthy();
  expect(h.router.push).toHaveBeenLastCalledWith({
    pathname: "/finance-account",
    params: { id: "savings" },
  });
  expect(screen.queryByText("See all")).toBeNull();
});

it("keeps holds and skipped goals on the payday page until they are settled", async () => {
  const goal = { id: "hold", revision: 1, goalName: "Trip", amountCents: 20_000 };
  h.api.markFinancePaydayMoved = vi.fn().mockResolvedValue(payday);
  h.api.undoFinancePaydayAnswer = vi.fn().mockResolvedValue(payday);
  h.api.getFinancePayday?.mockResolvedValue({
    ...payday,
    state: "ready",
    paycheck,
    safeToSpendCents: -5_000,
    heldCents: 20_000,
    holds: [{ ...goal, untilDate: until }],
    settled: [{ ...goal, id: "skipped", goalName: "Car", status: "declined" }],
  });
  open(<PaydayPhone />);
  await screen.findByText(/^Short before/);
  expect(screen.getByText("After bills and what you’re holding")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "I moved the money for Trip" }));
  await waitFor(() =>
    expect(h.api.markFinancePaydayMoved).toHaveBeenCalledWith({ id: "hold", expectedRevision: 1 }),
  );
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Stop holding for Trip" })).toHaveProperty(
      "disabled",
      false,
    ),
  );
  fireEvent.click(screen.getByRole("button", { name: "Stop holding for Trip" }));
  await waitFor(() => expect(h.api.undoFinancePaydayAnswer).toHaveBeenCalledOnce());
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Stop holding for Trip" })).toHaveProperty(
      "disabled",
      false,
    ),
  );
  fireEvent.click(screen.getByRole("button", { name: /^Car/ }));
  await waitFor(() =>
    expect(h.api.undoFinancePaydayAnswer).toHaveBeenLastCalledWith({
      id: "skipped",
      expectedRevision: 1,
    }),
  );
});

it("shows a hold on Overview, and says when pay lands in savings", async () => {
  h.api.getFinancePayday?.mockResolvedValue({
    ...payday,
    heldCents: 20_000,
    holds: [{ id: "hold", revision: 1, goalName: "Trip", amountCents: 20_000, untilDate: until }],
    suggestedPaycheck: {
      ...suggestedPaycheck,
      landsInSavings: true,
      recentDeposits: [{ date: "2026-12-04", amountCents: 210_000 }],
    },
  });
  open();
  fireEvent.click(await screen.findByText("Holding for 1 goal"));
  expect(h.router.navigate).toHaveBeenLastCalledWith({
    pathname: "/finances/plan",
    params: { view: "Payday" },
  });
  expect(screen.getByText("It lands in Savings")).toBeTruthy();
  // The deposits themselves are the picture.
  expect(screen.getByLabelText("$2,100 on Dec 4")).toBeTruthy();
});

it("doesn’t cover the question about a new pay amount", async () => {
  h.api.getFinancePayday?.mockResolvedValue({
    ...payday,
    changedPaycheck: {
      incomeStreamId: "00000000-0000-4000-8000-000000000041",
      revision: 4,
      name: "Harbor payroll",
      transactionId: "00000000-0000-4000-8000-000000000051",
      expectedCents: 300_000,
      amountCents: 360_000,
      receivedDate: "2026-12-11",
    },
  });
  open();
  await screen.findByText("Is $3,600 your new pay?");
  expect(await screen.findByText(/^\$900 until payday/)).toBeTruthy();
  expect(h.page?.close).toBeUndefined();
});

it("opens the conversation to ask about a paycheck", async () => {
  h.api.getFinancePayday?.mockResolvedValue({ ...payday, suggestedPaycheck });
  open();
  fireEvent.click(await screen.findByRole("button", { name: "More decision actions" }));
  fireEvent.click(screen.getByText("Ask about this"));
  expect(h.router.navigate).toHaveBeenLastCalledWith("/finances/assistant?view=Conversation");
});

it("opens on the month that just finished, once, and keeps a usual month on the page", async () => {
  const seen = vi.fn();
  h.finished = {
    month: "2026-11",
    title: "You kept $1,643 in November.",
    line: "Net worth is up $1,923.",
    seen,
  };
  h.api.getFinanceMonths = vi.fn().mockResolvedValue(monthsFixture);
  try {
    open();
    await screen.findByRole("heading", { name: "You kept $1,643 in November." });
    fireEvent.click(screen.getByRole("button", { name: "See November" }));
    expect(h.router.push).toHaveBeenCalledWith({
      pathname: "/finances/months",
      params: { month: "2026-11" },
    });
    expect(seen).toHaveBeenCalledOnce();
    act(() => h.page?.close?.onPress());
    expect(seen).toHaveBeenCalledTimes(2);
    expect(await screen.findByText("You keep about $1,930 a month")).toBeTruthy();
  } finally {
    h.finished = null;
  }
});
