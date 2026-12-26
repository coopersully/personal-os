import { ApiClientError } from "@personal-os/api-client";
import { resolveWorkspaceSettings } from "@personal-os/domain";
import { TooltipProvider } from "@/components/ui/tooltip";
import { renderWithFeedback as render } from "@/test-utils/feedback";
// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  useSaveWorkspacePreferences,
  useWorkspacePreferences,
} from "../workspace-settings/preferences";
import {
  BudgetMetricCard,
  FinanceBudgetAllocationChart,
  FinanceBudgetDetailDialog,
  FinanceReviewItems,
  FinancesPage,
  SubscriptionsPanel,
  TransactionDetails,
} from "./page.js";

import { FinanceWorkspacePage } from "./workspace-page";

vi.mock("./use-finance-open-sync", () => ({ useFinanceOpenSync: () => undefined }));

const workspaceReadiness = vi.hoisted(() => vi.fn());
vi.mock("./use-finance-workspace-readiness", () => ({
  useFinanceWorkspaceReadiness: workspaceReadiness,
}));

const api = vi.hoisted(() => ({
  getMe: vi.fn(),
  previewFinanceRule: vi.fn(),
  getWorkspaceSettings: vi.fn(),
  updateWorkspaceSettings: vi.fn(),
  createFinanceAccount: vi.fn(),
  recoverFinanceCreation: vi.fn(),
  createFinanceBudget: vi.fn(),
  createFinanceTransaction: vi.fn(),
  getFinanceBudgetPace: vi.fn(),
  getFinanceBudgetStatus: vi.fn(),
  getFinanceCategories: vi.fn(),
  getFinanceForecast: vi.fn(),
  getFinanceLedgerHealth: vi.fn(),
  getFinanceOverview: vi.fn(),
  getFinanceTransaction: vi.fn(),
  getFinanceOverviewForAccounts: vi.fn(),
  getFinanceOverviewForMonth: vi.fn(),
  getFinancePlaybook: vi.fn(),
  getFinanceReviewQueue: vi.fn(),
  getFinanceStatus: vi.fn(),
  getFinanceWealthSummary: vi.fn(),
  getPlaidStatus: vi.fn(),
  exportFinanceData: vi.fn(),
  importFinanceCsv: vi.fn(),
  previewFinanceImport: vi.fn(),
  listFinanceActionReviews: vi.fn(),
  listFinanceAlerts: vi.fn(),
  listFinanceIncomeStreams: vi.fn(),
  listFinanceQuestions: vi.fn(),
  listFinanceRecurringObligations: vi.fn(),
  listFinanceReimbursements: vi.fn(),
  listFinanceTransactions: vi.fn(),
  listFinanceSpendingTransactions: vi.fn(),
  listFinanceMerchants: vi.fn(),
  resolveFinanceReview: vi.fn(),
  resolveFinanceAlert: vi.fn(),
  refreshFinanceInsights: vi.fn(),
  syncFinanceAccount: vi.fn(),
  updateFinanceIncomeStream: vi.fn(),
  updateFinanceRecurringObligation: vi.fn(),
  updateFinanceTransaction: vi.fn(),
}));

vi.mock("../../api.js", () => ({
  api,
  errorMessage: (error: unknown) => (error instanceof Error ? error.message : "Unknown error"),
}));

function NonAccountPreferenceWriter() {
  const save = useSaveWorkspacePreferences("finances");
  const preferences = useWorkspacePreferences("finances");
  return (
    <>
      <button
        type="button"
        disabled={!preferences.isSuccess}
        onClick={() => save.mutate({ financeTransactionView: "cards" })}
      >
        Change transaction view
      </button>
      {save.recovery ? <p>Transaction view still unsaved</p> : null}
    </>
  );
}
function CurrentRoute() {
  const location = useLocation();
  return (
    <output aria-label="Current route">
      {location.pathname}
      {location.search}
    </output>
  );
}
function renderPage(
  path: string,
  nonAccountWriter = false,
  showRoute = false,
  workspaceRoute = false,
) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["me"], { id: "owner" });
  return render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <MemoryRouter initialEntries={[path]}>
          {nonAccountWriter ? <NonAccountPreferenceWriter /> : null}
          {showRoute ? <CurrentRoute /> : null}
          {workspaceRoute ? <FinanceWorkspacePage ownerId="owner" /> : <FinancesPage />}
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => vi.restoreAllMocks());

beforeEach(() => {
  vi.resetAllMocks();
  workspaceReadiness.mockReturnValue({
    manualCreationVisible: true,
    readiness: { workspaceAccessible: true },
    isPending: false,
    isError: false,
    error: null,
    reload: vi.fn(),
  });
  let savedPreferences = resolveWorkspaceSettings("finances");
  api.getWorkspaceSettings.mockImplementation(async () => savedPreferences);
  api.updateWorkspaceSettings.mockImplementation(async (_workspace, input) => {
    savedPreferences = resolveWorkspaceSettings("finances", {
      ...savedPreferences.preferences,
      ...input.preferences,
      revision: savedPreferences.revision + 1,
    });
    return savedPreferences;
  });
  const overview = {
    accounts: [],
    budgets: [],
    pendingSpendThisMonth: 0,
    refundCreditsThisMonth: 0,
    reviewCount: 0,
    spendingThisMonth: 0,
    transactions: [],
  };
  api.listFinanceMerchants.mockResolvedValue([]);
  api.getFinanceOverview.mockResolvedValue(overview);
  api.getFinanceOverviewForMonth.mockResolvedValue(overview);
  api.getFinanceOverviewForAccounts.mockResolvedValue(overview);
  api.getFinancePlaybook.mockResolvedValue({
    assessment: { blockers: [], nextActions: [], readiness: "on_track", uncertainty: [] },
    playbook: { steps: [], version: "1.0.0" },
  });
  api.getPlaidStatus.mockResolvedValue({ available: false, items: [] });
  api.exportFinanceData.mockResolvedValue({
    accounts: [{ id: "account", name: "Checking" }],
    budgets: [{ category: "Dining", limit: 200 }],
    categories: [{ id: "dining", name: "Dining" }],
    transactions: [{ id: "transaction", merchant: 'Cafe, "North"', notes: null }],
  });
  api.getFinanceWealthSummary.mockResolvedValue({
    annualIncome: 0,
    cash: 0,
    debt: 0,
    incomeBasis: "none",
    investments: 0,
    monthlyIncome: 0,
    monthlyPlanRemaining: null,
    netWorth: 0,
    observedAnnualIncome: 0,
    otherAssets: 0,
    plannedThisMonth: 0,
    statedAnnualIncome: null,
  });
  api.getFinanceStatus.mockResolvedValue({
    details: {
      cashFlow: { projectedLowestBalance: 0, projectedLowestBalanceDate: null },
      evidence: { current: true },
      latestReview: null,
      month: { spending: 0 },
      reimbursements: { open: 0, outstanding: 0 },
    },
  });
  api.getFinanceLedgerHealth.mockResolvedValue({
    asOf: "2026-08-23T12:00:00.000Z",
    balanceOnlyAccounts: 0,
    candidateTransfers: 0,
    missingProvenance: 0,
    pendingTransactions: 0,
    possibleDuplicates: 0,
    staleAccounts: 0,
    unresolvedReviews: 0,
  });
  api.getFinanceBudgetPace.mockResolvedValue({ asOf: "2026-08-23", cells: [], period: "week" });
  api.getFinanceBudgetStatus.mockResolvedValue([]);
  api.getFinanceCategories.mockResolvedValue([]);
  api.getFinanceForecast.mockResolvedValue({
    asOf: "2026-08-23T12:00:00.000Z",
    lowestProjectedBalance: 0,
    lowestProjectedDate: null,
    projectedBalanceAtNextPayday: null,
    safeToSpend: 0,
    upcomingIncome: 0,
    upcomingObligations: 0,
  });
  api.getFinanceReviewQueue.mockResolvedValue([]);
  api.listFinanceActionReviews.mockResolvedValue([]);
  api.listFinanceAlerts.mockResolvedValue([]);
  api.listFinanceIncomeStreams.mockResolvedValue([]);
  api.listFinanceQuestions.mockResolvedValue([]);
  api.listFinanceRecurringObligations.mockResolvedValue([]);
  api.listFinanceReimbursements.mockResolvedValue({ reimbursements: [], unmatchedCredits: [] });
  api.listFinanceTransactions.mockResolvedValue({ items: [], nextCursor: null });
  api.resolveFinanceReview.mockResolvedValue({});
  api.createFinanceAccount.mockResolvedValue({ id: "added" });
  api.createFinanceBudget.mockResolvedValue({});
  api.createFinanceTransaction.mockResolvedValue({ id: "added" });
  api.getMe.mockResolvedValue({ id: "owner", planningTimezone: "America/New_York" });
  api.importFinanceCsv.mockResolvedValue({ imported: 1, skipped: 0 });
  api.refreshFinanceInsights.mockResolvedValue({});
  api.resolveFinanceAlert.mockResolvedValue({});
  api.syncFinanceAccount.mockResolvedValue({});
  api.updateFinanceIncomeStream.mockResolvedValue({});
  api.updateFinanceRecurringObligation.mockResolvedValue({});
  api.updateFinanceTransaction.mockResolvedValue({});
});

describe("Finance section states", () => {
  it("renders the boundary states of reusable Finance summaries", () => {
    render(<BudgetMetricCard label="Observed" tone="success" value="$0.00" />);
    expect(screen.getByText("Observed")).toBeVisible();
    cleanup();

    render(<FinanceBudgetAllocationChart budgets={[]} />);
    expect(screen.getByText("No planned categories")).toBeVisible();
    cleanup();

    render(<SubscriptionsPanel items={[]} onUpdate={vi.fn()} />);
    expect(screen.getByText("No subscriptions detected")).toBeVisible();
    cleanup();

    render(
      <FinanceReviewItems
        cases={[]}
        isPending={false}
        onApprove={vi.fn()}
        onCategorize={vi.fn()}
        onConfirmTransfer={vi.fn()}
        onDefer={vi.fn()}
      />,
    );
    expect(screen.getByText("Nothing needs your judgment")).toBeVisible();
  });

  it("renders budget and transaction detail alternatives conservatively", () => {
    const transaction = {
      accountId: "checking",
      currencyCode: "USD",
      amount: 25,
      category: null,
      categoryConfidence: null,
      categorySource: null,
      createdAt: "2026-09-01T12:00:00.000Z",
      date: "2026-09-01",
      direction: "income",
      id: "refund",
      merchant: "Refund",
      merchantId: null,
      needsReview: false,
      notes: null,
      pending: false,
      rawMerchant: null,
      updatedAt: "2026-09-01T12:00:00.000Z",
    };
    render(
      <TransactionDetails
        isCategorizing={false}
        onBreakdown={vi.fn()}
        onCategorize={vi.fn()}
        transaction={transaction as never}
      />,
    );
    expect(screen.getByText("Not categorized")).toBeVisible();
    expect(screen.queryByText("Notes")).not.toBeInTheDocument();
    cleanup();

    render(
      <FinanceBudgetDetailDialog
        budgets={[]}
        detail={{ category: "Dining", kind: "category" }}
        month="2026-09"
        onOpenChange={vi.fn()}
        statuses={undefined}
        transactions={[transaction as never]}
      />,
    );
    expect(screen.getByRole("dialog", { name: "Dining activity" })).toBeVisible();
    expect(screen.getByText("No expense transactions match this view yet.")).toBeVisible();
    cleanup();

    render(
      <FinanceBudgetDetailDialog
        budgets={[]}
        detail={{ kind: "overages" }}
        month="2026-09"
        onOpenChange={vi.fn()}
        transactions={[transaction as never]}
      />,
    );
    expect(screen.getByText("No categories are over plan.")).toBeVisible();
    cleanup();

    const expense = {
      ...transaction,
      amount: 20,
      category: "Dining",
      direction: "expense",
      id: "dining-expense",
      merchant: "Cafe",
      needsReview: true,
      notes: "Lunch",
      rawMerchant: "SQ CAFE",
    } as never;
    render(
      <FinanceBudgetDetailDialog
        budgets={[{ category: "Dining", limit: 10, month: "2026-09" }]}
        detail={{ kind: "overages" }}
        month="2026-09"
        onOpenChange={vi.fn()}
        statuses={[]}
        transactions={[expense, transaction as never]}
      />,
    );
    expect(screen.getByText("$10.00 over")).toBeVisible();
    expect(screen.getByText("Needs category review")).toBeInTheDocument();
    expect(screen.getByText("−$20.00")).toBeVisible();
  });

  it("distinguishes actionable review evidence and transfer decisions", async () => {
    const user = userEvent.setup();
    const onApprove = vi.fn();
    const onCategorize = vi.fn();
    const onConfirmTransfer = vi.fn();
    const onDefer = vi.fn();
    const baseTransaction = {
      accountId: "checking",
      amount: 12,
      category: "Dining",
      categoryId: "dining",
      categoryConfidence: 0.8,
      categorySource: "provider",
      createdAt: "2026-09-01T12:00:00.000Z",
      date: "2026-09-01",
      direction: "expense",
      merchant: "Cafe",
      merchantId: "merchant",
      needsReview: true,
      notes: null,
      pending: false,
      rawMerchant: "SQ CAFE",
      updatedAt: "2026-09-01T12:00:00.000Z",
    };
    const review = (id: string, reason: string, transaction: Record<string, unknown>) =>
      ({
        createdAt: "2026-09-01T12:00:00.000Z",
        id,
        rationale: id === "category" ? "Merchant history supports Dining." : null,
        reason,
        status: "pending",
        transaction,
        updatedAt: "2026-09-01T12:00:00.000Z",
      }) as never;
    render(
      <FinanceReviewItems
        cases={[
          review("category", "low_confidence", baseTransaction),
          review("transfer", "possible_transfer", {
            ...baseTransaction,
            category: null,
            categoryId: null,
            id: "transfer-transaction",
          }),
          review("unknown", "missing_category", {
            ...baseTransaction,
            category: null,
            categoryId: null,
            id: "unknown-transaction",
            rawMerchant: null,
          }),
        ]}
        isPending={false}
        onApprove={onApprove}
        onCategorize={onCategorize}
        onConfirmTransfer={onConfirmTransfer}
        onDefer={onDefer}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Approve" }));
    await user.click(screen.getByRole("button", { name: "Confirm transfer" }));
    await user.click(screen.getAllByRole("button", { name: "Change" })[0] as HTMLElement);
    await user.click(screen.getAllByRole("button", { name: "Set aside" })[0] as HTMLElement);
    expect(onApprove).toHaveBeenCalledOnce();
    expect(onConfirmTransfer).toHaveBeenCalledOnce();
    expect(onCategorize).toHaveBeenCalledOnce();
    expect(onDefer).toHaveBeenCalledOnce();
  });
  it("shows a playbook load failure without rendering an empty playbook", async () => {
    api.getFinancePlaybook.mockRejectedValueOnce(new Error("Playbook unavailable"));

    renderPage("/finances");

    expect(await screen.findByText("Couldn’t load this material.")).toBeVisible();
    expect(screen.queryByText("Wealth-building priorities")).not.toBeInTheDocument();
  });

  it("renders the empty but usable overview", async () => {
    renderPage("/finances");
    expect(await screen.findByText("Financial position")).toBeVisible();
    expect(screen.getByText("Nothing to review")).toBeVisible();
  });

  it("keeps specialized sections explicit with no ledger rows", async () => {
    const { unmount } = renderPage("/finances/cashflow");
    expect(await screen.findByText("Safe to spend")).toBeVisible();
    unmount();
    renderPage("/finances/budgets");
    expect(await screen.findByRole("button", { name: "Set a budget" })).toBeVisible();
  });

  it("shows health and review work empty states without hiding the controls", async () => {
    api.getFinanceLedgerHealth.mockResolvedValue({
      asOf: "2026-12-18T12:00:00Z",
      balanceOnlyAccounts: 0,
      candidateTransfers: 0,
      missingProvenance: 0,
      pendingTransactions: 0,
      possibleDuplicates: 0,
      staleAccounts: 0,
      unresolvedReviews: 0,
      balanceReconciliation: [],
      forecastAccuracy: { scored: 0, hits: 0, hitRate: null, unmeasured: 0, pending: 0 },
    });
    const { unmount } = renderPage("/finances/transactions?checks=1");
    await screen.findByRole("button", { name: "Transaction view: Table" });
    expect(await screen.findByText("Balance evidence incomplete")).toBeVisible();
    expect(screen.getByRole("button", { name: "Review ledger evidence" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(screen.getByText("No account balance evidence is available to check.")).toBeVisible();
    expect(screen.getByText(/No measured periods yet/)).toBeVisible();
    expect(screen.queryByText("All checks clear")).not.toBeInTheDocument();
    expect(screen.queryByText(/assessed account balances reconciled/)).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Account connections and balance coverage" }),
    ).toHaveAttribute("href", "/finances/accounts");
    unmount();
    renderPage("/finances/review");
    expect(await screen.findByText("Nothing needs review")).toBeVisible();
  });

  it.each(["overview", "cashflow", "subscriptions", "budgets", "transactions"])(
    "renders populated Finance evidence in %s",
    async (section) => {
      const currentMonth = new Date().toISOString().slice(0, 7);
      const transactions = [
        {
          accountId: "checking",
          amount: 84.5,
          category: "Dining",
          categoryConfidence: 0.82,
          categorySource: "merchant_rule",
          createdAt: "2026-08-20T12:00:00.000Z",
          date: "2026-08-20",
          direction: "expense",
          id: "expense",
          merchant: "Corner Bistro",
          merchantId: "merchant",
          needsReview: true,
          notes: "Team dinner",
          pending: false,
          rawMerchant: "SQ *CORNER BISTRO",
          updatedAt: "2026-08-20T12:00:00.000Z",
        },
        {
          accountId: "checking",
          amount: 2500,
          category: null,
          categoryConfidence: null,
          categorySource: null,
          createdAt: "2026-08-19T12:00:00.000Z",
          date: "2026-08-19",
          direction: "income",
          id: "income",
          merchant: "Payroll",
          merchantId: null,
          needsReview: false,
          notes: null,
          pending: false,
          updatedAt: "2026-08-19T12:00:00.000Z",
        },
        {
          accountId: "checking",
          amount: 200,
          category: "TRANSFER_OUT",
          categoryConfidence: 1,
          categorySource: "user",
          createdAt: "2026-08-18T12:00:00.000Z",
          date: "2026-08-18",
          direction: "transfer",
          id: "transfer",
          merchant: "Savings transfer",
          merchantId: "transfer-merchant",
          needsReview: false,
          notes: null,
          pending: false,
          updatedAt: "2026-08-18T12:00:00.000Z",
        },
      ];
      const overview = {
        accounts: [
          {
            balance: 1800,
            createdAt: "2026-08-01T12:00:00.000Z",
            id: "checking",
            institution: "Local Bank",
            kind: "cash",
            lastSyncedAt: "2026-08-23T12:00:00.000Z",
            name: "Checking",
            provider: "plaid",
            status: "connected",
            updatedAt: "2026-08-23T12:00:00.000Z",
          },
          {
            balance: 5000,
            createdAt: "2026-08-01T12:00:00.000Z",
            id: "brokerage",
            institution: "Broker",
            kind: "investment",
            lastSyncedAt: null,
            name: "Brokerage",
            provider: "manual",
            status: "manual",
            updatedAt: "2026-08-23T12:00:00.000Z",
          },
        ],
        budgets: [
          {
            category: "Dining",
            createdAt: "2026-08-01",
            id: "dining",
            limit: 100,
            month: currentMonth,
            updatedAt: "2026-08-01",
          },
          {
            category: "Travel",
            createdAt: "2026-08-01",
            id: "travel",
            limit: 50,
            month: currentMonth,
            updatedAt: "2026-08-01",
          },
          {
            category: "Misc",
            createdAt: "2026-08-01",
            id: "zero",
            limit: 0,
            month: currentMonth,
            updatedAt: "2026-08-01",
          },
        ],
        pendingSpendThisMonth: 25,
        refundCreditsThisMonth: 40,
        reviewCount: 1,
        spendingThisMonth: 284.5,
        transactions,
      };
      api.getFinanceOverview.mockResolvedValue(overview);
      api.getFinanceOverviewForMonth.mockResolvedValue(overview);
      api.listFinanceTransactions.mockResolvedValue({
        items: transactions,
        nextCursor: "next-page",
      });
      api.getFinanceWealthSummary.mockResolvedValue({
        annualIncome: 90000,
        cash: 1800,
        debt: 1000,
        incomeBasis: "observed",
        investments: 5000,
        monthlyIncome: 7500,
        monthlyPlanRemaining: 266.5,
        netWorth: 5800,
        observedAnnualIncome: 90000,
        otherAssets: 0,
        plannedThisMonth: 150,
        statedAnnualIncome: 88000,
      });
      api.getFinanceStatus.mockResolvedValue({
        details: {
          cashFlow: { projectedLowestBalance: 725, projectedLowestBalanceDate: "2026-08-30" },
          evidence: { current: false },
          latestReview: { completedAt: "2026-08-22T12:00:00.000Z", id: "review" },
          month: { spending: 284.5 },
          reimbursements: { open: 2, outstanding: 125 },
        },
      });
      api.getFinanceLedgerHealth.mockResolvedValue({
        asOf: "2026-08-23T12:00:00.000Z",
        balanceOnlyAccounts: 0,
        candidateTransfers: 1,
        missingProvenance: 0,
        pendingTransactions: 2,
        possibleDuplicates: 0,
        staleAccounts: 0,
        unresolvedReviews: 0,
      });
      api.getFinanceBudgetStatus.mockResolvedValue([
        {
          budget: overview.budgets[0],
          evidence: { through: "2026-08-23", coverage: "complete", unsupportedCurrencies: [] },
          remaining: 20.5,
          spent: 84.5,
          carry: { confirmed: 5, provisional: 0, state: "confirmed" },
        },
        {
          budget: overview.budgets[1],
          evidence: { through: "2026-08-23", coverage: "complete", unsupportedCurrencies: [] },
          remaining: -25,
          spent: 75,
          carry: {
            confirmed: 0,
            provisional: 30,
            state: "provisional",
            provisionalMonths: ["2026-07"],
          },
        },
        {
          budget: overview.budgets[2],
          evidence: { through: "2026-08-23", coverage: "complete", unsupportedCurrencies: [] },
          remaining: 0,
          spent: 0,
        },
      ]);
      api.getFinanceForecast.mockResolvedValue({
        asOf: "2026-08-23T12:00:00.000Z",
        lowestProjectedBalance: 725,
        lowestProjectedDate: "2026-08-30",
        projectedBalanceAtNextPayday: 1200,
        safeToSpend: 450,
        upcomingIncome: 2500,
        upcomingObligations: 850,
      });
      api.listFinanceIncomeStreams.mockResolvedValue([
        {
          confidence: 0.95,
          displayName: "Salary",
          expectedAmount: 2500,
          id: "salary",
          nextExpectedDate: "2026-08-30",
          status: "active",
        },
        {
          confidence: 0.7,
          displayName: "Contract work",
          expectedAmount: 400,
          id: "contract",
          revision: 9,
          nextExpectedDate: null,
          status: "needs_review",
        },
      ]);
      api.listFinanceRecurringObligations.mockResolvedValue([
        {
          cadence: "monthly",
          confidence: 0.98,
          displayName: "Music",
          expectedAmount: 12,
          id: "music",
          revision: 5,
          kind: "subscription",
          nextExpectedDate: "2026-09-01",
          status: "active",
        },
        {
          cadence: "monthly",
          confidence: 0.75,
          displayName: "Gym",
          expectedAmount: 40,
          id: "gym",
          revision: 3,
          kind: "subscription",
          nextExpectedDate: null,
          status: "needs_review",
        },
        {
          cadence: "monthly",
          confidence: 0.9,
          displayName: "Paused video",
          expectedAmount: 15,
          id: "video",
          revision: 6,
          kind: "subscription",
          nextExpectedDate: null,
          status: "paused",
        },
        {
          cadence: "monthly",
          confidence: 0.9,
          displayName: "Rent",
          expectedAmount: 1500,
          id: "rent",
          kind: "bill",
          nextExpectedDate: "2026-09-01",
          status: "paused",
        },
      ]);
      api.listFinanceAlerts.mockResolvedValue([
        {
          body: "Dining is above its normal range.",
          id: "alert",
          severity: "warning",
          title: "Spending changed",
        },
      ]);

      if (section === "overview") {
        renderPage("/finances");
        expect(await screen.findByText("Refresh sources before relying on totals")).toBeVisible();
        expect(screen.getByRole("link", { name: "Open review" })).toBeVisible();
        expect(screen.getByText("Needs attention")).toBeVisible();

        return;
      }
      if (section === "cashflow") {
        renderPage("/finances/cashflow");
        expect(await screen.findByText("Salary")).toBeVisible();
        expect(screen.getByText("Contract work")).toBeVisible();
        expect(screen.getByText("Spending changed")).toBeVisible();

        return;
      }
      if (section === "subscriptions") {
        renderPage("/finances/subscriptions");
        expect(await screen.findByText("Music")).toBeVisible();
        expect(screen.getByRole("button", { name: "Pause" })).toBeVisible();
        expect(screen.getByRole("button", { name: "Confirm" })).toBeVisible();
        expect(screen.getByRole("button", { name: "Resume" })).toBeVisible();

        return;
      }
      if (section === "budgets") {
        renderPage("/finances/budgets");
        expect(await screen.findByRole("button", { name: "Edit budget" })).toBeVisible();
        expect(await screen.findByText("Includes $5.00 carried over")).toBeVisible();
        expect(screen.getByText("$30.00 provisional carry excluded. Check 2026-07.")).toBeVisible();
        expect(screen.getByText("Travel")).toBeVisible();
        expect(screen.getByText("Misc")).toBeVisible();
        fireEvent.click(
          screen.getByRole("button", { name: "Planned: view contributing transactions" }),
        );
        expect(await screen.findByRole("dialog", { name: "Planned allocation" })).toBeVisible();
        fireEvent.click(screen.getByRole("button", { name: "Close" }));
        fireEvent.click(
          screen.getByRole("button", { name: "Spent: view contributing transactions" }),
        );
        expect(await screen.findByRole("dialog", { name: "Spending this month" })).toBeVisible();
        fireEvent.click(screen.getByRole("button", { name: "Close" }));
        fireEvent.click(
          screen.getByRole("button", { name: "Over plan: view contributing transactions" }),
        );
        expect(await screen.findByRole("dialog", { name: "Over-plan activity" })).toBeVisible();
        fireEvent.click(screen.getByRole("button", { name: "Close" }));
        fireEvent.click(screen.getByRole("button", { name: "Dining" }));
        expect(await screen.findByRole("dialog", { name: "Dining activity" })).toBeVisible();
        fireEvent.click(screen.getByRole("button", { name: "Close" }));

        return;
      }
      if (section === "transactions") {
        renderPage("/finances/transactions");
        expect(await screen.findByText("Corner Bistro")).toBeVisible();
        expect(screen.getByLabelText("Merchant entity needs review")).toBeVisible();
        const selectBistro = await screen.findByRole("checkbox", {
          name: "Select Corner Bistro, 2026-08-20",
        });
        await waitFor(() => expect(selectBistro).toBeEnabled());
        fireEvent.click(selectBistro);
        expect(selectBistro).toBeChecked();
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        expect(screen.getByText("1 selected on this page")).toBeVisible();
        const [detailsButton] = screen.getAllByRole("row", { name: /Open .* transaction/ });
        if (!detailsButton) throw new Error("Transaction details button was not rendered.");
        fireEvent.click(detailsButton);
        expect(await screen.findByText("Team dinner")).toBeVisible();
        fireEvent.click(screen.getByRole("button", { name: "Recategorize" }));
        const categorySelect = screen.getAllByLabelText("Category").at(-1);
        if (!categorySelect) throw new Error("Category selector was not rendered.");
        fireEvent.change(categorySelect, {
          target: { value: "Dining" },
        });
        fireEvent.click(screen.getByRole("button", { name: "Save category" }));
        await waitFor(() =>
          expect(api.updateFinanceTransaction).toHaveBeenCalledWith("expense", {
            expectedTransactionUpdatedAt: "2026-08-20T12:00:00.000Z",
            category: "Dining",
          }),
        );
        fireEvent.click(screen.getByRole("button", { name: "Sort by amount" }));
        await waitFor(() =>
          expect(screen.queryByText(/selected on this page/)).not.toBeInTheDocument(),
        );
        fireEvent.click(await screen.findByRole("button", { name: "Sort by amount" }));
        await waitFor(() =>
          expect(screen.getByRole("checkbox", { name: "Select this page" })).toBeEnabled(),
        );
        fireEvent.click(screen.getByRole("checkbox", { name: "Select this page" }));
        fireEvent.click(await screen.findByRole("button", { name: "Next page" }));
        await waitFor(() =>
          expect(screen.queryByText(/selected on this page/)).not.toBeInTheDocument(),
        );
        await waitFor(() =>
          expect(api.listFinanceTransactions).toHaveBeenCalledWith(
            expect.objectContaining({ cursor: "next-page" }),
          ),
        );
        fireEvent.click(await screen.findByRole("button", { name: "Previous page" }));
        fireEvent.click(await screen.findByRole("button", { name: "Next page" }));
        await waitFor(() =>
          expect(screen.getByRole("checkbox", { name: "Select this page" })).toBeEnabled(),
        );
        fireEvent.click(screen.getByRole("checkbox", { name: "Select this page" }));
        fireEvent.click(screen.getByRole("button", { name: "Filters" }));
        const filters = screen.getByRole("dialog", { name: "Filter transactions" });
        fireEvent.change(within(filters).getByLabelText("Search"), {
          target: { value: "Bistro" },
        });
        api.listFinanceTransactions.mockClear();
        fireEvent.click(within(filters).getByRole("button", { name: "Apply filters" }));
        await waitFor(() =>
          expect(api.listFinanceTransactions).toHaveBeenCalledWith(
            expect.objectContaining({ search: "Bistro", cursor: undefined }),
          ),
        );
        expect(api.listFinanceTransactions.mock.calls.every(([query]) => !query.cursor)).toBe(true);
        expect(await screen.findByRole("button", { name: "Previous page" })).toBeDisabled();
        await waitFor(() =>
          expect(screen.queryByText(/selected on this page/)).not.toBeInTheDocument(),
        );
        return;
      }
    },
    10_000,
  );

  it("persists account scopes across page loads and navigates unplanned budget months", async () => {
    const overview = {
      accounts: [
        {
          balance: 2500,
          createdAt: "2026-08-01T12:00:00.000Z",
          id: "00000000-0000-4000-8000-000000000123",
          institution: "Broker",
          kind: "investment",
          lastSyncedAt: null,
          name: "Brokerage",
          provider: "manual",
          status: "manual",
          updatedAt: "2026-08-23T12:00:00.000Z",
        },
      ],
      budgets: [],
      pendingSpendThisMonth: 0,
      refundCreditsThisMonth: 0,
      reviewCount: 0,
      spendingThisMonth: 100,
      transactions: [],
    };
    let selection = resolveWorkspaceSettings("finances", { spendAccountIds: [], revision: 1 });
    api.getWorkspaceSettings.mockImplementation(async () => selection);
    api.updateWorkspaceSettings.mockImplementation(async (_workspace, input) => {
      selection = resolveWorkspaceSettings("finances", {
        ...selection.preferences,
        ...input.preferences,
        revision: selection.revision + 1,
      });
      return selection;
    });
    api.getFinanceOverview.mockResolvedValue(overview);
    api.getFinanceOverviewForMonth.mockResolvedValue(overview);
    api.getFinanceOverviewForAccounts.mockResolvedValue({ ...overview, spendingThisMonth: 0 });
    api.getFinanceWealthSummary.mockResolvedValue({
      annualIncome: 0,
      cash: 75,
      debt: 0,
      incomeBasis: "none",
      investments: 2500,
      monthlyIncome: 0,
      monthlyPlanRemaining: null,
      netWorth: 2575,
      observedAnnualIncome: 0,
      otherAssets: 0,
      plannedThisMonth: 0,
      statedAnnualIncome: null,
    });
    api.getFinanceLedgerHealth.mockResolvedValue({
      asOf: "2026-08-23T12:00:00.000Z",
      balanceOnlyAccounts: 0,
      candidateTransfers: 1,
      missingProvenance: 0,
      pendingTransactions: 0,
      possibleDuplicates: 0,
      staleAccounts: 0,
      unresolvedReviews: 0,
    });
    const scoped = renderPage("/finances");
    expect(await screen.findByText("Needs attention")).toBeVisible();
    await waitFor(() =>
      expect(api.getFinanceOverviewForAccounts).toHaveBeenCalledWith(expect.any(String), []),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Spent this month: configure included accounts" }),
    );
    expect(
      await screen.findByRole("dialog", { name: "Accounts included in spending" }),
    ).toBeVisible();
    fireEvent.click(screen.getByLabelText(/Brokerage/));
    await waitFor(() =>
      expect(api.updateWorkspaceSettings).toHaveBeenCalledWith("finances", {
        expectedRevision: 1,
        preferences: { spendAccountIds: ["00000000-0000-4000-8000-000000000123"] },
      }),
    );
    await waitFor(() => expect(screen.getByLabelText(/Brokerage/)).toBeChecked());
    scoped.unmount();

    const restored = renderPage("/finances");
    fireEvent.click(
      await screen.findByRole("button", { name: "Spent this month: configure included accounts" }),
    );
    await waitFor(() => expect(screen.getByLabelText(/Brokerage/)).toBeChecked());
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Use all eligible accounts" })).toBeEnabled(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Use all eligible accounts" }));
    await waitFor(() =>
      expect(api.updateWorkspaceSettings).toHaveBeenLastCalledWith("finances", {
        expectedRevision: 2,
        preferences: { spendAccountIds: null },
      }),
    );
    restored.unmount();
    const budgets = renderPage("/finances/budgets");
    expect(await screen.findByRole("button", { name: "Next month" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(await screen.findByText(/This future month has not been planned yet/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Previous month" }));
    budgets.unmount();
  });

  it("keeps pending insights, ledger failures, and transfer evidence explicit", async () => {
    api.listFinanceAlerts.mockReturnValue(new Promise(() => undefined));
    api.listFinanceIncomeStreams.mockReturnValue(new Promise(() => undefined));
    api.listFinanceRecurringObligations.mockReturnValue(new Promise(() => undefined));
    api.getFinanceForecast.mockReturnValue(new Promise(() => undefined));
    const pending = renderPage("/finances/cashflow");
    expect(await screen.findByText("Safe to spend")).toBeVisible();
    expect(screen.getAllByText("$0.00").length).toBeGreaterThan(0);
    pending.unmount();

    api.getFinanceLedgerHealth.mockRejectedValue(new Error("Ledger unavailable"));
    const failed = renderPage("/finances/transactions?checks=1");
    expect(await screen.findByText(/Transaction checks could not load/)).toBeVisible();
    failed.unmount();

    api.getFinanceCategories.mockResolvedValue([
      {
        color: null,
        group: "Transfers",
        id: "transfer-category",
        isSystem: true,
        name: "Transfers",
        slug: "transfers",
      },
      { color: null, group: "Income", id: "pay", isSystem: true, name: "Pay", slug: "pay" },
    ]);
    api.getFinanceReviewQueue.mockResolvedValue([
      {
        createdAt: "2026-08-23T12:00:00.000Z",
        id: "transfer-review",
        rationale: "Two owned accounts may be involved.",
        reason: "possible_transfer",
        status: "open",
        suggestedCategory: "Transfers",
        transaction: {
          accountId: "checking",
          amount: 250,
          category: "Transfers",
          categoryConfidence: 0.8,
          createdAt: "2026-08-23T12:00:00.000Z",
          date: "2026-08-23",
          direction: "expense",
          id: "transfer-transaction",
          merchant: "Account movement",
          merchantId: null,
          needsReview: true,
          notes: null,
          pending: false,
          providerDirection: "income",
          rawMerchant: null,
          updatedAt: "2026-08-23T12:00:00.000Z",
        },
      },
    ]);
    const review = renderPage("/finances/review");
    expect(await screen.findByText("Account movement")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    expect(
      await screen.findByRole("dialog", { name: /Categorize Account movement/ }),
    ).toBeVisible();
    expect(screen.getByText(/possible transfer/i)).toBeVisible();
    expect(screen.queryByLabelText("Treat this transaction as")).toBeNull();
    expect(screen.getByRole("button", { name: "Save category" })).toBeDisabled();
    api.previewFinanceRule.mockResolvedValue({
      merchant: "account movement",
      matches: 2,
      conflicts: 1,
      category: "Transfers",
      prior: { category: "Banking" },
      revision: "a".repeat(64),
      undo: "Restore the old rule.",
    });
    fireEvent.change(
      within(screen.getByRole("dialog", { name: /Categorize Account movement/ })).getByLabelText(
        "Category",
      ),
      { target: { value: "Pay" } },
    );
    expect(screen.getByText("Money in")).toBeVisible();
    fireEvent.click(screen.getByRole("switch", { name: /Always use this category/ }));
    expect(await screen.findByText(/Replace Banking with Transfers/)).toBeVisible();
    expect(screen.getByText(/2 past matches/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Save category" }));
    await waitFor(() =>
      expect(api.resolveFinanceReview).toHaveBeenCalledWith(
        "transfer-review",
        expect.objectContaining({
          action: "recategorize",
          learnMerchant: "always",
          rulePreviewRevision: "a".repeat(64),
          nonTransferDirection: "income",
        }),
      ),
    );
    review.unmount();
  });

  it("supports every retained review-queue decision without hiding its evidence", async () => {
    const transaction = {
      accountId: "checking",
      amount: 42,
      category: "Dining",
      categoryConfidence: 0.8,
      categoryId: "dining",
      categorySource: "model",
      createdAt: "2026-08-23T12:00:00.000Z",
      date: "2026-08-23",
      direction: "expense",
      id: "meal",
      merchant: "Cafe",
      merchantId: "cafe",
      needsReview: true,
      notes: null,
      pending: false,
      providerDirection: "expense",
      rawMerchant: "SQ CAFE",
      updatedAt: "2026-08-23T12:00:00.000Z",
    };
    api.getFinanceCategories.mockResolvedValue([
      {
        color: null,
        group: "Spending",
        id: "dining",
        isSystem: true,
        name: "Dining",
        slug: "dining",
      },
    ]);
    api.getFinanceReviewQueue.mockResolvedValue([
      {
        createdAt: transaction.createdAt,
        id: "category-review",
        rationale: "The merchant matches prior meals.",
        reason: "low_confidence",
        status: "open",
        suggestedCategory: "Dining",
        transaction,
      },
      {
        createdAt: transaction.createdAt,
        id: "transfer-review",
        rationale: "Another owned account may be involved.",
        reason: "possible_transfer",
        status: "open",
        suggestedCategory: null,
        transaction: {
          ...transaction,
          category: null,
          categoryId: null,
          id: "movement",
          merchant: "Account movement",
        },
      },
    ]);

    renderPage("/finances/review/legacy");
    fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm transfer" }));
    for (const button of screen.getAllByRole("button", { name: "Set aside" }))
      fireEvent.click(button);
    await waitFor(() => {
      expect(api.resolveFinanceReview).toHaveBeenCalledWith(
        "category-review",
        expect.objectContaining({ action: "approve" }),
      );
      expect(api.resolveFinanceReview).toHaveBeenCalledWith(
        "transfer-review",
        expect.objectContaining({ action: "confirm_transfer" }),
      );
      expect(api.resolveFinanceReview).toHaveBeenCalledWith(
        "category-review",
        expect.objectContaining({ action: "defer" }),
      );
    });

    const changeCategory = screen.getAllByRole("button", { name: "Change" }).at(0);
    if (!changeCategory) throw new Error("Expected a category change action.");
    fireEvent.click(changeCategory);
    expect(await screen.findByRole("dialog", { name: /Categorize Cafe/ })).toBeVisible();
    const reviewCategory = document.getElementById("finance-review-category");
    if (!(reviewCategory instanceof HTMLInputElement))
      throw new Error("Expected the review category input.");
    fireEvent.change(reviewCategory, { target: { value: "Dining" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "View all" }));
    expect(await screen.findByRole("button", { name: "Review queue" })).toBeVisible();
  });

  it.each(["display", "actions", "exports"])("supports transaction ledger %s", async (scenario) => {
    const browser = userEvent.setup();
    const transaction = {
      accountId: "checking",
      amount: 18.5,
      category: null,
      categoryConfidence: null,
      categoryId: null,
      categorySource: null,
      createdAt: "2026-08-23T12:00:00.000Z",
      date: "2026-08-23",
      direction: "expense",
      id: "meal",
      merchant: "Cafe",
      merchantId: null,
      needsReview: true,
      notes: "Lunch",
      pending: false,
      rawMerchant: "SQ CAFE",
      updatedAt: "2026-08-23T12:00:00.000Z",
    };
    api.listFinanceTransactions.mockResolvedValue({
      items: [transaction],
      nextCursor: "next-ledger-page",
    });
    api.getFinanceCategories.mockResolvedValue([
      {
        color: null,
        group: "Spending",
        id: "dining",
        isSystem: true,
        name: "Dining",
        slug: "dining",
      },
    ]);
    const createObjectUrl = vi.fn().mockReturnValue("blob:finance");
    const revokeObjectUrl = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectUrl });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectUrl });
    const linkClick = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);

    renderPage("/finances/transactions");
    await screen.findByRole("table", { name: "Transactions" });
    if (scenario === "display") {
      await browser.click(screen.getByRole("button", { name: "Transaction view: Table" }));
      await browser.click(screen.getByRole("menuitemradio", { name: "Cards" }));
      expect(screen.queryByRole("table", { name: "Transactions" })).not.toBeInTheDocument();
      expect(screen.getByRole("listitem")).toHaveTextContent("Cafe");
      await browser.click(screen.getByRole("button", { name: "Display transactions" }));
      await browser.click(screen.getByRole("menuitemradio", { name: "Merchant" }));
      expect(screen.getByRole("heading", { name: "Cafe (1)" })).toBeVisible();
      await browser.click(screen.getByRole("button", { name: "Open Cafe transaction" }));
      expect(screen.getByText("SQ CAFE")).toBeVisible();
      await browser.click(screen.getByRole("button", { name: "Close" }));
      await browser.click(screen.getByRole("button", { name: "Transaction view: Cards" }));
      await browser.click(screen.getByRole("menuitemradio", { name: "Table" }));
      expect(screen.queryByRole("rowheader", { name: "Cafe (1)" })).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Display transactions" }),
      ).not.toBeInTheDocument();
      return;
    }
    if (scenario === "actions") {
      for (const label of ["date", "merchant", "amount", "date"]) {
        fireEvent.click(await screen.findByRole("button", { name: `Sort by ${label}` }));
        await screen.findByRole("table", { name: "Transactions" });
      }
      expect(screen.getByRole("columnheader", { name: /^Status/ })).toBeVisible();
      expect(screen.getByRole("button", { name: "Posted" })).toBeVisible();
      fireEvent.keyDown(screen.getByRole("row", { name: "Open Cafe transaction" }), {
        key: "Enter",
      });
      expect(screen.getByText("SQ CAFE")).toBeVisible();
      fireEvent.click(screen.getByRole("button", { name: "Categorize" }));
      expect(await screen.findByRole("dialog", { name: /Categorize Cafe/ })).toBeVisible();
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      fireEvent.contextMenu(screen.getByRole("row", { name: "Open Cafe transaction" }));
      await browser.click(screen.getByRole("menuitem", { name: "Split purchase" }));
      expect(await screen.findByRole("dialog", { name: /Split Cafe/ })).toBeVisible();
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

      fireEvent.click(screen.getByRole("button", { name: "Next page" }));
      await waitFor(() =>
        expect(api.listFinanceTransactions).toHaveBeenCalledWith(
          expect.objectContaining({ cursor: "next-ledger-page" }),
        ),
      );
      return;
    }
    for (const item of ["Transactions", "Accounts", "Budget plan", "Categories"]) {
      await browser.click(
        screen.getByRole("button", {
          name: "Table actions",
        }),
      );
      await browser.click(await screen.findByRole("menuitem", { name: item }));
    }
    await waitFor(() => expect(api.exportFinanceData).toHaveBeenCalledTimes(4));
    expect(createObjectUrl).toHaveBeenCalledTimes(4);
    expect(revokeObjectUrl).toHaveBeenCalledTimes(4);
    expect(linkClick).toHaveBeenCalledTimes(4);
    expect(linkClick.mock.contexts.map((link) => (link as HTMLAnchorElement).download)).toEqual(
      ["transactions", "accounts", "budgets", "categories"].map((kind) =>
        expect.stringMatching(new RegExp(`^nohmi-finances-${kind}-\\d{4}-\\d{2}-\\d{2}\\.csv$`)),
      ),
    );
  });

  it.each([
    ["spend", "spendAccountIds", "Spent this month"],
    ["cash", "cashAccountIds", "Cash tracked"],
  ] as const)(
    "preserves rapid %s account toggles before the pending render",
    async (_scope, key, trigger) => {
      const ids = ["00000000-0000-4000-8000-000000000131", "00000000-0000-4000-8000-000000000132"];
      const accounts = ids.map((id, index) => ({
        id,
        name: `Selected account ${index + 1}`,
        kind: "cash",
        balance: 100,
        institution: "Fixture bank",
        provider: "manual",
        status: "manual",
        lastSyncedAt: null,
        createdAt: "2026-08-01T12:00:00.000Z",
        updatedAt: "2026-08-01T12:00:00.000Z",
      }));
      const overview = {
        accounts,
        budgets: [],
        pendingSpendThisMonth: 0,
        refundCreditsThisMonth: 0,
        reviewCount: 0,
        spendingThisMonth: 0,
        transactions: [],
      };
      api.getFinanceOverview.mockResolvedValue(overview);
      api.getFinanceOverviewForMonth.mockResolvedValue(overview);
      api.getFinanceOverviewForAccounts.mockResolvedValue(overview);
      renderPage("/finances");
      fireEvent.click(
        await screen.findByRole("button", { name: `${trigger}: configure included accounts` }),
      );
      const dialog = await screen.findByRole("dialog");
      const first = within(dialog).getByRole("checkbox", { name: /Selected account 1/ });
      const second = within(dialog).getByRole("checkbox", { name: /Selected account 2/ });
      await waitFor(() => expect(first).toBeEnabled());
      expect(first).toBeChecked();
      expect(second).toBeChecked();
      // Both DOM events use one observed render, before pending disables the controls.
      act(() => {
        fireEvent.click(first);
        fireEvent.click(second);
      });
      await waitFor(() => expect(api.updateWorkspaceSettings).toHaveBeenCalledTimes(2));
      expect(api.updateWorkspaceSettings).toHaveBeenNthCalledWith(1, "finances", {
        expectedRevision: 0,
        preferences: { [key]: [ids[1]] },
      });
      expect(api.updateWorkspaceSettings).toHaveBeenNthCalledWith(2, "finances", {
        expectedRevision: 1,
        preferences: { [key]: [] },
      });
      await waitFor(() => {
        expect(first).not.toBeChecked();
        expect(second).not.toBeChecked();
      });
      await waitFor(() => expect(first).toBeEnabled());
      act(() => {
        fireEvent.click(first);
        fireEvent.click(second);
      });
      await waitFor(() => expect(api.updateWorkspaceSettings).toHaveBeenCalledTimes(4));
      expect(api.updateWorkspaceSettings).toHaveBeenNthCalledWith(3, "finances", {
        expectedRevision: 2,
        preferences: { [key]: [ids[0]] },
      });
      expect(api.updateWorkspaceSettings).toHaveBeenNthCalledWith(4, "finances", {
        expectedRevision: 3,
        preferences: { [key]: ids },
      });
      await waitFor(() => {
        expect(first).toBeChecked();
        expect(second).toBeChecked();
      });
    },
  );

  it("renders null evidence, cash scoping, and empty budget drill-downs conservatively", async () => {
    const currentMonth = new Date().toISOString().slice(0, 7);
    const uncategorized = {
      accountId: "00000000-0000-4000-8000-000000000121",
      amount: 120,
      category: null,
      categoryConfidence: null,
      categorySource: null,
      createdAt: "2026-08-20T12:00:00.000Z",
      date: `${currentMonth}-20`,
      direction: "expense",
      id: "uncategorized",
      merchant: "Unknown shop",
      merchantId: null,
      needsReview: false,
      notes: null,
      pending: false,
      rawMerchant: null,
      updatedAt: "2026-08-20T12:00:00.000Z",
    };
    const overview = {
      accounts: [
        {
          balance: null,
          createdAt: "2026-08-01T12:00:00.000Z",
          id: "00000000-0000-4000-8000-000000000121",
          institution: "Cash Bank",
          kind: "cash",
          lastSyncedAt: null,
          name: "Unreported cash",
          provider: "manual",
          status: "manual",
          updatedAt: "2026-08-23T12:00:00.000Z",
        },
        {
          balance: 1000,
          createdAt: "2026-08-01T12:00:00.000Z",
          id: "investment",
          institution: "Broker",
          kind: "investment",
          lastSyncedAt: null,
          name: "Brokerage",
          provider: "manual",
          status: "manual",
          updatedAt: "2026-08-23T12:00:00.000Z",
        },
      ],
      budgets: [
        {
          category: "Dining",
          createdAt: "2026-08-01",
          id: "dining",
          limit: 100,
          month: currentMonth,
          updatedAt: "2026-08-01",
        },
      ],
      pendingSpendThisMonth: 0,
      refundCreditsThisMonth: 0,
      reviewCount: 0,
      spendingThisMonth: 120,
      transactions: [uncategorized],
    };
    api.getFinanceOverview.mockResolvedValue(overview);
    api.getFinanceOverviewForMonth.mockResolvedValue(overview);
    api.getFinanceOverviewForAccounts.mockResolvedValue(overview);
    api.getFinanceStatus.mockResolvedValue({
      details: {
        cashFlow: { projectedLowestBalance: null, projectedLowestBalanceDate: null },
        evidence: { current: true },
        latestReview: null,
        month: { spending: null },
        reimbursements: { open: 0, outstanding: 0 },
      },
    });
    api.getFinanceWealthSummary.mockResolvedValue({
      annualIncome: 60_000,
      cash: 0,
      debt: 0,
      incomeBasis: "stated",
      investments: 1000,
      monthlyIncome: 5000,
      monthlyPlanRemaining: null,
      netWorth: 1000,
      observedAnnualIncome: 0,
      otherAssets: 0,
      plannedThisMonth: 100,
      statedAnnualIncome: 60_000,
    });
    api.getFinanceBudgetStatus.mockResolvedValue(null);

    const overviewView = renderPage("/finances");
    expect(await screen.findByText(/Confirm your monthly take-home/)).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Cash tracked: configure included accounts" }),
    );
    expect(await screen.findByRole("dialog", { name: "Accounts included in cash" })).toBeVisible();
    expect(screen.getByLabelText(/Unreported cash/)).toBeVisible();
    expect(screen.queryByLabelText(/Brokerage/)).not.toBeInTheDocument();
    // Persist both choices before creating a new client; disabled controls cannot save.
    const cashChoice = screen.getByLabelText(/Unreported cash/);
    await waitFor(() => expect(cashChoice).toBeEnabled());
    fireEvent.click(cashChoice);
    await waitFor(() => expect(cashChoice).not.toBeChecked());
    await waitFor(() => expect(cashChoice).toBeEnabled());
    expect(api.updateWorkspaceSettings).toHaveBeenLastCalledWith("finances", {
      expectedRevision: 0,
      preferences: { cashAccountIds: [] },
    });
    fireEvent.click(cashChoice);
    await waitFor(() => expect(cashChoice).toBeChecked());
    await waitFor(() => expect(cashChoice).toBeEnabled());
    expect(api.updateWorkspaceSettings).toHaveBeenLastCalledWith("finances", {
      expectedRevision: 1,
      preferences: { cashAccountIds: ["00000000-0000-4000-8000-000000000121"] },
    });
    overviewView.unmount();

    const restored = renderPage("/finances");
    fireEvent.click(
      await screen.findByRole("button", { name: "Spent this month: configure included accounts" }),
    );
    await waitFor(() => expect(screen.getByLabelText(/Brokerage/)).toBeChecked());
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Use all eligible accounts" })).toBeEnabled(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Use all eligible accounts" }));
    await waitFor(() =>
      expect(api.updateWorkspaceSettings).toHaveBeenLastCalledWith("finances", {
        expectedRevision: 2,
        preferences: { spendAccountIds: null },
      }),
    );
    restored.unmount();
    const budgets = renderPage("/finances/budgets");
    expect(await screen.findByText("Dining")).toBeVisible();
    fireEvent.click(
      screen.getByRole("button", { name: "Remaining: view contributing transactions" }),
    );
    expect(await screen.findByText("Spending this month")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getByRole("button", { name: "Spent: view contributing transactions" }));
    expect((await screen.findAllByText("Unknown shop")).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByText("Potential allocation issues"));
    expect((await screen.findAllByText("Uncategorized")).length).toBeGreaterThan(0);
    budgets.unmount();
  });

  it("executes the legacy Finance controls that remain available from compatibility routes", async () => {
    const account = {
      balance: 400,
      createdAt: "2026-08-01T12:00:00.000Z",
      id: "checking",
      institution: "Local Bank",
      kind: "cash",
      lastSyncedAt: "2026-08-23T12:00:00.000Z",
      name: "Checking",
      provider: "plaid",
      status: "connected",
      updatedAt: "2026-08-23T12:00:00.000Z",
    };
    const overview = {
      accounts: [account],
      budgets: [],
      pendingSpendThisMonth: 0,
      refundCreditsThisMonth: 0,
      reviewCount: 2,
      spendingThisMonth: 0,
      transactions: [],
    };
    api.getFinanceOverview.mockResolvedValue(overview);
    api.getFinanceOverviewForMonth.mockResolvedValue(overview);
    api.listFinanceIncomeStreams.mockResolvedValue([
      {
        confidence: 0.7,
        displayName: "Contract work",
        expectedAmount: 400,
        id: "contract",
        revision: 9,
        nextExpectedDate: null,
        status: "needs_review",
      },
    ]);
    api.listFinanceRecurringObligations.mockResolvedValue([
      {
        cadence: "monthly",
        confidence: 0.8,
        displayName: "Gym",
        expectedAmount: 40,
        id: "gym",
        revision: 3,
        kind: "subscription",
        nextExpectedDate: null,
        status: "needs_review",
      },
      {
        cadence: "monthly",
        confidence: 0.9,
        displayName: "Music",
        expectedAmount: 12,
        id: "music",
        revision: 5,
        kind: "subscription",
        nextExpectedDate: null,
        status: "active",
      },
      {
        cadence: "monthly",
        confidence: 0.9,
        displayName: "Video",
        expectedAmount: 15,
        id: "video",
        revision: 6,
        kind: "subscription",
        nextExpectedDate: null,
        status: "paused",
      },
    ]);
    api.listFinanceAlerts.mockResolvedValue([
      { body: "Review the new pattern.", id: "alert", severity: "info", title: "New pattern" },
    ]);

    const cashflow = renderPage("/finances/cashflow");
    fireEvent.click(await screen.findByRole("button", { name: "Refresh patterns" }));
    for (const button of screen.getAllByRole("button", { name: "Confirm" }))
      fireEvent.click(button);
    fireEvent.click(screen.getByRole("button", { name: "Review" }));
    await waitFor(() => {
      expect(api.refreshFinanceInsights).toHaveBeenCalled();
      expect(api.updateFinanceIncomeStream).toHaveBeenCalledWith("contract", {
        expectedRevision: 9,
        status: "active",
      });
      expect(api.updateFinanceRecurringObligation).toHaveBeenCalledWith("gym", {
        expectedRevision: 3,
        status: "active",
      });
      expect(api.resolveFinanceAlert).toHaveBeenCalledWith("alert", {
        action: "resolve",
        rationale: null,
      });
    });
    cashflow.unmount();

    const subscriptions = renderPage("/finances/subscriptions");
    await screen.findByText("Music");
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    const cancelSubscription = screen.getAllByRole("button", { name: "Cancel" }).at(0);
    if (!cancelSubscription) throw new Error("Expected a subscription cancellation action.");
    fireEvent.click(cancelSubscription);
    await waitFor(() => {
      expect(api.updateFinanceRecurringObligation).toHaveBeenCalledWith("music", {
        expectedRevision: 5,
        status: "paused",
      });
      expect(api.updateFinanceRecurringObligation).toHaveBeenCalledWith("video", {
        expectedRevision: 6,
        status: "active",
      });
      expect(api.updateFinanceRecurringObligation).toHaveBeenCalledWith("gym", {
        expectedRevision: 3,
        status: "cancelled",
      });
    });
    subscriptions.unmount();

    const accounts = renderPage("/finances/accounts#account-checking");
    const syncAccount = await screen.findByRole("button", { name: "Sync" });
    expect(document.getElementById("account-checking")).toContainElement(syncAccount);
    fireEvent.click(syncAccount);
    fireEvent.click(screen.getByRole("button", { name: "Track account" }));
    fireEvent.change(screen.getByLabelText("Institution"), { target: { value: "Cash Box" } });
    fireEvent.change(screen.getByLabelText("Account name"), { target: { value: "Wallet" } });
    fireEvent.change(screen.getByLabelText("Source"), { target: { value: "venmo" } });
    fireEvent.change(screen.getByLabelText("Account type"), { target: { value: "other" } });
    fireEvent.change(screen.getByLabelText("Currency code"), { target: { value: "usd" } });
    fireEvent.change(screen.getByLabelText("Current balance"), { target: { value: "25" } });
    fireEvent.click(screen.getByRole("button", { name: "Add account" }));
    await waitFor(() => {
      expect(api.syncFinanceAccount).toHaveBeenCalledWith("checking");
      expect(api.createFinanceAccount).toHaveBeenCalledWith({
        expectedOwnerId: "owner",
        idempotencyKey: expect.any(String),
        balance: 25,
        currencyCode: "USD",
        institution: "Cash Box",
        kind: "other",
        name: "Wallet",
        provider: "venmo",
      });
    });
    accounts.unmount();
    overview.accounts.push({
      ...account,
      id: "cash",
      name: "Cash",
      provider: "manual",
      status: "manual",
    });
    const transactions = renderPage("/finances/transactions#finance-add-transaction");
    await screen.findByRole("dialog", { name: "Add a transaction" });
    const transactionAccount = document.getElementById("finance-account-select");
    if (!(transactionAccount instanceof HTMLSelectElement))
      throw new Error("Expected the transaction account select.");
    expect(transactionAccount.querySelector('option[value="checking"]')).toBeNull();
    fireEvent.change(transactionAccount, { target: { value: "cash" } });
    fireEvent.change(screen.getByLabelText("Merchant"), { target: { value: "Cafe" } });
    fireEvent.click(await screen.findByRole("option", { name: "Add “Cafe”" }));
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "8.5" } });
    fireEvent.change(screen.getByLabelText("Category (optional)"), {
      target: { value: "Dining" },
    });
    fireEvent.click(await screen.findByRole("option", { name: /Dining/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add transaction" }));
    await waitFor(() =>
      expect(api.createFinanceTransaction).toHaveBeenCalledWith(
        expect.objectContaining({
          accountId: "cash",
          idempotencyKey: expect.any(String),
          amount: 8.5,
          category: "Dining",
          merchant: "Cafe",
        }),
      ),
    );
    transactions.unmount();

    const budget = renderPage("/finances/budgets");
    fireEvent.click(await screen.findByRole("button", { name: "Set a budget" }));
    fireEvent.change(screen.getByLabelText("Category"), { target: { value: "Dining" } });
    fireEvent.change(screen.getByLabelText("Monthly limit"), { target: { value: "125" } });
    fireEvent.click(screen.getByRole("button", { name: "Save budget" }));
    await waitFor(() =>
      expect(api.createFinanceBudget).toHaveBeenCalledWith(
        expect.objectContaining({ category: "Dining", limit: 125 }),
      ),
    );
    budget.unmount();
  }, 10_000);
});

it("does not fall back from an exact legacy review to unrelated transactions", async () => {
  api.getFinanceReviewQueue.mockResolvedValue([]);
  renderPage("/finances/review/legacy?item=11111111-1111-4111-8111-111111111111");
  expect(await screen.findByText("Requested review unavailable")).toBeInTheDocument();
  expect(api.getFinanceReviewQueue).toHaveBeenCalledWith(
    50,
    "11111111-1111-4111-8111-111111111111",
  );
  expect(api.resolveFinanceReview).not.toHaveBeenCalled();
});

it("shows a failed exact legacy review request instead of an unavailable record", async () => {
  api.getFinanceReviewQueue.mockRejectedValue(new Error("Review request failed"));
  renderPage("/finances/review/legacy?item=11111111-1111-4111-8111-111111111111");
  expect(await screen.findByText("Couldn’t load transaction review queue.")).toBeVisible();
  expect(screen.queryByText("Requested review unavailable")).not.toBeInTheDocument();
  expect(api.resolveFinanceReview).not.toHaveBeenCalled();
});

const meal = {
  accountId: "checking",
  editRevision: "a".repeat(64),
  amount: 18.5,
  category: null,
  categoryConfidence: null,
  categoryId: null,
  categorySource: null,
  createdAt: "2026-08-23T12:00:00.000Z",
  date: "2026-08-23",
  direction: "expense",
  id: "meal",
  merchant: "Cafe",
  merchantId: null,
  needsReview: true,
  notes: "Lunch",
  pending: false,
  rawMerchant: "SQ CAFE",
  updatedAt: "2026-08-23T12:00:00.000Z",
};
async function openCategoryDraft(section: string) {
  const transaction = { ...meal };
  api.getFinanceCategories.mockResolvedValue([
    {
      id: "dining",
      name: "Dining",
      color: null,
      group: "Spending",
      isSystem: true,
      slug: "dining",
    },
  ]);
  api.listFinanceTransactions.mockResolvedValue({ items: [transaction], nextCursor: null });
  api.getFinanceReviewQueue.mockResolvedValue([
    {
      id: "meal-review",
      createdAt: transaction.createdAt,
      rationale: "Confirm this category.",
      reason: "low_confidence",
      status: "open",
      suggestedCategory: "Dining",
      transaction,
    },
  ]);
  const save = section === "transactions" ? api.updateFinanceTransaction : api.resolveFinanceReview;
  renderPage(`/finances/${section}`);
  if (section === "transactions")
    fireEvent.click(await screen.findByRole("row", { name: "Open Cafe transaction" }));
  fireEvent.click(
    await screen.findByRole("button", {
      name: section === "transactions" ? "Categorize" : "Change",
    }),
  );
  const dialog = await screen.findByRole("dialog", { name: "Categorize Cafe" });
  fireEvent.change(within(dialog).getByLabelText("Category"), { target: { value: "Dining" } });
  return { transaction, save, dialog };
}

it.each(["transactions", "review/legacy"])(
  "keeps a typed category on %s until the changed transaction is reviewed and saved",
  async (section) => {
    const { transaction, save, dialog } = await openCategoryDraft(section);
    const latest = {
      ...transaction,
      category: "Travel",
      notes: "Conference lunch",
      editRevision: "b".repeat(64),
      updatedAt: "2026-08-24T12:00:00.000Z",
    };
    api.getFinanceTransaction.mockResolvedValue({ data: latest });
    save
      .mockRejectedValueOnce(
        new ApiClientError({ status: 409, code: "conflict", message: "changed" }),
      )
      .mockResolvedValueOnce(
        section === "transactions" ? latest : { applied: true, transaction: latest },
      );
    const button = within(dialog).getByRole("button", { name: "Save category" });
    fireEvent.click(button);
    const comparison = await screen.findByRole("dialog", { name: "Review transaction changes" });
    expect(within(comparison).getByText("Travel")).toBeVisible();
    expect(within(comparison).getByText("Saved note · Conference lunch")).toBeVisible();
    expect(within(comparison).getByText("Dining")).toBeVisible();
    expect(button).toBeDisabled();
    expect(api.getFinanceTransaction).toHaveBeenCalledExactlyOnceWith("meal");
    expect(save.mock.calls[0]?.[1]).toMatchObject({
      expectedEditRevision: transaction.editRevision,
      expectedTransactionUpdatedAt: transaction.updatedAt,
    });
    fireEvent.click(
      within(comparison).getByRole("button", { name: "Keep my edits on this version" }),
    );
    expect(within(dialog).getByLabelText("Category")).toHaveValue("Dining");
    expect(save).toHaveBeenCalledOnce();
    fireEvent.click(button);
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls[1]?.[1]).toMatchObject({
      ...(section === "transactions" ? { category: "Dining" } : { categoryId: "dining" }),
      expectedEditRevision: latest.editRevision,
      expectedTransactionUpdatedAt: latest.updatedAt,
    });
    if (section === "transactions") {
      const result = await screen.findByText("Category updated");
      expect(result.closest("[data-sonner-toast]")).not.toBeNull();
      expect(within(dialog).queryByText("Category updated")).not.toBeInTheDocument();
    }
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
  },
);

it("does not reuse the rejected rule preview when its refresh fails during review", async () => {
  const { transaction, save, dialog } = await openCategoryDraft("review/legacy");
  const preview = {
    merchant: "sq cafe",
    category: "Dining",
    matches: 2,
    conflicts: 1,
    prior: null,
    revision: "d".repeat(64),
    undo: "Remove the rule.",
  };
  api.getFinanceTransaction.mockResolvedValue({ data: transaction });
  api.previewFinanceRule
    .mockResolvedValueOnce(preview)
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue({ ...preview, matches: 4, revision: "e".repeat(64) });
  save
    .mockRejectedValueOnce(
      new ApiClientError({ status: 409, code: "conflict", message: "changed" }),
    )
    .mockResolvedValueOnce({ applied: true, transaction });
  const toggle = within(dialog).getByRole("switch", { name: /Always use this category/ });
  fireEvent.click(toggle);
  expect(await within(dialog).findByText(/2 past matches/)).toBeVisible();
  const button = within(dialog).getByRole("button", { name: "Save category" });
  fireEvent.click(button);
  expect(await within(dialog).findByText(/Turn off the rule/)).toBeVisible();
  await waitFor(() => expect(api.getFinanceTransaction).toHaveBeenCalledOnce());
  expect(button).toBeDisabled();
  expect(within(dialog).queryByText(/2 past matches/)).not.toBeInTheDocument();
  fireEvent.click(toggle);
  fireEvent.click(toggle);
  expect(await within(dialog).findByText(/4 past matches/)).toBeVisible();
  await waitFor(() => expect(button).toBeEnabled());
  expect(save).toHaveBeenCalledOnce();
  fireEvent.click(button);
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
  expect(save.mock.calls[1]?.[1]).toMatchObject({
    learnMerchant: "always",
    categoryId: "dining",
    rulePreviewRevision: "e".repeat(64),
  });
});

it.each(["transactions", "review/legacy"])(
  "keeps a rejected category save visible inside the %s dialog and retries the preserved draft",
  async (section) => {
    const { save, dialog } = await openCategoryDraft(section);
    save.mockRejectedValueOnce(new Error("private database details")).mockResolvedValue({});
    fireEvent.click(within(dialog).getByRole("button", { name: "Save category" }));
    const message =
      section === "transactions"
        ? "Couldn’t save this category. Your changes are still unsaved. Try again."
        : "Couldn’t save this transaction review. Your changes are still unsaved. Try again.";
    expect(await screen.findByText(message)).toBeVisible();
    expect(within(dialog).queryByText(message)).not.toBeInTheDocument();
    expect(within(dialog).getByLabelText("Category")).toHaveValue("Dining");
    expect(screen.queryByText("private database details")).not.toBeInTheDocument();
    expect(screen.getAllByText(message)).toHaveLength(1);
    fireEvent.click(within(dialog).getByRole("button", { name: "Save category" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Categorize Cafe" })).not.toBeInTheDocument(),
    );
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[1]).toEqual(save.mock.calls[0]);
  },
);

it.each(["cards", "table"])(
  "opens context actions from the %s transaction and supports dismissing edits",
  async (view) => {
    api.listFinanceTransactions.mockResolvedValue({
      items: [
        {
          accountId: "checking",
          amount: 18.5,
          category: null,
          categoryConfidence: null,
          categoryId: null,
          categorySource: null,
          createdAt: "2026-08-23T12:00:00Z",
          date: "2026-08-23",
          direction: "expense",
          id: "meal",
          merchant: "Cafe",
          merchantId: null,
          needsReview: true,
          notes: null,
          pending: true,
          rawMerchant: "SQ CAFE",
          updatedAt: "2026-08-23T12:00:00Z",
        },
      ],
      nextCursor: null,
    });
    renderPage(`/finances/transactions?view=${view}`);
    const user = userEvent.setup();
    const trigger = await screen.findByRole(view === "cards" ? "button" : "row", {
      name: "Open Cafe transaction",
    });
    const checkbox = await screen.findByRole("checkbox", { name: "Select Cafe, 2026-08-23" });
    await waitFor(() => expect(checkbox).toBeEnabled());
    checkbox.focus();
    await user.keyboard(" ");
    expect(checkbox).toBeChecked();
    expect(checkbox).toHaveFocus();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.contextMenu(trigger);
    await user.click(screen.getByRole("menuitem", { name: "Add context" }));
    expect(await screen.findByRole("dialog", { name: "Add context" })).toBeVisible();
    await user.keyboard("{Escape}");
    fireEvent.contextMenu(trigger);
    await user.click(screen.getByRole("menuitem", { name: "Categorize" }));
    expect(await screen.findByRole("dialog", { name: "Categorize Cafe" })).toBeVisible();
    await user.keyboard("{Escape}");
    fireEvent.contextMenu(trigger);
    await user.click(screen.getByRole("menuitem", { name: "Split purchase" }));
    expect(await screen.findByRole("dialog", { name: "Split Cafe" })).toBeVisible();
    await user.keyboard("{Escape}");
    await user.click(trigger);
    await user.click(screen.getByRole("button", { name: "Split purchase" }));
    expect(await screen.findByRole("dialog", { name: "Split Cafe" })).toBeVisible();
  },
);
it("opens transaction import and category creation from the header and changes sorting", async () => {
  renderPage("/finances/transactions");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Sort transactions" }));
  await user.click(screen.getByRole("menuitemradio", { name: "Highest amount" }));
  await waitFor(() =>
    expect(api.listFinanceTransactions).toHaveBeenLastCalledWith(
      expect.objectContaining({ sortBy: "amount", sortDirection: "desc" }),
    ),
  );
  for (const name of ["Import transactions", "Add category"]) {
    await user.click(screen.getByRole("button", { name: "Add in Transactions" }));
    await user.click(screen.getByRole("menuitem", { name }));
    expect(await screen.findByRole("dialog")).toBeVisible();
    await user.keyboard("{Escape}");
  }
});

it.each(["spent", "category"] as const)(
  "shows purchases and refund credits in the %s budget detail",
  (kind) => {
    const base = {
      accountId: "checking",
      currencyCode: "USD",
      amount: 50,
      category: "Dining",
      categoryConfidence: 1,
      categorySource: "user",
      createdAt: "2026-09-01T12:00:00Z",
      date: "2026-09-01",
      id: "meal",
      merchant: "Dinner",
      merchantId: null,
      needsReview: false,
      notes: null,
      pending: false,
      rawMerchant: null,
      updatedAt: "2026-09-01T12:00:00Z",
      direction: "expense",
    };
    render(
      <FinanceBudgetDetailDialog
        budgets={[{ category: "Dining", limit: 100, month: "2026-09" }]}
        detail={kind === "category" ? { kind, category: "Dining" } : { kind }}
        month="2026-09"
        onOpenChange={vi.fn()}
        transactions={
          [
            base,
            { ...base, id: "refund", merchant: "Dinner refund", amount: 15, direction: "income" },
          ] as never
        }
      />,
    );
    expect(screen.getByText("+$15.00")).toBeVisible();
    expect(screen.getByText("−$50.00")).toBeVisible();
    if (kind === "category") expect(screen.getByText("$35.00", { exact: false })).toBeVisible();
  },
);

it("opens an interactive budget metric with its accessible label", () => {
  const onClick = vi.fn();
  render(<BudgetMetricCard label="Remaining" tone="success" value="$25.00" onClick={onClick} />);
  fireEvent.click(screen.getByRole("button"));
  expect(onClick).toHaveBeenCalledOnce();
});

it("keeps readable Finance account-selection recovery reachable after closing its dialog", async () => {
  const accountId = "00000000-0000-4000-8000-000000000123";
  api.getFinanceOverview.mockResolvedValue({
    accounts: [
      {
        id: accountId,
        name: "Recovery checking",
        kind: "cash",
        balance: 100,
        institution: "Manual",
        status: "manual",
        provider: "manual",
        createdAt: "2026-10-08T00:00:00Z",
        updatedAt: "2026-10-08T00:00:00Z",
        lastSyncedAt: null,
      },
    ],
    budgets: [],
    transactions: [],
    spendingThisMonth: 0,
    pendingSpendThisMonth: 0,
    refundCreditsThisMonth: 0,
    reviewCount: 0,
  });
  api.updateWorkspaceSettings.mockRejectedValue(new Error("Offline"));
  const user = userEvent.setup();
  renderPage("/finances");
  await user.click(
    await screen.findByRole("button", { name: "Spent this month: configure included accounts" }),
  );
  const choice = await screen.findByLabelText(/Recovery checking/);
  await waitFor(() => expect(choice).toBeEnabled());
  await user.click(choice);
  expect(await screen.findByText("Your change: None selected")).toBeVisible();
  api.getWorkspaceSettings.mockResolvedValue(
    resolveWorkspaceSettings("finances", { spendAccountIds: [accountId], revision: 3 }),
  );
  await user.click(screen.getByRole("button", { name: "Refresh latest settings" }));
  expect(await screen.findByText("Latest: Recovery checking")).toBeVisible();
  // Recovery requires an explicit decision; Escape cannot abandon the retained selection.
  await user.keyboard("{Escape}");
  expect(await screen.findByText("Your change: None selected")).toBeVisible();
  expect(api.updateWorkspaceSettings).toHaveBeenCalledTimes(1);
});

it("does not label another hook's transaction-view failure as an unsaved account selection", async () => {
  api.updateWorkspaceSettings.mockRejectedValue(new Error("Offline"));
  renderPage("/finances", true);
  const change = await screen.findByRole("button", { name: "Change transaction view" });
  await waitFor(() => expect(change).toBeEnabled());
  fireEvent.click(change);
  await waitFor(() => expect(api.updateWorkspaceSettings).toHaveBeenCalledTimes(1));
  expect(api.updateWorkspaceSettings).toHaveBeenCalledWith(
    "finances",
    expect.objectContaining({ preferences: { financeTransactionView: "cards" } }),
  );
  expect(await screen.findByText("Transaction view still unsaved")).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Review unsaved account selections" }),
  ).not.toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it.each([false, undefined])(
  "blocks direct transaction creation and import entries when manual visibility is %s",
  async (manualCreationVisible) => {
    workspaceReadiness.mockReturnValue({
      manualCreationVisible,
      readiness: { workspaceAccessible: true },
      isPending: false,
      isError: false,
      reload: vi.fn(),
    });
    renderPage("/finances/transactions?import=1#finance-add-transaction");
    await screen.findByRole("button", { name: "Filters" });
    expect(screen.queryByRole("dialog", { name: "Add a transaction" })).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Import transactions" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add in Transactions" })).not.toBeInTheDocument();
  },
);
it("limits the import setup task to the permitted import form", async () => {
  workspaceReadiness.mockReturnValue({
    manualCreationVisible: true,
    readiness: { workspaceAccessible: false },
    isPending: false,
    isError: false,
    reload: vi.fn(),
  });
  renderPage(
    `/finances/transactions?financeTask=import&import=1&spending=${encodeURIComponent(JSON.stringify(exactSpendingFilter))}#finance-add-transaction`,
  );
  expect(await screen.findByRole("dialog", { name: "Import transactions" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Filters" })).not.toBeInTheDocument();
  expect(screen.queryByRole("dialog", { name: "Add a transaction" })).not.toBeInTheDocument();
  expect(api.listFinanceTransactions).not.toHaveBeenCalled();
  expect(api.listFinanceSpendingTransactions).not.toHaveBeenCalled();
});
it.each([
  {
    manualCreationVisible: undefined,
    isPending: true,
    isError: false,
    copy: "Loading manual import availability…",
  },
  {
    manualCreationVisible: undefined,
    isPending: false,
    isError: false,
    copy: "Manual import availability has not been confirmed.",
  },
  {
    manualCreationVisible: undefined,
    isPending: false,
    isError: true,
    copy: "Couldn’t check manual import availability.",
  },
  {
    manualCreationVisible: false,
    isPending: false,
    isError: false,
    copy: "Manual import is hidden.",
  },
])("keeps import task availability honest: $copy", async (state) => {
  const reload = vi.fn();
  workspaceReadiness.mockReturnValue({
    ...state,
    error: new Error("Unavailable"),
    readiness: undefined,
    reload,
  });
  renderPage("/finances/transactions?financeTask=import&import=1");
  expect(await screen.findByText(state.copy, { exact: false })).toBeVisible();
  if (state.isError) {
    const recovery = within(screen.getByRole("region", { name: state.copy }));
    fireEvent.click(recovery.getByRole("button", { name: "Try again" }));
    expect(reload).toHaveBeenCalledOnce();
  }
  expect(screen.queryByRole("dialog", { name: "Import transactions" })).not.toBeInTheDocument();
  expect(api.listFinanceTransactions).not.toHaveBeenCalled();
});
it("retains correction records and categorization while hiding unrelated creation in correction tasks", async () => {
  workspaceReadiness.mockReturnValue({
    manualCreationVisible: true,
    readiness: { workspaceAccessible: false },
    isPending: false,
    isError: false,
    reload: vi.fn(),
  });
  api.listFinanceTransactions.mockResolvedValue({
    items: [
      {
        id: "meal",
        accountId: "checking",
        amount: 18.5,
        category: null,
        categoryId: null,
        categoryConfidence: null,
        categorySource: null,
        merchant: "Correction cafe",
        merchantId: null,
        createdAt: "2026-08-23T12:00:00Z",
        updatedAt: "2026-08-23T12:00:00Z",
        date: "2026-08-23",
        direction: "expense",
        needsReview: true,
        pending: false,
        notes: null,
        rawMerchant: null,
      },
    ],
    nextCursor: null,
  });
  renderPage("/finances/transactions?financeTask=correct&import=1#finance-add-transaction");
  expect(await screen.findByText("Correction cafe")).toBeVisible();
  fireEvent.click(screen.getByRole("row", { name: "Open Correction cafe transaction" }));
  expect(await screen.findByRole("button", { name: "Categorize" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Add in Transactions" })).not.toBeInTheDocument();
  expect(screen.queryByRole("dialog", { name: "Add a transaction" })).not.toBeInTheDocument();
  expect(screen.queryByRole("dialog", { name: "Import transactions" })).not.toBeInTheDocument();
});

it("does not treat an import marker on another route as permission to open source setup", async () => {
  workspaceReadiness.mockReturnValue({
    manualCreationVisible: true,
    readiness: { workspaceAccessible: false },
    isPending: false,
    isError: false,
    reload: vi.fn(),
  });
  renderPage("/finances/review/legacy?financeTask=import&import=1");
  expect(await screen.findByText("Everything is categorized")).toBeVisible();
  expect(screen.queryByRole("dialog", { name: "Import transactions" })).not.toBeInTheDocument();
});

it.each(["pending_review", "needs_input"])(
  "keeps a legacy budget %s truthful and opens the exact review destination",
  async (status) => {
    const notice = vi.spyOn(toast, "message").mockImplementation(() => "budget-notice");
    const success = vi.spyOn(toast, "success").mockImplementation(() => "budget-notice");
    const loading = vi.spyOn(toast, "loading").mockImplementation(() => "budget-notice");
    api.createFinanceBudget.mockResolvedValue({
      status,
      review: { id: "approval/123" },
      question: { id: "question/123" },
    });
    renderPage("/finances/budgets", false, true);
    fireEvent.click(await screen.findByRole("button", { name: "Set a budget" }));
    fireEvent.change(screen.getByLabelText("Category"), { target: { value: "Dining" } });
    fireEvent.change(screen.getByLabelText("Monthly limit"), { target: { value: "125" } });
    fireEvent.click(screen.getByRole("button", { name: "Save budget" }));
    await waitFor(() => expect(notice).toHaveBeenCalled());
    expect(loading).toHaveBeenCalledOnce();
    expect(success).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Category")).toHaveValue("Dining");
    expect(screen.getByLabelText("Monthly limit")).toHaveValue("125.00");
    expect(screen.queryByText("Budget change needs approval")).not.toBeInTheDocument();
    expect(screen.queryByText("Budget change needs more information")).not.toBeInTheDocument();
    expect(notice.mock.lastCall?.[1]).toMatchObject({ id: "budget-notice" });
    const options = notice.mock.lastCall?.[1];
    if (!options?.action || typeof options.action !== "object" || !("onClick" in options.action))
      throw new Error("Missing review action");
    const action = options.action;
    act(() => action.onClick?.({} as never));
    expect(screen.getByLabelText("Current route")).toHaveTextContent(
      status === "pending_review"
        ? "/finances/review?approval=approval%2F123"
        : "/finances/review?question=question%2F123",
    );
    notice.mockRestore();
    success.mockRestore();
    loading.mockRestore();
  },
);
it.each(["applied", "legacy"])(
  "closes the legacy budget form only for a confirmed %s result",
  async (status) => {
    const success = vi.spyOn(toast, "success").mockImplementation(() => "budget-notice");
    api.createFinanceBudget.mockResolvedValue(status === "applied" ? { status, result: {} } : {});
    renderPage("/finances/budgets");
    fireEvent.click(await screen.findByRole("button", { name: "Set a budget" }));
    fireEvent.change(screen.getByLabelText("Category"), { target: { value: "Dining" } });
    fireEvent.change(screen.getByLabelText("Monthly limit"), { target: { value: "125" } });
    fireEvent.click(screen.getByRole("button", { name: "Save budget" }));
    await waitFor(() => expect(success).toHaveBeenCalledWith("Budget saved", expect.anything()));
    expect(screen.queryByRole("button", { name: "Save budget" })).not.toBeInTheDocument();
    expect(screen.queryByText("Budget saved")).not.toBeInTheDocument();
    success.mockRestore();
  },
);

it("preserves the budget draft and announces a rejected save through Sonner", async () => {
  const error = vi.spyOn(toast, "error").mockImplementation(() => "budget-error");
  const success = vi.spyOn(toast, "success").mockImplementation(() => "budget-error");
  api.createFinanceBudget.mockRejectedValue(new Error("private server details"));
  renderPage("/finances/budgets");
  fireEvent.click(await screen.findByRole("button", { name: "Set a budget" }));
  fireEvent.change(screen.getByLabelText("Category"), { target: { value: "Dining" } });
  fireEvent.change(screen.getByLabelText("Monthly limit"), { target: { value: "125" } });
  fireEvent.click(screen.getByRole("button", { name: "Save budget" }));
  await waitFor(() => expect(error).toHaveBeenCalled());
  const message = error.mock.lastCall?.[0];
  expect(typeof message).toBe("string");
  if (typeof message !== "string") throw new Error("Missing error feedback");
  expect(screen.queryByText(message)).not.toBeInTheDocument();
  expect(screen.queryByText("private server details")).not.toBeInTheDocument();
  expect(screen.getByLabelText("Category")).toHaveValue("Dining");
  expect(success).not.toHaveBeenCalled();
});

const exactSpendingFilter = {
  query: {
    scope: {
      from: "2026-08-01",
      through: "2026-08-31",
      timezone: "America/New_York",
      accountIds: ["checking"],
      categoryIds: null,
      basis: "personal_cost",
      includePending: false,
      subtractRefunds: true,
    },
    grouping: "categories",
    includeUncategorized: true,
  },
  referenceRevision: "a".repeat(64),
  groupId: "category:dining",
  from: "2026-08-23",
  through: "2026-08-23",
};
const exactSpendingPath = `/finances/transactions?${new URLSearchParams({ spending: JSON.stringify(exactSpendingFilter) })}`;

it("fails closed for invalid Spending links and provides explicit ledger recovery", async () => {
  renderPage("/finances/transactions?spending=bad");
  expect(await screen.findByText(/This Spending link is invalid/)).toBeVisible();
  expect(api.listFinanceTransactions).not.toHaveBeenCalled();
  expect(api.listFinanceSpendingTransactions).not.toHaveBeenCalled();
  expect(screen.queryByText("No transactions yet")).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Open Spending" })).toHaveAttribute(
    "href",
    "/finances/spending",
  );
  fireEvent.click(screen.getByRole("button", { name: "View ledger" }));
  await waitFor(() => expect(api.listFinanceTransactions).toHaveBeenCalled());
});

it("loads exact Spending references and keeps contribution totals separate from native amounts", async () => {
  workspaceReadiness.mockReturnValue({
    manualCreationVisible: false,
    readiness: { workspaceAccessible: true },
    isPending: false,
    isError: false,
    reload: vi.fn(),
  });
  const transaction = {
    id: "meal",
    accountId: "checking",
    amount: 18.5,
    category: "Dining",
    categoryId: "dining",
    categoryConfidence: null,
    categorySource: null,
    merchant: "Source cafe",
    merchantId: null,
    createdAt: "2026-08-23T12:00:00.000Z",
    updatedAt: "2026-08-23T12:00:00.000Z",
    date: "2026-08-23",
    direction: "expense",
    needsReview: false,
    notes: null,
    pending: false,
    rawMerchant: null,
  };
  api.listFinanceSpendingTransactions.mockResolvedValue({
    items: [transaction],
    nextCursor: "exact-next",
    referenceRevision: exactSpendingFilter.referenceRevision,
    totalTransactions: 2,
    netCents: 1000,
    scope: exactSpendingFilter.query.scope,
    contributions: [],
  });
  renderPage(`${exactSpendingPath}&search=ignored`);
  await screen.findByText("Source cafe");
  expect(api.listFinanceSpendingTransactions).toHaveBeenCalledWith(
    exactSpendingFilter,
    undefined,
    50,
  );
  expect(api.listFinanceTransactions).not.toHaveBeenCalled();
  expect(screen.getByText(/\$10.00 Spending contribution · 2 source transactions/)).toBeVisible();
  expect(screen.queryByRole("button", { name: /^Filters/ })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Sort by date/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  await waitFor(() =>
    expect(api.listFinanceSpendingTransactions).toHaveBeenCalledWith(
      exactSpendingFilter,
      "exact-next",
      50,
    ),
  );
  fireEvent.click(screen.getByRole("button", { name: "View ledger" }));
  await waitFor(() =>
    expect(api.listFinanceTransactions).toHaveBeenCalledWith(
      expect.objectContaining({ cursor: undefined, search: "ignored" }),
    ),
  );
});

it("keeps changed Spending revisions closed instead of showing unrelated transactions", async () => {
  api.listFinanceSpendingTransactions.mockRejectedValue(
    Object.assign(new Error("Spending changed"), { status: 409 }),
  );
  renderPage(exactSpendingPath);
  await screen.findByText(/This Spending view could not be confirmed/);
  expect(api.listFinanceTransactions).not.toHaveBeenCalled();
  expect(screen.queryByText("No transactions yet")).not.toBeInTheDocument();
  const href = screen.getByRole("link", { name: "Open Spending" }).getAttribute("href");
  const recovery = new URL(href ?? "", "https://nohmi.example");
  expect(recovery.pathname).toBe("/finances/spending");
  expect(JSON.parse(recovery.searchParams.get("recoverSpending") ?? "{}")).toEqual(
    exactSpendingFilter,
  );
  expect(recovery.searchParams.has("spending")).toBe(false);
  expect(api.listFinanceSpendingTransactions).toHaveBeenCalledTimes(1);
  expect(api.listFinanceSpendingTransactions).toHaveBeenCalledWith(
    exactSpendingFilter,
    undefined,
    50,
  );
});

it("shows an exact empty Spending view without suggesting the ledger is empty", async () => {
  api.listFinanceSpendingTransactions.mockResolvedValue({
    items: [],
    nextCursor: null,
    referenceRevision: exactSpendingFilter.referenceRevision,
    totalTransactions: 0,
    netCents: 0,
    scope: exactSpendingFilter.query.scope,
    contributions: [],
  });
  renderPage(exactSpendingPath);
  expect(await screen.findByText("No source transactions in this Spending view")).toBeVisible();
  expect(screen.queryByText("No transactions yet")).not.toBeInTheDocument();
  expect(api.listFinanceTransactions).not.toHaveBeenCalled();
});

it("preserves the complete original historical scope and selected group/bin on stale recovery", async () => {
  const filter = {
    ...exactSpendingFilter,
    query: {
      scope: {
        ...exactSpendingFilter.query.scope,
        timezone: "America/Chicago",
        accountIds: [],
        categoryIds: [null, "food"],
        basis: "full_outflow",
        includePending: true,
        subtractRefunds: false,
      },
      grouping: "buckets",
      includeUncategorized: false,
    },
    groupId: "bucket:food",
    from: "2026-08-08",
    through: "2026-08-09",
  };
  api.listFinanceSpendingTransactions.mockRejectedValue(
    Object.assign(new Error("Spending changed"), { status: 409 }),
  );
  renderPage(`/finances/transactions?${new URLSearchParams({ spending: JSON.stringify(filter) })}`);
  await screen.findByText(/This Spending view could not be confirmed/);
  const href = screen.getByRole("link", { name: "Open Spending" }).getAttribute("href");
  const destination = new URL(href ?? "", "https://nohmi.example");
  expect(destination.pathname).toBe("/finances/spending");
  expect(JSON.parse(destination.searchParams.get("recoverSpending") ?? "{}")).toEqual(filter);
  expect(destination.searchParams.has("spending")).toBe(false);
  expect(api.listFinanceSpendingTransactions).toHaveBeenCalledOnce();
  expect(api.listFinanceTransactions).not.toHaveBeenCalled();
});

it("does not replace an unrepresentable valid recovery selection with default Spending", async () => {
  const descriptor = {
    ...exactSpendingFilter,
    query: { scope: { ...exactSpendingFilter.query.scope, accountIds: [""] } },
  };
  descriptor.query.scope.accountIds = ["a".repeat(16000 - JSON.stringify(descriptor).length)];
  const serialized = JSON.stringify(descriptor);
  expect(serialized).toHaveLength(16000);
  api.listFinanceSpendingTransactions.mockRejectedValue(new Error("Spending changed"));
  renderPage(`/finances/transactions?${new URLSearchParams({ spending: serialized })}`);
  expect(await screen.findByText(/This selection cannot safely return to Spending/)).toBeVisible();
  expect(screen.queryByRole("link", { name: "Open Spending" })).not.toBeInTheDocument();
  expect(api.listFinanceTransactions).not.toHaveBeenCalled();
});

const canonicalCategories = [
  {
    id: "food",
    name: "Meals & groceries",
    color: null,
    group: "Spending",
    isSystem: false,
    slug: "food",
  },
];
const canonicalTransaction = {
  currencyCode: "USD",
  id: "canonical-meal",
  accountId: "checking",
  amount: 18.5,
  category: null,
  categoryId: "food",
  categoryConfidence: 1,
  categorySource: "user",
  merchant: "Canonical cafe",
  merchantId: null,
  createdAt: "2026-08-23T12:00:00.000Z",
  updatedAt: "2026-08-23T12:00:00.000Z",
  date: "2026-08-23",
  direction: "expense",
  needsReview: false,
  notes: null,
  pending: false,
  rawMerchant: null,
};
it.each([
  ["ordinary", "table"],
  ["ordinary", "cards"],
  ["exact", "table"],
  ["exact", "cards"],
])(
  "resolves canonical taxonomy in %s %s rows, grouping and details without changing native amounts",
  async (source, view) => {
    api.getFinanceCategories.mockResolvedValue(canonicalCategories);
    const transaction = {
      ...canonicalTransaction,
      category: source === "exact" ? "GENERAL_MERCHANDISE" : null,
    };
    api.listFinanceTransactions.mockResolvedValue({ items: [transaction], nextCursor: null });
    api.listFinanceSpendingTransactions.mockResolvedValue({
      items: [transaction],
      nextCursor: null,
      referenceRevision: exactSpendingFilter.referenceRevision,
      totalTransactions: 1,
      netCents: 1000,
      scope: exactSpendingFilter.query.scope,
      contributions: [{ transactionId: transaction.id, netCents: 1000 }],
    });
    const params = new URLSearchParams({ view: view ?? "table", group: "category" });
    if (source === "exact") params.set("spending", JSON.stringify(exactSpendingFilter));
    renderPage(`/finances/transactions?${params}`);
    expect((await screen.findAllByText("Meals & groceries")).length).toBeGreaterThan(0);
    expect(screen.queryByText("Shopping")).not.toBeInTheDocument();
    if (view === "cards") expect(screen.getByText("Meals & groceries (1)")).toBeVisible();
    if (source === "exact") {
      expect(screen.getByText(/\$10.00 Spending contribution/)).toBeVisible();
      expect(api.listFinanceSpendingTransactions).toHaveBeenCalledWith(
        exactSpendingFilter,
        undefined,
        50,
      );
      expect(api.listFinanceTransactions).not.toHaveBeenCalled();
      const href = screen.getByRole("link", { name: "Open Spending" }).getAttribute("href");
      expect(
        JSON.parse(
          new URL(href ?? "", "https://nohmi.example").searchParams.get("recoverSpending") ?? "{}",
        ),
      ).toEqual(exactSpendingFilter);
    }
    fireEvent.click(screen.getByRole("button", { name: "Open Canonical cafe transaction" }));
    const detail = await screen.findByRole("dialog", { name: "Canonical cafe" });
    expect(within(detail).getByText(/Meals & groceries/)).toBeVisible();
    expect(within(detail).getByText("−$18.50")).toBeVisible();
    expect(transaction.amount).toBe(18.5);
    expect(transaction.category).toBe(source === "exact" ? "GENERAL_MERCHANDISE" : null);
  },
);
it.each(["loading", "missing", "failed"] as const)(
  "keeps %s canonical taxonomy distinct from an uncategorized transaction",
  async (state) => {
    let resolveTaxonomy: ((value: typeof canonicalCategories) => void) | undefined;
    if (state === "loading")
      api.getFinanceCategories.mockReturnValue(
        new Promise((resolve) => {
          resolveTaxonomy = resolve;
        }),
      );
    else if (state === "failed")
      api.getFinanceCategories.mockRejectedValue(new Error("Taxonomy unavailable"));
    else api.getFinanceCategories.mockResolvedValue([]);
    api.listFinanceTransactions.mockResolvedValue({
      items: [{ ...canonicalTransaction, category: "GENERAL_MERCHANDISE" }],
      nextCursor: null,
    });
    renderPage("/finances/transactions");
    expect(
      await screen.findByText(state === "loading" ? "Loading category…" : "Category unavailable"),
    ).toBeVisible();
    expect(screen.queryByText("Shopping")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open Canonical cafe transaction" }));
    const detail = await screen.findByRole("dialog", { name: "Canonical cafe" });
    expect(
      within(detail).getByText(state === "loading" ? /Loading category…/ : /Category unavailable/),
    ).toBeVisible();
    if (state === "loading") {
      await act(async () => resolveTaxonomy?.(canonicalCategories));
      expect(await within(detail).findByText(/Meals & groceries/)).toBeVisible();
      expect(within(detail).queryByText(/Loading category…/)).not.toBeInTheDocument();
    }
  },
);

it.each([
  ["pending_review", "Category submitted for review"],
  ["needs_input", "More information is needed to change this category."],
])("distinguishes a %s category submission from an applied change", async (status, message) => {
  const { save, dialog } = await openCategoryDraft("transactions");
  save.mockResolvedValueOnce({ status });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save category" }));
  const result = await screen.findByText(message);
  expect(result.closest("[data-sonner-toast]")).not.toBeNull();
  expect(screen.queryByText("Category updated")).toBeNull();
  expect(within(dialog).queryByText(message)).toBeNull();
});

it("can discard the category draft before splitting the updated transaction", async () => {
  const { save, dialog, transaction } = await openCategoryDraft("transactions");
  save.mockRejectedValueOnce(
    new ApiClientError({ status: 409, code: "conflict", message: "changed" }),
  );
  api.getFinanceTransaction.mockResolvedValue({
    data: { ...transaction, category: "Travel", merchant: "Station", editRevision: "c".repeat(64) },
  });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save category" }));
  const comparison = await screen.findByRole("dialog", { name: "Review transaction changes" });
  fireEvent.click(within(comparison).getByRole("button", { name: "Use saved values" }));
  expect(within(dialog).getByLabelText("Category")).toHaveValue("Travel");
  fireEvent.click(within(dialog).getByRole("button", { name: "Split purchase" }));
  expect(await screen.findByRole("dialog", { name: "Split Station" })).toBeVisible();
  expect(save).toHaveBeenCalledOnce();
});

async function openImport() {
  api.getFinanceOverview.mockResolvedValue({
    ...(await api.getFinanceOverview()),
    accounts: [
      { id: "pay", name: "Pay account", provider: "paypal" },
      { id: "send", name: "Sending", provider: "venmo" },
    ],
  });
  renderPage("/finances/transactions?financeTask=import&import=1", false, true);
  const dialog = await screen.findByRole("dialog", { name: "Import transactions" });
  const destination = within(dialog).getByLabelText("Destination account");
  fireEvent.change(destination, { target: { value: "pay" } });
  const upload = within(dialog).getByLabelText("CSV export");
  const select = (name: string, text: () => Promise<string>) =>
    fireEvent.change(upload, { target: { files: [{ name, text }] } });
  return {
    dialog,
    destination,
    upload,
    select,
    submit: within(dialog).getByRole("button", { name: "Import CSV" }),
  };
}
const duplicatePreview = {
  importable: 0,
  duplicates: 1,
  unsupported: 0,
  ambiguous: 0,
  directionRepairs: 0,
  revision: "a".repeat(64),
};
it("ignores an obsolete file read and refuses duplicate-only or unreadable export previews", async () => {
  const { dialog, destination, upload, select, submit } = await openImport();
  fireEvent.change(within(dialog).getByLabelText("Export provider"), {
    target: { value: "venmo" },
  });
  expect(destination).toHaveValue("");
  expect(within(dialog).queryByRole("option", { name: "Pay account" })).toBeNull();
  fireEvent.change(destination, { target: { value: "send" } });
  fireEvent.change(upload, { target: { files: [] } });
  select("broken.csv", async () => {
    throw new Error("Read failed");
  });
  expect(
    (await screen.findByText("Couldn’t read that file. Choose it again.")).closest(
      "[data-sonner-toast]",
    ),
  ).not.toBeNull();
  expect(within(dialog).queryByText(/Couldn’t read/)).toBeNull();
  expect(api.previewFinanceImport).not.toHaveBeenCalled();
  let finish!: (csv: string) => void;
  select(
    "old.csv",
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  api.previewFinanceImport
    .mockResolvedValueOnce(duplicatePreview)
    .mockRejectedValueOnce(new Error("Bad header"));
  select("new.csv", async () => "new export");
  expect(await within(dialog).findByText(/0 new · 1 duplicates/)).toBeVisible();
  await act(async () => finish("old export"));
  expect(within(dialog).getByText("new.csv")).toBeVisible();
  expect(api.previewFinanceImport).toHaveBeenCalledExactlyOnceWith({
    accountId: "send",
    provider: "venmo",
    csv: "new export",
  });
  expect(submit).toBeDisabled();
  select("invalid.csv", async () => "bad export");
  expect(
    await within(dialog).findByText("Choose a readable export from the selected provider."),
  ).toBeVisible();
  expect(submit).toBeDisabled();
  expect(api.importFinanceCsv).not.toHaveBeenCalled();
});

it("locks a repair-only import while pending and renews the preview proof before a retry", async () => {
  const { dialog, select, submit } = await openImport();
  const repair = { ...duplicatePreview, directionRepairs: 1 };
  const nextRevision = "b".repeat(64);
  api.previewFinanceImport
    .mockResolvedValueOnce(repair)
    .mockResolvedValue({ ...repair, revision: nextRevision });
  let reject!: (error: Error) => void;
  api.importFinanceCsv
    .mockImplementationOnce(
      () =>
        new Promise((_, fail) => {
          reject = fail;
        }),
    )
    .mockResolvedValue({ imported: 0, skipped: 1 });
  select("repairs.csv", async () => "transfer export");
  await within(dialog).findByText(/Restore the signed direction of 1 existing transfers/);
  fireEvent.click(submit);
  expect(await within(dialog).findByRole("button", { name: "Importing" })).toBeDisabled();
  fireEvent.keyDown(document, { key: "Escape" });
  expect(dialog).toBeVisible();
  expect(api.importFinanceCsv).toHaveBeenCalledExactlyOnceWith({
    accountId: "pay",
    provider: "paypal",
    csv: "transfer export",
    previewRevision: repair.revision,
  });
  await act(async () => reject(new Error("Conflict")));
  expect(
    (await screen.findByText(/Couldn’t confirm the import/)).closest("[data-sonner-toast]"),
  ).not.toBeNull();
  expect(within(dialog).queryByText(/Couldn’t confirm/)).toBeNull();
  await waitFor(() => expect(api.previewFinanceImport).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(submit).toBeEnabled());
  fireEvent.click(submit);
  const result = await screen.findByText(
    "Imported 0 transactions. Skipped 1. Restored transfer directions.",
  );
  expect(result.closest("[data-sonner-toast]")).not.toBeNull();
  expect(api.importFinanceCsv).toHaveBeenLastCalledWith({
    accountId: "pay",
    provider: "paypal",
    csv: "transfer export",
    previewRevision: nextRevision,
  });
  await waitFor(() => expect(submit).toBeDisabled());
  fireEvent.keyDown(document, { key: "Escape" });
  const reopen = await screen.findByRole("button", { name: "Import transactions" });
  expect(screen.getByLabelText("Current route")).toHaveTextContent(
    /^\/finances\/transactions\?financeTask=import$/,
  );
  fireEvent.click(reopen);
  expect(await screen.findByRole("dialog", { name: "Import transactions" })).toBeVisible();
});

it("recovers a linked source without losing the requested transaction or editing a different row", async () => {
  api.getFinanceTransaction
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue({ outcome: "completed", data: meal });
  renderPage("/finances/transactions?transactionId=meal");
  const recovery = await screen.findByRole("region", { name: "Couldn’t load this material." });
  fireEvent.click(within(recovery).getByRole("button", { name: "Try again" }));
  const source = within(await screen.findByRole("region", { name: "Source transaction" }));
  expect(source.getByText("Reported merchant: SQ CAFE")).toBeVisible();
  expect(source.getByText("Lunch")).toBeVisible();
  expect(api.getFinanceTransaction.mock.calls).toEqual([["meal"], ["meal"]]);
  fireEvent.click(source.getByRole("button", { name: "Categorize" }));
  const dialog = within(await screen.findByRole("dialog", { name: "Categorize Cafe" }));
  fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
  fireEvent.click(source.getByRole("button", { name: "View breakdown" }));
  expect(await screen.findByRole("dialog", { name: "Split Cafe" })).toBeVisible();
  expect(api.updateFinanceTransaction).not.toHaveBeenCalled();
});

it("offers context for uncategorized posted income and sends the selected record to both editors", () => {
  const income = { ...meal, direction: "income" as const, currencyCode: "USD" };
  const onBreakdown = vi.fn();
  const onCategorize = vi.fn();
  const cache = new QueryClient();
  const details = (pending: boolean) => (
    <QueryClientProvider client={cache}>
      <MemoryRouter>
        <TransactionDetails
          canAddContext
          isCategorizing={false}
          onBreakdown={onBreakdown}
          onCategorize={onCategorize}
          transaction={{ ...income, pending }}
        />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const { rerender } = render(details(true));
  expect(screen.queryByRole("button", { name: "Add context" })).toBeNull();
  rerender(details(false));
  expect(screen.getByRole("button", { name: "Add context" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Categorize" }));
  fireEvent.click(screen.getByRole("button", { name: "Split purchase" }));
  expect(onCategorize).toHaveBeenCalledExactlyOnceWith(income);
  expect(onBreakdown).toHaveBeenCalledExactlyOnceWith(income);
});

it.each([null, "2026-08-31", "2026-09-01"])(
  "preserves transaction edits and reuses the original key after confirmation with retry date %s",
  async (retryDate) => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-09-01T03:59:59Z"));
    api.getFinanceOverview.mockResolvedValue({
      ...(await api.getFinanceOverview()),
      accounts: [{ id: "cash", provider: "manual", name: "Cash" }],
    });
    let fail!: (error: Error) => void;
    api.createFinanceTransaction.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          fail = reject;
        }),
    );
    api.recoverFinanceCreation.mockResolvedValue({ state: "unknown" });
    renderPage("/finances/transactions#finance-add-transaction");
    const dialog = await screen.findByRole("dialog", { name: "Add a transaction" });
    const form = within(dialog);
    fireEvent.change(form.getByLabelText("Account"), { target: { value: "cash" } });
    fireEvent.change(form.getByLabelText("Merchant"), { target: { value: "Cafe" } });
    fireEvent.click(await screen.findByRole("option", { name: "Add “Cafe”" }));
    const amount = form.getByLabelText("Amount");
    fireEvent.change(amount, { target: { value: "7.50" } });
    const submit = form.getByRole("button", { name: "Add transaction" });
    fireEvent.click(submit);
    await waitFor(() => expect(api.createFinanceTransaction).toHaveBeenCalledOnce());
    expect(amount).toBeDisabled();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(dialog).toBeVisible();
    await act(async () => fail(new Error("Lost response")));
    const failed = await screen.findByText(
      /Couldn’t confirm whether we could create this transaction/,
    );
    expect(failed.closest("[data-sonner-toast]")).not.toBeNull();
    const first = api.createFinanceTransaction.mock.calls[0]?.[0];
    expect(first).toMatchObject({
      expectedOwnerId: "owner",
      amount: 7.5,
      idempotencyKey: expect.any(String),
    });
    if (retryDate) {
      clock.mockReturnValue(Date.parse("2026-09-01T04:00:01Z"));
      api.getMe.mockResolvedValue({ id: "owner", planningTimezone: "Asia/Tokyo" });
    }
    fireEvent.change(amount, { target: { value: "8.75" } });
    fireEvent.click(submit);
    const confirm = await form.findByRole("button", { name: "Retry with changes" });
    expect(api.recoverFinanceCreation).toHaveBeenCalledExactlyOnceWith({
      kind: "transaction",
      expectedOwnerId: "owner",
      idempotencyKey: first.idempotencyKey,
    });
    expect(api.createFinanceTransaction).toHaveBeenCalledOnce();
    expect(amount).toHaveValue("8.75");
    expect(
      (await screen.findByText(/The earlier transaction is unconfirmed/)).closest(
        "[data-sonner-toast]",
      ),
    ).not.toBeNull();
    expect(form.queryByText(/The earlier transaction is unconfirmed/)).toBeNull();
    expect(first.date).toBe("2026-08-31");
    if (retryDate) {
      const date = form.getByLabelText("Transaction date");
      expect(date).toHaveValue("");
      expect(
        within(date).getByRole("option", { name: "Original · 2026-08-31" }),
      ).toBeInTheDocument();
      expect(within(date).getByRole("option", { name: "Today · 2026-09-01" })).toBeInTheDocument();
      fireEvent.click(confirm);
      expect(api.createFinanceTransaction).toHaveBeenCalledOnce();
      fireEvent.change(date, { target: { value: retryDate } });
    } else expect(form.queryByLabelText("Transaction date")).toBeNull();
    fireEvent.click(confirm);
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(api.createFinanceTransaction.mock.calls).toEqual([
      [first],
      [{ ...first, amount: 8.75, date: retryDate ?? first.date }],
    ]);
    expect(
      (await screen.findByText("Transaction added")).closest("[data-sonner-toast]"),
    ).not.toBeNull();
  },
);

it.each(["2026-09-02", "2026-08-31"])(
  "can retry the last attempted date after reopening on %s without changing the operation",
  async (day) => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-08-31T16:00:00Z"));
    api.getFinanceOverview.mockResolvedValue({
      ...(await api.getFinanceOverview()),
      accounts: [{ id: "cash", provider: "manual", name: "Cash" }],
    });
    api.createFinanceTransaction
      .mockRejectedValueOnce(new Error("Lost original response"))
      .mockRejectedValueOnce(new Error("Lost retry response"));
    api.recoverFinanceCreation.mockResolvedValue({ state: "unknown" });
    async function openTransaction(amount: string) {
      const view = renderPage("/finances/transactions#finance-add-transaction");
      const form = within(await screen.findByRole("dialog", { name: "Add a transaction" }));
      fireEvent.change(form.getByLabelText("Account"), { target: { value: "cash" } });
      fireEvent.change(form.getByLabelText("Merchant"), { target: { value: "Cafe" } });
      fireEvent.click(await screen.findByRole("option", { name: "Add “Cafe”" }));
      fireEvent.change(form.getByLabelText("Amount"), { target: { value: amount } });
      fireEvent.click(form.getByRole("button", { name: "Add transaction" }));
      return { view, form };
    }
    const { view, form } = await openTransaction("7.50");
    await screen.findByText(/Couldn’t confirm whether we could create this transaction/);
    clock.mockReturnValue(Date.parse("2026-09-01T16:00:00Z"));
    fireEvent.change(form.getByLabelText("Amount"), { target: { value: "8.75" } });
    fireEvent.click(form.getByRole("button", { name: "Add transaction" }));
    fireEvent.change(await form.findByLabelText("Transaction date"), {
      target: { value: "2026-09-01" },
    });
    fireEvent.click(form.getByRole("button", { name: "Retry with changes" }));
    await waitFor(() => expect(api.createFinanceTransaction).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(form.getByRole("button", { name: "Retry with changes" })).toBeEnabled(),
    );
    view.unmount();
    clock.mockReturnValue(Date.parse(`${day}T16:00:00Z`));
    const { form: reopened } = await openTransaction("8.75");
    const date = await reopened.findByLabelText("Transaction date");
    expect(within(date).getByRole("option", { name: "Last attempt · 2026-09-01" })).toHaveValue(
      "2026-09-01",
    );
    if (day === "2026-09-02")
      expect(within(date).getByRole("option", { name: "Today · 2026-09-02" })).toBeInTheDocument();
    else expect(within(date).queryByRole("option", { name: /Today/ })).toBeNull();
    expect(within(date).getByRole("option", { name: "Original · 2026-08-31" })).toBeInTheDocument();
    fireEvent.change(date, { target: { value: "2026-09-01" } });
    fireEvent.click(reopened.getByRole("button", { name: "Retry with changes" }));
    expect(
      (await screen.findByText("Transaction added")).closest("[data-sonner-toast]"),
    ).not.toBeNull();
    const [first, retry, restored] = api.createFinanceTransaction.mock.calls.map(
      ([request]) => request,
    );
    expect(retry).toEqual({ ...first, amount: 8.75, date: "2026-09-01" });
    expect(restored).toEqual(retry);
  },
);

it("keeps a €50 transaction in the selected currency through save, table, cards and detail", async () => {
  const accounts = [
    { id: "cash", provider: "manual", name: "Cash", currencyCode: null },
    { id: "foreign", provider: "manual", name: "Travel", currencyCode: "EUR" },
    { id: "local", provider: "manual", name: "Checking", currencyCode: "USD" },
  ];
  api.getFinanceOverview.mockResolvedValue({ ...(await api.getFinanceOverview()), accounts });
  const saved = {
    ...canonicalTransaction,
    accountId: "foreign",
    merchant: "Bistro",
    amount: 50,
    currencyCode: "EUR",
  };
  api.createFinanceTransaction.mockImplementationOnce(async () => {
    api.listFinanceTransactions.mockResolvedValue({ items: [saved], nextCursor: null });
    return saved;
  });
  const entry = renderPage("/finances/transactions#finance-add-transaction");
  const form = within(await screen.findByRole("dialog", { name: "Add a transaction" }));
  const account = form.getByLabelText("Account");
  fireEvent.change(account, { target: { value: "local" } });
  expect(form.getByText("$")).toBeVisible();
  fireEvent.change(account, { target: { value: "cash" } });
  expect(form.getByText("Currency unknown")).toBeVisible();
  fireEvent.change(account, { target: { value: "foreign" } });
  expect(form.getByText("€")).toBeVisible();
  expect(form.queryByText("$")).toBeNull();
  fireEvent.change(form.getByLabelText("Merchant"), { target: { value: "Bistro" } });
  fireEvent.click(await screen.findByRole("option", { name: "Add “Bistro”" }));
  fireEvent.change(form.getByLabelText("Amount"), { target: { value: "50" } });
  fireEvent.click(form.getByRole("button", { name: "Add transaction" }));
  await screen.findByText("Transaction added");
  expect(api.createFinanceTransaction).toHaveBeenCalledWith(
    expect.objectContaining({ accountId: "foreign", amount: 50 }),
  );
  entry.unmount();

  for (const view of ["table", "cards"]) {
    const list = renderPage(`/finances/transactions?view=${view}`);
    expect(await screen.findByText("−€50.00")).toBeVisible();
    expect(screen.queryByText(/\$50\.00/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open Bistro transaction" }));
    const detail = await screen.findByRole("dialog", { name: "Bistro" });
    expect(within(detail).getByText("−€50.00")).toBeVisible();
    expect(detail.textContent).not.toContain("$");
    list.unmount();
  }
}, 15_000);

it("keeps unknown and EUR amounts out of the USD category total without hiding the postings", () => {
  const transaction = { ...canonicalTransaction, category: "Dining", date: "2026-09-01" };
  render(
    <FinanceBudgetDetailDialog
      budgets={[{ category: "Dining", limit: 100, month: "2026-09" }]}
      detail={{ kind: "category", category: "Dining" }}
      month="2026-09"
      onOpenChange={vi.fn()}
      transactions={
        [
          { ...transaction, id: "first", amount: 25, currencyCode: "USD" },
          { ...transaction, id: "second", amount: 50, currencyCode: "EUR" },
          { ...transaction, id: "third", amount: 75, currencyCode: null },
        ] as never
      }
    />,
  );
  expect(screen.getByText(/\$25.00 spent against a \$100.00 limit/)).toBeVisible();
  expect(screen.getByText("−€50.00")).toBeVisible();
  expect(screen.getByText(/−75.00 · Currency unknown/)).toBeVisible();
  expect(screen.queryByText(/\$150.00/)).toBeNull();
});

it.each([320, 390])(
  "gives categories a full row below the date and amount on a %ipx phone",
  async (width) => {
    vi.stubGlobal("innerWidth", width);
    try {
      api.getFinanceCategories.mockResolvedValue(canonicalCategories);
      api.listFinanceTransactions.mockResolvedValue({
        items: [
          { ...canonicalTransaction, currencyCode: width === 320 ? "EUR" : null, amount: 4764.81 },
        ],
        nextCursor: null,
      });
      renderPage("/finances/transactions?view=table");
      const category = await screen.findByText("Meals & groceries");
      const row = category.closest("dl");
      if (!row) throw new Error("Expected a mobile transaction row");
      expect(Array.from(row.querySelectorAll("dt"), (label) => label.textContent)).toEqual([
        "Merchant",
        "Date",
        "Amount",
        "Category",
        "Status",
      ]);
      expect(category.closest("dd")?.parentElement).toHaveClass("col-span-full");
      expect(within(row).getByText(width === 320 ? "−€4,764.81" : "−4,764.81")).toBeVisible();
      if (width === 390) expect(within(row).getByText("Currency unknown")).toBeVisible();
    } finally {
      vi.unstubAllGlobals();
    }
  },
);

it("distinguishes an empty transaction search from an empty ledger", async () => {
  renderPage("/finances/transactions?search=Coffee");
  expect(await screen.findByText("No matching transactions")).toBeVisible();
  expect(screen.queryByText("No transactions yet")).not.toBeInTheDocument();
  expect(api.listFinanceTransactions).toHaveBeenCalledWith(
    expect.objectContaining({ search: "Coffee" }),
  );
});

it.each(["/finances/health", "/finances/transactions?checks=1"])(
  "opens ledger evidence through the real workspace route %s",
  async (path) => {
    workspaceReadiness.mockReturnValue({
      snapshot: { existingAccess: true },
      readiness: { workspaceAccessible: true },
      isPending: false,
      isError: false,
    });
    api.getFinanceOverview.mockResolvedValue({
      accounts: [
        {
          id: "cash",
          name: "Checking",
          institution: "Bank",
          accountMask: "1234",
          currencyCode: "USD",
          balance: 500,
          kind: "cash",
          provider: "plaid",
          ownershipType: "individual",
          ownershipShare: 1,
          includeInPlanning: true,
          lastSyncedAt: null,
        },
      ],
      budgets: [],
      transactions: [],
      spendingThisMonth: 0,
      pendingSpendThisMonth: 0,
      refundCreditsThisMonth: 0,
      reviewCount: 0,
    });
    api.getFinanceLedgerHealth.mockResolvedValue({
      asOf: "2026-12-18T12:00:00Z",
      balanceOnlyAccounts: 0,
      candidateTransfers: 0,
      missingProvenance: 0,
      pendingTransactions: 0,
      possibleDuplicates: 0,
      staleAccounts: 0,
      unresolvedReviews: 0,
      balanceReconciliation: [
        {
          state: "broken",
          accountId: "cash",
          from: "2026-12-01",
          through: "2026-12-16",
          gapCents: -10000,
        },
      ],
      forecastAccuracy: { scored: 2, hits: 1, hitRate: 0.5, unmeasured: 3, pending: 4 },
    });
    renderPage(path, false, true, true);
    const evidence = await screen.findByRole("article", {
      name: "Checking · Bank · ••1234: Balance mismatch",
    });
    expect(evidence).toBeVisible();
    expect(evidence).toHaveTextContent("-100.00 USD");
    expect(screen.getAllByRole("region", { name: "Ledger health" })).toHaveLength(1);
    expect(screen.getByRole("region", { name: "Forecast accuracy" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Review ledger evidence" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(screen.getByLabelText("Current route")).toHaveTextContent(
      "/finances/transactions?checks=1",
    );
  },
);

describe("Finance page answers", () => {
  const recurring = (id: string, change: object = {}) => ({
    cadence: "monthly",
    confidence: 0.9,
    displayName: id,
    expectedAmount: 12,
    id,
    kind: "subscription",
    nextExpectedDate: "2026-12-30",
    revision: 3,
    status: "needs_review",
    ...change,
  });

  it("names the next step of the playbook and amounts that are not known", async () => {
    api.getFinancePlaybook.mockResolvedValue({
      assessment: { blockers: ["Confirm your pay"], nextActions: [], readiness: "needs_input" },
      playbook: { steps: [{ id: "buffer", rank: 1, title: "Keep a buffer" }], version: "1.0.0" },
    });
    api.getFinanceWealthSummary.mockResolvedValue({
      cash: null,
      monthlyIncome: 4_000,
      monthlyPlanRemaining: 500,
      netWorth: null,
      plannedThisMonth: 3_500,
    });
    renderPage("/finances");
    expect(await screen.findByText("Next: Confirm your pay")).toBeVisible();
    expect(screen.getByText("Keep a buffer")).toBeVisible();
    expect(screen.getAllByText("Unavailable").length).toBeGreaterThanOrEqual(2);
  });

  it("confirms subscriptions and expected money only at the revision shown", async () => {
    const user = userEvent.setup();
    api.listFinanceRecurringObligations.mockResolvedValue([
      recurring("Music"),
      recurring("Films", { revision: null, nextExpectedDate: null }),
      recurring("News", { status: "active" }),
      recurring("Rent", { kind: "bill" }),
    ]);
    const { unmount } = renderPage("/finances/subscriptions");
    const item = async (name: string) =>
      within((await screen.findByText(name)).closest("[data-slot=item]") as HTMLElement);
    expect((await item("Films")).getByRole("button", { name: "Confirm" })).toBeDisabled();
    expect((await item("News")).queryByRole("button", { name: "Confirm" })).toBeNull();
    expect(screen.queryByText("Rent")).toBeNull();
    await user.click((await item("Music")).getByRole("button", { name: "Confirm" }));
    await waitFor(() =>
      expect(api.updateFinanceRecurringObligation).toHaveBeenCalledWith(
        "Music",
        expect.objectContaining({ status: "active", expectedRevision: 3 }),
      ),
    );
    unmount();

    api.getFinanceForecast.mockResolvedValue({
      safeToSpend: 120,
      untilDate: "2026-12-31",
      upcomingIncome: null,
      upcomingObligations: null,
    });
    api.listFinanceIncomeStreams.mockResolvedValue([
      { ...recurring("Pay"), nextExpectedDate: null },
      { ...recurring("Tips"), revision: null, status: "active" },
    ]);
    api.listFinanceAlerts.mockResolvedValue([
      { body: "Two charges match.", id: "alert", severity: "warning", title: "Possible duplicate" },
    ]);
    renderPage("/finances/cashflow");
    expect(await screen.findByText("Safe to spend through 2026-12-31")).toBeVisible();
    await user.click((await item("Pay")).getByRole("button", { name: "Confirm" }));
    await waitFor(() =>
      expect(api.updateFinanceIncomeStream).toHaveBeenCalledWith(
        "Pay",
        expect.objectContaining({ status: "active", expectedRevision: 3 }),
      ),
    );
    await user.click((await item("Possible duplicate")).getByRole("button", { name: "Review" }));
    await waitFor(() => expect(api.resolveFinanceAlert).toHaveBeenCalled());
  });

  it.each([
    [150, true, "150% of plan", "Over plan", "Over pace"],
    [0, true, "0% of plan", "Left to spend", "On pace"],
    [10, false, null, "Remaining", null],
  ])(
    "judges this month's budget with $%i spent and complete evidence: %s",
    async (spent, complete, share, label, pace) => {
      const month = new Date().toISOString().slice(0, 7);
      const budget = { category: "Dining", limit: 100, month };
      const overview = await api.getFinanceOverview();
      const budgeted = { ...overview, budgets: [budget] };
      api.getFinanceOverviewForMonth.mockResolvedValue(budgeted);
      api.getFinanceOverviewForAccounts.mockResolvedValue(budgeted);
      api.getFinanceOverview.mockResolvedValue(budgeted);
      api.getFinanceBudgetStatus.mockResolvedValue([
        {
          budget,
          evidence: {
            through: `${month}-28`,
            coverage: complete ? "complete" : "partial",
            unsupportedCurrencies: [],
          },
          remaining: 100 - spent,
          spent,
        },
      ]);
      renderPage(`/finances/budgets?month=${month}`);
      expect(await screen.findByText(label)).toBeVisible();
      if (share) {
        expect(screen.getByText(share)).toBeVisible();
        expect(screen.getByText(pace as string)).toBeVisible();
      } else expect(screen.getByText(/Room unavailable/)).toBeVisible();
    },
  );

  it("explains what each budget detail counts", () => {
    const month = "2026-09";
    const item = (id: string, change: object) =>
      ({
        accountId: "checking",
        amount: 20,
        category: "Dining",
        currencyCode: "USD",
        date: "2026-09-01",
        direction: "expense",
        id,
        merchant: id,
        needsReview: false,
        ...change,
      }) as never;
    const transactions = [
      item("Cafe", {}),
      item("Books", { category: "Hobbies" }),
      item("Mystery", { category: null }),
      item("Refund", { direction: "income", amount: 5 }),
      item("Paris", { currencyCode: "EUR" }),
    ];
    const show = (detail: Parameters<typeof FinanceBudgetDetailDialog>[0]["detail"]) =>
      render(
        <FinanceBudgetDetailDialog
          budgets={[{ category: "Dining", limit: 100, month }]}
          detail={detail}
          month={month}
          onOpenChange={vi.fn()}
          statuses={[]}
          transactions={transactions}
        />,
      );
    show({ kind: "category", category: "Dining" });
    expect(
      screen.getByText(
        /\$15\.00 spent against a \$100\.00 limit\. Only USD transactions count toward this budget\./,
      ),
    ).toBeVisible();
    cleanup();
    show({ kind: "spent" });
    expect(screen.getByRole("dialog", { name: "Spending this month" })).toBeVisible();
    expect(screen.getByText("No monthly limit")).toBeInTheDocument();
    expect(screen.getAllByText("Uncategorized").length).toBeGreaterThan(0);
    cleanup();
    show({ kind: "planned" });
    expect(screen.getByRole("dialog", { name: "Planned allocation" })).toBeVisible();
  });
});
