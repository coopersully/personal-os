// @vitest-environment jsdom
import { defaultTodayComposition, resolveTodayDashboard } from "@personal-os/domain";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import TodayHome from "../../app/(workspaces)/index";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  data: {} as Record<string, unknown>,
  push: vi.fn(),
  focus: (() => undefined) as () => undefined | (() => void),
  refresh: vi.fn(),
  location: vi.fn(),
  hero: vi.fn(),
  busy: false,
  skySource: "time",
  feedback: vi.fn(),
}));
vi.mock("react-native", async () => {
  const native = await import("../../../test/native");
  return {
    ...native,
    View: ({
      children,
      onLayout,
      accessibilityLabel,
      nativeID,
    }: PropsWithChildren<{
      nativeID?: string;
      accessibilityLabel?: string;
      onLayout?: (event: unknown) => void;
    }>) => (
      <div>
        {children}
        {onLayout && !nativeID && accessibilityLabel !== "Today cards" && (
          <button
            type="button"
            onClick={() => onLayout({ nativeEvent: { layout: { height: 320 } } })}
          >
            Measure hero
          </button>
        )}
      </div>
    ),
  };
});
vi.mock("./completion-feedback", () => ({ checkFeedback: h.feedback }));
vi.mock("react-native-svg", () => ({ default: "svg", Circle: "circle" }));
vi.mock("expo-router", () => ({
  router: { push: h.push },
  Stack: { Screen: () => null },
  // Each call registers the screen's focus callback; tests run it to simulate returning.
  useFocusEffect: (callback: () => undefined | (() => void)) => {
    h.focus = callback;
  },
}));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/screen", () => ({
  Screen: ({ children, onScroll }: PropsWithChildren<{ onScroll?: (event: unknown) => void }>) => (
    <div>
      {children}
      {onScroll && (
        <>
          <button
            type="button"
            onClick={() => onScroll({ nativeEvent: { contentOffset: { y: 500 } } })}
          >
            Scroll past hero
          </button>
          <button
            type="button"
            onClick={() => onScroll({ nativeEvent: { contentOffset: { y: 0 } } })}
          >
            Return to hero
          </button>
        </>
      )}
    </div>
  ),
}));
vi.mock("../../components/workspace-header-inset", async () => {
  const { createContext } = await import("react");
  return {
    useWorkspaceHeaderInset: () => 80,
    WorkspaceHeroVisibility: createContext({ current: h.hero }),
  };
});
vi.mock("../mail/reader", () => ({ MailReader: () => null }));
vi.mock("../../components/dashboard-ui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../components/dashboard-ui")>()),
  Collapsible: ({ expanded, children }: PropsWithChildren<{ expanded: boolean }>) =>
    expanded ? <div>{children}</div> : null,
}));
vi.mock("./weekly-planning", () => ({
  WeeklyPlanningCard: ({ timezone }: { timezone: string }) => (
    <span>Weekly planning card · {timezone}</span>
  ),
}));
vi.mock("./weekly-check-in", () => ({ WeeklyCheckIn: () => <span>Weekly check-in</span> }));
vi.mock("../decisions/finance-decisions", () => ({ FinanceDecisions: () => null }));
vi.mock("./today-hero", () => ({ TodayHeroBackdrop: () => null }));
vi.mock("./live-data", () => ({ useTodayData: () => h.data }));
vi.mock("./sky-context", () => ({
  useTodaySky: () => ({
    sky: { source: h.skySource, chromeDark: true, ink: "white", secondary: "white" },
    label: "Time-based sky",
    busy: h.busy,
    requestLocation: h.location,
  }),
}));
const query = <T,>(data?: T) => ({ data, isPending: false, isError: false });
function data() {
  return {
    board: query(resolveTodayDashboard("2026-11-09", 0, {}, defaultTodayComposition, false)),
    timezone: "UTC",
    now: new Date("2026-11-09T12:00:00Z"),
    updatedAt: Date.parse("2026-11-09T11:59:00Z"),
    range: { from: "2026-11-09" },
    start: "2026-11-09T00:00:00Z",
    tasks: query({ items: [], total: 0 }),
    overdue: query({ total: 0 }),
    nextTasks: query({ items: [] }),
    reviews: query([]),
    budgets: query([]),
    upcoming: query({ occurrences: [], unavailableSources: [] }),
    activity: query({ entries: [], nextCursor: null }),
    events: query<unknown[]>([]),
    calendars: query([{ id: "cal", isSelected: true }]),
    mail: query<unknown[]>([]),
    mailAccounts: query([{ mailboxes: [{ role: "inbox", unreadCount: 0 }] }]),
    failed: false,
    loading: false,
    refreshing: false,
    refresh: h.refresh,
  };
}
beforeEach(() => {
  vi.clearAllMocks();
  h.data = data();
  h.busy = false;
  h.skySource = "time";
});
afterEach(cleanup);
it("opens timezone settings before rendering date-scoped content", () => {
  h.data = { ...data(), timezone: undefined };
  render(<TodayHome />);
  fireEvent.click(screen.getByRole("button", { name: /Set your timezone/ }));
  expect(h.push).toHaveBeenCalledWith("/settings");
  expect(screen.queryByText("Needs you")).toBeNull();
});
it("supports explicit refresh, local weather consent, summary destinations and hero chrome lifecycle", () => {
  h.data = { ...data(), overdue: query({ total: 2 }) };
  const view = render(<TodayHome />);
  fireEvent.click(screen.getByRole("button", { name: "Refresh Today" }));
  expect(h.refresh).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "Use current location for the Today sky" }));
  expect(h.location).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "0 to-do" }));
  expect(h.push).toHaveBeenLastCalledWith("/tasks");
  // A missed deadline is a quiet "late" chip, never a red overdue pile.
  expect(screen.queryByText(/overdue/i)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "2 late" }));
  expect(h.push).toHaveBeenLastCalledWith({
    pathname: "/task-browser",
    params: { view: "today", due: "overdue", title: "Late", status: "open" },
  });
  fireEvent.click(screen.getByRole("button", { name: "0 payments" }));
  expect(h.push).toHaveBeenLastCalledWith({
    pathname: "/finances/plan",
    params: { view: "Cash flow" },
  });
  fireEvent.click(screen.getByText("Measure hero"));
  fireEvent.click(screen.getByText("Scroll past hero"));
  expect(h.hero).toHaveBeenLastCalledWith(false);
  fireEvent.click(screen.getByText("Return to hero"));
  expect(h.hero).toHaveBeenLastCalledWith(true);
  view.unmount();
  expect(h.hero).toHaveBeenLastCalledWith(true);
});
it("distinguishes pending, unavailable and cached data and hides empty activity", () => {
  h.data = {
    ...data(),
    loading: true,
    tasks: { ...query(), isPending: true },
    reviews: { ...query(), isPending: true },
    upcoming: { ...query(), isPending: true },
    nextTasks: { ...query(), isPending: true },
    activity: { ...query(), isPending: true },
    events: { ...query(), isPending: true },
    mail: { ...query(), isPending: true },
  };
  const view = render(<TodayHome />);
  for (const text of [
    "Loading to-do…",
    "Loading payments…",
    "Loading tasks…",
    "Loading expected payments…",
    "Loading confirmed activity…",
    "Loading events…",
    "Loading today’s events…",
    "Loading your day…",
  ])
    expect(screen.getByText(text)).toBeVisible();
  h.data = {
    ...data(),
    failed: true,
    tasks: { ...query(), isError: true },
    reviews: { ...query(), isError: true },
    upcoming: { ...query(), isError: true },
    nextTasks: { ...query(), isError: true },
    activity: { ...query(), isError: true },
  };
  view.rerender(<TodayHome />);
  for (const text of [
    "To-do unavailable",
    "Payments unavailable",
    "Tasks unavailable.",
    "Some upcoming payments are unavailable.",
    "Activity is unavailable.",
  ])
    expect(screen.getByText(text)).toBeVisible();
  h.data = {
    ...data(),
    refreshing: true,
    tasks: { ...query({ items: [], total: 3 }), isError: true },
    upcoming: { ...query({ occurrences: [], unavailableSources: [] }), isError: true },
    activity: query({ entries: [], nextCursor: "older" }),
  };
  view.rerender(<TodayHome />);
  expect(screen.getByText("3 to-do · cached")).toBeVisible();
  expect(screen.getByText("0 payments · cached")).toBeVisible();
  expect(screen.getByText("Refreshing…")).toBeVisible();
  expect(screen.getByRole("button", { name: "Refresh Today" })).toBeDisabled();
  expect(screen.queryByText("Handled for you")).toBeNull();
});
it("keeps pending reviews out of the dashboard and routes untargeted confirmed actions to activity", () => {
  h.data = {
    ...data(),
    reviews: query([
      { status: "needs_review", transaction: { id: "a", merchant: "Market" } },
      { status: "needs_review", transaction: { id: "b", merchant: "Cafe" } },
    ]),
    budgets: query([
      { spent: 60, budget: { id: "food", category: "Dining", month: "2026-11", limit: 100 } },
    ]),
    activity: query({
      entries: [
        {
          id: "entry",
          kind: "financial_action",
          actor: { type: "agent" },
          status: "applied",
          occurredAt: "2026-11-09T10:00:00Z",
          action: "categorize_transaction",
          explanation: "A detailed explanation ".repeat(10),
          targets: [],
        },
      ],
      nextCursor: null,
    }),
  };
  render(<TodayHome />);
  expect(screen.queryByText(/transactions need your input/)).toBeNull();
  expect(screen.queryByText("Market")).toBeNull();
  const explanation = `${"A detailed explanation ".repeat(10).slice(0, 137).trimEnd()}…`;
  expect(screen.getByText(explanation)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: new RegExp(explanation) }));
  expect(h.push).toHaveBeenLastCalledWith({
    pathname: "/finances/assistant",
    params: { view: "Activity" },
  });
});
it("does not request location again while a request is in progress", () => {
  h.busy = true;
  render(<TodayHome />);
  fireEvent.click(screen.getByRole("button", { name: "Use current location for the Today sky" }));
  expect(h.location).not.toHaveBeenCalled();
});
it("keeps undated reminders actionable and preserves read-only entity navigation", () => {
  h.data = {
    ...data(),
    tasks: query({
      items: [
        {
          kind: "reminder",
          readOnly: true,
          record: { id: "reminder", title: "Check the renewal", dueAt: null, priority: "high" },
        },
      ],
      total: 1,
    }),
  };
  render(<TodayHome />);
  expect(screen.getByRole("checkbox", { name: /Check the renewal/ })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: /Check the renewal/ }));
  expect(h.push).toHaveBeenLastCalledWith({
    pathname: "/task-editor",
    params: { id: "reminder", kind: "reminder", from: "today", readOnly: "1" },
  });
});
it("prioritizes the over-budget badge above high pacing", () => {
  h.data = {
    ...data(),
    month: query({
      source: { freshness: "current" },
      snapshot: { bins: [], coverage: "complete", netCents: 19100 },
      currency: { unsupported: [] },
      groups: [],
    }),
    budgets: query([
      { spent: 70, budget: { id: "dining", category: "Dining", month: "2026-11", limit: 100 } },
      { spent: 120, budget: { id: "food", category: "Groceries", month: "2026-11", limit: 100 } },
      { spent: 1, budget: { id: "other", category: "Other", month: "2026-11", limit: 100 } },
    ]),
  };
  render(<TodayHome />);
  expect(screen.getByText("Over budget")).toBeVisible();
  expect(screen.queryByText("Ahead of pace")).toBeNull();
  expect(screen.queryByText("Dining")).toBeNull();
});
it("includes expected income while excluding undated tasks, out-of-window and superseded payments", () => {
  const occurrence = {
    key: "income",
    displayName: "Payday",
    inCurrentSchedule: true,
    matchState: "expected",
    localDate: "2026-11-10",
    source: { kind: "income" },
    remainingExpectedCents: 100_000,
    currencyCode: "USD",
  };
  h.data = {
    ...data(),
    nextTasks: query({
      items: [
        {
          kind: "task",
          readOnly: false,
          relevantAt: null,
          record: { id: "undated", title: "Not scheduled", dueAt: null, priority: "normal" },
        },
      ],
    }),
    upcoming: query({
      occurrences: [
        occurrence,
        { ...occurrence, key: "old", displayName: "Old payment", inCurrentSchedule: false },
        { ...occurrence, key: "later", displayName: "Next month", localDate: "2026-12-01" },
      ],
      unavailableSources: [],
    }),
  };
  render(<TodayHome />);
  expect(screen.getByText("Payday")).toBeVisible();
  expect(screen.getByText("+$1,000.00")).toBeVisible();
  expect(screen.getByText(/Income expected/)).toBeVisible();
  expect(screen.queryByText("Not scheduled")).toBeNull();
  expect(screen.queryByText("Old payment")).toBeNull();
  expect(screen.queryByText("Next month")).toBeNull();
});
it("never calls unconfirmed, human, old or unrelated activity handled by nohmi", () => {
  const entry = {
    id: "base",
    kind: "financial_action",
    actor: { type: "agent" },
    status: "applied",
    occurredAt: "2026-11-09T10:00:00Z",
    action: "categorize_transaction",
    explanation: "Matched the reviewed category",
    targets: [],
  };
  h.data = {
    ...data(),
    activity: query({
      entries: [
        { ...entry, id: "unknown", actor: null },
        { ...entry, id: "human", actor: { type: "human" } },
        { ...entry, id: "pending", status: "pending" },
        { ...entry, id: "old", occurredAt: "2026-11-08T10:00:00Z" },
        { ...entry, id: "event", kind: "note" },
      ],
      nextCursor: null,
    }),
  };
  render(<TodayHome />);
  expect(screen.queryByText("Handled for you")).toBeNull();
  expect(screen.queryByText(entry.explanation)).toBeNull();
});

it("links confirmed transaction activity to its canonical detail while leaving reviews to decisions", () => {
  h.skySource = "weather";
  h.data = {
    ...data(),
    reviews: query([
      { status: "needs_review", transaction: { id: "tx", merchant: "Corner Market" } },
      { status: "resolved", transaction: { id: "done", merchant: "Already reviewed" } },
    ]),
    activity: query({
      entries: [
        {
          id: "action",
          kind: "financial_action",
          actor: { type: "agent" },
          status: "applied",
          occurredAt: "2026-11-09T10:00:00Z",
          action: "categorize_transaction",
          explanation: "Categorized the groceries purchase",
          targets: [{ kind: "transaction", id: "tx" }],
        },
      ],
      nextCursor: null,
    }),
  };
  render(<TodayHome />);
  expect(screen.queryByText("Corner Market")).toBeNull();
  expect(screen.queryByText("Already reviewed")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Categorized the groceries purchase/ }));
  expect(h.push).toHaveBeenLastCalledWith({
    pathname: "/finance-transaction",
    params: { id: "tx" },
  });
});

vi.mock("../auth/context", () => ({ useAuth: () => ({ state: {} }), useOptionalAuth: () => null }));

const event = (id: string, title: string, startsAt: string, endsAt: string, more = {}) => ({
  id,
  title,
  startsAt,
  endsAt,
  allDay: false,
  status: "confirmed",
  provider: "google",
  location: null,
  ...more,
});
it("briefs the remaining events in order and opens calendar and unread mail destinations", async () => {
  h.data = {
    ...data(),
    events: query([
      event("done", "Breakfast", "2026-11-09T08:00:00Z", "2026-11-09T09:00:00Z"),
      event("off", "Cancelled sync", "2026-11-09T13:00:00Z", "2026-11-09T14:00:00Z", {
        status: "cancelled",
      }),
      event("day", "Conference", "2026-11-09", "2026-11-10", { allDay: true }),
      event("later", "Dentist", "2026-11-09T15:00:00Z", "2026-11-09T16:00:00Z", {
        location: "Main St",
        status: "tentative",
      }),
      event("now", "Standup", "2026-11-09T11:30:00Z", "2026-11-09T12:30:00Z"),
      event("", "", "2026-11-09T18:00:00Z", "2026-11-09T19:00:00Z", { id: "last" }),
    ]),
    mailAccounts: query([
      {
        mailboxes: [
          { role: "inbox", unreadCount: 4 },
          { role: "sent", unreadCount: 9 },
        ],
      },
      { mailboxes: [{ role: "inbox", unreadCount: 1 }] },
    ]),
  };
  render(<TodayHome />);
  expect(screen.queryByText("Untitled event")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Today’s events details" }));
  const rows = screen.getAllByRole("button").map((row) => row.textContent);
  const order = ["Standup", "Dentist", "Untitled event"].map((title) =>
    rows.findIndex((row) => row?.includes(title)),
  );
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(order).not.toContain(-1);
  expect(screen.getByRole("button", { name: "Standup Now 11:30 AM – 12:30 PM" })).toBeVisible();
  expect(screen.getByRole("button", { name: /Dentist.*Tentative · Main St/ })).toBeVisible();
  for (const hidden of ["Breakfast", "Cancelled sync", "Conference"])
    expect(screen.queryByText(hidden)).toBeNull();
  expect(screen.getByText("3 of 4")).toBeVisible();
  expect(screen.getByText(/^Updated /)).toBeVisible();

  fireEvent.click(screen.getByRole("button", { name: /Dentist/ }));
  expect(h.push).toHaveBeenLastCalledWith({ pathname: "/calendar-event", params: { id: "later" } });
  fireEvent.click(screen.getByRole("button", { name: "4 events left" }));
  expect(h.push).toHaveBeenLastCalledWith("/calendar");
  fireEvent.click(screen.getByRole("button", { name: "5 unread" }));
  expect(h.push).toHaveBeenLastCalledWith("/mail");
});

it("keeps cached events visible when refresh fails", () => {
  const events = query([event("now", "Standup", "2026-11-09T11:30:00Z", "2026-11-09T12:30:00Z")]);
  h.data = { ...data(), failed: true, events: { ...query(), isError: true } };
  const view = render(<TodayHome />);
  expect(screen.getByText("Calendar is unavailable. Tap Refresh to try again.")).toBeVisible();
  expect(screen.getByText("Events unavailable")).toBeVisible();
  expect(screen.getByText("Some data unavailable · showing available results")).toBeVisible();
  h.data = { ...data(), failed: true, events: { ...events, isError: true } };
  view.rerender(<TodayHome />);
  expect(screen.getByText("1 event left · cached")).toBeVisible();
  expect(screen.getByText("Partial")).toBeVisible();
  expect(screen.getByRole("button", { name: /Standup/ })).toBeVisible();
});

it("hides an empty schedule and retains navigation to configure missing or hidden calendars", () => {
  h.data = data();
  const view = render(<TodayHome />);
  expect(screen.queryByText("Today’s events")).toBeNull();
  h.data = { ...data(), calendars: query([]) };
  view.rerender(<TodayHome />);
  fireEvent.click(screen.getByRole("button", { name: /Add a calendar/ }));
  expect(h.push).toHaveBeenLastCalledWith("/settings");
  h.data = { ...data(), calendars: query([{ id: "cal", isSelected: false }]) };
  view.rerender(<TodayHome />);
  fireEvent.click(screen.getByRole("button", { name: /Every calendar is hidden/ }));
  expect(h.push).toHaveBeenLastCalledWith("/calendar");
});

it("orders events that start together by title so the brief does not reshuffle between reads", () => {
  h.data = {
    ...data(),
    events: query([
      event("b", "Review", "2026-11-09T15:00:00Z", "2026-11-09T16:00:00Z"),
      event("a", "Planning", "2026-11-09T15:00:00Z", "2026-11-09T16:00:00Z"),
    ]),
  };
  render(<TodayHome />);
  const rows = screen.getAllByRole("button").map((row) => row.textContent ?? "");
  expect(rows.findIndex((row) => row.includes("Planning"))).toBeLessThan(
    rows.findIndex((row) => row.includes("Review")),
  );
  expect(screen.getByText("2 events left")).toBeVisible();
});
it("does not count a neighbouring day's all-day event as part of today outside UTC", () => {
  // The day's instant range overlaps the next calendar date, so the read can return this event.
  h.data = {
    ...data(),
    timezone: "America/Los_Angeles",
    events: query([event("next", "Offsite", "2026-11-10", "2026-11-11", { allDay: true })]),
  };
  render(<TodayHome />);
  expect(screen.queryByText("Offsite")).toBeNull();
  expect(screen.queryByText("Today’s events")).toBeNull();
  expect(screen.queryByText("Nothing else scheduled today.")).toBeNull();
  expect(screen.getByText("0 events left")).toBeVisible();
});

function spendingReport() {
  return {
    source: { freshness: "current" },
    snapshot: {
      netCents: 3000,
      bins: [{ date: "2026-11-09", coverage: "complete" }],
      coverage: "complete",
    },
    currency: { unsupported: [] as string[] },
    groups: [
      { id: "food", label: "Dining", netCents: 2500 },
      { id: "other", label: "Other", netCents: 500 },
      { id: "zero", label: "No spending", netCents: 0 },
    ],
  };
}

it("keeps the weekly check-in visible on a quiet local Sunday when enabled", () => {
  const sunday = { ...data(), now: new Date("2026-11-09T01:00:00Z"), timezone: "America/New_York" };
  h.data = sunday;
  const view = render(<TodayHome />);
  expect(screen.getByText("Weekly check-in")).toBeVisible();
  h.data = { ...sunday, board: query({ ...sunday.board.data, weeklyReviewEnabled: false }) };
  view.rerender(<TodayHome />);
  expect(screen.queryByText("Handled for you")).toBeNull();
  h.data = { ...sunday, timezone: "UTC" };
  view.rerender(<TodayHome />);
  expect(screen.queryByText("Weekly check-in")).toBeNull();
});

it("switches spending periods, reveals category amounts and explains the qualified budget basis", () => {
  const report = spendingReport();
  h.data = {
    ...data(),
    month: query({
      ...report,
      monthlyBudget: {
        state: "qualified",
        coverage: "complete",
        month: "2026-11",
        totals: { budgetCents: 30000, usedCents: 6000 },
      },
    }),
    week: query(report),
  };
  render(<TodayHome />);
  expect(screen.getByText("On track")).toBeVisible();
  expect(
    screen.getByRole("button", { name: /Budget details: 20% of Monthly budget/ }),
  ).toBeVisible();
  expect(screen.queryByText("Dining")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Show breakdown" }));
  expect(screen.getByText("Dining")).toBeVisible();
  expect(screen.getByText("$25.00")).toBeVisible();
  expect(screen.queryByText("No spending")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Hide breakdown" }));
  expect(screen.queryByText("Dining")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "This week" }));
  expect(screen.getByText("Ahead of pace")).toBeVisible();
  fireEvent.click(
    screen.getByRole("button", { name: /Budget details: 43% of Est. weekly budget/ }),
  );
  expect(screen.getByText("$30.00 spent ÷ $70.00 budget = 43%")).toBeVisible();
  expect(screen.getByText(/seven days at this month/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Close settings" }));
  expect(screen.queryByText("Budget calculation")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "This month" }));
  expect(screen.getByRole("button", { name: /Budget details: 20%/ })).toBeVisible();
});

it("counts only budgeted weekly categories when the qualified ledger is for a different month", () => {
  const report = spendingReport();
  h.data = {
    ...data(),
    week: query(report),
    month: query({
      ...report,
      monthlyBudget: {
        state: "qualified",
        coverage: "complete",
        month: "2026-10",
        totals: { budgetCents: 999, usedCents: 999 },
      },
    }),
    budgets: query([
      { spent: 70, budget: { category: "Dining", limit: 100, month: "2026-11" } },
      { spent: 100, budget: { category: "Other", limit: 200, month: "2026-10" } },
    ]),
  };
  render(<TodayHome />);
  expect(screen.getByText("Ahead of pace")).toBeVisible();
  expect(
    screen.getByRole("button", { name: /70% of Monthly budget · budgeted categories/ }),
  ).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "This week" }));
  expect(screen.getByText("Over budget")).toBeVisible();
  fireEvent.click(
    screen.getByRole("button", { name: /107% of Est. weekly budget · budgeted categories/ }),
  );
  expect(screen.getByText("$25.00 spent ÷ $23.33 budget = 107%")).toBeVisible();
});

it.each([
  ["current", "complete", "2026-11-09", false, false, null],
  ["current", "partial", "2026-11-09", false, false, null],
  ["current", "partial", "2026-11-08", false, false, "Some dates lack account history"],
  ["stale", "complete", "2026-11-09", false, false, "Last sync out of date"],
  ["stale", "complete", "2026-11-09", true, false, "USD accounts only"],
  ["current", "complete", "2026-11-09", false, true, "Refresh failed"],
] as const)("explains %s spending with %s coverage on %s, unsupported=%s, failed=%s", (freshness, coverage, date, unsupported, isError, message) => {
  h.data = {
    ...data(),
    month: {
      ...query({
        ...spendingReport(),
        source: { freshness },
        groups: [],
        snapshot: { netCents: 0, coverage, bins: [{ date, coverage }] },
        currency: { unsupported: unsupported ? ["EUR"] : [] },
      }),
      isError,
    },
  };
  render(<TodayHome />);
  expect(screen.getByText("No category spending this month.")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Show breakdown" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Budget details: unavailable" }));
  expect(screen.getByText("Budget unavailable")).toBeVisible();
  if (message) expect(screen.getByText(message)).toBeVisible();
  else
    expect(
      screen.queryByText(/account history|Refresh failed|out of date|USD accounts only/),
    ).toBeNull();
});

it("distinguishes loading and unavailable spending from a zero total", () => {
  h.data = {
    ...data(),
    month: { ...query(), isPending: true },
    week: query({ ...spendingReport(), source: { freshness: "unavailable" } }),
  };
  render(<TodayHome />);
  expect(screen.getByText("Loading…")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "This week" }));
  expect(screen.getByText("Spending unavailable")).toBeVisible();
  expect(screen.queryByText("No category spending this week.")).toBeNull();
});

it("returns browser keyboard focus to the Today row that opened a task, or the row in its place", async () => {
  const row = (id: string, title: string) => ({
    kind: "task",
    readOnly: false,
    relevantAt: null,
    record: { id, title, dueAt: null, priority: "medium", lifecycle: "open" },
  });
  h.data = {
    ...data(),
    tasks: query({ items: [row("first", "Pay rent"), row("second", "Book dentist")], total: 2 }),
  };
  const view = render(<TodayHome />);
  fireEvent.click(screen.getByRole("button", { name: /Open task: Pay rent/ }));
  expect(h.push).toHaveBeenLastCalledWith({
    pathname: "/task-editor",
    params: { id: "first", kind: "task", from: "today", readOnly: "0" },
  });
  (document.activeElement as HTMLElement | null)?.blur();
  h.focus();
  await waitFor(() =>
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: /Open task: Pay rent/ }),
    ),
  );

  // The completed task left Today, so focus lands on the row that took its place.
  fireEvent.click(screen.getByRole("button", { name: /Open task: Pay rent/ }));
  h.data = { ...data(), tasks: query({ items: [row("second", "Book dentist")], total: 1 }) };
  view.rerender(<TodayHome />);
  h.focus();
  await waitFor(() =>
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: /Open task: Book dentist/ }),
    ),
  );
});

const taskItem = (id: string, title: string, completedAt: string | null = null) => ({
  kind: "task",
  readOnly: false,
  relevantAt: null,
  record: {
    id,
    title,
    dueAt: null,
    priority: "medium",
    lifecycle: completedAt ? "completed" : "open",
    completedAt,
  },
});

it("checks an item off with a haptic, a sound and motion, and the item leaves the open list", async () => {
  let settle: (value: unknown) => void = () => {};
  const complete = vi.fn(() => new Promise((resolve) => (settle = resolve)));
  h.data = {
    ...data(),
    complete,
    tasks: query({ items: [taskItem("rent", "Pay rent"), taskItem("dentist", "Book dentist")] }),
    doneToday: query([]),
  };
  const view = render(<TodayHome />);
  fireEvent.click(screen.getByRole("checkbox", { name: "Complete Pay rent" }));
  // One haptic-and-sound confirmation per check.
  expect(h.feedback).toHaveBeenCalledOnce();
  expect(complete).toHaveBeenCalledWith(expect.objectContaining({ record: expect.anything() }));
  // The row animates out at once and stays out while the write is in flight.
  await waitFor(() => expect(screen.queryByText("Pay rent")).toBeNull());
  expect(screen.getByText("Book dentist")).toBeVisible();

  // The write failed (its Sonner toast says so) and the list still holds the item: it comes back.
  settle(false);
  await waitFor(() => expect(screen.getByText("Pay rent")).toBeVisible());

  // A successful completion leaves the list for good; the reread no longer contains it.
  h.data = {
    ...h.data,
    tasks: query({ items: [taskItem("dentist", "Book dentist")] }),
    doneToday: query([taskItem("rent", "Pay rent", "2026-11-09T11:00:00Z")]),
  };
  view.rerender(<TodayHome />);
  expect(screen.queryByText("Pay rent")).toBeNull();
  // No result copy is written inline; completion feedback is the shared Sonner toast.
  expect(screen.queryByText(/completed|Task done/i)).toBeNull();
});

it("shows a plain cleared state and keeps what was done today one tap away", () => {
  h.data = {
    ...data(),
    tasks: query({ items: [], total: 0 }),
    doneToday: query([
      taskItem("rent", "Pay rent", "2026-11-09T11:00:00Z"),
      { ...taskItem("call", "Call mom", "2026-11-09T10:00:00Z"), kind: "reminder" },
    ]),
  };
  render(<TodayHome />);
  expect(screen.getByRole("heading", { name: "Tasks & reminders" })).toBeVisible();
  expect(screen.getByText("Nothing left for today.")).toBeVisible();
  expect(screen.queryByText(/streak|behind|missed|overdue|keep it up|great job/i)).toBeNull();
  // Collapsed by default.
  const toggle = screen.getByRole("button", { name: "Done today, 2" });
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByRole("button", { name: "Open task: Pay rent" })).toBeNull();
  fireEvent.click(toggle);
  // Each done row opens the Tasks record itself rather than a copy.
  fireEvent.click(screen.getByRole("button", { name: "Open reminder: Call mom" }));
  expect(h.push).toHaveBeenLastCalledWith({
    pathname: "/task-editor",
    params: { id: "call", kind: "reminder", from: "today", readOnly: "0" },
  });
});

it("hides the checklist on a day with nothing due and nothing done, as other empty cards do", () => {
  h.data = { ...data(), tasks: query({ items: [], total: 0 }), doneToday: query([]) };
  render(<TodayHome />);
  expect(screen.queryByRole("heading", { name: "Tasks & reminders" })).toBeNull();
});

it("rests the weekly planning card on Today alongside the cards, without opening anything", () => {
  render(<TodayHome />);
  expect(screen.getByText("Weekly planning card · UTC")).toBeVisible();
  expect(h.push).not.toHaveBeenCalled();
});
