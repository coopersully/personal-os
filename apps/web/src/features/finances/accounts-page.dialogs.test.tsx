// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { FinanceAccountsPage } from "./accounts-page.js";
import { FinanceCreateButton } from "./workspace-header";

vi.stubGlobal(
  "IntersectionObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);
const workspaceReadiness = vi.hoisted(() => vi.fn());
vi.mock("./use-finance-workspace-readiness", () => ({
  useFinanceWorkspaceReadiness: workspaceReadiness,
}));
const api = vi.hoisted(() => ({
  getMe: vi.fn(),
  getFinanceConfiguration: vi.fn(),
  getWorkspaceSettings: vi.fn(),
  getFinanceLedgerHealth: vi.fn(),
  listFinanceAccounts: vi.fn(),
  syncFinanceAccount: vi.fn(),
  updateFinanceAccount: vi.fn(),
  createFinanceAccount: vi.fn(),
  disconnectFinanceAccount: vi.fn(),
  getPlaidStatus: vi.fn(),
}));
vi.mock("../../api.js", () => ({
  api,
  errorMessage: (error: unknown) => (error instanceof Error ? error.message : "Unknown error"),
}));
vi.mock("./plaid-connect.js", () => ({
  PlaidConnectButton: ({ label }: { label?: string }) => (
    <button type="button">{label ?? "Connect bank"}</button>
  ),
}));

const account = {
  id: "account-1",
  name: "Travel card",
  institution: "Example Bank",
  balance: 1000,
  currencyCode: "USD",
  includeInPlanning: true,
  kind: "debt",
  kindSource: "provider",
  ownershipType: "individual",
  ownershipShare: 1,
  provider: "plaid",
  status: "connected",
  providerType: "credit",
  providerSubtype: "credit card",
  lastSyncedAt: "2026-09-03T10:00:00.000Z",
  updatedAt: "2026-09-03T11:12:13.000Z",
  createdAt: "2026-09-01T00:00:00.000Z",
  synchronization: {
    state: "blocked",
    message: null,
    lastSuccessAt: "2026-09-03T10:00:00.000Z",
    nextRetryAt: null,
    failureCode: null,
    recovery: null,
  },
};
function mount(page: React.ReactNode = <FinanceAccountsPage />) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <MemoryRouter initialEntries={["/finances/accounts"]}>{page}</MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}
afterEach(cleanup);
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
  api.getMe.mockResolvedValue({ id: "owner", planningTimezone: "America/New_York" });
  api.getFinanceConfiguration.mockResolvedValue({
    accounts: { state: "loaded", value: { accounts: [account] } },
  });
  api.getFinanceLedgerHealth.mockResolvedValue({ balanceOnlyAccounts: 0 });
  api.listFinanceAccounts.mockResolvedValue({
    accounts: [account],
    accountSemantics: {
      trustworthy: true,
      possibleDuplicateGroups: [],
      excludedAccountIds: [],
      unresolvedOwnershipAccountIds: [],
    },
    totals: { cash: 0, debt: 1000, investments: 0, netWorth: -1000, otherAssets: 0 },
  });
  api.syncFinanceAccount.mockResolvedValue({});
});

it("offers a labelled sync on a blocked card and an icon sync in its table row", async () => {
  mount();
  const cards = await screen.findByRole("region", { name: "Cards" });
  const cardSync = within(cards).getByRole("button", { name: "Sync account" });
  expect(cardSync).toHaveTextContent("Sync account");
  expect(screen.getByRole("button", { name: "Sync Travel card" })).toHaveTextContent("");
  fireEvent.click(cardSync);
  await waitFor(() => expect(api.syncFinanceAccount).toHaveBeenCalledWith(account.id));
});

it("lists accounts while the signed-in profile is unavailable", async () => {
  api.getMe.mockRejectedValue(new Error("Offline"));
  mount();
  expect(await screen.findByRole("button", { name: "Edit Travel card" })).toBeVisible();
});

it("closes the account editor on Escape and does not save an unchanged form", async () => {
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Edit Travel card" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.submit(
    within(dialog).getByLabelText("Account name").closest("form") as HTMLFormElement,
  );
  expect(api.updateFinanceAccount).not.toHaveBeenCalled();
  fireEvent.keyDown(dialog, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(api.updateFinanceAccount).not.toHaveBeenCalled();
});

it("closes manual account tracking on Escape without creating an account", async () => {
  mount(
    <>
      <FinanceCreateButton />
      <FinanceAccountsPage />
    </>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Add in Finances" }));
  fireEvent.click(screen.getByRole("button", { name: "Account" }));
  fireEvent.click(screen.getByRole("button", { name: "Track account manually" }));
  // The form remounts once the signed-in session settles, so read the dialog that stays.
  await waitFor(() =>
    expect(screen.getByRole("dialog", { name: "Track account manually" })).toBeVisible(),
  );
  fireEvent.keyDown(screen.getByRole("dialog", { name: "Track account manually" }), {
    key: "Escape",
  });
  await waitFor(() =>
    expect(
      screen.queryByRole("dialog", { name: "Track account manually" }),
    ).not.toBeInTheDocument(),
  );
  expect(api.createFinanceAccount).not.toHaveBeenCalled();
});
