// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { createRef, type PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import {
  answerFinanceDecisionReply,
  type FinanceDecisionReply,
  FinanceDecisions,
} from "./finance-decisions";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
vi.mock("react-native", () => ({
  View: ({ children }: PropsWithChildren) => <div>{children}</div>,
  Text: ({ children }: PropsWithChildren) => <span>{children}</span>,
  Pressable: ({
    children,
    onPress,
    disabled,
  }: PropsWithChildren<{ onPress: () => void; disabled?: boolean }>) => (
    <button type="button" onClick={onPress} disabled={disabled}>
      {children}
    </button>
  ),
  Animated: {
    View: ({ children }: PropsWithChildren) => <div>{children}</div>,
    Value: class {
      interpolate() {
        return 0;
      }
      setValue() {}
    },
  },
  useWindowDimensions: () => ({ width: 1000 }),
  PanResponder: { create: () => ({ panHandlers: {} }) },
}));
vi.mock("../../theme", () => ({ useTheme: () => ({}), workspaceColor: () => "green" }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../finances/ui", () => ({ ReadState: ({ children }: PropsWithChildren) => children }));
const h = vi.hoisted(() => ({
  listScheduleProposals: vi.fn().mockResolvedValue([]),
  listMailRules: vi.fn().mockResolvedValue([]),
  listDecisionDeferrals: vi.fn().mockResolvedValue({ date: "2026-11-25", deferred: [] }),
  getFinanceInbox: vi.fn(),
  getFinanceCategories: vi.fn(),
  answerFinanceReview: vi.fn(),
  getFinanceReviewHistoryItem: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));
vi.mock("../finances/data", () => ({ useFinance: () => ({ api: h, owner: "demo" }) }));
vi.mock("sonner-native", () => ({
  toast: { loading: () => "toast", success: h.success, error: h.error, info: vi.fn() },
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
it("keeps a failed chat decision visible everywhere, retries the same command, then clears all three surfaces", async () => {
  const proposal = {
    type: "confirm_classification",
    categoryId: "f1000000-0000-4000-8000-0000000001a8",
  };
  let resolved = false;
  const row = {
    id: "review",
    revision: "1",
    status: "open",
    context: {
      revision: "1",
      merchant: "FIGMA",
      amount: 19.99,
      currencyCode: "USD",
      accountName: "Checking",
      date: "2026-11-25",
    },
    proposedResolution: proposal,
  };
  h.getFinanceInbox.mockImplementation(async () => ({ data: resolved ? [] : [row] }));
  h.getFinanceCategories.mockResolvedValue([{ id: proposal.categoryId, name: "Subscriptions" }]);
  h.answerFinanceReview.mockRejectedValueOnce(Error("offline")).mockImplementation(async () => {
    resolved = true;
  });
  h.getFinanceReviewHistoryItem.mockImplementation(async () => ({
    status: resolved ? "resolved" : "open",
    revision: "1",
    resolution: resolved ? { ...proposal, answer: "Use Subscriptions" } : null,
  }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const ref = createRef<FinanceDecisionReply>();
  render(
    <QueryClientProvider client={client}>
      <FinanceDecisions list />
      <FinanceDecisions />
      <FinanceDecisions replyRef={ref} />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(screen.getAllByText("Use Subscriptions?")).toHaveLength(3));
  const captured = ref.current;
  await act(async () => {
    expect(await answerFinanceDecisionReply("accept", captured, ref.current)).toBe("unconfirmed");
  });
  expect(screen.getAllByText("Use Subscriptions?")).toHaveLength(3);
  expect(h.error).toHaveBeenCalled();
  await act(async () => {
    expect(await answerFinanceDecisionReply("yeah, use it", captured, ref.current)).toBe("applied");
  });
  await waitFor(() => expect(screen.queryByText("Use Subscriptions?")).toBeNull());
  expect(ref.current).toBeNull();
  expect(h.answerFinanceReview.mock.calls[0]).toEqual(h.answerFinanceReview.mock.calls[1]);
  expect(screen.queryByText("Category accepted")).toBeNull();
  expect(h.success).toHaveBeenCalledWith("Category accepted", { id: "toast" });
});
