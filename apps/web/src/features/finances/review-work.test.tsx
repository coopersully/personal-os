// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { vi } from "vitest";
import { FinanceReimbursementList } from "./reimbursement-list.js";
import { FinanceAgentReviewQueue } from "./review-queue.js";

const {
  listFinanceAccounts,
  answerFinanceQuestion,
  approveFinanceActionReview,
  dismissFinanceActionReview,
  listFinanceActionReviews,
  listFinanceQuestions,
  listFinanceReimbursements,
} = vi.hoisted(() => ({
  listFinanceAccounts: vi.fn(),
  answerFinanceQuestion: vi.fn(),
  approveFinanceActionReview: vi.fn(),
  dismissFinanceActionReview: vi.fn(),
  listFinanceActionReviews: vi.fn(),
  listFinanceQuestions: vi.fn(),
  listFinanceReimbursements: vi.fn(),
}));

vi.mock("../../api.js", () => ({
  errorMessage: (error: unknown) => (error instanceof Error ? error.message : "Unknown error"),
  api: {
    listFinanceAccounts,
    answerFinanceQuestion,
    approveFinanceActionReview,
    dismissFinanceActionReview,
    listFinanceActionReviews,
    listFinanceQuestions,
    listFinanceReimbursements,
  },
}));

const id = "11111111-1111-4111-8111-111111111111";
const secondId = "22222222-2222-4222-8222-222222222222";
const now = "2026-08-22T12:00:00.000Z";

function renderWithQueryClient(component: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{component}</QueryClientProvider>);
}

beforeEach(() => {
  vi.resetAllMocks();
  answerFinanceQuestion.mockResolvedValue({ status: "applied" });
  approveFinanceActionReview.mockResolvedValue({ status: "applied" });
  dismissFinanceActionReview.mockResolvedValue({ status: "dismissed" });
});

it("shows, answers, and approves the complete Finance review queue", async () => {
  listFinanceQuestions.mockResolvedValue([
    {
      actionKind: "maintenance_turn",
      choices: [
        { label: "Work dinner", value: "work" },
        { label: "Personal", value: "personal" },
      ],
      expectedAnswer: [
        { name: "purpose", required: true, type: "string", choices: ["work", "personal"] },
      ],
      revision: "a".repeat(64),
      id,
      prompt: "Was this dinner reimbursable?",
      sourceRefs: [{ id: secondId, type: "finance_transaction" }],
      why: "The amount is unusual for this merchant.",
    },
    {
      actionKind: "set_finance_profile",
      choices: [],
      expectedAnswer: [{ name: "monthlyHousingCost", required: true, type: "number" }],
      revision: "b".repeat(64),
      id: secondId,
      prompt: "What is your monthly rent?",
      sourceRefs: [],
      why: "It makes your monthly plan more accurate.",
    },
  ]);
  listFinanceActionReviews.mockResolvedValue([
    {
      actionKind: "maintenance_turn",
      assumptions: ["The linked credit is a reimbursement."],
      changes: [
        { entityId: id, entityType: "finance_transaction", summary: "Mark as reimbursable" },
        { entityId: null, entityType: "finance_reimbursement", summary: "Track expected credit" },
      ],
      expectedRevision: null,
      fingerprint: "sha256:review",
      id: "33333333-3333-4333-8333-333333333333",
      rationale: "The ledger evidence supports this change.",
      requestedAt: now,
      requestingAgentId: "connected-agent",
      runId: null,
      sourceRefs: [],
      status: "pending",
    },
    { id: "44444444-4444-4444-8444-444444444444", status: "applied" },
  ]);

  renderWithQueryClient(<FinanceAgentReviewQueue />);
  const browser = userEvent.setup();
  expect(await screen.findByText("Was this dinner reimbursable?")).toBeInTheDocument();
  expect(screen.getByText("Based on 1 ledger source record.")).toBeInTheDocument();
  await browser.selectOptions(screen.getByLabelText("Purpose"), "work");
  const answerFor = (label: string) => {
    const fields = screen.getByLabelText(label).closest("fieldset");
    if (!fields) throw new Error(`Missing question fields for ${label}`);
    return within(fields).getByRole("button", { name: "Answer" });
  };
  await browser.click(answerFor("Purpose"));
  await waitFor(() =>
    expect(answerFinanceQuestion).toHaveBeenCalledWith(
      id,
      JSON.stringify({ purpose: "work" }),
      "a".repeat(64),
    ),
  );

  const answer = screen.getByLabelText("Monthly Housing Cost");
  await browser.type(answer, "1500");
  await browser.click(answerFor("Monthly Housing Cost"));
  await waitFor(() =>
    expect(answerFinanceQuestion).toHaveBeenCalledWith(
      secondId,
      JSON.stringify({ monthlyHousingCost: 1500 }),
      "b".repeat(64),
    ),
  );

  await browser.click(screen.getByRole("button", { name: "See evidence and changes" }));
  expect(screen.getByText("Mark as reimbursable")).toBeInTheDocument();
  expect(screen.getByText(/Assumptions:/)).toBeInTheDocument();
  await browser.click(screen.getByRole("button", { name: "Approve" }));
  await browser.click(screen.getByRole("button", { name: "Dismiss" }));
  await waitFor(() =>
    expect(approveFinanceActionReview.mock.calls[0]?.[0]).toBe(
      "33333333-3333-4333-8333-333333333333",
    ),
  );
  expect(dismissFinanceActionReview.mock.calls[0]?.[0]).toBe(
    "33333333-3333-4333-8333-333333333333",
  );
});

it("makes empty and failed review work explicit", async () => {
  listFinanceQuestions.mockRejectedValue(new Error("Questions are unavailable"));
  listFinanceActionReviews.mockResolvedValue([]);
  renderWithQueryClient(<FinanceAgentReviewQueue />);
  expect(await screen.findByText("Couldn’t load finance questions.")).toBeInTheDocument();

  listFinanceQuestions.mockResolvedValue([]);
  listFinanceActionReviews.mockResolvedValue([]);
  renderWithQueryClient(<FinanceAgentReviewQueue />);
  expect(await screen.findByText("Nothing needs review")).toBeInTheDocument();
});

it("uses plural evidence and singular non-maintenance review copy", async () => {
  listFinanceQuestions.mockResolvedValue([
    {
      actionKind: "categorization",
      choices: [{ label: "Dining", value: "dining" }],
      expectedAnswer: [],
      id,
      prompt: "Choose a category",
      sourceRefs: [
        { id, type: "finance_transaction" },
        { id: secondId, type: "finance_transaction" },
      ],
      why: "The merchant is ambiguous.",
    },
  ]);
  listFinanceActionReviews.mockResolvedValue([
    {
      actionKind: "categorization",
      assumptions: [],
      changes: [{ entityId: id, entityType: "finance_transaction", summary: "Set Dining" }],
      expectedRevision: null,
      fingerprint: "sha256:single-review",
      id: secondId,
      rationale: "Confirmed by the user.",
      requestedAt: now,
      requestingAgentId: "connected-agent",
      runId: null,
      sourceRefs: [],
      status: "pending",
    },
  ]);

  renderWithQueryClient(<FinanceAgentReviewQueue />);
  expect(await screen.findByText("Based on 2 ledger source records.")).toBeInTheDocument();
  expect(screen.getByText("1 proposed change · prepared by connected-agent")).toBeInTheDocument();
  expect(screen.getByText("Review Categorization")).toBeInTheDocument();
});

it("presents reimbursement states, amounts, and empty or failed results", async () => {
  listFinanceReimbursements.mockResolvedValue({
    reimbursements: [
      {
        allocationId: id,
        cancelledAt: null,
        cancelledEvidence: null,
        cancelledRationale: null,
        createdAt: now,
        dueDate: "2026-08-25",
        evidence: { sourceRefs: [{ id, type: "finance_transaction" }], summary: "Dinner receipt" },
        expectedAmount: 120,
        id,
        matches: [{ id, creditTransactionId: secondId }],
        payer: "Casey",
        rationale: "Shared dinner",
        receivedAmount: 40,
        revision: 1,
        status: "overdue",
        updatedAt: now,
      },
      {
        allocationId: secondId,
        cancelledAt: now,
        cancelledEvidence: null,
        cancelledRationale: "No longer expected",
        createdAt: now,
        dueDate: null,
        evidence: { sourceRefs: [{ id, type: "finance_transaction" }], summary: "Receipt" },
        expectedAmount: 25,
        id: "33333333-3333-4333-8333-333333333333",
        matches: [],
        payer: null,
        rationale: "Cancelled request",
        receivedAmount: 0,
        revision: 2,
        status: "cancelled",
        updatedAt: now,
      },
    ],
    unmatchedCredits: [],
  });
  renderWithQueryClient(<FinanceReimbursementList />);
  expect(await screen.findByText("Overdue")).toBeInTheDocument();
  expect(screen.getByText("Recently resolved")).toBeInTheDocument();
  // This legacy fixture carries no source currency; never invent USD from an amount.
  expect(
    screen.getByText(
      /40\.00 \(currency unknown\) recorded received of 120\.00 \(currency unknown\) · 80\.00 \(currency unknown\) remaining/,
    ),
  ).toBeInTheDocument();
  expect(screen.queryByText(/\$40\.00 recorded received of \$120\.00/)).not.toBeInTheDocument();
  expect(screen.getByText("Payer not set")).toBeInTheDocument();
  expect(screen.getByLabelText("Reimbursement from Casey")).toHaveAttribute(
    "aria-valuenow",
    "33.33333333333333",
  );

  listFinanceReimbursements.mockResolvedValue({ reimbursements: [], unmatchedCredits: [] });
  renderWithQueryClient(<FinanceReimbursementList />);
  expect(await screen.findByText("No reimbursements outstanding")).toBeInTheDocument();

  listFinanceReimbursements.mockRejectedValue(new Error("Reimbursements are unavailable"));
  renderWithQueryClient(<FinanceReimbursementList />);
  expect(await screen.findByText("Couldn’t load this material.")).toBeInTheDocument();
});

it("passes a selected account ID and retains the answer until a confirmed resolution", async () => {
  const question = {
    id,
    actionKind: "profile",
    choices: [],
    prompt: "Where are you paid?",
    why: "Check your pay account.",
    sourceRefs: [],
    revision: "f".repeat(64),
    expectedAnswer: [{ name: "payAccountId", type: "string", required: true }],
  };
  listFinanceQuestions.mockResolvedValue([question]);
  listFinanceAccounts.mockResolvedValue({
    accounts: [
      { name: "Z savings", institution: "Bank", id },
      { name: "A checking", institution: "Bank", id: secondId },
    ],
  });
  answerFinanceQuestion.mockResolvedValue({ status: "needs_input", question });
  const onChanged = vi.fn();
  renderWithQueryClient(<FinanceAgentReviewQueue questionId={id} onChanged={onChanged} />);
  const browser = userEvent.setup();
  await screen.findByText("A checking · Bank");
  const select = screen.getByLabelText("Pay account");
  expect(screen.getAllByRole("option")[1]).toHaveTextContent("A checking");
  await browser.selectOptions(select, secondId);
  await browser.click(screen.getByRole("button", { name: "Answer" }));
  expect(answerFinanceQuestion).toHaveBeenCalledWith(
    id,
    JSON.stringify({ payAccountId: secondId }),
    question.revision,
  );
  await waitFor(() => expect(screen.getByRole("button", { name: "Answer" })).toBeEnabled());
  expect(select).toHaveValue(secondId);
  expect(onChanged).not.toHaveBeenCalled();
  expect(screen.queryByText(/This question needs more information/)).toBeNull();
});

it("offers named claim balances and submits only selected reimbursement matches", async () => {
  const question = {
    id,
    actionKind: "reimbursement",
    choices: [],
    prompt: "Match payment?",
    why: "Identify this credit.",
    sourceRefs: [],
    revision: "f".repeat(64),
    expectedAnswer: [{ name: "answer", type: "object", required: true }],
    reimbursement: {
      kind: "credit",
      description: "Transfer",
      currencyCode: "USD",
      availableCents: 1200,
      claims: [{ description: "Lunch with Alex", id: secondId, revision: 2, remainingCents: 1500 }],
    },
  };
  listFinanceQuestions.mockResolvedValue([question]);
  renderWithQueryClient(<FinanceAgentReviewQueue questionId={id} onChanged={vi.fn()} />);
  const browser = userEvent.setup();
  const select = await screen.findByLabelText("Reimbursement");
  expect(screen.queryByPlaceholderText("JSON object")).toBeNull();
  await browser.selectOptions(select, "match");
  const amount = screen.getByLabelText("Amount for Lunch with Alex · USD 15.00 outstanding");
  await browser.type(amount, "12.01");
  expect(screen.getByRole("button", { name: "Answer" })).toBeDisabled();
  await browser.clear(amount);
  await browser.type(amount, "12");
  await browser.click(screen.getByRole("button", { name: "Answer" }));
  expect(answerFinanceQuestion).toHaveBeenCalledWith(
    id,
    JSON.stringify({
      answer: { kind: "match", matches: [{ amount: 12, reimbursementId: secondId }] },
    }),
    question.revision,
  );
});

it("paginates questions and approvals independently using their last source IDs", async () => {
  const user = userEvent.setup();
  listFinanceQuestions
    .mockResolvedValueOnce(
      Array.from({ length: 50 }, (_, i) => ({ id: `question-${i}`, resolution: "answered" })),
    )
    .mockResolvedValue([
      {
        id,
        actionKind: "categorization",
        prompt: "Check the next statement",
        why: "Incomplete record",
        sourceRefs: [],
      },
    ]);
  listFinanceActionReviews
    .mockResolvedValueOnce(
      Array.from({ length: 50 }, (_, i) => ({ id: `approval-${i}`, status: "applied" })),
    )
    .mockResolvedValue([
      {
        id: secondId,
        actionKind: "categorization",
        status: "pending",
        fingerprint: "f",
        changes: [],
        assumptions: [],
        sourceRefs: [],
        requestingAgentId: "agent",
        rationale: "Check the next charge",
      },
    ]);
  renderWithQueryClient(<FinanceAgentReviewQueue />);
  await user.click(await screen.findByRole("button", { name: "More questions" }));
  expect(await screen.findByText("Check the next statement")).toBeVisible();
  expect(screen.getByText(/Review the source records/)).toBeVisible();
  expect(listFinanceQuestions).toHaveBeenLastCalledWith(50, undefined, "question-49");
  expect(listFinanceActionReviews).toHaveBeenCalledOnce();
  await user.click(screen.getByRole("button", { name: "More approvals" }));
  expect(await screen.findByText("Review Categorization")).toBeVisible();
  expect(listFinanceActionReviews).toHaveBeenLastCalledWith(50, undefined, "approval-49");
  expect(screen.queryByRole("button", { name: /More questions|More approvals/ })).toBeNull();
  expect(approveFinanceActionReview).not.toHaveBeenCalled();
});

it("preserves a structured answer after rejection and distinguishes null from empty fields", async () => {
  const user = userEvent.setup();
  listFinanceQuestions.mockResolvedValue([
    {
      actionKind: "set_finance_profile",
      choices: [],
      id,
      prompt: "Check profile",
      why: "Confirm details",
      sourceRefs: [],
      revision: "d".repeat(64),
      expectedAnswer: [
        { name: "labels", required: true, type: "string_array" },
        { name: "details", required: true, type: "object" },
        { name: "start", required: true, type: "string", example: "YYYY-MM-DD", nullable: true },
      ],
    },
  ]);
  const failure = vi.spyOn(toast, "error");
  answerFinanceQuestion.mockRejectedValueOnce(new Error("network"));
  const changed = vi.fn();
  renderWithQueryClient(<FinanceAgentReviewQueue questionId={id} onChanged={changed} />);
  const start = await screen.findByLabelText("Start");
  expect(start).toHaveAttribute("type", "date");
  await user.click(screen.getByRole("button", { name: "Leave unset" }));
  expect(start).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Enter a value" }));
  expect(start).toBeEnabled();
  await user.click(screen.getByRole("button", { name: "Leave unset" }));
  await user.type(screen.getByPlaceholderText("Separate values with commas"), "travel, food");
  const details = screen.getByPlaceholderText("JSON object");
  await user.type(details, '{{"paid":true}');
  await user.click(screen.getByRole("button", { name: "Answer" }));
  await waitFor(() => expect(listFinanceQuestions).toHaveBeenCalledTimes(2));
  expect(changed).not.toHaveBeenCalled();
  await waitFor(() => expect(failure).toHaveBeenCalledOnce());
  expect(screen.queryByText(/Couldn’t save this answer/)).toBeNull();
  failure.mockRestore();
  expect(details).toHaveValue('{"paid":true}');
  expect(JSON.parse(answerFinanceQuestion.mock.calls[0]?.[1])).toEqual({
    labels: ["travel", "food"],
    details: { paid: true },
    start: null,
  });
  expect(answerFinanceQuestion.mock.calls[0]?.[2]).toBe("d".repeat(64));
});
