// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { FinanceDecisionStack } from "./finance-stack";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
vi.mock("react-native", async () => import("../../../test/native"));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/dashboard-ui", () => ({
  CardActionsDropdown: ({
    actions,
  }: {
    actions: { id: string; label: string; disabled?: boolean; onPress: () => void }[];
  }) =>
    actions.map((action) => (
      <button key={action.id} type="button" disabled={action.disabled} onClick={action.onPress}>
        {action.label}
      </button>
    )),
}));
vi.mock("../finances/ui", () => ({
  ReadState: ({ children }: { children: React.ReactNode }) => children,
}));
const h = vi.hoisted(() => ({
  owner: "demo",
  getFinanceInbox: vi.fn(),
  getFinanceCategories: vi.fn(),
  answerFinanceReview: vi.fn(),
  getFinanceReviewHistoryItem: vi.fn(),
  undoFinanceReviewAnswer: vi.fn(),
  listDecisionDeferrals: vi.fn(),
  deferWorkspaceDecision: vi.fn(),
  toast: {
    loading: vi.fn(() => "toast-1"),
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    dismiss: vi.fn(),
  },
}));
vi.mock("../finances/data", () => ({
  useFinance: () => {
    const owner = h.owner;
    return { api: h, owner, currentSession: () => h.owner === owner };
  },
}));
vi.mock("sonner-native", () => ({ toast: h.toast }));
afterEach(() => {
  cleanup();
  h.owner = "demo";
  vi.clearAllMocks();
});

const categoryId = "f1000000-0000-4000-8000-0000000001a8";
const proposal = { type: "confirm_classification", categoryId };
const row = (id: string, merchant: string) => ({
  id,
  revision: "1",
  status: "open",
  context: {
    revision: "2",
    merchant,
    amount: 22,
    currencyCode: "USD",
    accountName: "Checking",
    date: "2026-12-16",
  },
  proposedResolution: proposal,
});
function mount(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return render(
    <QueryClientProvider client={client}>
      <FinanceDecisionStack />
    </QueryClientProvider>,
  );
}

it("stacks Finance category decisions and accepts the top one through the review API", async () => {
  let resolved = false;
  h.getFinanceInbox.mockImplementation(async () => ({
    data: resolved ? [row("two", "Cafe")] : [row("one", "Market"), row("two", "Cafe")],
  }));
  h.getFinanceCategories.mockResolvedValue([{ id: categoryId, name: "Groceries" }]);
  h.listDecisionDeferrals.mockResolvedValue({ date: "2026-12-17", deferred: [] });
  h.answerFinanceReview.mockImplementation(async () => {
    resolved = true;
  });
  h.getFinanceReviewHistoryItem.mockResolvedValue({
    status: "resolved",
    revision: "1",
    resolution: { ...proposal, answer: "Use Groceries" },
  });
  mount();
  await screen.findByText("Market · $22.00");
  expect(screen.getByText("1 more waiting")).toBeVisible();
  expect(screen.queryByText("Cafe · $22.00")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Accept: Use Groceries?" }));
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Category accepted", { id: "toast-1" }),
  );
  expect(h.answerFinanceReview).toHaveBeenCalledWith(
    "one",
    expect.objectContaining({ resolution: proposal, answer: "Use Groceries" }),
  );
  await screen.findByText("Cafe · $22.00");
  expect(screen.queryByText("Market · $22.00")).toBeNull();
  // This answer recorded no inverse (no undo window in its provenance), so no Undo.
  expect(h.toast.success.mock.calls[0]?.[1]).not.toHaveProperty("action");
  expect(screen.queryByText("Category accepted")).toBeNull();
});

it("keeps a declined card that couldn't be confirmed and defers one until tomorrow", async () => {
  h.getFinanceInbox.mockResolvedValue({ data: [row("one", "Market")] });
  h.getFinanceCategories.mockResolvedValue([{ id: categoryId, name: "Groceries" }]);
  h.listDecisionDeferrals.mockResolvedValue({ date: "2026-12-17", deferred: [] });
  h.answerFinanceReview.mockRejectedValue(new Error("offline"));
  h.getFinanceReviewHistoryItem.mockResolvedValue({ status: "open", revision: "1" });
  mount();
  await screen.findByText("Market · $22.00");
  fireEvent.click(screen.getByRole("button", { name: "Decline: Use Groceries?" }));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t confirm this decision. You can retry.", {
      id: "toast-1",
    }),
  );
  expect(screen.getByText("Market · $22.00")).toBeVisible();
  expect(screen.queryByText(/Couldn’t confirm/)).toBeNull();

  h.deferWorkspaceDecision.mockResolvedValue({ date: "2026-12-17" });
  h.listDecisionDeferrals.mockResolvedValue({
    date: "2026-12-17",
    deferred: [{ workspace: "finances", id: "one", revision: "1" }],
  });
  fireEvent.click(screen.getByRole("button", { name: "Remind me tomorrow" }));
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Hidden until tomorrow", { id: "toast-1" }),
  );
  expect(h.deferWorkspaceDecision).toHaveBeenCalledWith({
    workspace: "finances",
    id: "one",
    revision: "1",
    date: "2026-12-17",
  });
  await screen.findByText("No decisions waiting.");
});

it("names a failed Finance read in one Sonner error with Retry", async () => {
  h.getFinanceInbox.mockRejectedValue(new Error("offline"));
  h.listDecisionDeferrals.mockResolvedValue({ date: "2026-12-17", deferred: [] });
  mount();
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith(
      "Couldn’t load finances decisions.",
      expect.objectContaining({ id: "decisions-sources-demo" }),
    ),
  );
  expect(screen.queryByText("No decisions waiting.")).toBeNull();
  const calls = h.getFinanceInbox.mock.calls.length;
  const retry = (h.toast.error.mock.calls[0] as unknown[])[1] as {
    action: { label: string; onClick: () => void };
  };
  expect(retry.action.label).toBe("Retry");
  retry.action.onClick();
  await waitFor(() => expect(h.getFinanceInbox.mock.calls.length).toBeGreaterThan(calls));
});

it("keeps the card and reports one error when a reminder can't be confirmed", async () => {
  h.getFinanceInbox.mockResolvedValue({ data: [row("one", "Market")] });
  h.getFinanceCategories.mockResolvedValue([{ id: categoryId, name: "Groceries" }]);
  h.listDecisionDeferrals.mockResolvedValue({ date: "2026-12-17", deferred: [] });
  h.deferWorkspaceDecision.mockRejectedValue(new Error("offline"));
  mount();
  await screen.findByText("Market · $22.00");
  fireEvent.click(screen.getByRole("button", { name: "Remind me tomorrow" }));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith(
      "Couldn’t confirm the reminder. Refresh and try again.",
      { id: "toast-1" },
    ),
  );
  expect(screen.getByText("Market · $22.00")).toBeVisible();
  expect(screen.queryByText(/Couldn’t confirm/)).toBeNull();
});

it("shows the proposal's meaning and the person's note, and declines through the review API", async () => {
  const classify = { type: "classify_transaction", categoryId, meaning: "Weekly groceries" };
  h.getFinanceInbox.mockResolvedValue({
    data: [
      {
        ...row("one", "Market"),
        proposedResolution: classify,
        resolution: { type: "clarify", clarification: "Shared with Sam" },
      },
    ],
  });
  h.getFinanceCategories.mockResolvedValue([{ id: categoryId, name: "Groceries" }]);
  h.listDecisionDeferrals.mockResolvedValue({ date: "2026-12-17", deferred: [] });
  h.answerFinanceReview.mockResolvedValue({});
  h.getFinanceReviewHistoryItem.mockResolvedValue({
    status: "resolved",
    revision: "1",
    resolution: {
      type: "dismiss",
      rationale: "Declined the proposed category.",
      answer: "Decline category",
    },
  });
  mount();
  expect(await screen.findByText("Weekly groceries")).toBeVisible();
  expect(screen.getByText("Your note · Shared with Sam")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Decline: Use Groceries?" }));
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Proposal declined", { id: "toast-1" }),
  );
  expect(h.answerFinanceReview).toHaveBeenCalledWith(
    "one",
    expect.objectContaining({ answer: "Decline category" }),
  );
});

it("offers Undo while the answer can be undone and reopens the card through the undo API", async () => {
  let resolved = false;
  h.getFinanceInbox.mockImplementation(async () => ({
    data: resolved ? [] : [row("one", "Market")],
  }));
  h.getFinanceCategories.mockResolvedValue([{ id: categoryId, name: "Groceries" }]);
  h.listDecisionDeferrals.mockResolvedValue({ date: "2026-12-17", deferred: [] });
  h.answerFinanceReview.mockImplementation(async () => {
    resolved = true;
  });
  const until = new Date(Date.now() + 60_000).toISOString();
  h.getFinanceReviewHistoryItem.mockResolvedValueOnce({
    status: "resolved",
    revision: "3",
    resolution: { ...proposal, answer: "Use Groceries" },
    resolutionProvenance: { actorType: "user", undo: { until } },
  });
  mount();
  await screen.findByText("Market · $22.00");
  fireEvent.click(screen.getByRole("button", { name: "Accept: Use Groceries?" }));
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith(
      "Category accepted",
      expect.objectContaining({
        id: "toast-1",
        action: expect.objectContaining({ label: "Undo" }),
      }),
    ),
  );
  await waitFor(() => expect(screen.queryByText("Market · $22.00")).toBeNull());
  h.undoFinanceReviewAnswer.mockImplementation(async () => {
    resolved = false;
  });
  h.getFinanceReviewHistoryItem.mockResolvedValueOnce({ status: "open", revision: "4" });
  const action = h.toast.success.mock.calls[0]?.[1]?.action as { onClick: () => void };
  act(() => action.onClick());
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenLastCalledWith(
      "Undo",
      expect.objectContaining({ description: "Change undone." }),
    ),
  );
  expect(h.undoFinanceReviewAnswer).toHaveBeenCalledWith("one", { expectedRevision: "3" });
  await screen.findByText("Market · $22.00");
  expect(screen.queryByText(/Change undone|Category accepted/)).toBeNull();
});

it("offers no Undo when the answer recorded no inverse", async () => {
  h.getFinanceInbox.mockResolvedValue({ data: [row("one", "Market")] });
  h.getFinanceCategories.mockResolvedValue([{ id: categoryId, name: "Groceries" }]);
  h.listDecisionDeferrals.mockResolvedValue({ date: "2026-12-17", deferred: [] });
  h.answerFinanceReview.mockResolvedValue({});
  h.getFinanceReviewHistoryItem.mockResolvedValue({
    status: "resolved",
    revision: "3",
    resolution: {
      type: "dismiss",
      rationale: "Declined the proposed category.",
      answer: "Decline category",
    },
    resolutionProvenance: { actorType: "user" },
  });
  mount();
  await screen.findByText("Market · $22.00");
  fireEvent.click(screen.getByRole("button", { name: "Decline: Use Groceries?" }));
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Proposal declined", { id: "toast-1" }),
  );
});

it("keeps a note on the same purchase during a reorder and drops it when another device resolves that review", async () => {
  const market = row("one", "Market");
  const cafe = row("two", "Cafe");
  h.getFinanceInbox.mockResolvedValue({ data: [market] });
  h.getFinanceCategories.mockResolvedValue([{ id: categoryId, name: "Groceries" }]);
  h.listDecisionDeferrals.mockResolvedValue({ date: "2026-12-17", deferred: [] });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mount(client);
  fireEvent.click(await screen.findByRole("button", { name: "Add info" }));
  fireEvent.change(screen.getByLabelText("Transaction note"), {
    target: { value: "Company card" },
  });
  async function poll(data: (typeof market)[]) {
    h.getFinanceInbox.mockResolvedValue({ data });
    await act(() => client.invalidateQueries({ queryKey: ["decisions", "demo", "finances"] }));
  }
  await poll([cafe, market]);
  await screen.findByText("1 more waiting");
  expect(screen.getByText("Market · $22.00")).toBeVisible();
  expect(screen.getByLabelText("Transaction note")).toHaveValue("Company card");
  await poll([cafe]);
  await screen.findByText("Cafe · $22.00");
  expect(screen.queryByLabelText("Transaction note")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Add info" }));
  expect(screen.getByLabelText("Transaction note")).toHaveValue("");
  expect(screen.getByRole("button", { name: "Save note" })).toBeDisabled();
  expect(h.answerFinanceReview).not.toHaveBeenCalled();
});

it("discards a draft on a new proposal revision or account, even when the transaction revision matches", async () => {
  const market = row("one", "Market");
  h.getFinanceInbox.mockResolvedValue({ data: [market] });
  h.getFinanceCategories.mockResolvedValue([{ id: categoryId, name: "Groceries" }]);
  h.listDecisionDeferrals.mockResolvedValue({ date: "2026-12-17", deferred: [] });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = mount(client);
  fireEvent.click(await screen.findByRole("button", { name: "Add info" }));
  fireEvent.change(screen.getByLabelText("Transaction note"), { target: { value: "Secret" } });
  h.getFinanceInbox.mockResolvedValue({ data: [{ ...market, revision: "3" }] });
  await act(() => client.invalidateQueries({ queryKey: ["decisions", "demo", "finances"] }));
  await waitFor(() => expect(screen.queryByLabelText("Transaction note")).toBeNull());
  fireEvent.click(screen.getByRole("button", { name: "Add info" }));
  expect(screen.getByLabelText("Transaction note")).toHaveValue("");
  fireEvent.change(screen.getByLabelText("Transaction note"), { target: { value: "New secret" } });
  h.owner = "second";
  view.rerender(
    <QueryClientProvider client={client}>
      <FinanceDecisionStack />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Add info" }));
  expect(screen.getByLabelText("Transaction note")).toHaveValue("");
  expect(h.answerFinanceReview).not.toHaveBeenCalled();
});
