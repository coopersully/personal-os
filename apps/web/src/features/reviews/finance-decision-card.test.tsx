// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import type { AgentAccessWorkItem } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { FinanceDecisionCard } from "./finance-decision-card";

const mocks = vi.hoisted(() => ({
  getFinanceReviewQueue: vi.fn(),
  resolveFinanceReview: vi.fn(),
  answerFinanceReview: vi.fn(),
  getFinanceCategories: vi.fn(),
}));
vi.mock("@/api", () => ({ api: mocks }));
function setup(reason: string) {
  mocks.getFinanceReviewQueue.mockResolvedValue([
    {
      id: "r",
      reason,
      status: "open",
      transaction: {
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
              id: "finance-review:r",
              updatedAt: "today",
              action: { to: "/finances/review/legacy?item=r" },
            } as AgentAccessWorkItem
          }
          userId="demo"
          onChanged={changed}
          disabled={false}
          stacked={false}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return changed;
}
beforeEach(() => vi.clearAllMocks());
it.each([
  "Accept",
  "Decline",
])("applies %s directly to the displayed transfer review", async (label) => {
  mocks.answerFinanceReview.mockResolvedValue({ outcome: "success" });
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
});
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
  mocks.answerFinanceReview.mockResolvedValue({ outcome: "success" });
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
