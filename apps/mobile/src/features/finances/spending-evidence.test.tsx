// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import type { FinanceSpendingDashboard } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { HeaderPage } from "../../components/header-page";
import { onboardingFixture } from "./onboarding-fixture";
import { FinanceSpendingScreen } from "./spending";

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
  pictures: false,
  router: { navigate: vi.fn(), push: vi.fn(), setParams: vi.fn(), back: vi.fn() },
  api: {} as Record<string, ReturnType<typeof vi.fn>>,
  page: undefined as HeaderPage | undefined,
}));
vi.mock("../../components/header-page", () => ({
  useWorkspaceHeader: (page: HeaderPage) => {
    h.page = page;
  },
}));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Platform: { OS: "web" },
  useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1, scale: 3 }),
  Alert: { alert: vi.fn() },
  AppState: { currentState: "active", addEventListener: () => ({ remove: vi.fn() }) },
}));
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("expo-crypto", () => ({ randomUUID: () => crypto.randomUUID() }));
vi.mock("expo-router", () => ({
  router: h.router,
  useLocalSearchParams: () => ({ period: "month" }),
  useFocusEffect: vi.fn(),
  Stack: { Screen: () => null },
}));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock("../../components/app-toaster", () => ({ AppToaster: () => null }));
vi.mock("../../components/icons", () => ({
  Icon: ({ name }: { name: string }) => <i data-icon={name} />,
}));
vi.mock("../../components/screen", () => ({
  Screen: ({ children }: PropsWithChildren) => <main>{children}</main>,
}));
vi.mock("../../components/picture-screen", () => ({
  get hasPictures() {
    return h.pictures;
  },
  PictureScreen: ({ children, picture }: PropsWithChildren<{ picture: { title: string } }>) => (
    <main>
      <h1>{picture.title}</h1>
      {children}
    </main>
  ),
}));
vi.mock("./statement-coverage", () => ({ StatementCoverage: () => null }));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { status: "signedIn", user: { id: "owner", planningTimezone: "America/New_York" } },
    session: { api: () => h.api, epoch: () => 1 },
  }),
}));

const month = { from: "2026-11-01", through: "2026-11-30" };
const revisions = { before: "a".repeat(64), after: "b".repeat(64) };
type Charge = { id: string; merchant: string; group: string; cents: number };
const market = { id: "market", merchant: "Corner Market", group: "groceries", cents: 4200 };
const bakery = { id: "bakery", merchant: "Good Bread", group: "groceries", cents: 800 };
const cinema = { id: "cinema", merchant: "Night Cinema", group: "fun", cents: 1500 };

/** The server's answer for these charges. A bucket with nothing in it is left out, as there. */
function dashboard(charges: Charge[], revision: string) {
  const cents = (items: Charge[]) => items.reduce((sum, item) => sum + item.cents, 0);
  return {
    referenceRevision: revision,
    snapshot: {
      scope: month,
      coverage: "complete",
      bins: [],
      contributions: charges.map((item) => ({
        id: `c-${item.id}`,
        transactionId: item.id,
        date: "2026-11-05",
        netCents: item.cents,
      })),
      netCents: cents(charges),
    },
    effectiveGrouping: "buckets",
    groups: [
      ["groceries", "Groceries"],
      ["fun", "Fun"],
    ].flatMap(([id, label]) => {
      const inside = charges.filter((item) => item.group === id);
      return inside.length
        ? [
            {
              id,
              label,
              kind: "bucket",
              netCents: cents(inside),
              drillDown: { contributionIds: inside.map((item) => `c-${item.id}`) },
              categories: [],
            },
          ]
        : [];
    }),
    excludedUncategorizedCents: 0,
    transactions: charges.map((item) => ({ id: item.id, merchant: item.merchant })),
    source: { freshness: "current" },
    currency: { unsupported: [] },
  } as unknown as FinanceSpendingDashboard;
}
const row = (item: Charge) => ({
  id: item.id,
  merchant: item.merchant,
  date: "2026-11-05",
  category: "Groceries",
  amount: item.cents / 100,
  currencyCode: "USD",
  direction: "expense",
  pending: false,
  needsReview: false,
});

/** What the server holds now. Its lists answer only for the current revision, like the API. */
const server = { charges: [] as Charge[], revision: revisions.before };
const change = (charges: Charge[]) => {
  server.charges = charges;
  server.revision = revisions.after;
};
const refused = () =>
  new ApiClientError({
    code: "conflict",
    message: "Spending changed. Return to Spending and reopen this selection.",
    status: 409,
  });

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-18T17:00:00Z"));
  h.pictures = false;
  server.charges = [market, bakery, cinema];
  server.revision = revisions.before;
  h.api = {
    getFinanceOnboarding: vi.fn().mockResolvedValue(onboardingFixture()),
    getWorkspaceSettings: vi.fn(async (workspace: string) => ({
      workspace,
      revision: 1,
      preferences: workspace === "calendar" ? { weekStartsOn: "sunday" } : {},
    })),
    getFinanceSpending: vi.fn(async () => dashboard(server.charges, server.revision)),
    listFinanceSpendingTransactions: vi.fn(
      async (reference: { referenceRevision: string; groupId: string | null }) => {
        if (reference.referenceRevision !== server.revision) throw refused();
        const items = server.charges.filter((item) => item.group === reference.groupId);
        if (!items.length)
          throw new ApiClientError({ code: "not_found", message: "Gone", status: 404 });
        return {
          items: items.map(row),
          nextCursor: null,
          netCents: items.reduce((sum, item) => sum + item.cents, 0),
        };
      },
    ),
    getFinanceCategories: vi.fn().mockResolvedValue([]),
    listAppearances: vi.fn().mockResolvedValue([]),
  };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function mount() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 30_000 } },
  });
  render(
    <QueryClientProvider client={client}>
      <FinanceSpendingScreen />
    </QueryClientProvider>,
  );
  return client;
}
const openGroceries = async () =>
  fireEvent.click(await screen.findByRole("button", { name: /^Groceries/ }));
/** Every Finances write ends by reading all of them again. */
const saved = (client: QueryClient) =>
  act(() => client.invalidateQueries({ queryKey: ["finances", "owner"] }));

it("follows a charge that changed while its bucket is open", async () => {
  const client = mount();
  await openGroceries();
  expect(await screen.findByText("Good Bread")).toBeTruthy();
  change([market, { ...bakery, group: "fun" }, cinema]);
  await saved(client);
  await waitFor(() => expect(screen.queryByText("Good Bread")).toBeNull());
  expect(screen.getByText("Corner Market")).toBeTruthy();
  expect(screen.getByText(/Spending contribution/).textContent).toContain("$42.00");
  // The refusal of the old revision is not a failure the person can do anything about.
  expect(h.toast.error).not.toHaveBeenCalled();
});

it("opens a bucket whose total went out of date in the background", async () => {
  mount();
  await screen.findByRole("button", { name: /^Groceries/ });
  change([market, cinema]);
  await openGroceries();
  expect(await screen.findByText("Corner Market")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Retry loading" })).toBeNull();
  expect(h.toast.error).not.toHaveBeenCalled();
});

it.each([
  ["the website", false],
  ["iPhone", true],
])("closes a bucket whose last charge moved away on %s", async (_, pictures) => {
  h.pictures = pictures;
  const client = mount();
  await openGroceries();
  expect(await screen.findByText("Corner Market")).toBeTruthy();
  expect(screen.queryByText("Night Cinema")).toBeNull();
  change([cinema]);
  await saved(client);
  // Back on the buckets, not on a list of everything under the old bucket's name.
  expect(await screen.findByRole("button", { name: /^Fun/ })).toBeTruthy();
  expect(screen.queryByText("Night Cinema")).toBeNull();
  expect(h.page?.detail).toBeUndefined();
  expect(h.toast.error).not.toHaveBeenCalled();
});

it("reads Spending once after a save, not again because its open list was refused", async () => {
  const client = mount();
  await openGroceries();
  expect(await screen.findByText("Good Bread")).toBeTruthy();
  change([market, { ...bakery, group: "fun" }, cinema]);
  h.api.getFinanceSpending?.mockClear();
  // The list's refusal arrives while the total that was asked for with it is still on its way.
  h.api.getFinanceSpending?.mockImplementation(async () => {
    await new Promise((resolve) => setTimeout(resolve, 40));
    return dashboard(server.charges, server.revision);
  });
  await saved(client);
  await waitFor(() => expect(screen.queryByText("Good Bread")).toBeNull());
  expect(await screen.findByText("Corner Market")).toBeTruthy();
  expect(h.api.getFinanceSpending).toHaveBeenCalledTimes(1);
});

it("reads Spending once when its open list is refused as the new total lands", async () => {
  const client = mount();
  await openGroceries();
  expect(await screen.findByText("Good Bread")).toBeTruthy();
  change([market, { ...bakery, group: "fun" }, cinema]);
  h.api.getFinanceSpending?.mockClear();
  let answer = () => {};
  const both = new Promise<void>((resolve) => {
    answer = resolve;
  });
  h.api.listFinanceSpendingTransactions?.mockImplementationOnce(async () => {
    await both;
    throw refused();
  });
  h.api.getFinanceSpending?.mockImplementation(async () => {
    await both;
    return dashboard(server.charges, server.revision);
  });
  const saving = saved(client);
  await waitFor(() => expect(h.api.getFinanceSpending).toHaveBeenCalled());
  answer();
  await saving;
  await waitFor(() => expect(screen.queryByText("Good Bread")).toBeNull());
  expect(await screen.findByText("Corner Market")).toBeTruthy();
  expect(h.api.getFinanceSpending).toHaveBeenCalledTimes(1);
});

it("offers Retry when Spending could not be read again for a refused list", async () => {
  mount();
  await screen.findByRole("button", { name: /^Groceries/ });
  change([market, cinema]);
  h.api.getFinanceSpending?.mockRejectedValue(new Error("Offline"));
  await openGroceries();
  const retry = await screen.findByRole("button", { name: "Retry loading" });
  h.api.getFinanceSpending?.mockImplementation(async () =>
    dashboard(server.charges, server.revision),
  );
  fireEvent.click(retry);
  expect(await screen.findByText("Corner Market")).toBeTruthy();
});
