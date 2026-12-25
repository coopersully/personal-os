// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { onboardingFixture } from "./onboarding-fixture";
import { FinanceTransactionImport } from "./transaction-import";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({
  toast: Object.assign(vi.fn(), {
    loading: vi.fn(() => "toast"),
    success: vi.fn(),
    error: vi.fn(),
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
  router: {},
  useFocusEffect: vi.fn(),
  useLocalSearchParams: () => ({ accountId: "venmo" }),
  Stack: { Screen: () => null },
}));
vi.mock("sonner-native", () => ({ toast: h.toast }));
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
vi.mock("./finance-files", () => ({
  pickCsv: async () => ({
    name: "venmo.csv",
    text: "Date,Type,Amount (total),ID\n2026-11-30,Standard Transfer,-20,payout",
  }),
}));
beforeEach(() => {
  vi.clearAllMocks();
  h.api = {
    getFinanceOnboarding: vi.fn(async () => onboardingFixture()),
    listFinanceAccounts: vi.fn(async () => ({
      accounts: [{ id: "venmo", name: "Venmo", provider: "venmo", currencyCode: "USD" }],
    })),
    previewFinanceImport: vi.fn(),
  };
});
afterEach(cleanup);

async function choose(failure: Error) {
  h.api.previewFinanceImport.mockRejectedValue(failure);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <FinanceTransactionImport />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Choose a CSV file" }));
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledOnce());
  return h.toast.error.mock.calls[0]?.[0];
}

it("says why the server refused a file it could read", async () => {
  const refusal = { code: "conflict", message: "This account is disconnected.", status: 409 };
  expect(await choose(new ApiClientError(refusal))).toBe(
    "Couldn’t check this file. Nothing was imported. This account is disconnected.",
  );
});

it("doesn't blame the file when the check never reached nohmi", async () => {
  expect(await choose(new Error("offline"))).toBe(
    "Couldn’t check this file. Choose it again to retry.",
  );
});
