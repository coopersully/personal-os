// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import type { FinanceProfileVersion } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FinanceConfigurationCollections } from "./configuration-collections";
import { financeConfigurationKey } from "./use-finance-configuration";

const api = vi.hoisted(() => ({
  listFinanceGoals: vi.fn(),
  listFinanceAccounts: vi.fn(),
  updateFinancialProfile: vi.fn(),
}));
vi.mock("../../api.js", () => ({
  api,
  errorMessage: (error: unknown) => (error instanceof Error ? error.message : "Unknown error"),
}));

const goalId = "11111111-1111-4111-8111-111111111111";
const accountId = "22222222-2222-4222-8222-222222222222";
const source = {
  actorId: null,
  actorType: "user",
  confidence: null,
  evidence: {},
  maintenanceRunId: null,
  observedAt: "1970-01-01T00:00:00.000Z",
  requestId: null,
  sourceId: null,
};
const profile = {
  version: 4,
  debts: [
    {
      name: "Car loan",
      balance: 9000,
      minimumMonthlyPayment: 250,
      accountId,
      interestRate: 0.05,
    },
  ],
  provenance: { debts: source },
  planning: {
    recurringIncome: null,
    uncertainIncome: [
      {
        id: "33333333-3333-4333-8333-333333333333",
        name: "Bonus",
        amountCents: null,
        expectedDate: "2026-12-20",
        provenance: source,
      },
    ],
    exceptionalResources: null,
    obligations: [
      {
        id: "44444444-4444-4444-8444-444444444444",
        name: "Rent",
        amountCents: 150000,
        dueDay: 1,
        debtAccountId: null,
        provenance: source,
      },
    ],
    contributions: [
      {
        id: "55555555-5555-4555-8555-555555555555",
        name: "Trip fund",
        amountCents: 10000,
        dueDay: null,
        goalId,
        provenance: source,
      },
    ],
    priorities: [
      {
        id: "66666666-6666-4666-8666-666666666666",
        name: "Groceries",
        amountCents: 40000,
        dueDay: null,
        categoryId: null,
        protected: true,
        provenance: source,
      },
    ],
  },
} as unknown as FinanceProfileVersion;

function mount(value: FinanceProfileVersion | null = profile) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  client.setQueryData(financeConfigurationKey, { profile: { state: "loaded", value } });
  render(
    <QueryClientProvider client={client}>
      <FinanceConfigurationCollections profile={value} />
    </QueryClientProvider>,
  );
  return client;
}
/** Drafts reach the form through the query cache's batched notification; let it settle. */
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}
async function leave(element: HTMLElement) {
  await settle();
  act(() => {
    element.focus();
    element.blur();
  });
}
const entry = (kind: string, index = 0) => {
  const entries = screen.getAllByRole("group", { name: `${kind} entry` });
  const found = entries[index];
  if (!found) throw new Error(`Missing ${kind} entry`);
  return found;
};
const added = async (kind: string, index: number) => {
  await waitFor(() =>
    expect(screen.getAllByRole("group", { name: `${kind} entry` })[index]).toBeDefined(),
  );
  return entry(kind, index);
};

beforeEach(() => {
  vi.clearAllMocks();
  api.listFinanceGoals.mockResolvedValue({
    outcome: "completed",
    data: [{ id: goalId, name: "Japan trip" }],
    communication: { headline: "", requiredDisclosures: [], optionalDetails: [] },
  });
  api.listFinanceAccounts.mockResolvedValue({ accounts: [{ id: accountId, name: "Auto loan" }] });
  api.updateFinancialProfile.mockImplementation(async (input) => ({
    outcome: "completed",
    data: { ...profile, version: input.expectedVersion + 1 },
    communication: { headline: "Saved", requiredDisclosures: [], optionalDetails: [] },
  }));
});
afterEach(cleanup);

it("shows each recorded collection with its own labels and links", async () => {
  mount();
  const debt = entry("debts");
  expect(within(debt).getByLabelText("Name")).toHaveValue("Car loan");
  expect(within(debt).getByLabelText("Monthly minimum")).toBeInTheDocument();
  expect(within(debt).getByLabelText("Balance")).toBeInTheDocument();
  await waitFor(() => expect(within(debt).getByLabelText("Debt account")).toHaveValue(accountId));
  const bonus = entry("uncertainIncome");
  expect(within(bonus).getByLabelText("Expected amount")).toHaveValue("");
  expect(within(bonus).getByLabelText("Expected date")).toBeInTheDocument();
  const rent = entry("obligations");
  expect(within(rent).getByLabelText("Due day of month")).toHaveValue(1);
  expect(within(rent).getByLabelText("Debt account")).toHaveValue("");
  const contribution = entry("contributions");
  await waitFor(() => expect(within(contribution).getByLabelText("Goal")).toHaveValue(goalId));
  expect(
    within(entry("priorities")).getByRole("switch", { name: "Protect this priority" }),
  ).toBeChecked();
  expect(screen.getByText("Not recorded")).toBeVisible();
});

it("saves an edited debt with its interest rate and linked account", async () => {
  mount();
  const debt = entry("debts");
  fireEvent.change(within(debt).getByLabelText("Name"), { target: { value: "  Car note " } });
  await leave(within(debt).getByLabelText("Name"));
  await waitFor(() => expect(api.updateFinancialProfile).toHaveBeenCalledOnce());
  expect(api.updateFinancialProfile.mock.calls[0]?.[0]).toMatchObject({
    expectedVersion: 4,
    changes: {
      debts: [
        {
          name: "Car note",
          balance: 9000,
          minimumMonthlyPayment: 250,
          accountId,
          interestRate: 0.05,
        },
      ],
    },
  });
});

it("waits for a complete debt and contribution before saving", async () => {
  mount();
  fireEvent.click(screen.getByRole("button", { name: "Add debts" }));
  const debt = await added("debts", 1);
  fireEvent.change(within(debt).getByLabelText("Name"), { target: { value: "Card" } });
  await leave(within(debt).getByLabelText("Name"));
  fireEvent.click(screen.getByRole("button", { name: "Add goal contributions" }));
  const contribution = await added("contributions", 1);
  fireEvent.change(within(contribution).getByLabelText("Name"), { target: { value: "Fund" } });
  await leave(within(contribution).getByLabelText("Name"));
  fireEvent.click(screen.getByRole("button", { name: "Add spending priorities" }));
  await leave(within(await added("priorities", 1)).getByLabelText("Name"));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(api.updateFinancialProfile).not.toHaveBeenCalled();
});

it("saves a priority's protection and a dated resource", async () => {
  mount();
  fireEvent.click(
    within(entry("priorities")).getByRole("switch", { name: "Protect this priority" }),
  );
  await leave(within(entry("priorities")).getByLabelText("Name"));
  await waitFor(() => expect(api.updateFinancialProfile).toHaveBeenCalledOnce());
  expect(api.updateFinancialProfile.mock.calls[0]?.[0].changes.planning.priorities).toEqual([
    expect.objectContaining({
      name: "Groceries",
      protected: false,
      categoryId: null,
      dueDay: null,
    }),
  ]);
  fireEvent.click(screen.getByRole("button", { name: "Add one-time resources" }));
  const resource = await added("exceptionalResources", 0);
  fireEvent.change(within(resource).getByLabelText("Name"), { target: { value: "Tax refund" } });
  await settle();
  fireEvent.change(within(resource).getByLabelText("Expected amount"), {
    target: { value: "120.5" },
  });
  await leave(within(resource).getByLabelText("Name"));
  await waitFor(() => expect(api.updateFinancialProfile).toHaveBeenCalledTimes(2));
  expect(
    api.updateFinancialProfile.mock.calls[1]?.[0].changes.planning.exceptionalResources,
  ).toEqual([
    expect.objectContaining({ name: "Tax refund", amountCents: 12050, expectedDate: null }),
  ]);
});

it("records an explicit empty collection and removes a row", async () => {
  mount(null);
  const debts = screen.getByText("Debts").closest("section") ?? document.body;
  fireEvent.click(within(debts as HTMLElement).getByRole("button", { name: "None" }));
  await waitFor(() =>
    expect(api.updateFinancialProfile).toHaveBeenCalledWith(
      expect.objectContaining({ expectedVersion: 0, changes: { debts: [] } }),
    ),
  );
  cleanup();
  vi.clearAllMocks();
  mount();
  fireEvent.click(screen.getByRole("button", { name: "Remove Rent" }));
  await waitFor(() => expect(api.updateFinancialProfile).toHaveBeenCalledOnce());
  expect(api.updateFinancialProfile.mock.calls[0]?.[0].changes.planning.obligations).toEqual([]);
});

it("offers a retry when linked goals or accounts cannot load", async () => {
  api.listFinanceGoals.mockRejectedValueOnce(new Error("Goals offline"));
  api.listFinanceAccounts.mockRejectedValueOnce(new Error("Accounts offline"));
  mount();
  await waitFor(() =>
    expect(screen.getAllByText(/Linked records could not load/).length).toBeGreaterThan(0),
  );
  for (const retry of screen.getAllByRole("button", { name: "Retry" })) fireEvent.click(retry);
  await waitFor(() =>
    expect(screen.queryByText(/Linked records could not load/)).not.toBeInTheDocument(),
  );
  expect(api.listFinanceGoals).toHaveBeenCalledTimes(2);
  expect(api.listFinanceAccounts).toHaveBeenCalledTimes(2);
});

it("keeps edits after a failed save and retries the same rows", async () => {
  api.updateFinancialProfile.mockRejectedValueOnce(new Error("Profile changed"));
  mount();
  const rent = entry("obligations");
  fireEvent.change(within(rent).getByLabelText("Due day of month"), { target: { value: "" } });
  await leave(within(rent).getByLabelText("Name"));
  expect(await screen.findByText(/Couldn’t save bills and minimum payments/)).toBeVisible();
  expect(within(entry("obligations")).getByLabelText("Due day of month")).toHaveValue(null);
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(api.updateFinancialProfile).toHaveBeenCalledTimes(2));
  expect(api.updateFinancialProfile.mock.calls[1]?.[0].changes.planning.obligations).toEqual([
    expect.objectContaining({ name: "Rent", dueDay: null, debtAccountId: null }),
  ]);
});

const bare = {
  version: 2,
  debts: [
    { name: "Card", balance: 300, minimumMonthlyPayment: 25, accountId: null, interestRate: null },
  ],
  provenance: {},
  planning: null,
} as unknown as FinanceProfileVersion;

it("shows an explicitly empty collection and saves a first planning entry without saved planning", async () => {
  mount({
    ...bare,
    planning: { priorities: [] },
  } as unknown as FinanceProfileVersion);
  const priorities = screen.getByText("Spending priorities").closest("section") as HTMLElement;
  expect(within(priorities).getByText("None")).toBeVisible();
  expect(within(priorities).queryByRole("button", { name: "None" })).not.toBeInTheDocument();
  const card = entry("debts");
  expect(within(card).getByLabelText("Name")).toHaveValue("Card");
  expect(within(card).getByLabelText("Debt account")).toHaveValue("");
  fireEvent.click(screen.getByRole("button", { name: "Add bills and minimum payments" }));
  const bill = await added("obligations", 0);
  fireEvent.change(within(bill).getByLabelText("Name"), { target: { value: "Water" } });
  await settle();
  fireEvent.change(within(bill).getByLabelText("Due day of month"), { target: { value: "15" } });
  await leave(within(bill).getByLabelText("Name"));
  await waitFor(() => expect(api.updateFinancialProfile).toHaveBeenCalledOnce());
  expect(api.updateFinancialProfile.mock.calls[0]?.[0]).toMatchObject({
    expectedVersion: 2,
    changes: {
      planning: {
        obligations: [
          expect.objectContaining({
            name: "Water",
            dueDay: 15,
            amountCents: null,
            debtAccountId: null,
          }),
        ],
      },
    },
  });
});

it("saves an unlinked debt without an interest rate", async () => {
  mount(bare);
  const card = entry("debts");
  fireEvent.change(within(card).getByLabelText("Name"), { target: { value: "Store card" } });
  await leave(within(card).getByLabelText("Name"));
  await waitFor(() => expect(api.updateFinancialProfile).toHaveBeenCalledOnce());
  expect(api.updateFinancialProfile.mock.calls[0]?.[0].changes.debts).toEqual([
    expect.objectContaining({ name: "Store card", accountId: null, interestRate: null }),
  ]);
});

it("does not save while focus moves between fields of the same entry", async () => {
  mount();
  const rent = entry("obligations");
  fireEvent.change(within(rent).getByLabelText("Name"), { target: { value: "Rent and fees" } });
  await settle();
  fireEvent.blur(within(rent).getByLabelText("Name"), {
    relatedTarget: within(rent).getByLabelText("Due day of month"),
  });
  await settle();
  expect(api.updateFinancialProfile).not.toHaveBeenCalled();
});

it.each([
  ["debts", "Car loan", /Complete the debt name, balance and minimum payment/],
  ["obligations", "Rent", /Enter a name before saving this row/],
])(
  "refuses to save %s that include an unfinished entry when another is removed",
  async (kind, name) => {
    mount();
    fireEvent.click(
      screen.getByRole("button", {
        name: kind === "debts" ? "Add debts" : "Add bills and minimum payments",
      }),
    );
    await added(kind, 1);
    fireEvent.click(screen.getByRole("button", { name: `Remove ${name}` }));
    const title = kind === "debts" ? "debts" : "bills and minimum payments";
    expect(await screen.findByText(new RegExp(`Couldn’t save ${title}`))).toBeVisible();
    expect(api.updateFinancialProfile).not.toHaveBeenCalled();
  },
);

it.each([
  ["accounts", "goals"],
  ["goals", "accounts"],
])("retries only the linked %s that failed", async (failed, healthy) => {
  (failed === "goals" ? api.listFinanceGoals : api.listFinanceAccounts).mockRejectedValueOnce(
    new Error("Offline"),
  );
  mount();
  await waitFor(() =>
    expect(screen.getAllByRole("button", { name: "Retry" }).length).toBeGreaterThan(0),
  );
  fireEvent.click(screen.getAllByRole("button", { name: "Retry" })[0] as HTMLElement);
  await waitFor(() =>
    expect(screen.queryByText(/Linked records could not load/)).not.toBeInTheDocument(),
  );
  expect(failed === "goals" ? api.listFinanceGoals : api.listFinanceAccounts).toHaveBeenCalledTimes(
    2,
  );
  expect(
    healthy === "goals" ? api.listFinanceGoals : api.listFinanceAccounts,
  ).toHaveBeenCalledTimes(1);
});
