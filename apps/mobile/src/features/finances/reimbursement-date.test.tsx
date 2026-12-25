// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { ReimbursementCorrection } from "./reimbursements";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({ api: {} as Record<string, ReturnType<typeof vi.fn>> }));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1, scale: 3 }),
}));
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("expo-crypto", () => ({ randomUUID: () => crypto.randomUUID() }));
vi.mock("expo-router", () => ({
  router: {},
  useFocusEffect: vi.fn(),
  Stack: { Screen: () => null },
}));
vi.mock("sonner-native", () => ({
  toast: Object.assign(vi.fn(), { dismiss: vi.fn(), error: vi.fn() }),
}));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock("../../components/app-toaster", () => ({ AppToaster: () => null }));
vi.mock("../../components/dropdown", () => import("../../../test/dropdown"));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/screen", () => ({
  Screen: ({ children }: PropsWithChildren) => <main>{children}</main>,
}));
vi.mock("../../components/picture-screen", () => ({ hasPictures: false }));
vi.mock("../auth/context", () => ({
  useAuth: () => ({
    state: { status: "signedIn", user: { id: "owner", planningTimezone: "America/New_York" } },
    session: { api: () => h.api, epoch: () => 1 },
  }),
}));
afterEach(cleanup);

it("won't save a due date that isn't on the calendar", async () => {
  h.api = {
    listFinanceReimbursements: vi.fn(async () => ({
      reimbursements: [
        {
          id: "r-1",
          sourceExpense: { merchant: "Trattoria", transactionId: "t-9", currency: "USD" },
          dueDate: null,
          evidence: { sourceRefs: [], summary: "Dinner split" },
          expectedAmount: 80,
          matches: [],
          payer: "Sam",
          receivedAmount: 0,
          revision: 4,
          status: "open",
        },
      ],
      unmatchedCredits: [],
    })),
  };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ReimbursementCorrection id="r-1" />
    </QueryClientProvider>,
  );
  const type = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  await screen.findByLabelText("Reason for correction");
  type("Reason for correction", "Sam pays later");
  type("Supporting evidence", "Message from Sam");
  const save = screen.getByRole("button", { name: "Save correction" }) as HTMLButtonElement;
  type("Due date", "2026-02-28");
  expect(save.disabled).toBe(false);
  type("Due date", "2026-02-31");
  expect(screen.getByText("Use a date such as 2026-12-31, or leave it blank.")).toBeTruthy();
  expect(save.disabled).toBe(true);
});
