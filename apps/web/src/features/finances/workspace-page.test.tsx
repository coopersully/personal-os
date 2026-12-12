// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { api } from "../../api.js";
import { FinanceWorkspacePage } from "./workspace-page";

vi.mock("./use-finance-workspace-readiness", () => ({
  useFinanceWorkspaceReadiness: () => ({
    snapshot: { existingAccess: true, completedAt: null },
    readiness: { workspaceAccessible: true },
    isPending: false,
    isError: false,
  }),
}));

const { activityProps } = vi.hoisted(() => ({ activityProps: vi.fn() }));
vi.mock("../../api.js", () => ({
  api: { listFinanceActivity: vi.fn(), getFinanceActivityEvidence: vi.fn() },
}));
vi.mock("./conversation-page.js", () => ({
  FinanceConversationPage: ({ ownerId }: { ownerId: string }) => <p>Chat for {ownerId}</p>,
}));
vi.mock("./automations-page.js", () => ({
  FinanceAutomationsPage: () => <p>Automations destination</p>,
}));
vi.mock("./activity-page.js", () => ({
  FinanceActivityPage: (props: {
    ownerId: string;
    readActivity: unknown;
    readEvidence: unknown;
  }) => {
    activityProps(props);
    return (
      <p>
        Activity for {props.ownerId}: {typeof props.readActivity}
      </p>
    );
  },
}));
vi.mock("./spending-page", () => ({ FinanceSpendingPage: () => <p>Spending destination</p> }));
vi.mock("./use-finance-open-sync", () => ({ useFinanceOpenSync: () => undefined }));
vi.mock("./spending-transactions-link", () => ({
  SpendingTransactionsLink: () => <p>Spending transactions</p>,
}));
vi.mock("./overview-page.js", () => ({ FinanceOverviewPage: () => <p>Overview destination</p> }));

it.each([
  ["chat", "Chat for owner-one"],
  ["automations", "Automations destination"],
  ["activity", "Activity for owner-one: function"],
  ["spending", "Spending destination"],
])("routes Finance %s to its owned destination", (section, text) => {
  render(
    <MemoryRouter initialEntries={[`/finances/${section}`]}>
      <FinanceWorkspacePage ownerId="owner-one" />
    </MemoryRouter>,
  );
  expect(screen.getByText(text)).toBeInTheDocument();
  if (section === "activity") {
    expect(activityProps).toHaveBeenLastCalledWith(
      expect.objectContaining({
        ownerId: "owner-one",
        readActivity: api.listFinanceActivity,
        readEvidence: api.getFinanceActivityEvidence,
      }),
    );
  }
});

function Address() {
  const location = useLocation();
  return <output aria-label="Address">{location.pathname + location.search}</output>;
}

// Expo-written Finance addresses (inventory A-F3 and A-F5) also open here, keeping their state.
it.each([
  ["/finances/assistant?view=Conversation", "Chat for owner-one"],
  [
    "/finances/assistant?view=Conversation&transactionId=10000000-0000-4000-8000-000000000001",
    "Chat for owner-one",
  ],
  ["/finances/assistant?view=Activity", "Activity for owner-one: function"],
  ["/finances/spending?mode=Transactions&period=month", "Spending transactions"],
  ["/finances/spending?mode=Summary&period=month", "Spending destination"],
])("opens %s on its matching destination", (address, text) => {
  render(
    <MemoryRouter initialEntries={[address]}>
      <FinanceWorkspacePage ownerId="owner-one" />
      <Address />
    </MemoryRouter>,
  );
  expect(screen.getByText(text)).toBeInTheDocument();
  expect(screen.getByLabelText("Address")).toHaveTextContent(address);
});

it.each([
  "/finances/assistant",
  "/finances/assistant?view=For+you",
])("opens the review queue for %s instead of the overview fallback", (address) => {
  render(
    <MemoryRouter initialEntries={[address]}>
      <FinanceWorkspacePage ownerId="owner-one" />
      <Address />
    </MemoryRouter>,
  );
  expect(screen.getByLabelText("Address")).toHaveTextContent("/finances?review=open");
});
