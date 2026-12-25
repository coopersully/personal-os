// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren, ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FinanceBudgetEditor } from "./budget-category";
import { FinanceBudgetPlanScreen } from "./budget-plan";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({
  params: {} as Record<string, string>,
  router: { navigate: vi.fn(), push: vi.fn(), setParams: vi.fn(), back: vi.fn() },
  toast: Object.assign(vi.fn(), {
    loading: vi.fn(() => "toast"),
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    dismiss: vi.fn(),
  }),
  api: {} as Record<string, ReturnType<typeof vi.fn>>,
}));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1, scale: 3 }),
}));
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("expo-crypto", () => ({ randomUUID: () => crypto.randomUUID() }));
vi.mock("expo-router", () => ({
  router: h.router,
  useLocalSearchParams: () => h.params,
  useFocusEffect: vi.fn(),
  Stack: { Screen: () => null },
}));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock("../../components/workspace-chrome", () => import("../../../test/workspace-chrome"));
vi.mock("../../components/app-toaster", () => ({ AppToaster: () => null }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/glass-surface", () => ({
  GlassSurface: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("../../components/screen", () => ({
  Screen: ({ children }: PropsWithChildren) => <main>{children}</main>,
}));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { status: "signedIn", user: { id: "owner", planningTimezone: "America/New_York" } },
    session: { api: () => h.api, epoch: () => 1 },
  }),
}));

const groceries = "11111111-1111-4111-8111-111111111111";
const essentials = "22222222-2222-4222-8222-222222222222";
const taxonomy = (name: string) => ({
  taxonomy: {
    buckets: [{ id: essentials, name, description: null, categories: [groceries], version: 4 }],
    rollups: [],
  },
});

beforeEach(() => {
  vi.clearAllMocks();
  h.api = {
    listFinanceBudgetBuckets: vi.fn().mockResolvedValue(taxonomy("Essentials")),
    getFinanceCategories: vi.fn().mockResolvedValue([{ id: groceries, name: "Groceries" }]),
    updateFinanceBudgetBucket: vi.fn().mockResolvedValue(taxonomy("Needs").taxonomy),
    listAppearances: vi.fn().mockResolvedValue([]),
  };
});
afterEach(cleanup);

/** Spending as it was read a moment ago, so nothing but the save itself can make it old. */
const spending = ["finances", "owner", "spending", { month: "2026-11" }];
function mount(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(spending, { groups: [{ label: "Essentials" }] });
  render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
  return client;
}

it("reads Spending again after a bucket in it changed", async () => {
  h.params = { view: "bucket", id: essentials, month: "2026-11" };
  const client = mount(<FinanceBudgetPlanScreen />);
  fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "Needs" } });
  expect(client.getQueryState(spending)?.isInvalidated).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Bucket saved", expect.anything()),
  );
  expect(client.getQueryState(spending)?.isInvalidated).toBe(true);
});

it("reads the buckets and the month's pace again after a category limit changed", async () => {
  const budget = {
    id: "limit",
    category: "Groceries",
    limit: 500,
    month: "2026-11",
    updatedAt: "2026-11-01T00:00:00.000Z",
  };
  h.params = { id: budget.id, month: budget.month };
  h.api.getFinanceBudgetStatus = vi.fn().mockResolvedValue([{ budget }]);
  h.api.createFinanceBudget = vi.fn().mockResolvedValue({ ...budget, limit: 600 });
  const client = mount(<FinanceBudgetEditor />);
  // Both add up the month's limits, and neither is on screen while one is edited.
  const totals = [
    ["finances", "owner", "budget-buckets", budget.month],
    ["finances", "owner", "budget-pace", "month"],
  ];
  for (const key of totals) client.setQueryData(key, {});
  fireEvent.change(await screen.findByLabelText("Monthly budget limit"), {
    target: { value: "600" },
  });
  fireEvent.click(screen.getByRole("button", { name: /^Save/ }));
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Budget limit updated", expect.anything()),
  );
  expect(totals.map((key) => client.getQueryState(key)?.isInvalidated)).toEqual([true, true]);
});
