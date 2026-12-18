// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import type { AgentAccessWorkItem } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { FinanceDecisionCard } from "./finance-decision-card";

const mocks = vi.hoisted(() => ({
  getFinanceReviewQueue: vi.fn(),
  getFinanceTransaction: vi.fn(),
  listFinanceActionReviews: vi.fn(),
  listFinanceQuestions: vi.fn(),
  getFinanceContextualQuestion: vi.fn(),
  approveFinanceActionReview: vi.fn(),
  dismissFinanceActionReview: vi.fn(),
  getFinanceInbox: vi.fn(),
  resolveFinanceReview: vi.fn(),
  answerFinanceReview: vi.fn(),
  getFinanceCategories: vi.fn(),
}));
vi.mock("@/api", () => ({ api: mocks }));
function setup(reason: string, id = "finance-review:r", to = "/finances/review/legacy?item=r") {
  mocks.getFinanceReviewQueue.mockResolvedValue([
    {
      id: "r",
      reason,
      status: "open",
      transaction: {
        id: "source",
        merchant: "Checking transfer credit",
        date: "2026-11-22",
        amount: 375,
        currencyCode: "USD",
        direction: "income",
        updatedAt: "revision",
        pending: false,
      },
    },
  ]);
  mocks.getFinanceCategories.mockResolvedValue([]);
  const changed = vi.fn(async () => {});
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <FinanceDecisionCard
          item={
            {
              id,
              updatedAt: "today",
              action: { to },
            } as AgentAccessWorkItem
          }
          userId="demo"
          onChanged={changed}
          disabled={false}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return changed;
}
beforeEach(() => vi.resetAllMocks());
it.each(["Accept", "Decline"])(
  "applies %s directly to the displayed transfer review",
  async (label) => {
    mocks.answerFinanceReview.mockResolvedValue({ outcome: "completed" });
    mocks.resolveFinanceReview.mockResolvedValueOnce({
      applied: true,
      transaction: { id: "source", direction: "transfer" },
    });
    const changed = setup("possible_transfer");
    expect(await screen.findByText("Checking transfer credit")).toBeVisible();
    expect(screen.getByText("$375.00")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: label }));
    await waitFor(() => expect(changed).toHaveBeenCalledOnce());
    if (label === "Accept")
      expect(mocks.resolveFinanceReview).toHaveBeenCalledWith(
        "r",
        expect.objectContaining({
          action: "confirm_transfer",
          expectedTransactionUpdatedAt: "revision",
        }),
      );
    else
      expect(mocks.answerFinanceReview).toHaveBeenCalledWith(
        "r",
        expect.objectContaining({
          resolution: { type: "dismiss", rationale: "Declined in review." },
          idempotencyKey: expect.any(String),
        }),
      );
    expect(screen.queryByRole("dialog")).toBeNull();
  },
);
it("opens a category picker when the transaction has no proposal", async () => {
  setup("unknown_merchant");
  await screen.findByText("Which category fits?");
  expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Choose category" }));
  expect(await screen.findByRole("dialog")).toBeVisible();
  expect(await screen.findByRole("button", { name: "Save category" })).toBeDisabled();
  expect(mocks.resolveFinanceReview).not.toHaveBeenCalled();
});

it("saves extra context as a clarification without accepting the proposal", async () => {
  mocks.answerFinanceReview.mockResolvedValue({ outcome: "completed" });
  const changed = setup("possible_transfer");
  await screen.findByText("Mark as a transfer?");
  fireEvent.click(screen.getByRole("button", { name: "Add info" }));
  fireEvent.change(await screen.findByRole("textbox", { name: "Transaction note" }), {
    target: { value: "My own savings account." },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save note" }));
  await waitFor(() => expect(changed).toHaveBeenCalledOnce());
  expect(mocks.answerFinanceReview).toHaveBeenCalledWith(
    "r",
    expect.objectContaining({
      resolution: { type: "clarify", clarification: "My own savings account." },
    }),
  );
  expect(mocks.resolveFinanceReview).not.toHaveBeenCalled();
});

const transaction = {
  id: "9a4492af-017e-447c-8510-46ffba044ed4",
  merchant: "Office shop",
  date: "2026-11-22",
  amount: 20,
  currencyCode: "USD",
  direction: "expense",
};
const financeResult = (data: unknown) => ({ outcome: "completed", data });
it.each(["Accept", "Decline"])(
  "shows the affected transaction and applies %s to an action review",
  async (choice) => {
    mocks.approveFinanceActionReview.mockResolvedValue({ status: "applied" });
    mocks.dismissFinanceActionReview.mockResolvedValue({ status: "dismissed" });
    mocks.listFinanceActionReviews.mockResolvedValue([
      {
        id: "r",
        status: "pending",
        changes: [
          {
            entityType: "transaction",
            entityId: transaction.id,
            summary: "Correct the posting date",
          },
        ],
        sourceRefs: [{ sourceType: "finance_transaction", remoteId: transaction.id }],
        rationale: "Bank correction.",
        assumptions: ["Posted yesterday."],
      },
    ]);
    mocks.getFinanceTransaction.mockResolvedValue(financeResult(transaction));
    const changed = setup("", "finance-action:r", "/finances/review?action=r");
    expect(await screen.findByText("Office shop")).toBeVisible();
    expect(screen.getByText("Correct the posting date")).toBeVisible();
    expect(screen.getByText("Bank correction. Posted yesterday.")).toBeVisible();
    expect(mocks.getFinanceTransaction).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: choice }));
    await waitFor(() => expect(changed).toHaveBeenCalledOnce());
    expect(
      choice === "Accept" ? mocks.approveFinanceActionReview : mocks.dismissFinanceActionReview,
    ).toHaveBeenCalledWith("r");
  },
);
const categoryId = "afa12bb0-a433-4ae4-9302-a94e60207cca";
it.each([
  {
    resolution: {
      type: "update_profile",
      changes: { statement_day: 3, preferred_currency: "USD" },
    },
    title: "Update your finance preferences?",
    detail: "statement day → 3",
    answer: "Accept proposed preferences",
  },
  {
    resolution: { type: "clarify", clarification: "Reimbursed office supplies." },
    title: "Save this note?",
    detail: "Reimbursed office supplies.",
    answer: "Reimbursed office supplies.",
  },
  {
    resolution: { type: "dismiss", rationale: "Duplicate review" },
    title: "Dismiss this review?",
    detail: "Duplicate review",
    answer: "Duplicate review",
  },
  {
    resolution: { type: "classify_transaction", categoryId, meaning: "Office supplies" },
    title: "Use this category?",
    detail: "Business",
    answer: "Business",
  },
  {
    resolution: {
      type: "link_transactions",
      relatedTransactionId: transaction.id,
      relationship: "refund",
    },
    title: "Link these transactions?",
    detail: "Link these entries as a refund.",
    answer: "Link these entries as a refund.",
  },
])("persists the reviewed resolution for $title", async ({ resolution, title, detail, answer }) => {
  mocks.getFinanceInbox.mockResolvedValue(
    financeResult([
      {
        id: "r",
        status: "open",
        proposedResolution: resolution,
        context: { ...transaction, id: "first", merchant: "Original posting" },
      },
    ]),
  );
  mocks.getFinanceTransaction.mockResolvedValue(financeResult(transaction));
  mocks.answerFinanceReview.mockResolvedValue(financeResult({}));
  const changed = setup("", "finance-review:r", "/finances/review?item=r");
  mocks.getFinanceCategories.mockResolvedValue([{ id: categoryId, name: "Business" }]);
  expect(await screen.findByText(title)).toBeVisible();
  expect(screen.getByText(detail)).toBeVisible();
  if (resolution.type === "dismiss")
    expect(screen.queryByRole("button", { name: "Decline" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Accept" }));
  await waitFor(() => expect(changed).toHaveBeenCalledOnce());
  expect(mocks.answerFinanceReview).toHaveBeenCalledWith("r", {
    resolution,
    answer,
    idempotencyKey: expect.any(String),
  });
});
it.each(["action", "contextual"])(
  "shows the context for a %s question without inventing an affirmative choice",
  async (kind) => {
    mocks.getFinanceContextualQuestion.mockResolvedValue({
      state: "available",
      question: { status: "open", prompt: "Was this reimbursed?", transactionId: transaction.id },
    });
    mocks.listFinanceQuestions.mockResolvedValue([
      {
        id: "r",
        prompt: "Was this reimbursed?",
        why: "Receipt mismatch",
        sourceRefs: [
          { sourceType: "finance_transaction", remoteId: transaction.id },
          { sourceType: "note", remoteId: "unrelated" },
        ],
      },
    ]);
    mocks.getFinanceTransaction.mockResolvedValue(financeResult(transaction));
    setup("", "finance-" + kind + ":r", "/finances/review?question=r");
    expect(await screen.findByText("Was this reimbursed?")).toBeVisible();
    expect(screen.getByText("Office shop")).toBeVisible();
    expect(screen.getByRole("button", { name: "Add info" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
  },
);

it.each(["current", "suggested", "split"])(
  "uses the actual %s category state of a legacy transaction",
  async (mode) => {
    mocks.getFinanceReviewQueue.mockResolvedValueOnce([
      {
        id: "r",
        status: "open",
        reason: "unknown_merchant",
        suggestedCategory: { id: categoryId, name: "Business" },
        transaction: {
          ...transaction,
          updatedAt: "current-revision",
          categoryId: mode === "current" ? categoryId : null,
          category: "Supplies",
          allocations:
            mode === "split"
              ? [10, 10].map((amount) => ({
                  categoryId,
                  amount,
                  state: "active",
                  treatment: "personal",
                }))
              : mode === "current"
                ? [
                    {
                      categoryId,
                      amount: transaction.amount,
                      state: "active",
                      treatment: "personal",
                    },
                  ]
                : [],
        },
      },
    ]);
    mocks.resolveFinanceReview.mockResolvedValue({
      applied: true,
      transaction: { ...transaction, categoryId },
    });
    const changed = setup("unknown_merchant");
    if (mode === "split") {
      expect(await screen.findByText(/Keep breakdown/)).toBeVisible();
      expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Choose category" })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Add info" }));
      expect(await screen.findByRole("textbox")).toBeVisible();
    } else {
      expect(await screen.findByText("Use this category?")).toBeVisible();
      expect(
        screen.getAllByText(mode === "current" ? "Supplies" : "Business").length,
      ).toBeGreaterThan(0);
      fireEvent.click(screen.getByRole("button", { name: "Accept" }));
      await waitFor(() => expect(changed).toHaveBeenCalledOnce());
      await waitFor(() =>
        expect(mocks.resolveFinanceReview).toHaveBeenCalledWith(
          "r",
          expect.objectContaining({
            action: "approve",
            expectedTransactionUpdatedAt: "current-revision",
          }),
        ),
      );
    }
  },
);
it.each(["inbox", "legacy", "approval", "question", "contextual"])(
  "disables decisions for a retired %s source",
  async (kind) => {
    mocks.getFinanceInbox.mockResolvedValue(financeResult([]));
    mocks.getFinanceReviewQueue.mockResolvedValueOnce([]);
    mocks.listFinanceActionReviews.mockResolvedValue([{ id: "r", status: "applied" }]);
    mocks.listFinanceQuestions.mockResolvedValue([]);
    mocks.getFinanceContextualQuestion.mockResolvedValue({
      state: "available",
      question: { status: "answered" },
    });
    const id =
      kind === "approval" || kind === "question"
        ? "finance-action:r"
        : kind === "contextual"
          ? "finance-contextual:r"
          : "finance-review:r";
    setup(
      "",
      id,
      kind === "legacy" ? "/legacy" : kind === "question" ? "/review?question=r" : "/review",
    );
    expect(
      await screen.findByRole("region", { name: "Couldn’t load this finance decision." }),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Add info" })).toBeDisabled();
  },
);
it.each([
  null,
  { type: "update_profile", changes: {} },
  { type: "confirm_classification", categoryId },
])("asks for clarification when a proposed resolution is unavailable", async (resolution) => {
  mocks.getFinanceInbox.mockResolvedValue(
    financeResult([
      {
        id: "r",
        status: "open",
        transactionId: transaction.id,
        prompt: "How should we record this?",
        proposedResolution: resolution,
      },
    ]),
  );
  mocks.getFinanceTransaction.mockResolvedValue(financeResult(transaction));
  setup("", "finance-review:r", "/review");
  expect(await screen.findByText("How should we record this?")).toBeVisible();
  expect(screen.getByText("Office shop")).toBeVisible();
  expect(screen.getByRole("button", { name: "Add info" })).toBeEnabled();
  expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
});

it("reports a malformed review identifier as an unavailable decision", async () => {
  setup("", "finance-review:", "/review");
  expect(
    await screen.findByRole("region", { name: "Couldn’t load this finance decision." }),
  ).toBeVisible();
  expect(mocks.getFinanceInbox).not.toHaveBeenCalled();
});

it("asks for context on a legacy review outside category and transfer checks", async () => {
  setup("large_amount");
  expect(await screen.findByText("Add context · large amount")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
});

it("confirms a proposed category with an unidentified context and retries with the same key", async () => {
  mocks.getFinanceInbox.mockResolvedValue(
    financeResult([
      {
        id: "r",
        status: "open",
        rationale: "Monthly plan",
        proposedResolution: { type: "confirm_classification", categoryId },
        context: { merchant: "Software shop", date: "2026-11-22", amount: 12, currencyCode: null },
      },
    ]),
  );
  mocks.answerFinanceReview
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue(financeResult({}));
  const changed = setup("", "finance-review:r", "/review");
  mocks.getFinanceCategories.mockResolvedValue([{ id: categoryId, name: "Business" }]);
  expect(await screen.findByText("Use this category?")).toBeVisible();
  expect(screen.getByText("Software shop")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Accept" }));
  await waitFor(() => expect(mocks.answerFinanceReview).toHaveBeenCalledOnce());
  await waitFor(() => expect(screen.getByRole("button", { name: "Accept" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Accept" }));
  await waitFor(() => expect(changed).toHaveBeenCalledOnce());
  const [first, second] = mocks.answerFinanceReview.mock.calls;
  expect(second?.[1].idempotencyKey).toBe(first?.[1].idempotencyKey);
  expect(second?.[1]).toMatchObject({ answer: "Business" });
});

it("keeps an empty note unsent, retries a failed note with the same key, and closes", async () => {
  mocks.answerFinanceReview
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue({ outcome: "completed" });
  const changed = setup("possible_transfer");
  await screen.findByText("Mark as a transfer?");
  fireEvent.click(screen.getByRole("button", { name: "Add info" }));
  const note = await screen.findByRole("textbox", { name: "Transaction note" });
  note.closest("form")?.requestSubmit();
  expect(mocks.answerFinanceReview).not.toHaveBeenCalled();
  fireEvent.change(note, { target: { value: "Savings top-up" } });
  fireEvent.click(screen.getByRole("button", { name: "Save note" }));
  await waitFor(() => expect(mocks.answerFinanceReview).toHaveBeenCalledOnce());
  await waitFor(() => expect(screen.getByRole("button", { name: "Save note" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Save note" }));
  await waitFor(() => expect(changed).toHaveBeenCalledOnce());
  const [first, second] = mocks.answerFinanceReview.mock.calls;
  expect(second?.[1].idempotencyKey).toBe(first?.[1].idempotencyKey);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

it("dismisses the note editor with Escape", async () => {
  setup("possible_transfer");
  await screen.findByText("Mark as a transfer?");
  fireEvent.click(screen.getByRole("button", { name: "Add info" }));
  await screen.findByRole("textbox", { name: "Transaction note" });
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(mocks.answerFinanceReview).not.toHaveBeenCalled();
});

it("does not advance a decision for a successful response requiring more input", async () => {
  mocks.approveFinanceActionReview.mockResolvedValue({ status: "needs_input" });
  mocks.listFinanceActionReviews.mockResolvedValue([
    {
      id: "r",
      status: "pending",
      changes: [{ entityType: "profile", summary: "Check pay account" }],
      assumptions: [],
      sourceRefs: [],
    },
  ]);
  const changed = setup("", "finance-action:r", "/finances/review?approval=r");
  fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
  await waitFor(() => expect(mocks.listFinanceActionReviews).toHaveBeenCalledTimes(2));
  expect(changed).not.toHaveBeenCalled();
});
