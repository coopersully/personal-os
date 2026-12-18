import { type Action, toast } from "sonner";
// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { screen, render as testingRender, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { FinanceLinkedTransaction, FinanceTransactionControls } from "./transaction-controls.js";

const workspaceReadiness = vi.hoisted(() => vi.fn());
vi.mock("./use-finance-workspace-readiness", () => ({
  useFinanceWorkspaceReadiness: workspaceReadiness,
}));

const api = vi.hoisted(() => ({
  getFinanceTransaction: vi.fn(),
  getWorkspaceSettings: vi
    .fn()
    .mockResolvedValue({ workspace: "finances", revision: 1, preferences: {} }),
  updateWorkspaceSettings: vi.fn().mockImplementation(async (_workspace, input) => ({
    workspace: "finances",
    revision: input.expectedRevision + 1,
    preferences: input.preferences,
  })),
}));
beforeEach(() => {
  workspaceReadiness.mockReturnValue({
    manualCreationVisible: true,
    readiness: { workspaceAccessible: true },
    isPending: false,
    isError: false,
    error: null,
    reload: vi.fn(),
  });
});
function render(ui: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  client.setQueryData(["me"], { id: "owner" });
  return testingRender(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}
vi.mock("../../api.js", () => ({ api, errorMessage: (error: Error) => error.message }));
function CurrentLocation() {
  return <output aria-label="Location">{useLocation().search}</output>;
}
it("applies transaction filters from the header and clears only filter parameters", async () => {
  const user = userEvent.setup();
  render(
    <MemoryRouter initialEntries={["/finances/transactions?transactionId=source&sortBy=amount"]}>
      <FinanceTransactionControls accounts={[]} categories={[]} />
      <CurrentLocation />
    </MemoryRouter>,
  );
  expect(screen.queryByLabelText("Search")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Filters" }));
  await user.type(screen.getByLabelText("Search"), "groceries");
  await user.selectOptions(screen.getByLabelText("Review"), "resolved");
  await user.selectOptions(screen.getByLabelText("Posting state"), "posted");
  await user.selectOptions(screen.getByLabelText("Money"), "out");
  await user.type(screen.getByLabelText("At least"), "20");
  await user.selectOptions(screen.getByLabelText("Notes"), "true");
  expect(screen.getByLabelText("Location")).toHaveTextContent("transactionId=source");
  await user.click(screen.getByRole("button", { name: "Apply filters" }));
  expect(screen.getByLabelText("Location")).toHaveTextContent("search=groceries");
  expect(screen.getByLabelText("Location")).toHaveTextContent("reviewState=resolved");
  expect(screen.getByLabelText("Location")).not.toHaveTextContent("review=resolved");
  expect(screen.getByLabelText("Location")).not.toHaveTextContent("transactionId");
  expect(screen.getByLabelText("Location")).toHaveTextContent("flow=out");
  expect(screen.getByLabelText("Location")).toHaveTextContent("minAmount=20");
  expect(screen.getByLabelText("Location")).toHaveTextContent("hasNotes=true");
  expect(screen.getByRole("button", { name: "Filters (6 active)" })).toHaveTextContent("6");
  await user.click(screen.getByRole("button", { name: "Filters (6 active)" }));
  expect(screen.getByLabelText("At least")).toHaveValue(20);
  expect(screen.getByLabelText("Search")).toHaveValue("groceries");
  expect(screen.getByLabelText("Review")).toHaveValue("resolved");
  await user.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(screen.getByLabelText("Location")).toHaveTextContent("?sortBy=amount");
  expect(screen.getByRole("button", { name: "Filters" })).toHaveAttribute(
    "data-filter-active",
    "false",
  );
});
it("shows and preserves linked restrictions until removed, and blocks a reversed range", async () => {
  const user = userEvent.setup();
  const id = "6f9619ff-8b86-4d01-b42d-00cf4fc964ff";
  render(
    <MemoryRouter
      initialEntries={[
        "/finances/transactions?view=cards&accountIds=" +
          id +
          "&categoryIds=" +
          id +
          "&merchantIds=" +
          id +
          "&uncategorized=true&hasNotes=false",
      ]}
    >
      <FinanceTransactionControls accounts={[]} categories={[]} />
      <CurrentLocation />
    </MemoryRouter>,
  );
  await user.click(screen.getByRole("button", { name: "Filters (5 active)" }));
  expect(screen.getByLabelText("Linked accounts")).toHaveValue(id);
  await user.selectOptions(screen.getByLabelText("Linked merchants"), "");
  await user.type(screen.getByLabelText("At least"), "10");
  await user.type(screen.getByLabelText("At most"), "5");
  await user.click(screen.getByRole("button", { name: "Apply filters" }));
  expect(screen.getByLabelText("At most")).toBeInvalid();
  await user.type(screen.getByLabelText("At most"), "0");
  await user.click(screen.getByRole("button", { name: "Apply filters" }));
  expect(screen.getByLabelText("Location")).not.toHaveTextContent("merchantIds");
  expect(screen.getByLabelText("Location")).toHaveTextContent("uncategorized=true");
  await user.click(screen.getByRole("button", { name: "Filters (6 active)" }));
  await user.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(screen.getByLabelText("Location")).toHaveTextContent(/^\?view=cards$/);
});

it("exposes mutually exclusive sort choices in the header", async () => {
  const onSort = vi.fn();
  render(
    <MemoryRouter>
      <FinanceTransactionControls accounts={[]} categories={[]} sort="date:desc" onSort={onSort} />
    </MemoryRouter>,
  );
  await userEvent.click(screen.getByRole("button", { name: "Sort transactions" }));
  expect(screen.getByRole("menuitemradio", { name: "Newest first" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await userEvent.click(screen.getByRole("menuitemradio", { name: "Highest amount" }));
  expect(onSort).toHaveBeenCalledWith("amount:desc");
});

it("loads the exact source record and never presents a failed envelope as transaction data", async () => {
  api.getFinanceTransaction
    .mockResolvedValueOnce({
      outcome: "failed",
      communication: { headline: "Source is no longer available" },
    })
    .mockResolvedValueOnce({
      outcome: "completed",
      data: {
        id: "source",
        merchant: "Market",
        amount: 24,
        date: "2026-09-03",
        category: null,
        direction: "expense",
        pending: false,
      },
    });
  const onBreakdown = vi.fn();
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <FinanceLinkedTransaction id="source" onBreakdown={onBreakdown} onCategorize={vi.fn()} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(await screen.findByText("Couldn’t load this material.")).toBeVisible();
  expect(screen.queryByRole("region", { name: "Source transaction" })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByText("Market")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "View breakdown" }));
  await waitFor(() =>
    expect(onBreakdown).toHaveBeenCalledWith(expect.objectContaining({ id: "source" })),
  );
  expect(api.getFinanceTransaction).toHaveBeenLastCalledWith("source");
});

it("retains a pending source and its original merchant through a failed background refresh", async () => {
  const record = {
    id: "cached-source",
    merchant: "Market",
    rawMerchant: "MARKET 123 POS",
    amount: 24,
    date: "2026-09-03",
    category: "Groceries",
    direction: "expense",
    pending: true,
  };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const envelope = { outcome: "completed", data: record };
  client.setQueryData(["finance-transaction", "cached-source"], envelope);
  api.getFinanceTransaction
    .mockRejectedValueOnce(new Error("private upstream failure"))
    .mockResolvedValue(envelope);
  const onCategorize = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <FinanceLinkedTransaction
          id="cached-source"
          onBreakdown={vi.fn()}
          onCategorize={onCategorize}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(toast.error).toHaveBeenCalled());
  expect(screen.queryByText(/Showing the last available update/)).not.toBeInTheDocument();
  expect(screen.getByText("Pending")).toBeVisible();
  expect(screen.getByText(/MARKET 123 POS/)).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Categorize" }));
  expect(onCategorize).toHaveBeenCalledWith(record);
  const retryAction = vi.mocked(toast.error).mock.calls.at(-1)?.[1]?.action as Action;
  retryAction.onClick({} as Parameters<Action["onClick"]>[0]);
  await waitFor(() =>
    expect(screen.queryByText(/Showing the last available update/)).not.toBeInTheDocument(),
  );
});

it("switches views without clearing filters and groups transaction creation actions", async () => {
  const user = userEvent.setup();
  const onImport = vi.fn();
  const onAddCategory = vi.fn();
  render(
    <MemoryRouter initialEntries={["/finances/transactions?categoryId=travel"]}>
      <FinanceTransactionControls
        accounts={[]}
        categories={[]}
        onImport={onImport}
        onAddCategory={onAddCategory}
      />
      <CurrentLocation />
    </MemoryRouter>,
  );
  await user.click(screen.getByRole("button", { name: "Transaction view: Table" }));
  await user.click(screen.getByRole("menuitemradio", { name: "Cards" }));
  expect(screen.getByLabelText("Location")).toHaveTextContent("categoryId=travel&view=cards");
  await waitFor(() =>
    expect(api.updateWorkspaceSettings).toHaveBeenCalledWith("finances", {
      expectedRevision: 1,
      preferences: { financeTransactionView: "cards" },
    }),
  );
  expect(
    screen.getByRole("button", { name: "Add in Transactions" }).closest(".floating-action-region"),
  ).toHaveAttribute("data-align", "end");
  await user.click(screen.getByRole("button", { name: "Add in Transactions" }));
  expect(screen.getByRole("menuitem", { name: "Add transaction" })).toHaveAttribute(
    "href",
    "/finances/transactions?categoryId=travel&view=cards#finance-add-transaction",
  );
  await user.click(screen.getByRole("menuitem", { name: "Add category" }));
  expect(onAddCategory).toHaveBeenCalledOnce();
  await user.click(screen.getByRole("button", { name: "Add in Transactions" }));
  await user.click(screen.getByRole("menuitem", { name: "Import transactions" }));
  expect(onImport).toHaveBeenCalledOnce();
});

it("groups transactions without clearing the selected view or filters", async () => {
  const user = userEvent.setup();
  render(
    <MemoryRouter initialEntries={["/finances/transactions?view=cards&categoryId=travel"]}>
      <FinanceTransactionControls accounts={[]} categories={[]} />
      <CurrentLocation />
    </MemoryRouter>,
  );
  await user.click(screen.getByRole("button", { name: "Display transactions" }));
  expect(screen.getByRole("menuitemradio", { name: "None" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await user.click(screen.getByRole("menuitemradio", { name: "Posting state" }));
  expect(screen.getByLabelText("Location")).toHaveTextContent(
    "view=cards&categoryId=travel&group=posting",
  );
  await waitFor(() =>
    expect(api.updateWorkspaceSettings).toHaveBeenCalledWith("finances", {
      expectedRevision: 1,
      preferences: { financeTransactionGroup: "posting" },
    }),
  );
});

it("restores saved view and grouping and saves an explicit ungrouped choice", async () => {
  api.getWorkspaceSettings.mockResolvedValue({
    workspace: "finances",
    revision: 7,
    preferences: { financeTransactionView: "cards", financeTransactionGroup: "date" },
  });
  render(
    <MemoryRouter initialEntries={["/finances/transactions"]}>
      <FinanceTransactionControls accounts={[]} categories={[]} />
      <CurrentLocation />
    </MemoryRouter>,
  );
  expect(await screen.findByRole("button", { name: "Transaction view: Cards" })).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Display transactions" }));
  expect(screen.getByRole("menuitemradio", { name: "Date" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await userEvent.click(screen.getByRole("menuitemradio", { name: "None" }));
  expect(screen.getByLabelText("Location")).toHaveTextContent("group=none");
  await waitFor(() =>
    expect(api.updateWorkspaceSettings).toHaveBeenCalledWith("finances", {
      expectedRevision: 7,
      preferences: { financeTransactionGroup: "none" },
    }),
  );
});

it.each([null, "GENERAL_MERCHANDISE"])(
  "resolves the linked source category ID before legacy text %s without changing its native amount",
  async (category) => {
    api.getFinanceTransaction.mockResolvedValue({
      outcome: "completed",
      data: {
        id: "source",
        merchant: "Canonical source",
        currencyCode: "EUR",
        amount: 24,
        date: "2026-09-03",
        categoryId: "food",
        category,
        direction: "expense",
        pending: false,
      },
    });
    render(
      <MemoryRouter>
        <FinanceLinkedTransaction
          id="source"
          categories={[
            {
              id: "food",
              name: "Meals & groceries",
              color: null,
              group: "Spending",
              isSystem: false,
              slug: "food",
            },
          ]}
          categoryReadState="ready"
          onBreakdown={vi.fn()}
          onCategorize={vi.fn()}
        />
      </MemoryRouter>,
    );
    expect(await screen.findByText("Meals & groceries")).toBeVisible();
    expect(screen.queryByText("Shopping")).not.toBeInTheDocument();
    expect(screen.getByText(/€24.00/)).toBeVisible();
  },
);
it("keeps a linked source with loading taxonomy distinct from uncategorized", async () => {
  api.getFinanceTransaction.mockResolvedValue({
    outcome: "completed",
    data: {
      id: "source",
      merchant: "Canonical source",
      amount: 24,
      date: "2026-09-03",
      categoryId: "food",
      category: null,
      direction: "expense",
      pending: false,
    },
  });
  render(
    <MemoryRouter>
      <FinanceLinkedTransaction
        id="source"
        categoryReadState="loading"
        onBreakdown={vi.fn()}
        onCategorize={vi.fn()}
      />
    </MemoryRouter>,
  );
  expect(await screen.findByText("Loading category…")).toBeVisible();
  expect(screen.queryByText("Uncategorized")).not.toBeInTheDocument();
});

vi.spyOn(toast, "error");

it("orders the desktop Account filter by display name like the filter dialog", async () => {
  vi.stubGlobal("webkit", { messageHandlers: { nohmiGlass: { postMessage: vi.fn() } } });
  try {
    const user = userEvent.setup();
    const accounts = [
      { id: "savings", name: "savings" },
      { id: "checking", name: "Checking" },
      { id: "brokerage", name: "Brokerage" },
    ] as never;
    render(
      <MemoryRouter initialEntries={["/finances/transactions"]}>
        <FinanceTransactionControls accounts={accounts} categories={[]} />
      </MemoryRouter>,
    );
    await user.click(screen.getByRole("button", { name: "Account: All accounts" }));
    expect(screen.getAllByRole("option").map((option) => option.textContent?.trim())).toEqual([
      "All accounts",
      "Brokerage",
      "Checking",
      "savings",
    ]);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("keeps desktop transaction search independent from filters and clears stale details", async () => {
  vi.stubGlobal("webkit", { messageHandlers: { nohmiGlass: { postMessage: vi.fn() } } });
  try {
    const user = userEvent.setup();
    render(
      <MemoryRouter
        initialEntries={[
          "/finances/transactions?transactionId=source&sortBy=amount&pending=posted",
        ]}
      >
        <FinanceTransactionControls accounts={[]} categories={[]} />
        <CurrentLocation />
      </MemoryRouter>,
    );
    await user.click(screen.getByRole("button", { name: "Search transactions" }));
    const input = screen.getByRole("textbox", { name: "Search transactions" });
    const location = screen.getByLabelText("Location");
    await user.type(input, "groceries");
    await waitFor(() => expect(location).toHaveTextContent("search=groceries"));
    expect(location).not.toHaveTextContent("transactionId");
    expect(location).toHaveTextContent("pending=posted");
    await user.click(screen.getByRole("button", { name: "Posting state: Posted" }));
    expect(screen.queryByLabelText("Search")).not.toBeInTheDocument();
    await user.click(screen.getByRole("option", { name: "Pending and posted" }));
    expect(location).toHaveTextContent("?sortBy=amount&search=groceries");
    await user.clear(input);
    await waitFor(() => expect(location).not.toHaveTextContent("search="));
    await user.click(screen.getByRole("button", { name: "From" }));
    const date = screen.getByRole("combobox", { name: "Search From" });
    expect(date).toHaveFocus();
    await user.type(date, "yesterday{Enter}");
    expect(location).toHaveTextContent(/from=\d{4}-\d{2}-\d{2}/);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("carries a legacy review address into the filter form and retires it on apply", async () => {
  const user = userEvent.setup();
  render(
    <MemoryRouter initialEntries={["/finances/transactions?review=needs_review&sortBy=amount"]}>
      <FinanceTransactionControls accounts={[]} categories={[]} />
      <CurrentLocation />
    </MemoryRouter>,
  );
  await user.click(screen.getByRole("button", { name: "Filters (1 active)" }));
  expect(screen.getByLabelText("Review")).toHaveValue("needs_review");
  await user.click(screen.getByRole("button", { name: "Apply filters" }));
  const location = screen.getByLabelText("Location");
  expect(location).toHaveTextContent("reviewState=needs_review");
  expect(location).not.toHaveTextContent(/(^|[?&])review=/);
});

it("clears a legacy review address with the other filters", async () => {
  const user = userEvent.setup();
  render(
    <MemoryRouter initialEntries={["/finances/transactions?review=resolved&sortBy=amount"]}>
      <FinanceTransactionControls accounts={[]} categories={[]} />
      <CurrentLocation />
    </MemoryRouter>,
  );
  await user.click(screen.getByRole("button", { name: "Filters (1 active)" }));
  expect(screen.getByLabelText("Review")).toHaveValue("resolved");
  await user.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(screen.getByLabelText("Location")).toHaveTextContent(/^\?sortBy=amount$/);
});

it("defaults the sort menu to newest first when no sort is chosen", async () => {
  render(
    <MemoryRouter>
      <FinanceTransactionControls accounts={[]} categories={[]} onSort={vi.fn()} />
    </MemoryRouter>,
  );
  await userEvent.click(screen.getByRole("button", { name: "Sort transactions" }));
  expect(screen.getByRole("menuitemradio", { name: "Newest first" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
});

it("retires a legacy review address when a desktop review filter returns to all", async () => {
  vi.stubGlobal("webkit", { messageHandlers: { nohmiGlass: { postMessage: vi.fn() } } });
  try {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/finances/transactions?review=resolved&sortBy=amount"]}>
        <FinanceTransactionControls
          accounts={[{ id: "acct", name: "Checking" } as never]}
          categories={[{ id: "food", name: "Food" } as never]}
        />
        <CurrentLocation />
      </MemoryRouter>,
    );
    const location = screen.getByLabelText("Location");
    await user.click(screen.getByRole("button", { name: "Review: Reviewed" }));
    await user.click(screen.getByRole("option", { name: "Needs review" }));
    expect(location).toHaveTextContent("reviewState=needs_review");
    expect(location).not.toHaveTextContent(/(^|[?&])review=/);
    await user.click(screen.getByRole("button", { name: "Review: Needs review" }));
    await user.click(screen.getByRole("option", { name: "All review states" }));
    expect(location).toHaveTextContent(/^\?sortBy=amount$/);
  } finally {
    vi.unstubAllGlobals();
  }
});
