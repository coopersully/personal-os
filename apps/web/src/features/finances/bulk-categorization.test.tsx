// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import type { FinanceCategory, FinanceTransaction } from "@personal-os/domain";
import { QueryClient, QueryClientProvider, type QueryKey, useQuery } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FinanceBulkCategorization, useFinanceBulkSelection } from "./bulk-categorization";

const api = vi.hoisted(() => ({ applyFinanceCategorizations: vi.fn() }));
const toast = vi.hoisted(() => ({
  loading: vi.fn(() => "bulk-toast"),
  success: vi.fn(),
  error: vi.fn(),
}));
vi.mock("@/api", () => ({ api }));
vi.mock("sonner", () => ({ toast }));
const records = ["Cafe", "Market"].map((merchant, index) => ({
  id: `transaction-${index}`,
  merchant,
  date: "2026-10-18",
  amount: 12 + index,
  currencyCode: "USD",
  category: null,
  categoryId: null,
  updatedAt: "2026-10-18T12:00:00.000Z",
})) as [FinanceTransaction, FinanceTransaction];
const categories = [{ id: "food", name: "Food" }] as FinanceCategory[];
function Harness({
  transactions = records,
  disabled = false,
  reloadQueryKey,
}: {
  transactions?: FinanceTransaction[];
  disabled?: boolean;
  reloadQueryKey?: QueryKey;
}) {
  const selection = useFinanceBulkSelection(transactions, disabled);
  return (
    <>
      {transactions.map((item) => (
        <div key={item.id}>{selection.control(item)}</div>
      ))}
      <FinanceBulkCategorization
        selection={selection}
        categories={categories}
        reloadQueryKey={reloadQueryKey}
      />
    </>
  );
}
function setup(transactions: FinanceTransaction[] = records) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const wrap = (items: FinanceTransaction[], disabled = false) => (
    <QueryClientProvider client={client}>
      <Harness transactions={items} disabled={disabled} />
    </QueryClientProvider>
  );
  return { ...render(wrap(transactions)), wrap, client, user: userEvent.setup() };
}
async function confirm(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Categorize selected" }));
  await user.selectOptions(screen.getByLabelText("Category for selected transactions"), "food");
  await user.click(screen.getByRole("button", { name: "Apply category" }));
}
beforeEach(() => vi.clearAllMocks());
it("confirms only selected IDs and observed revisions and announces confirmed per-item outcomes in Sonner", async () => {
  const { user } = setup();
  api.applyFinanceCategorizations.mockResolvedValue([
    { transactionId: records[1].id, applied: true, status: "applied", error: null },
  ]);
  await user.click(screen.getByRole("checkbox", { name: "Select Market, 2026-10-18" }));
  await confirm(user);
  await waitFor(() => expect(toast.success).toHaveBeenCalled());
  expect(api.applyFinanceCategorizations).toHaveBeenCalledWith({
    decisions: [
      {
        transactionId: records[1].id,
        expectedTransactionUpdatedAt: records[1].updatedAt,
        categoryId: "food",
        confidence: 1,
        learnMerchant: "never",
        rationale: "Categorized by the user in Transactions.",
      },
    ],
  });
  expect(toast.loading).toHaveBeenCalledOnce();
  expect(toast.success.mock.calls[0]?.[1]).toMatchObject({ id: "bulk-toast" });
  expect(screen.queryByText(/1 transaction categorized/)).not.toBeInTheDocument();
  await waitFor(() =>
    expect(screen.getByRole("group", { name: "Bulk transaction categorization" })).toHaveFocus(),
  );
  expect(screen.getByRole("checkbox", { name: "Select Market, 2026-10-18" })).not.toBeChecked();
});
it("reports mixed results per item and requires reloading before another attempt", async () => {
  const { user } = setup();
  api.applyFinanceCategorizations.mockResolvedValue([
    { transactionId: records[0].id, applied: false, status: "failed", error: { code: "conflict" } },
    { transactionId: records[1].id, applied: false, status: "review_required", error: null },
  ]);
  await user.click(screen.getByRole("checkbox", { name: "Select this page" }));
  await confirm(user);
  await waitFor(() => expect(toast.error).toHaveBeenCalled());
  const description = toast.error.mock.calls[0]?.[1].description;
  render(description);
  expect(screen.getByText(/Cafe.*Changed.*reload/)).toBeInTheDocument();
  expect(screen.getByText(/Market.*Review required/)).toBeInTheDocument();
  expect(screen.getByRole("checkbox", { name: "Select this page" })).toBeDisabled();
  expect(api.applyFinanceCategorizations).toHaveBeenCalledOnce();
});
it.each([new Error("Disconnected"), { status: "pending_review" }, { status: "needs_input" }, []])(
  "never claims success for unconfirmed results and does not retry automatically: %s",
  async (response) => {
    const { user } = setup();
    if (response instanceof Error) api.applyFinanceCategorizations.mockRejectedValue(response);
    else api.applyFinanceCategorizations.mockResolvedValue(response);
    await user.click(screen.getByRole("checkbox", { name: "Select this page" }));
    await confirm(user);
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.success).not.toHaveBeenCalled();
    expect(api.applyFinanceCategorizations).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  },
);
it("invalidates selection and confirmation when records or revisions change", async () => {
  const { user, rerender, wrap } = setup();
  await user.click(screen.getByRole("checkbox", { name: "Select this page" }));
  await user.click(screen.getByRole("button", { name: "Categorize selected" }));
  rerender(wrap([{ ...records[0], updatedAt: "2026-10-18T13:00:00.000Z" }]));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Categorize selected" })).toBeDisabled();
});
it("bounds selection at 100 without selecting hidden records", async () => {
  const many = Array.from({ length: 101 }, (_, i) => ({
    ...records[0],
    id: `t-${i}`,
    merchant: `Merchant ${i}`,
  }));
  const { user } = setup(many);
  expect(screen.getByLabelText("Select this page")).toBeDisabled();
  // Keyboard and pointer use the same real checkbox controls.
  const first = screen.getByLabelText("Select Merchant 0, 2026-10-18");
  first.focus();
  await user.keyboard(" ");
  const boxes = screen.getAllByLabelText(/^Select Merchant/);
  act(() => {
    for (let i = 1; i <= 100; i++) fireEvent.click(boxes[i] as HTMLElement);
  });
  expect(screen.getByLabelText("Select Merchant 100, 2026-10-18")).toBeDisabled();
  expect(screen.getByText("100 selected · this page only")).toBeInTheDocument();
});

it("accepts an applied action envelope while preserving individual outcomes", async () => {
  const { user } = setup();
  api.applyFinanceCategorizations.mockResolvedValue({
    status: "applied",
    result: [{ transactionId: records[0].id, status: "applied", applied: true }],
  });
  await user.click(screen.getByRole("checkbox", { name: "Select Cafe, 2026-10-18" }));
  await confirm(user);
  await waitFor(() => expect(toast.success).toHaveBeenCalled());
});
it("requires a successful explicit reload and reselects the newly observed revision", async () => {
  const { user, client, rerender, wrap } = setup();
  api.applyFinanceCategorizations.mockResolvedValue([
    { transactionId: records[0].id, status: "failed", applied: false, error: { code: "conflict" } },
  ]);
  await user.click(screen.getByRole("checkbox", { name: "Select Cafe, 2026-10-18" }));
  await confirm(user);
  await screen.findByRole("button", { name: "Reload transactions" });
  const invalidate = vi
    .spyOn(client, "invalidateQueries")
    .mockRejectedValueOnce(new Error("Offline"));
  await user.click(screen.getByRole("button", { name: "Reload transactions" }));
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringContaining("could not reload"),
      expect.anything(),
    ),
  );
  expect(screen.getByRole("checkbox", { name: "Select Cafe, 2026-10-18" })).toBeDisabled();
  invalidate.mockResolvedValueOnce();
  const updated = { ...records[0], updatedAt: "2026-10-18T14:00:00.000Z" };
  rerender(wrap([updated]));
  await user.click(screen.getByRole("button", { name: "Reload transactions" }));
  await waitFor(() =>
    expect(screen.getByRole("checkbox", { name: "Select Cafe, 2026-10-18" })).toBeEnabled(),
  );
  expect(screen.getByRole("checkbox", { name: "Select Cafe, 2026-10-18" })).not.toBeChecked();
  await user.click(screen.getByRole("checkbox", { name: "Select Cafe, 2026-10-18" }));
  await confirm(user);
  await waitFor(() => expect(api.applyFinanceCategorizations).toHaveBeenCalledTimes(2));
  expect(
    api.applyFinanceCategorizations.mock.lastCall?.[0].decisions[0].expectedTransactionUpdatedAt,
  ).toBe(updated.updatedAt);
});
it("blocks duplicate submissions while a response is pending", async () => {
  const { user } = setup();
  let finish!: (value: unknown) => void;
  api.applyFinanceCategorizations.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  await user.click(screen.getByRole("checkbox", { name: "Select this page" }));
  await confirm(user);
  expect(screen.getByRole("checkbox", { name: "Select this page" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Reload transactions" })).toBeDisabled();
  expect(api.applyFinanceCategorizations).toHaveBeenCalledOnce();
  finish([]);
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Reload transactions" })).toBeEnabled(),
  );
});

it("refetches the active exact Spending query before unlocking and reselects its fresh records", async () => {
  const reloadQueryKey = [
    "finance-spending-transactions",
    { referenceRevision: "a".repeat(64) },
    "page-two",
  ];
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const load = vi
    .fn<() => Promise<FinanceTransaction[]>>()
    .mockRejectedValue(Object.assign(new Error("Spending changed"), { status: 409 }));
  function ExactHarness() {
    const query = useQuery({
      queryKey: reloadQueryKey,
      queryFn: load,
      initialData: records,
      staleTime: Infinity,
    });
    return <Harness transactions={query.data} reloadQueryKey={reloadQueryKey} />;
  }
  render(
    <QueryClientProvider client={client}>
      <ExactHarness />
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  api.applyFinanceCategorizations.mockResolvedValue([
    { transactionId: records[0].id, status: "failed", applied: false, error: { code: "conflict" } },
  ]);
  await user.click(screen.getByRole("checkbox", { name: "Select Cafe, 2026-10-18" }));
  await confirm(user);
  await waitFor(() => expect(load).toHaveBeenCalled());
  load.mockClear();
  await user.click(screen.getByRole("button", { name: "Reload transactions" }));
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringContaining("could not reload"),
      expect.anything(),
    ),
  );
  expect(load).toHaveBeenCalledOnce();
  expect(screen.getByRole("checkbox", { name: "Select Cafe, 2026-10-18" })).toBeDisabled();
  expect(toast.success).not.toHaveBeenCalledWith(
    expect.stringContaining("Transactions reloaded"),
    expect.anything(),
  );
  const updated = { ...records[0], updatedAt: "2026-10-18T14:00:00.000Z" };
  load.mockResolvedValue([updated]);
  await user.click(screen.getByRole("button", { name: "Reload transactions" }));
  await waitFor(() =>
    expect(screen.getByRole("checkbox", { name: "Select Cafe, 2026-10-18" })).toBeEnabled(),
  );
  expect(screen.getByRole("checkbox", { name: "Select Cafe, 2026-10-18" })).not.toBeChecked();
  await user.click(screen.getByRole("checkbox", { name: "Select Cafe, 2026-10-18" }));
  await confirm(user);
  await waitFor(() => expect(api.applyFinanceCategorizations).toHaveBeenCalledTimes(2));
  expect(
    api.applyFinanceCategorizations.mock.lastCall?.[0].decisions[0].expectedTransactionUpdatedAt,
  ).toBe(updated.updatedAt);
});

it("categorizes a whole page and announces every applied record", async () => {
  const { user } = setup();
  api.applyFinanceCategorizations.mockResolvedValue(
    records.map((item) => ({
      transactionId: item.id,
      applied: true,
      status: "applied",
      error: null,
    })),
  );
  await user.click(screen.getByRole("checkbox", { name: "Select this page" }));
  expect(screen.getByText("2 selected · this page only")).toBeInTheDocument();
  await confirm(user);
  await waitFor(() =>
    expect(toast.success).toHaveBeenCalledWith("2 transactions categorized", expect.anything()),
  );
});

it("clears selection from the page checkbox and from individual records", async () => {
  const { user } = setup();
  const page = screen.getByRole("checkbox", { name: "Select this page" });
  await user.click(page);
  await user.click(page);
  expect(screen.getByText("0 selected · this page only")).toBeInTheDocument();
  const cafe = screen.getByRole("checkbox", { name: "Select Cafe, 2026-10-18" });
  await user.click(cafe);
  expect(page).toHaveAttribute("data-state", "indeterminate");
  await user.click(cafe);
  expect(cafe).not.toBeChecked();
  expect(screen.getByRole("button", { name: "Categorize selected" })).toBeDisabled();
});

it("explains records that need more information or failed for another reason", async () => {
  const { user } = setup();
  api.applyFinanceCategorizations.mockResolvedValueOnce({ status: "needs_input" });
  await user.click(screen.getByRole("checkbox", { name: "Select Cafe, 2026-10-18" }));
  await confirm(user);
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith("0 of 1 transactions categorized", expect.anything()),
  );
  const { unmount } = render(toast.error.mock.calls[0]?.[1].description);
  expect(screen.getByText(/Cafe.*More information required/)).toBeInTheDocument();
  unmount();
  cleanup();
  vi.clearAllMocks();
  const second = setup();
  api.applyFinanceCategorizations.mockResolvedValueOnce([
    { transactionId: records[0].id, applied: false, status: "failed", error: { code: "invalid" } },
  ]);
  await second.user.click(screen.getByRole("checkbox", { name: "Select Cafe, 2026-10-18" }));
  await confirm(second.user);
  await waitFor(() => expect(toast.error).toHaveBeenCalled());
  render(toast.error.mock.calls[0]?.[1].description);
  expect(screen.getByText(/Cafe.*Failed — reload and review/)).toBeInTheDocument();
});

it("closes the confirmation without categorizing when dismissed", async () => {
  const { user } = setup();
  await user.click(screen.getByRole("checkbox", { name: "Select Cafe, 2026-10-18" }));
  await user.click(screen.getByRole("button", { name: "Categorize selected" }));
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(api.applyFinanceCategorizations).not.toHaveBeenCalled();
});

function SelectAllHarness({
  transactions,
  disabled = false,
}: {
  transactions: FinanceTransaction[];
  disabled?: boolean;
}) {
  const selection = useFinanceBulkSelection(transactions, disabled);
  return (
    <>
      <button type="button" onClick={selection.selectAll}>
        Select all
      </button>
      <output aria-label="Selected count">{selection.selected.length}</output>
    </>
  );
}
it.each([
  ["selects every record", records, false, "2"],
  ["does not select when locked", records, true, "0"],
  [
    "does not select past the limit",
    Array.from({ length: 101 }, (_, i) => ({ ...records[0], id: `t-${i}` })),
    false,
    "0",
  ],
])("select all %s", async (_name, transactions, disabled, count) => {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <SelectAllHarness transactions={transactions} disabled={disabled} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Select all" }));
  expect(screen.getByLabelText("Selected count")).toHaveTextContent(count);
});

it("preserves a partial selection when canceling with the keyboard or button and restores focus", async () => {
  const { user } = setup();
  const page = screen.getByRole("checkbox", { name: "Select this page" });
  const trigger = screen.getByRole("button", { name: "Categorize selected" });
  await user.click(page);
  await user.click(page);
  expect(trigger).toBeDisabled();
  await user.click(page);
  await user.click(screen.getByRole("checkbox", { name: "Select Market, 2026-10-18" }));
  expect(page).toBePartiallyChecked();
  for (const cancel of ["keyboard", "button"]) {
    await user.click(trigger);
    const selected = screen.getByRole("list", { name: "Selected transactions" });
    expect(selected).toHaveTextContent("Cafe");
    expect(selected).not.toHaveTextContent("Market");
    if (cancel === "keyboard") await user.keyboard("{Escape}");
    else await user.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(page).toBePartiallyChecked();
  }
  expect(api.applyFinanceCategorizations).not.toHaveBeenCalled();
});

it("reports failed bulk outcomes separately from successful rows", async () => {
  const { user } = setup();
  api.applyFinanceCategorizations.mockResolvedValue([
    {
      transactionId: records[1].id,
      status: "failed",
      applied: false,
      error: { code: "validation_error" },
    },
    { transactionId: records[0].id, status: "applied", applied: true, error: null },
  ]);
  await user.click(screen.getByRole("checkbox", { name: "Select this page" }));
  await confirm(user);
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(
      "1 of 2 transactions categorized",
      expect.objectContaining({ id: "bulk-toast" }),
    ),
  );
  expect(screen.queryByText("1 of 2 transactions categorized")).toBeNull();
  render(toast.error.mock.calls[0]?.[1].description);
  expect(screen.getByText(/Cafe.*Applied/)).toBeVisible();
  expect(screen.getByText(/Market.*Failed.*reload/)).toBeVisible();
  expect(toast.success).not.toHaveBeenCalled();
});

it("confirms every selected row before announcing success for a full page", async () => {
  const { user } = setup();
  api.applyFinanceCategorizations.mockResolvedValue(
    records.map(({ id }) => ({ transactionId: id, status: "applied", applied: true, error: null })),
  );
  await user.click(screen.getByRole("checkbox", { name: "Select this page" }));
  await confirm(user);
  await waitFor(() =>
    expect(toast.success).toHaveBeenCalledWith(
      "2 transactions categorized",
      expect.objectContaining({ id: "bulk-toast" }),
    ),
  );
  expect(screen.queryByText("2 transactions categorized")).toBeNull();
  expect(screen.getByRole("checkbox", { name: "Select this page" })).not.toBeChecked();
});
