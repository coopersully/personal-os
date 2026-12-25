// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import type { FinanceAccount } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AccountPreferences } from "./account-preferences";
import { useFinanceRead } from "./data";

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
vi.mock("expo-router", () => ({ router: {}, useFocusEffect: vi.fn(), Stack: {} }));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock("../../components/app-toaster", () => ({ AppToaster: () => null }));
vi.mock("../../components/dropdown", () => import("../../../test/dropdown"));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/screen", () => ({ Screen: () => null }));
vi.mock("../../components/picture-screen", () => ({ hasPictures: false }));
vi.mock("../auth/context", () => ({
  useAuth: () => ({
    state: { status: "signedIn", user: { id: "owner", planningTimezone: "America/New_York" } },
    session: { api: () => h.api, epoch: () => 1 },
  }),
}));

/** The account as the server holds it. A bank update gives it a new version. */
let saved: FinanceAccount;
beforeEach(() => {
  vi.clearAllMocks();
  saved = {
    id: "checking",
    name: "Everyday checking",
    ownershipType: "individual",
    ownershipShare: 1,
    includeInPlanning: true,
    updatedAt: "2026-11-18T10:00:00.000Z",
  } as FinanceAccount;
  h.api = {
    listFinanceAccounts: vi.fn(async () => saved),
    updateFinanceAccount: vi.fn(async (_id: string, change: Partial<FinanceAccount>) => {
      const { expectedUpdatedAt } = change as { expectedUpdatedAt?: string };
      if (expectedUpdatedAt !== saved.updatedAt)
        throw new ApiClientError({
          code: "conflict",
          message: "This account changed.",
          status: 409,
        });
      saved = {
        ...saved,
        includeInPlanning: change.includeInPlanning ?? saved.includeInPlanning,
        updatedAt: "2026-11-18T12:00:00.000Z",
      };
      return { outcome: "completed", data: saved };
    }),
  };
});
afterEach(cleanup);

function Page() {
  const account = useFinanceRead(["accounts"], (api) => api.listFinanceAccounts()).data;
  return account ? <AccountPreferences account={account as unknown as FinanceAccount} /> : null;
}
const exclude = async () => {
  fireEvent.click(await screen.findByRole("button", { name: /^Planning.*Included/ }));
  fireEvent.click(await screen.findByRole("radio", { name: "Excluded" }));
};

it("saves on the second try after a bank update changed the account", async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Page />
    </QueryClientProvider>,
  );
  await screen.findByRole("button", { name: /^Planning.*Included/ });
  saved = { ...saved, updatedAt: "2026-11-18T11:00:00.000Z" };
  await exclude();
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith(
      "Couldn’t update account",
      expect.objectContaining({
        description: "Nothing was changed. Check the account, then try again.",
      }),
    ),
  );
  await waitFor(() => expect(h.api.listFinanceAccounts).toHaveBeenCalledTimes(2));
  await exclude();
  expect(await screen.findByRole("button", { name: /^Planning.*Excluded/ })).toBeTruthy();
  expect(h.toast.success).toHaveBeenCalledWith("Account updated", expect.anything());
  const keys = h.api.updateFinanceAccount.mock.calls.map(([, change]) => change.idempotencyKey);
  expect(new Set(keys).size).toBe(2);
});
