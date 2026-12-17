// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { ApiClientError } from "@personal-os/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { Toaster } from "sonner";
import { FinanceCashflowPage } from "./cashflow-page";

const api = vi.hoisted(() => ({
  getMe: vi.fn(),
  listFinanceCashflowSources: vi.fn(),
  listFinanceRecurringSchedules: vi.fn(),
  listFinanceBalanceBases: vi.fn(),
  getFinanceCashflowProjection: vi.fn(),
  listFinanceBalanceBasisSources: vi.fn(),
  getFinanceSnapshot: vi.fn(),
  getFinanceForecast: vi.fn(),
  listFinanceAccounts: vi.fn(),
  listFinanceRecurringItems: vi.fn(),
  manageFinanceRecurringItem: vi.fn(),
  listFinanceReimbursements: vi.fn(),
}));
vi.mock("../../api.js", () => ({ api, errorMessage: (error: Error) => error.message }));
function renderPage(
  path = "/finances/cashflow",
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Toaster />
        <FinanceCashflowPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  vi.resetAllMocks();
  api.getMe.mockResolvedValue({
    id: "00000000-0000-4000-8000-000000000001",
    planningTimezone: "America/New_York",
  });
  api.listFinanceCashflowSources.mockResolvedValue({
    from: "2026-10-01",
    to: "2026-10-31",
    accounts: [],
    income: [],
    obligations: [],
    transactions: [],
    coverage: { truncated: false, transactionLimit: 1000 },
  });
  api.listFinanceRecurringSchedules.mockResolvedValue([]);
  api.listFinanceBalanceBases.mockResolvedValue([]);
  api.getFinanceCashflowProjection.mockResolvedValue({
    schedule: {
      from: "2026-10-01",
      to: "2026-10-31",
      occurrences: [],
      matchEvents: [],
      unavailableSources: [],
    },
    projection: {
      status: "unavailable",
      reasons: [{ code: "balance_basis_unavailable", evidenceId: null }],
    },
  });
  api.listFinanceBalanceBasisSources.mockResolvedValue({
    accounts: [],
    transactions: [],
    coverage: { complete: true, truncated: false, transactionLimit: 1000 },
  });
  api.getFinanceSnapshot.mockResolvedValue({
    data: { ledger: { trustworthy: false } },
    communication: { requiredDisclosures: [{ message: "Confirm account ownership." }] },
  });
  api.getFinanceForecast.mockResolvedValue({
    safeToSpend: 80000,
    lowestProjectedBalance: 79000,
    lowestProjectedDate: "2026-09-10",
    projectedBalanceAtNextPayday: 82000,
    upcomingIncome: 3000,
    upcomingObligations: 1000,
    asOf: "2026-09-03T12:00:00Z",
  });
  api.listFinanceAccounts.mockResolvedValue({
    accounts: [
      {
        id: "22222222-2222-4222-8222-222222222222",
        kind: "cash",
        includeInPlanning: true,
        ownershipType: "individual",
        ownershipShare: 1,
      },
    ],
  });
  api.listFinanceRecurringItems.mockResolvedValue({ data: { income: [], obligations: [] } });
  api.listFinanceReimbursements.mockResolvedValue({ reimbursements: [], unmatchedCredits: [] });
});
it("shows honest unavailable balance instead of legacy compatibility forecast totals", async () => {
  renderPage();
  expect(await screen.findByRole("region", { name: "Upcoming money" })).toBeVisible();
  expect(await screen.findByRole("list", { name: "Unavailable cycle evidence" })).toHaveTextContent(
    "A current balance statement is missing or no longer applicable.",
  );
  expect(screen.queryByText("$79,000.00")).not.toBeInTheDocument();
  expect(api.getFinanceForecast).not.toHaveBeenCalled();
  expect(api.getFinanceSnapshot).not.toHaveBeenCalled();
});
it("retains schedule inspection when account details fail", async () => {
  api.listFinanceAccounts.mockRejectedValue(new Error("Account scope is offline"));
  renderPage();
  expect(await screen.findByText("Timeline account details unavailable")).toBeVisible();
  expect(await screen.findByRole("region", { name: "Upcoming money" })).toBeVisible();
});
it.each(["outlook", "income", "subscriptions"])(
  "does not claim recurring activity is empty when its source fails in %s",
  async (view) => {
    api.listFinanceRecurringItems.mockRejectedValue(new Error("Recurring source is offline"));
    renderPage(`/finances/cashflow?view=${view}`);
    expect(await screen.findByText("Couldn’t load recurring activity.")).toBeVisible();
    expect(screen.queryByText("No confirmed upcoming activity")).not.toBeInTheDocument();
    expect(screen.queryByText("No income patterns yet")).not.toBeInTheDocument();
    expect(screen.queryByText("No bills or subscriptions yet")).not.toBeInTheDocument();
  },
);
it("keeps exact source management actions in the recurring-cost ladder with failed state", async () => {
  api.listFinanceRecurringItems.mockResolvedValue({
    data: {
      income: [],
      obligations: [
        {
          id: "subscription-1",
          revision: 7,
          displayName: "Music",
          expectedAmount: 12,
          cadence: "monthly",
          kind: "subscription",
          nextExpectedDate: "2026-09-10",
          status: "active",
          confidence: 1,
          source: "user",
        },
      ],
    },
  });
  api.manageFinanceRecurringItem.mockRejectedValue(new Error("Could not save"));
  renderPage("/finances/subscriptions");
  expect(await screen.findByRole("region", { name: "Recurring cost ladder" })).toBeVisible();
  expect(screen.getByText("Music")).toBeVisible();
  await userEvent.setup().click(screen.getByRole("button", { name: "Pause Music" }));
  expect(
    await screen.findByText(/Couldn’t confirm whether we could save this recurring payment/),
  ).toBeVisible();
  expect(api.manageFinanceRecurringItem).toHaveBeenCalledWith(
    expect.objectContaining({
      itemId: "subscription-1",
      expectedRevision: 7,
      itemType: "obligation",
      operation: "pause",
    }),
  );
  expect(screen.getByText(/does not cancel/)).toBeVisible();
});

it("falls back to outlook and exposes each recurring pattern state and direction", async () => {
  const user = userEvent.setup();
  api.getFinanceSnapshot.mockResolvedValue({
    data: { ledger: { trustworthy: true } },
    communication: { requiredDisclosures: [] },
  });
  api.listFinanceRecurringItems.mockResolvedValue({
    data: {
      income: [
        {
          id: "11111111-1111-4111-8111-111111111111",
          confidence: 1,
          source: "user",
          payer: "Employer",
          lastObservedDate: null,
          accountId: "22222222-2222-4222-8222-222222222222",
          displayName: "Paycheck",
          expectedAmount: 3000,
          cadence: "biweekly",
          nextExpectedDate: "2026-09-08",
          status: "active",
        },
        {
          id: "33333333-3333-4333-8333-333333333333",
          confidence: 1,
          source: "user",
          payer: "Employer",
          lastObservedDate: null,
          accountId: null,
          displayName: "Possible income",
          revision: 5,
          expectedAmount: 100,
          cadence: "monthly",
          nextExpectedDate: null,
          status: "needs_review",
        },
        {
          id: "44444444-4444-4444-8444-444444444444",
          confidence: 1,
          source: "user",
          payer: "Employer",
          lastObservedDate: null,
          accountId: null,
          displayName: "Old income",
          revision: 9,
          expectedAmount: 50,
          cadence: "monthly",
          nextExpectedDate: null,
          status: "paused",
        },
      ],
      obligations: [],
    },
  });
  api.manageFinanceRecurringItem.mockResolvedValue({ data: {} });
  renderPage("/finances/cashflow?view=unknown");
  expect(await screen.findByText("Upcoming money")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Cash flow view" }));
  await user.click(screen.getByRole("menuitemradio", { name: "Income" }));
  expect(await screen.findByText("Needs confirmation")).toBeVisible();
  expect(screen.getByText("Inactive")).toBeVisible();
  expect(screen.getByText(/Every two weeks/)).toBeVisible();
  expect(screen.getAllByText(/Date not established/)).toHaveLength(2);
  await user.click(screen.getByRole("button", { name: "Confirm Possible income" }));
  await user.click(screen.getByRole("button", { name: "Resume Old income" }));
  expect(api.manageFinanceRecurringItem).toHaveBeenCalledWith(
    expect.objectContaining({ operation: "resume", expectedRevision: 5 }),
  );
  expect(api.manageFinanceRecurringItem).toHaveBeenCalledWith(
    expect.objectContaining({ operation: "resume", expectedRevision: 9 }),
  );
});

it("reloads a stale confirmation without authorizing the replacement version", async () => {
  const user = userEvent.setup();
  const income = {
    id: "11111111-1111-4111-8111-111111111111",
    displayName: "Payroll",
    expectedAmount: 2000,
    cadence: "biweekly",
    status: "needs_review",
    revision: 3,
  };
  api.listFinanceRecurringItems
    .mockResolvedValueOnce({ data: { income: [income], obligations: [] } })
    .mockResolvedValue({
      data: { income: [{ ...income, status: "paused", revision: 4 }], obligations: [] },
    });
  api.manageFinanceRecurringItem
    .mockRejectedValueOnce(
      new ApiClientError({ code: "conflict", status: 409, message: "Changed" }),
    )
    .mockResolvedValue({ data: {} });
  renderPage("/finances/cashflow?view=income");
  await user.click(await screen.findByRole("button", { name: "Confirm Payroll" }));
  expect(
    (await screen.findByText(/Check the latest version/)).closest("[data-sonner-toast]"),
  ).toBeVisible();
  expect(document.querySelector('[data-slot="alert"]')).toBeNull();
  const resume = await screen.findByRole("button", { name: "Resume Payroll" });
  expect(api.manageFinanceRecurringItem).toHaveBeenCalledTimes(1);
  expect(api.manageFinanceRecurringItem).toHaveBeenCalledWith(
    expect.objectContaining({ expectedRevision: 3 }),
  );
  await user.click(resume);
  expect(api.manageFinanceRecurringItem).toHaveBeenLastCalledWith(
    expect.objectContaining({ expectedRevision: 4 }),
  );
});

it("keeps the empty income view explicit", async () => {
  renderPage("/finances/cashflow?view=income");
  expect(await screen.findByText("No income patterns yet")).toBeVisible();
});
it("does not substitute another source for an unavailable target", async () => {
  renderPage("/finances/cashflow?view=income&record=11111111-1111-4111-8111-111111111111");
  expect(await screen.findByText("Selected income record unavailable")).toBeVisible();
  expect(screen.getByRole("link", { name: "Show all income" })).toBeVisible();
});

it("hides cached recurring evidence and its open confirmation after an authoritative same-owner 403", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  api.listFinanceRecurringItems.mockResolvedValue({
    data: {
      income: [],
      obligations: [
        {
          id: "00000000-0000-4000-8000-000000000002",
          revision: 2,
          accountId: "cash-1",
          displayName: "Private music",
          merchant: "Music",
          expectedAmount: 10,
          kind: "subscription",
          status: "active",
          source: "user",
          cadence: "monthly",
          nextExpectedDate: null,
          lastObservedDate: null,
        },
      ],
    },
  });
  renderPage("/finances/cashflow?view=subscriptions", client);
  fireEvent.click(await screen.findByRole("button", { name: "Confirm cost for Private music" }));
  expect(screen.getByRole("dialog")).toBeVisible();
  api.listFinanceRecurringItems.mockRejectedValue(
    new ApiClientError({ status: 403, code: "forbidden", message: "Access denied" }),
  );
  await act(async () => {
    await client.invalidateQueries({ queryKey: ["finance-recurring-items"] });
  });
  expect(await screen.findByText(/Recurring cost access unavailable/)).toBeVisible();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.queryByRole("listitem", { name: "Private music" })).not.toBeInTheDocument();
  expect(client.getQueryData(["me"])).toMatchObject({ id: "00000000-0000-4000-8000-000000000001" });
});

const savingsId = "55555555-5555-4555-8555-555555555555";
const obligation = (overrides: Record<string, unknown>) => ({
  revision: 1,
  accountId: null,
  merchant: "Merchant",
  expectedAmount: 25,
  kind: "subscription",
  status: "active",
  source: "user",
  cadence: "monthly",
  nextExpectedDate: "2026-10-12",
  lastObservedDate: null,
  confidence: 1,
  ...overrides,
});
it("opens one selected recurring record and lists savings transfers as patterns", async () => {
  api.listFinanceRecurringItems.mockResolvedValue({
    data: {
      income: [],
      obligations: [
        obligation({
          id: savingsId,
          displayName: "Rainy day fund",
          kind: "savings",
          cadence: "fortnightly-ish",
        }),
        obligation({ id: "66666666-6666-4666-8666-666666666666", displayName: "Gym" }),
      ],
    },
  });
  renderPage(`/finances/cashflow?view=subscriptions&record=${savingsId}`);
  expect(await screen.findByText("Selected recurring record ·", { exact: false })).toBeVisible();
  expect(screen.getByRole("link", { name: "Show all bills and subscriptions" })).toHaveAttribute(
    "href",
    "/finances/cashflow?view=subscriptions",
  );
  expect(await screen.findByText(/fortnightly-ish · Next/)).toBeVisible();
  expect(screen.getByText("Active pattern")).toBeVisible();
  expect(screen.queryByText("Gym")).not.toBeInTheDocument();
});
it("keeps subscriptions visible without account details", async () => {
  api.listFinanceAccounts.mockRejectedValue(new Error("Accounts offline"));
  api.listFinanceRecurringItems.mockResolvedValue({
    data: { income: [], obligations: [obligation({ id: savingsId, displayName: "Streaming" })] },
  });
  renderPage("/finances/cashflow?view=subscriptions");
  expect(await screen.findByRole("region", { name: "Recurring cost ladder" })).toBeVisible();
  expect(screen.getByText("Streaming")).toBeVisible();
});
it("keeps an empty bills view explicit and names an unavailable selected record", async () => {
  const { unmount } = renderPage("/finances/cashflow?view=subscriptions");
  expect(await screen.findByText("No bills or subscriptions yet")).toBeVisible();
  unmount();
  renderPage(`/finances/cashflow?view=subscriptions&record=${savingsId}`);
  expect(await screen.findByText("Selected recurring record unavailable")).toBeVisible();
});
it("ignores a malformed selected record instead of matching it", async () => {
  api.listFinanceRecurringItems.mockResolvedValue({
    data: {
      income: [
        {
          id: "not-an-id",
          confidence: 1,
          source: "user",
          payer: "Employer",
          lastObservedDate: null,
          accountId: null,
          displayName: "Odd income",
          expectedAmount: 10,
          cadence: "monthly",
          nextExpectedDate: null,
          status: "active",
        },
      ],
      obligations: [],
    },
  });
  renderPage("/finances/cashflow?view=income&record=not-an-id");
  expect(await screen.findByText("Selected income record unavailable")).toBeVisible();
  expect(screen.queryByText("Odd income")).not.toBeInTheDocument();
});
it("opens the reimbursements view", async () => {
  renderPage("/finances/cashflow?view=reimbursements");
  expect(await screen.findByRole("region", { name: "Reimbursements" })).toBeVisible();
  expect(api.listFinanceReimbursements).toHaveBeenCalled();
});
it("opens the scenarios view", async () => {
  renderPage("/finances/cashflow?view=scenarios");
  expect(await screen.findByLabelText("Scenarios")).toHaveTextContent("Scenarios");
  expect(screen.queryByRole("region", { name: "Outlook" })).not.toBeInTheDocument();
});
it("tells the outlook when account access is denied", async () => {
  api.listFinanceAccounts.mockRejectedValue(
    new ApiClientError({ status: 403, code: "forbidden", message: "Access denied" }),
  );
  renderPage("/finances/cashflow?view=outlook");
  expect(await screen.findByRole("region", { name: "Outlook" })).toBeVisible();
  expect(api.listFinanceCashflowSources).not.toHaveBeenCalled();
});
