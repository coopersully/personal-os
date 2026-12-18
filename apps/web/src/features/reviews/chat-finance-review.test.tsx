// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import type { AgentAccessWorkItem } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ChatFinanceReview } from "./chat-finance-review";

const mocks = vi.hoisted(() => ({
  getFinanceReviewQueue: vi.fn(),
  listFinanceAccounts: vi.fn(),
  getFinanceCategories: vi.fn(),
  getFinanceTransaction: vi.fn(),
  readFinanceProviderTransactionEvidence: vi.fn(),
  resolveFinanceReview: vi.fn(),
  getFinanceInbox: vi.fn(),
  getFinanceReviewHistoryItem: vi.fn(),
  answerFinanceReview: vi.fn(),
}));
vi.mock("@/api", () => ({ api: mocks }));
const tx = {
  id: "t",
  accountId: "a",
  merchant: "Credit union",
  date: "2026-11-15",
  amount: 120,
  currencyCode: null,
  direction: "transfer",
  updatedAt: "revision-4",
};
const evidence = {
  coverage: "complete",
  reason: "exhausted",
  entries: [
    {
      status: "found",
      accountId: "a",
      transactionId: "t",
      transactionRevision: "4",
      date: tx.date,
      currencyCode: "USD",
      normalizedAmount: 120,
      sourceAmount: -120,
      economicDirection: "inflow",
    },
  ],
};
function setup(legacy = true) {
  const changed = vi.fn(async () => {});
  const item = {
    id: "finance-review:r",
    domain: "finances",
    title: "Check transfer",
    updatedAt: "now",
    action: { to: legacy ? "/finances/review/legacy?item=r" : "/finances/review?item=r" },
  } as AgentAccessWorkItem;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ChatFinanceReview item={item} disabled={false} userId="user" onChanged={changed} />
    </QueryClientProvider>,
  );
  return changed;
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.getFinanceReviewQueue.mockResolvedValue([
    { id: "r", reason: "possible_transfer", transaction: tx, status: "open" },
  ]);
  mocks.listFinanceAccounts.mockResolvedValue({ accounts: [{ id: "a", name: "Checking" }] });
  mocks.getFinanceCategories.mockResolvedValue([
    { name: "Transfers", id: "transfer", slug: "transfers" },
    { name: "Food", id: "food" },
  ]);
  mocks.readFinanceProviderTransactionEvidence.mockResolvedValue(evidence);
  mocks.getFinanceTransaction.mockResolvedValue({
    outcome: "completed",
    data: { ...tx, version: 4 },
  });
  mocks.resolveFinanceReview.mockResolvedValue({ applied: true, transaction: tx });
});
const click = async (name: string) => fireEvent.click(await screen.findByRole("button", { name }));
it("confirms the specific transfer inline and never requests a manual sign", async () => {
  const changed = setup();
  expect(await screen.findByText("Money in")).toBeVisible();
  expect(screen.getByText("Checking")).toBeVisible();
  expect(screen.getByText("$120.00")).toBeVisible();
  expect(mocks.getFinanceReviewQueue).toHaveBeenCalledWith(1, "r");
  expect(screen.queryByRole("button", { name: /^(Later|Review)$/ })).toBeNull();
  expect(screen.queryByRole("dialog")).toBeNull();
  await click("Yes");
  await waitFor(() => expect(changed).toHaveBeenCalledOnce());
  expect(mocks.resolveFinanceReview).toHaveBeenCalledWith("r", {
    action: "confirm_transfer",
    expectedTransactionUpdatedAt: tx.updatedAt,
    learnMerchant: "never",
    rationale: null,
  });
});
it("only reports missing currency once the source read finishes", async () => {
  let finish!: (value: typeof evidence) => void;
  mocks.readFinanceProviderTransactionEvidence.mockReturnValueOnce(
    new Promise<typeof evidence>((resolve) => {
      finish = resolve;
    }),
  );
  setup();
  expect(await screen.findByText("Checking direction…")).toBeVisible();
  expect(screen.queryByText(/Currency unknown/)).toBeNull();
  expect(screen.getByRole("button", { name: "Yes" })).toBeDisabled();
  finish(evidence);
  expect(await screen.findByText("$120.00")).toBeVisible();
  expect(screen.getByText("Money in")).toBeVisible();
});
it("keeps No reversible and blocks an unverified category change until a successful retry", async () => {
  mocks.readFinanceProviderTransactionEvidence.mockRejectedValueOnce(Error("offline"));
  mocks.resolveFinanceReview.mockResolvedValue({
    applied: true,
    transaction: { ...tx, direction: "income", categoryId: "food" },
  });
  const changed = setup();
  expect(await screen.findByText(/Currency unknown/)).toBeVisible();
  await click("No");
  expect(screen.queryByRole("option", { name: "Transfers" })).toBeNull();
  await click("Back");
  expect(mocks.resolveFinanceReview).not.toHaveBeenCalled();
  await click("No");
  await screen.findByRole("option", { name: "Food" });
  fireEvent.change(screen.getByRole("combobox", { name: "Category" }), {
    target: { value: "food" },
  });
  expect(screen.getByRole("button", { name: "Save category" })).toBeDisabled();
  expect(screen.queryByRole("combobox", { name: "Money direction" })).toBeNull();
  await click("Retry");
  await screen.findByText("Money in");
  await click("Save category");
  await waitFor(() => expect(changed).toHaveBeenCalledOnce());
  expect(mocks.resolveFinanceReview).toHaveBeenCalledWith(
    "r",
    expect.objectContaining({
      action: "recategorize",
      nonTransferDirection: "income",
      categoryId: "food",
      expectedTransactionUpdatedAt: tx.updatedAt,
    }),
  );
});
it("uses recorded direction immediately and never advances on a deferred write", async () => {
  mocks.getFinanceReviewQueue.mockResolvedValue([
    {
      id: "r",
      reason: "possible_transfer",
      transaction: { ...tx, providerDirection: "expense", currencyCode: "USD" },
    },
  ]);
  mocks.resolveFinanceReview.mockResolvedValue({ deferred: true });
  const changed = setup();
  await screen.findByText("Money out");
  expect(mocks.readFinanceProviderTransactionEvidence).not.toHaveBeenCalled();
  await click("Yes");
  await waitFor(() => expect(mocks.resolveFinanceReview).toHaveBeenCalledOnce());
  await waitFor(() => expect(screen.getByRole("button", { name: "Yes" })).toBeEnabled());
  expect(changed).not.toHaveBeenCalled();
});
it("answers an inbox category question with both current revisions", async () => {
  mocks.getFinanceReviewHistoryItem.mockResolvedValueOnce({
    id: "r",
    status: "open",
    economicEventId: "event",
    reason: "category_ambiguity",
    context: { ...tx, revision: "4", direction: "expense", accountName: "Checking" },
    transactionId: "t",
    revision: "12",
  });
  mocks.answerFinanceReview.mockRejectedValue(Error("Response lost"));
  mocks.getFinanceReviewHistoryItem.mockResolvedValue({
    status: "resolved",
    resolution: { answer: "Use Food", type: "confirm_classification", categoryId: "food" },
  });

  const changed = setup(false);
  await screen.findByRole("option", { name: "Food" });
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "food" } });
  await click("Save category");
  await waitFor(() => expect(changed).toHaveBeenCalledOnce());
  expect(mocks.getFinanceInbox).not.toHaveBeenCalled();
  expect(mocks.getFinanceReviewHistoryItem.mock.calls).toEqual([["r"], ["r"]]);
  expect(mocks.answerFinanceReview).toHaveBeenCalledWith(
    "r",
    expect.objectContaining({
      expectedTransactionRevision: "4",
      expectedRevision: "12",
      resolution: { type: "confirm_classification", categoryId: "food" },
    }),
  );
});

it.each(["single", "split", "reimbursable"])(
  "distinguishes a %s allocation before offering a transfer change",
  async (kind) => {
    const allocation = {
      categoryId: "food",
      amount: tx.amount,
      state: "active",
      treatment: kind === "reimbursable" ? kind : "personal",
    };
    const transaction = {
      ...tx,
      categoryId: "food",
      providerDirection: "expense",
      currencyCode: "USD",
      allocations:
        kind === "split"
          ? [
              { ...allocation, amount: 60 },
              { ...allocation, amount: 60 },
            ]
          : [allocation],
    };
    mocks.getFinanceReviewQueue.mockResolvedValue([
      { id: "r", reason: "possible_transfer", transaction },
    ]);
    setup();
    if (kind === "single") {
      await screen.findByText("Between your accounts?");
      expect(screen.getByRole("button", { name: "Yes" })).toBeEnabled();
      await click("No");
      expect(await screen.findByRole("combobox", { name: "Category" })).toBeVisible();
    } else {
      expect(await screen.findByText(/Keep breakdown/)).toBeVisible();
      expect(screen.getByRole("button", { name: "Save note" })).toBeDisabled();
      mocks.getFinanceReviewHistoryItem
        .mockResolvedValueOnce({
          id: "r",
          status: "open",
          transactionId: "t",
          revision: "3",
          context: { ...tx, revision: "4" },
        })
        .mockResolvedValueOnce({
          status: "open",
          resolution: { answer: "Keep split", type: "clarify", clarification: "Keep split" },
        });
      fireEvent.change(screen.getByRole("textbox", { name: "Transaction note" }), {
        target: { value: "Keep split" },
      });
      await click("Save note");
      await waitFor(() =>
        expect(mocks.answerFinanceReview).toHaveBeenCalledWith(
          "r",
          expect.objectContaining({
            expectedTransactionRevision: "4",
            expectedRevision: "3",
            resolution: { type: "clarify", clarification: "Keep split" },
          }),
        ),
      );

      expect(screen.queryByRole("button", { name: "Yes" })).toBeNull();
    }
    expect(mocks.resolveFinanceReview).not.toHaveBeenCalled();
  },
);

it.each([
  { id: "different" },
  { archived: true },
  { economicEventId: null },
  { status: "resolved" },
  { status: "unknown" },
])("refuses an unavailable inbox decision %o and reloads only its ID", async (change) => {
  const row = {
    id: "r",
    economicEventId: "event",
    status: "deferred",
    reason: "category_ambiguity",
    context: { ...tx, direction: "income", revision: "4", accountName: "Checking" },
    transactionId: "t",
    revision: "12",
  };
  mocks.getFinanceReviewHistoryItem
    .mockResolvedValueOnce({ ...row, ...change })
    .mockResolvedValueOnce(row);
  setup(false);
  await screen.findByRole("button", { name: "Refresh" });
  expect(screen.queryByRole("combobox")).toBeNull();
  await click("Refresh");
  expect(await screen.findByText("Money in")).toBeVisible();
  expect(await screen.findByRole("combobox")).toBeVisible();
  expect(mocks.getFinanceReviewHistoryItem.mock.calls).toEqual([["r"], ["r"]]);
  expect(mocks.getFinanceInbox).not.toHaveBeenCalled();
  expect(mocks.answerFinanceReview).not.toHaveBeenCalled();
});

it("recovers an unavailable category list without exposing a transfer action", async () => {
  mocks.getFinanceReviewQueue.mockResolvedValue([
    {
      id: "r",
      status: "open",
      reason: "low_confidence",
      transaction: { ...tx, direction: "expense", currencyCode: "USD" },
    },
  ]);
  mocks.getFinanceCategories.mockRejectedValueOnce(Error("offline"));
  setup();
  await click("Retry categories");
  expect(await screen.findByRole("option", { name: "Food" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Yes" })).toBeNull();
  expect(mocks.resolveFinanceReview).not.toHaveBeenCalled();
});

it("keeps an unrelated review in context mode even with a saved category", async () => {
  mocks.getFinanceReviewQueue.mockResolvedValue([
    {
      id: "r",
      status: "open",
      reason: "possible_duplicate",
      transaction: { ...tx, categoryId: "food", category: "Food" },
    },
  ]);
  setup();
  expect(await screen.findByText(/Add context · possible duplicate/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Yes" })).toBeNull();
  expect(screen.getByRole("button", { name: "Save note" })).toBeDisabled();
  expect(mocks.resolveFinanceReview).not.toHaveBeenCalled();
});

it.each([true, false])(
  "checks the exact answer after accepting a suggested category (confirmed %s)",
  async (confirmed) => {
    const proposal = {
      type: "confirm_classification",
      categoryId: "406a11cf-0fa5-4b38-85fd-02aadf91b725",
    };
    mocks.getFinanceCategories.mockResolvedValueOnce([{ id: proposal.categoryId, name: "Food" }]);
    mocks.getFinanceReviewHistoryItem
      .mockResolvedValueOnce({
        id: "r",
        status: "open",
        reason: "category_ambiguity",
        economicEventId: "event",
        transactionId: "t",
        revision: "7",
        proposedResolution: proposal,
        context: {
          ...tx,
          pending: true,
          revision: "5",
          accountName: "Checking",
          currencyCode: "USD",
        },
      })
      .mockResolvedValueOnce({
        id: "r",
        status: "resolved",
        resolution: { ...proposal, answer: confirmed ? "Use Food" : "Decline category" },
      });
    const changed = setup(false);
    expect(await screen.findByText("Use Food?")).toBeVisible();
    expect(screen.getByText(/Pending/)).toBeVisible();
    expect(screen.getByText("Transfer")).toBeVisible();
    await click("Yes");
    await waitFor(() => expect(mocks.getFinanceReviewHistoryItem).toHaveBeenCalledTimes(2));
    expect(mocks.answerFinanceReview).toHaveBeenCalledExactlyOnceWith(
      "r",
      expect.objectContaining({
        resolution: proposal,
        expectedRevision: "7",
        expectedTransactionRevision: "5",
      }),
    );
    await waitFor(() => expect(screen.getByRole("button", { name: "Yes" })).toBeEnabled());
    expect(changed).toHaveBeenCalledTimes(confirmed ? 1 : 0);
  },
);
it("recovers from a retired legacy record with a bounded refresh", async () => {
  mocks.getFinanceReviewQueue.mockResolvedValueOnce([
    { id: "r", status: "resolved", transaction: tx },
  ]);
  setup();
  await click("Refresh");
  expect(await screen.findByText("Between your accounts?")).toBeVisible();
  expect(mocks.getFinanceReviewQueue.mock.calls).toEqual([
    [1, "r"],
    [1, "r"],
  ]);
});
it.each([
  { archived: true },
  { transactionId: "other" },
  { status: "resolved" },
  { revision: null },
  { context: { ...tx, revision: "5", amount: 99 } },
])("never attaches a note to a changed transaction %j", async (change) => {
  mocks.getFinanceReviewQueue.mockResolvedValue([
    { id: "r", status: "open", reason: "possible_duplicate", transaction: tx },
  ]);
  mocks.getFinanceReviewHistoryItem.mockResolvedValue({
    id: "r",
    transactionId: "t",
    status: "open",
    revision: "6",
    context: { ...tx, revision: "4" },
    ...change,
  });
  const changed = setup();
  fireEvent.change(await screen.findByRole("textbox", { name: "Transaction note" }), {
    target: { value: "Check both charges" },
  });
  await click("Save note");
  await waitFor(() => expect(mocks.getFinanceReviewHistoryItem).toHaveBeenCalledOnce());
  await waitFor(() => expect(screen.getByRole("button", { name: "Save note" })).toBeEnabled());
  expect(mocks.answerFinanceReview).not.toHaveBeenCalled();
  expect(changed).not.toHaveBeenCalled();
});

it("asks for plain context on an unprompted inbox review and saves the note", async () => {
  mocks.getFinanceReviewHistoryItem.mockResolvedValueOnce({
    id: "r",
    status: "deferred",
    economicEventId: "event",
    reason: "unusual_amount",
    prompt: null,
    context: { ...tx, currencyCode: "EUR", revision: "4", direction: "expense" },
    transactionId: "t",
    revision: "12",
  });
  mocks.answerFinanceReview.mockResolvedValue({});
  mocks.getFinanceReviewHistoryItem.mockResolvedValue({
    status: "open",
    resolution: { answer: "Team dinner", type: "clarify", clarification: "Team dinner" },
  });
  const changed = setup(false);
  expect(await screen.findByText("Add context")).toBeVisible();
  expect(screen.getByText("€120.00")).toBeVisible();
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Team dinner" } });
  await click("Save note");
  await waitFor(() => expect(changed).toHaveBeenCalledOnce());
  expect(mocks.answerFinanceReview).toHaveBeenCalledWith(
    "r",
    expect.objectContaining({ resolution: { type: "clarify", clarification: "Team dinner" } }),
  );
});
