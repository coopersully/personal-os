// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { resolveWorkspaceSettings } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api } from "@/api";
import { SpendingTransactionsLink } from "./spending-transactions-link";

function Ledger() {
  const location = useLocation();
  return <output data-testid="ledger">{location.search}</output>;
}

type Settings = Awaited<ReturnType<typeof api.getWorkspaceSettings>>;
let finances: () => Promise<Settings>;
let calendar: () => Promise<Settings>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-05T15:00:00Z")); // A Saturday.
  finances = async () =>
    resolveWorkspaceSettings("finances", { financeSpendingPeriod: "month" }) as never;
  calendar = async () => resolveWorkspaceSettings("calendar", { weekStartsOn: "monday" }) as never;
  vi.spyOn(api, "getWorkspaceSettings").mockImplementation(async (workspace) =>
    workspace === "calendar" ? calendar() : finances(),
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function mount(search: string, me: Record<string, unknown> | Error = { planningTimezone: "UTC" }) {
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (me instanceof Error) {
    vi.spyOn(api, "getMe").mockRejectedValue(me);
  } else {
    cache.setQueryData(["me"], { id: "owner", ...me });
    vi.spyOn(api, "getMe").mockResolvedValue({ id: "owner", ...me } as never);
  }
  render(
    <QueryClientProvider client={cache}>
      <MemoryRouter initialEntries={[`/finances/spending${search}`]}>
        <Routes>
          <Route path="/finances/spending" element={<SpendingTransactionsLink />} />
          <Route path="/finances/transactions" element={<Ledger />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

it("opens the ledger on the saved default Spending period", async () => {
  mount("?mode=Transactions");
  expect(await screen.findByTestId("ledger")).toHaveTextContent("?from=2026-12-01&to=2026-12-31");
});

it("falls back to a week when the saved period is unknown and to the default week start", async () => {
  finances = async () =>
    ({
      ...resolveWorkspaceSettings("finances", {}),
      preferences: {
        ...resolveWorkspaceSettings("finances", {}).preferences,
        financeSpendingPeriod: "year",
      },
    }) as never;
  calendar = async () =>
    ({
      ...resolveWorkspaceSettings("calendar", {}),
      preferences: {
        ...resolveWorkspaceSettings("calendar", {}).preferences,
        weekStartsOn: undefined,
      },
    }) as never;
  mount("?mode=Transactions");
  const ledger = await screen.findByTestId("ledger");
  // The default calendar week start is Sunday, so the week runs Nov 29 through Dec 5.
  expect(ledger).toHaveTextContent("?from=2026-11-29&to=2026-12-05");
});

it("uses the UTC date when the planning time zone cannot be read", async () => {
  mount("?mode=Transactions&period=today", { planningTimezone: "Not/AZone" });
  expect(await screen.findByTestId("ledger")).toHaveTextContent("?from=2026-12-05&to=2026-12-05");
});

it.each([
  ["finance preferences", () => (finances = async () => Promise.reject(new Error("down")))],
  ["calendar preferences", () => (calendar = async () => Promise.reject(new Error("down")))],
])("explains when %s cannot load instead of opening the ledger", async (_name, fail) => {
  fail();
  mount("?mode=Transactions");
  expect(
    await screen.findByRole("region", { name: "Couldn’t open these transactions." }),
  ).toBeVisible();
  expect(screen.queryByTestId("ledger")).not.toBeInTheDocument();
});

it("explains when the account cannot load instead of opening the ledger", async () => {
  mount("?mode=Transactions", new Error("offline"));
  expect(
    await screen.findByRole("region", { name: "Couldn’t open these transactions." }),
  ).toBeVisible();
  expect(screen.queryByTestId("ledger")).not.toBeInTheDocument();
});
