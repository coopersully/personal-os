// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { ApiClientError } from "@personal-os/api-client";
import type { FinanceStatementAction } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { renderWithFeedback as render } from "@/test-utils/feedback";
import { StatementCoverage } from "./statement-coverage";

const api = vi.hoisted(() => ({
  listFinanceAccounts: vi.fn(),
  manageFinanceStatementCoverage: vi.fn(),
}));
vi.mock("@/api", () => ({ api }));
const statement = {
  id: "aug",
  evidenceRef: "August export",
  from: "2026-08-01",
  through: "2026-08-31",
};
const button = (name: string | RegExp) => screen.findByRole("button", { name });
async function mount() {
  api.listFinanceAccounts.mockResolvedValue({
    accounts: [
      { id: "unspecified", name: "Peer payments", provider: "venmo", currencyCode: null },
      { id: "cash", name: "Savings", provider: "paypal", currencyCode: "USD" },
      { id: "bank", name: "Checking", provider: "plaid", currencyCode: "USD" },
    ],
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <section aria-label="Statements">
          <StatementCoverage owner="owner" timezone="America/New_York" />
        </section>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.click(await button("Check a statement"));
}
beforeEach(() => vi.resetAllMocks());

it("blocks unqualified exports and pages only the selected account’s statement history", async () => {
  api.manageFinanceStatementCoverage.mockImplementation(async ({ before }: { before?: string }) =>
    before
      ? { statements: [{ ...statement, id: "jul", evidenceRef: "July export" }], next: null }
      : { statements: [statement], next: "older" },
  );
  await mount();
  fireEvent.click(await button("Peer payments"));
  expect(screen.getByRole("link", { name: "Set the export currency first" })).toHaveAttribute(
    "href",
    "/finances/accounts?accountId=unspecified",
  );
  expect(api.manageFinanceStatementCoverage).not.toHaveBeenCalled();
  fireEvent.click(await button(/Change account/));
  fireEvent.click(await button("Savings"));
  expect(await screen.findByText(/August export/)).toBeVisible();
  fireEvent.click(await button("More statements"));
  expect(await screen.findByText(/July export/)).toBeVisible();
  expect(screen.queryByText(/August export/)).toBeNull();
  fireEvent.click(await button("First page"));
  expect(await screen.findByText(/August export/)).toBeVisible();
  await waitFor(() =>
    expect(api.manageFinanceStatementCoverage.mock.calls.map(([input]) => input)).toEqual([
      { action: "list", accountId: "cash" },
      { action: "list", accountId: "cash", before: "older" },
      { action: "list", accountId: "cash" },
    ]),
  );
});

it("clears a bank statement draft when switching to a different account", async () => {
  api.manageFinanceStatementCoverage.mockResolvedValue({ statements: [], next: null });
  await mount();
  fireEvent.click(await button("Checking"));
  fireEvent.change(screen.getByLabelText("Statement label"), {
    target: { value: "Bank statement" },
  });
  expect(await button("Compare statement")).toBeEnabled();
  fireEvent.click(await button(/Change account/));
  fireEvent.click(await button("Savings"));
  expect(screen.getByLabelText("Statement label")).toHaveValue("");
  expect(await button("Compare statement")).toBeDisabled();
  expect(api.manageFinanceStatementCoverage.mock.calls).toEqual([
    [{ action: "list", accountId: "bank" }],
    [{ action: "list", accountId: "cash" }],
  ]);
});

it("retires a comparison on date changes and requires new evidence after a rejected confirmation", async () => {
  api.manageFinanceStatementCoverage.mockImplementation(async (input: FinanceStatementAction) => {
    if (input.action === "confirm")
      throw new ApiClientError({ status: 409, code: "conflict", message: "Changed postings" });
    return {
      statements: [],
      next: null,
      preview:
        input.action === "preview"
          ? {
              postedCount: 4,
              debitsCents: 2310,
              creditsCents: 500,
              id: "preview",
              reviewRevision: "r1",
            }
          : null,
    };
  });
  await mount();
  fireEvent.click(await button("Savings"));
  fireEvent.change(screen.getByLabelText("Statement label"), {
    target: { value: " August export " },
  });
  const match = "All posted transactions match";
  for (const [label, value] of [
    ["From", "2025-08-01"],
    ["Through", "2025-08-31"],
  ] as const) {
    fireEvent.click(await button("Compare statement"));
    expect(await button(match)).toBeEnabled();
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
    expect(screen.queryByRole("button", { name: match })).toBeNull();
  }
  fireEvent.click(await button("Compare statement"));
  fireEvent.click(await button(match));
  const failure = await screen.findByText(/Couldn’t update statement coverage/);
  expect(failure.closest("[data-sonner-toast]")).not.toBeNull();
  expect(
    within(screen.getByRole("region", { name: "Statements" })).queryByText(/Couldn’t update/),
  ).toBeNull();
  expect(await button("Compare statement")).toBeEnabled();
  expect(screen.queryByRole("button", { name: match })).toBeNull();
  expect(api.manageFinanceStatementCoverage).toHaveBeenLastCalledWith({
    action: "confirm",
    accountId: "cash",
    from: "2025-08-01",
    through: "2025-08-31",
    timezone: "America/New_York",
    currencyCode: "USD",
    evidenceRef: "August export",
    id: "preview",
    reviewRevision: "r1",
    allPostingsMatch: true,
  });
});
