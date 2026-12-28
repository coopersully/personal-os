// @vitest-environment jsdom
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { TransactionCategory } from "./transaction-category";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
vi.mock("react-native", () => import("../../../test/native"));
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock("../../components/workspace-chrome", () => import("../../../test/workspace-chrome"));
vi.mock("../../components/dropdown", () => import("../../../test/dropdown"));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/glass-surface", () => ({
  GlassSurface: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("../../components/screen", () => ({
  Screen: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock("expo-crypto", () => ({ randomUUID: () => crypto.randomUUID() }));
const h = vi.hoisted(() => ({
  back: vi.fn(),
  toast: { loading: vi.fn(() => "toast"), success: vi.fn(), error: vi.fn(), dismiss: vi.fn() },
  api: { resolveFinanceReview: vi.fn() },
}));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("expo-router", () => ({
  router: { back: h.back, push: vi.fn() },
  useLocalSearchParams: () => ({ id: "goal-1" }),
  useFocusEffect: () => undefined,
  Stack: {
    Screen: ({ options }: { options: { headerRight?: () => React.ReactNode } }) =>
      options.headerRight?.() ?? null,
  },
}));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { user: { id: "owner", planningTimezone: "America/New_York" } },
    session: { api: () => h.api, epoch: () => 1 },
  }),
}));

const item = {
  id: "charge-1",
  merchant: "Corner Store",
  amount: 18.2,
  currencyCode: "USD",
  direction: "expense",
  category: null,
  categoryId: null,
  allocations: [],
  editRevision: "1",
  updatedAt: "2026-11-01T12:00:00Z",
};
const review = {
  id: "review-1",
  transactionId: "charge-1",
  reason: "uncategorized",
  suggestedCategory: { id: "groceries", name: "Groceries" },
};

afterEach(cleanup);

it("rereads the decisions and Today once a charge is categorized on its own page", async () => {
  const read = { decisions: vi.fn(async () => []), today: vi.fn(async () => ({})) };
  function Behind() {
    useQuery({
      queryKey: ["decisions", "owner", "finances"],
      queryFn: read.decisions,
      staleTime: Infinity,
    });
    useQuery({ queryKey: ["today", "owner", "glance"], queryFn: read.today, staleTime: Infinity });
    return null;
  }
  h.api.resolveFinanceReview.mockResolvedValue({ applied: true, transaction: item });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Behind />
      <TransactionCategory item={item as never} review={review as never} />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(read.decisions).toHaveBeenCalledOnce());
  fireEvent.click(screen.getByRole("button", { name: "Approve category" }));
  await waitFor(() => expect(read.decisions).toHaveBeenCalledTimes(2));
  expect(read.today).toHaveBeenCalledTimes(2);
});
