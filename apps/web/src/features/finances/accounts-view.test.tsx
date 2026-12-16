// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import type { FinanceAccount } from "@personal-os/domain";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { TooltipProvider } from "@/components/ui/tooltip";
import { FinanceAccountsView } from "./accounts-view";

vi.stubGlobal(
  "IntersectionObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);
const account = (id: string, overrides: Partial<FinanceAccount> = {}): FinanceAccount => ({
  id,
  name: id,
  institution: "Example Bank",
  provider: "plaid",
  providerType: "depository",
  providerSubtype: "checking",
  kind: "cash",
  kindSource: "provider",
  balance: 100,
  currencyCode: "USD",
  ownershipType: "individual",
  ownershipShare: 1,
  includeInPlanning: true,
  status: "connected",
  lastSyncedAt: new Date().toISOString(),
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  synchronization: {
    state: "current",
    failureCode: null,
    failureCount: 0,
    lastAttemptAt: null,
    lastSuccessAt: null,
    nextRetryAt: null,
    recovery: null,
    message: null,
  },
  ...overrides,
});
const accounts = [
  account("Travel card", { providerType: "credit", providerSubtype: "credit card", kind: "debt" }),
  account("Everyday checking"),
  account("Debit card", { providerSubtype: "debit card" }),
  account("Retirement", {
    providerType: "investment",
    providerSubtype: "401k",
    kind: "investment",
    institution: "Example Brokerage",
    includeInPlanning: false,
  }),
  account("Manual loan", {
    provider: "manual",
    status: "manual",
    kind: "debt",
    providerType: null,
    providerSubtype: null,
  }),
];
function Location() {
  return <output aria-label="Location">{useLocation().search}</output>;
}
function setup(initial = "/finances/accounts", ownerId = "owner-a", records = accounts) {
  const onEdit = vi.fn();
  const view = render(
    <MemoryRouter initialEntries={[initial]}>
      <TooltipProvider>
        <FinanceAccountsView
          accounts={records}
          ownerId={ownerId}
          duplicateGroups={[]}
          onEdit={onEdit}
          attentionAction={() => null}
        />
        <Location />
      </TooltipProvider>
    </MemoryRouter>,
  );
  return { ...view, onEdit };
}
beforeEach(() => {
  const values = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
    clear: () => values.clear(),
  });
});
afterEach(cleanup);
it("orders accounts by natural name by default and keeps an explicit balance sort", () => {
  const records = [
    account("Card 10", { balance: 400 }),
    account("card 2"),
    account("Alpha", { balance: 200 }),
  ];
  const names = () =>
    within(screen.getByRole("table", { name: "Accounts" }))
      .getAllByRole("button", { name: /^Open account / })
      .map((button) => button.getAttribute("aria-label"));
  const view = setup("/finances/accounts", "owner-a", records);
  expect(names()).toEqual(["Open account Alpha", "Open account card 2", "Open account Card 10"]);
  view.unmount();
  setup("/finances/accounts?accountSort=balance", "owner-a", records);
  expect(names()).toEqual(["Open account Card 10", "Open account Alpha", "Open account card 2"]);
  expect(records[0]?.name).toBe("Card 10");
});
it("shows credit cards first in a carousel and exposes every account in the standard view", () => {
  const { onEdit } = setup();
  const cards = screen.getByRole("region", { name: "Cards" });
  expect(within(cards).getByText("Travel card")).toBeVisible();
  expect(within(cards).queryByText("Everyday checking")).toBeNull();
  expect(
    within(cards).getByText("Debit card", { selector: ".financial-account-card__name" }),
  ).toBeVisible();
  const options = within(cards).getByRole("button", { name: "Account options for Travel card" });
  expect(options).toHaveTextContent("Details");
  expect(options.closest('[data-slot="financial-account-card"]')).not.toBeNull();
  const table = screen.getByRole("table", { name: "Accounts" });
  expect(within(table).getByText("Retirement")).toBeVisible();
  const type = within(table).getByText("Credit card", { selector: '[data-slot="badge"]' });
  expect(type.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  expect(
    within(table).getByRole("button", { name: "Open account Travel card" }),
  ).not.toHaveTextContent("Credit card");
  fireEvent.click(within(table).getByRole("button", { name: "Open account Everyday checking" }));
  expect(onEdit).toHaveBeenCalledWith(accounts[1]);
});
it("searches across type, institution and name, and clears only this view's scope", () => {
  setup("/finances/accounts?review=open&planning=excluded");
  expect(screen.queryByRole("region", { name: "Cards" })).toBeNull();
  fireEvent.change(screen.getByRole("textbox", { name: "Search accounts" }), {
    target: { value: "nothing matches" },
  });
  expect(screen.getByText("No matching accounts")).toBeVisible();
  expect(screen.queryByRole("table", { name: "Accounts" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Table actions" })).toBeNull();
  expect(screen.queryByRole("checkbox", { name: "Select all rows on this page" })).toBeNull();
  expect(screen.queryByText("0 of 5 accounts")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Clear search and filters" }));
  expect(screen.getByLabelText("Location")).toHaveTextContent("?review=open");
  fireEvent.change(screen.getByRole("textbox", { name: "Search accounts" }), {
    target: { value: "example brokerage" },
  });
  expect(screen.getByRole("button", { name: "Open account Retirement" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Open account Travel card" })).toBeNull();
});
it("combines type, institution, connection and planning filters", () => {
  setup(
    "/finances/accounts?accountType=bank&institution=Example+Bank&accountState=connected&planning=included",
  );
  expect(screen.getByRole("button", { name: "Open account Everyday checking" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Open account Travel card" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Open account Manual loan" })).toBeNull();
});
it("lets the user choose an account type through the shared filters", async () => {
  setup();
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Filters" }));
  await user.click(screen.getByRole("button", { name: "Account type: All types" }));
  await user.click(screen.getByRole("menuitemradio", { name: "Investment account" }));
  expect(screen.getByLabelText("Location")).toHaveTextContent("accountType=investment");
  await user.click(screen.getByRole("button", { name: "Done" }));
  expect(screen.getByRole("button", { name: "Open account Retirement" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Open account Everyday checking" })).toBeNull();
});
it("saves table customization under the authenticated owner's key", async () => {
  setup();
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Table actions" }));
  await user.click(screen.getByRole("menuitem", { name: "Table Options" }));
  await user.click(screen.getByRole("switch", { name: "Wrap long text" }));
  const saved = JSON.parse(
    localStorage.getItem("nohmi:data-view:finance-accounts:owner-a") ?? "{}",
  );
  expect(saved.wrap).toBe(true);
  expect(localStorage.getItem("nohmi:data-view:finance-accounts:owner-b")).toBeNull();
});

it("exposes edit and transaction commands without an overflow menu", () => {
  const { onEdit } = setup();
  const actions = screen.getByRole("group", { name: "Actions for Everyday checking" });
  fireEvent.click(within(actions).getByRole("button", { name: "Edit Everyday checking" }));
  expect(onEdit).toHaveBeenCalledExactlyOnceWith(accounts[1]);
  expect(
    within(actions).getByRole("link", { name: "Transactions for Everyday checking" }),
  ).toHaveAttribute("href", "/finances/transactions?accountId=Everyday%20checking");
});

it("filters on multiple institutions and keeps planning and search when they are cleared", async () => {
  vi.stubGlobal("webkit", { messageHandlers: { nohmiGlass: { postMessage: vi.fn() } } });
  try {
    const user = userEvent.setup();
    setup("/finances/accounts?planning=included&accountSearch=card");
    const location = screen.getByLabelText("Location");
    await user.click(screen.getByRole("button", { name: /^Institution:/ }));
    const field = screen.getByRole("combobox", { name: "Search Institution" });
    await user.type(field, "brokerage{Shift>}{Enter}{/Shift}");
    expect(location).toHaveTextContent("institution=Example+Brokerage");
    await user.type(field, "bank{Enter}");
    expect(location).toHaveTextContent("institution=Example+Brokerage&institution=Example+Bank");
    expect(screen.getByRole("button", { name: "Institution: 2 selected" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^Institution:/ }));
    await user.click(screen.getByRole("option", { name: "Example Bank" }));
    expect(location).not.toHaveTextContent("institution=Example+Bank");
    await user.click(screen.getByRole("option", { name: "All institutions" }));
    expect(location).toHaveTextContent("?planning=included&accountSearch=card");
    expect(location).not.toHaveTextContent("institution=");
  } finally {
    vi.unstubAllGlobals();
  }
});

function renderView(
  initial: string,
  props: Partial<React.ComponentProps<typeof FinanceAccountsView>> = {},
) {
  // An earlier test unstubs every global, so restore the carousel's observer here.
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const onEdit = vi.fn();
  render(
    <MemoryRouter initialEntries={[initial]}>
      <TooltipProvider>
        <FinanceAccountsView
          accounts={accounts}
          duplicateGroups={[]}
          onEdit={onEdit}
          attentionAction={() => null}
          {...props}
        />
        <Location />
      </TooltipProvider>
    </MemoryRouter>,
  );
  return { onEdit };
}
const rowOrder = () =>
  screen
    .getAllByRole("button", { name: /^Open account / })
    .map((row) => row.getAttribute("aria-label")?.replace("Open account ", ""));

it.each([
  ["institution", ["Debit card", "Everyday checking", "Manual loan", "Travel card", "Retirement"]],
  ["type", ["Everyday checking", "Travel card", "Debit card", "Manual loan", "Retirement"]],
])("sorts accounts by %s with the name as a tiebreaker", (sort, expected) => {
  renderView(`/finances/accounts?accountSort=${sort}`);
  expect(rowOrder()).toEqual(expected);
});

it("sorts balances by currency then size and keeps unknown balances last", () => {
  renderView("/finances/accounts?accountSort=balance", {
    accounts: [
      account("Unknown a", { balance: null }),
      account("Small", { balance: 5 }),
      account("Euro", { balance: 900, currencyCode: "EUR" }),
      account("Large", { balance: 500 }),
      account("Unknown b", { balance: null }),
      account("Large twin", { balance: 500 }),
    ],
  });
  expect(rowOrder()).toEqual(["Euro", "Large", "Large twin", "Small", "Unknown a", "Unknown b"]);
});

it("narrows to accounts needing attention and offers duplicate comparison", () => {
  const onCompareDuplicates = vi.fn();
  renderView("/finances/accounts?accountState=attention", {
    accounts: [
      ...accounts,
      account("Old checking", { status: "needs_reauth" }),
      account("Synced savings", {
        synchronization: {
          ...account("template").synchronization,
          message: "Last sync took longer",
        },
      }),
    ],
    duplicateGroups: [{ accountIds: ["Everyday checking", "Synced savings"] }],
    onCompareDuplicates,
  });
  expect(rowOrder()).toEqual(["Everyday checking", "Old checking", "Synced savings"]);
  const table = screen.getByRole("table", { name: "Accounts" });
  expect(within(table).getAllByText("Needs attention").length).toBeGreaterThan(0);
  expect(within(table).getByText("Reconnect required")).toBeVisible();
  expect(within(table).getByText("Possible duplicate of Synced savings")).toBeVisible();
  expect(within(table).getByText("Last sync took longer")).toBeVisible();
  fireEvent.click(
    within(table).getByRole("button", { name: "Compare duplicates for Everyday checking" }),
  );
  expect(onCompareDuplicates).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ id: "Everyday checking" }),
  );
  expect(
    within(table).queryByRole("button", { name: "Compare duplicates for Old checking" }),
  ).toBeNull();
});

it("narrows to manually tracked accounts and clears the search from the address", () => {
  renderView("/finances/accounts?accountState=manual&accountSearch=loan");
  expect(rowOrder()).toEqual(["Manual loan"]);
  expect(screen.getByText("Manually tracked", { selector: '[data-slot="badge"]' })).toBeVisible();
  fireEvent.change(screen.getByRole("textbox", { name: "Search accounts" }), {
    target: { value: "" },
  });
  expect(screen.getByLabelText("Location")).toHaveTextContent("?accountState=manual");
  expect(screen.getByLabelText("Location")).not.toHaveTextContent("accountSearch");
});

it("keeps table customization for a signed-out view in memory only for this owner", async () => {
  renderView("/finances/accounts");
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Table actions" }));
  await user.click(screen.getByRole("menuitem", { name: "Table Options" }));
  await user.click(screen.getByRole("switch", { name: "Wrap long text" }));
  expect(localStorage.getItem("nohmi:data-view:finance-accounts:owner-a")).toBeNull();
  expect(screen.getByRole("switch", { name: "Wrap long text" })).toBeChecked();
});
