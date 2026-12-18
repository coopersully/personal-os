// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { ApiClientError } from "@personal-os/api-client";
import type { AgentAccessWorkItem } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { FinanceDecisionCard } from "../reviews/finance-decision-card.js";
import { FinanceAgentReviewQueue } from "./review-queue.js";

const api = vi.hoisted(() => ({
  listFinanceActionReviews: vi.fn(),
  getFinanceReviewManifest: vi.fn(),
  approveFinanceActionReview: vi.fn(),
}));
vi.mock("@/api", () => ({ api }));

it.each(["Approve", "Accept"])(
  "refreshes an expired proof before another explicit %s with the same fingerprint",
  async (action) => {
    vi.resetAllMocks();
    const id = crypto.randomUUID();
    const changes = Array.from({ length: 101 }, (_, i) => ({
      entityType: "budget",
      summary: `Change ${i + 1}`,
    }));
    const review = {
      id,
      status: "pending",
      actionKind: "maintenance_turn",
      fingerprint: "same",
      changes: changes.slice(0, 100),
      sourceRefs: [],
      assumptions: [],
      rationale: "Correct categories.",
    };
    const page = {
      reviewId: id,
      fingerprint: review.fingerprint,
      changeCount: changes.length,
      sourceCount: 0,
      sourceRefs: [],
    };
    const first = { ...page, changes: review.changes, nextCursor: "next", approvalProof: null };
    const last = { ...page, changes: changes.slice(100), nextCursor: null };
    let release!: () => void;
    const fresh = new Promise<void>((resolve) => {
      release = resolve;
    });
    api.listFinanceActionReviews.mockResolvedValue([review]);
    api.getFinanceReviewManifest
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce({ ...last, approvalProof: "expired" })
      .mockResolvedValueOnce({ ...first, nextCursor: "new" })
      .mockImplementationOnce(async () => {
        await fresh;
        return { ...last, approvalProof: "fresh" };
      });
    api.approveFinanceActionReview
      .mockRejectedValueOnce(
        new ApiClientError({
          status: 409,
          code: "conflict",
          message: "Review expired.",
        }),
      )
      .mockResolvedValueOnce({ status: "applied" });
    const changed = vi.fn(async () => {});
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          {action === "Approve" ? (
            <FinanceAgentReviewQueue approvalId={id} onChanged={changed} />
          ) : (
            <FinanceDecisionCard
              userId="owner"
              onChanged={changed}
              disabled={false}
              item={
                {
                  id: `finance-action:${id}`,
                  updatedAt: "today",
                  action: { to: `/finances/review?approval=${id}` },
                } as AgentAccessWorkItem
              }
            />
          )}
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const button = () => screen.getByRole("button", { name: action });
    await waitFor(() => expect(button()).toBeEnabled());
    fireEvent.click(button());
    await waitFor(() => expect(api.getFinanceReviewManifest).toHaveBeenCalledWith(id, "new"));
    expect(api.listFinanceActionReviews).toHaveBeenCalledTimes(2);
    expect(api.approveFinanceActionReview).toHaveBeenCalledWith(id, "expired");
    expect(button()).toBeDisabled();
    fireEvent.click(button());
    release();
    await waitFor(() => expect(button()).toBeEnabled());
    expect(changed).not.toHaveBeenCalled();
    expect(api.approveFinanceActionReview).toHaveBeenCalledTimes(1);
    api.listFinanceActionReviews.mockResolvedValue([]);
    fireEvent.click(button());
    await waitFor(() => expect(changed).toHaveBeenCalledOnce());
    expect(api.approveFinanceActionReview).toHaveBeenCalledTimes(2);
    expect(api.approveFinanceActionReview).toHaveBeenLastCalledWith(id, "fresh");
  },
);
