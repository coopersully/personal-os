// @vitest-environment jsdom
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { FinanceGoalProgress } from "./goal-progress-editor";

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
  api: { listFinanceGoals: vi.fn(), manageFinanceGoal: vi.fn() },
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

const completed = (data: unknown) => ({
  outcome: "completed",
  data,
  communication: { headline: "" },
});
const reserve = {
  id: "goal-1",
  name: "Emergency reserve",
  targetAmount: 10_000,
  currentAmount: 2500,
  deadline: null,
  priority: "high",
  status: "active",
  version: 3,
  createdAt: "2026-01-01T12:00:00Z",
  updatedAt: "2026-01-05T12:00:00Z",
  planningEvidence: null,
};

afterEach(cleanup);

it("rereads the money goals Tasks shows once progress is confirmed", async () => {
  const read = vi.fn(async () => []);
  function Behind() {
    useQuery({ queryKey: ["tasks", "money-goals"], queryFn: read, staleTime: Infinity });
    return null;
  }
  h.api.listFinanceGoals.mockResolvedValue(completed([reserve]));
  h.api.manageFinanceGoal.mockResolvedValue(completed({ ...reserve, version: 4 }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Behind />
      <FinanceGoalProgress />
    </QueryClientProvider>,
  );
  fireEvent.change(await screen.findByLabelText("Amount"), { target: { value: "3000" } });
  fireEvent.change(screen.getByLabelText("Currency"), { target: { value: "usd" } });
  expect(read).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(h.back).toHaveBeenCalledOnce());
  expect(read).toHaveBeenCalledTimes(2);
});
