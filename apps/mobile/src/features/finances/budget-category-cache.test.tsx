// @vitest-environment jsdom
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { FinanceBudgetEditor } from "./budget-category";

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
vi.mock("../../components/app-toaster", () => ({ AppToaster: () => null }));
vi.mock("../appearance/look-editor", () => ({ LookRow: () => null }));
vi.mock("./spending", () => ({ Transactions: () => null }));
vi.mock("expo-crypto", () => ({ randomUUID: () => crypto.randomUUID() }));
const h = vi.hoisted(() => ({
  back: vi.fn(),
  toast: { loading: vi.fn(() => "toast"), success: vi.fn(), error: vi.fn(), dismiss: vi.fn() },
  api: {
    getFinanceBudgetStatus: vi.fn(),
    createFinanceBudget: vi.fn(),
    getFinanceBudgetPace: vi.fn(),
  },
}));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("expo-router", () => ({
  router: { back: h.back, push: vi.fn() },
  useLocalSearchParams: () => ({ id: "dining", month: "2026-11" }),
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

const budget = {
  id: "dining",
  category: "Dining",
  month: "2026-11",
  limit: 300,
  updatedAt: "2026-11-01T12:00:00Z",
};

afterEach(cleanup);

it("redraws the budget pace behind the editor once a category's limit changes", async () => {
  function Pace() {
    useQuery({
      queryKey: ["finances", "owner", "budget-pace", "week"],
      queryFn: h.api.getFinanceBudgetPace,
      staleTime: Infinity,
    });
    return null;
  }
  h.api.getFinanceBudgetPace.mockResolvedValue({ cells: [] });
  h.api.getFinanceBudgetStatus.mockResolvedValue([{ budget, spent: 100, remaining: 200 }]);
  h.api.createFinanceBudget.mockResolvedValue({ ...budget, limit: 450 });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Pace />
      <FinanceBudgetEditor />
    </QueryClientProvider>,
  );
  fireEvent.change(await screen.findByLabelText("Monthly budget limit"), {
    target: { value: "450" },
  });
  expect(h.api.getFinanceBudgetPace).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(h.back).toHaveBeenCalledOnce());
  expect(h.api.getFinanceBudgetPace).toHaveBeenCalledTimes(2);
});
