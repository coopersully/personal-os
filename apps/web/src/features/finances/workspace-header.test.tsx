// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FinanceCreateButton } from "./workspace-header";

const readiness = vi.hoisted(() => ({
  manualCreationVisible: true as boolean | undefined,
  workspaceAccessible: true,
}));
vi.mock("./use-finance-workspace-readiness", () => ({
  useFinanceWorkspaceReadiness: () => ({
    manualCreationVisible: readiness.manualCreationVisible,
    readiness: { workspaceAccessible: readiness.workspaceAccessible },
    isPending: false,
    isError: false,
  }),
}));
vi.mock("./plaid-connect", () => ({
  PlaidConnectButton: () => <button type="button">Connect bank</button>,
}));
vi.mock("./accounts-page", () => ({
  ManualAccountEditor: ({ onClose }: { onClose: () => void }) => (
    <button type="button" onClick={onClose}>
      Close manual account
    </button>
  ),
}));

function Address() {
  const location = useLocation();
  return (
    <output aria-label="Address">{location.pathname + location.search + location.hash}</output>
  );
}
function mount(path: string, props: Parameters<typeof FinanceCreateButton>[0] = {}) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <FinanceCreateButton {...props} />
        <Address />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  readiness.manualCreationVisible = true;
  readiness.workspaceAccessible = true;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("opens the add-transaction form in place while keeping the ledger filters", async () => {
  mount("/finances/transactions?categoryId=food", { kind: "transaction" });
  await userEvent.click(screen.getByRole("button", { name: "Add transaction" }));
  expect(screen.getByLabelText("Address")).toHaveTextContent(
    "/finances/transactions?categoryId=food#finance-add-transaction",
  );
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("hides the transaction shortcut where manual transactions are unavailable", () => {
  readiness.workspaceAccessible = false;
  mount("/finances/transactions", { kind: "transaction" });
  expect(screen.queryByRole("button", { name: "Add transaction" })).not.toBeInTheDocument();
});

it("opens a fresh transaction form from another Finance page and reports the choice", async () => {
  const onSelect = vi.fn();
  mount("/finances/spending?period=month", { onSelect });
  await userEvent.click(screen.getByRole("button", { name: "Add in Finances" }));
  expect(screen.getByRole("heading", { name: "What would you like to add?" })).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: /Transaction/ }));
  expect(onSelect).toHaveBeenCalledOnce();
  expect(screen.getByLabelText("Address")).toHaveTextContent(
    /^\/finances\/transactions#finance-add-transaction$/,
  );
});

it("closes the add chooser on Escape and labels the macOS action", async () => {
  vi.stubGlobal("webkit", { messageHandlers: { nohmiGlass: { postMessage: vi.fn() } } });
  mount("/finances");
  const add = screen.getByRole("button", { name: "Add in Finances" });
  expect(add).toHaveAttribute("data-mac-action", "Add");
  await userEvent.click(add);
  expect(screen.getByRole("dialog")).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
});

it("goes straight to account choices without manual tracking when it is hidden", async () => {
  readiness.manualCreationVisible = false;
  mount("/finances");
  await userEvent.click(screen.getByRole("button", { name: "Add account" }));
  expect(
    screen.getByRole("heading", { name: "How would you like to add an account?" }),
  ).toBeVisible();
  expect(screen.getByRole("button", { name: "Connect bank" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Track account manually" })).not.toBeInTheDocument();
});

it("hands manual tracking to the account editor and returns when it closes", async () => {
  mount("/finances/accounts", { kind: "account" });
  await userEvent.click(screen.getByRole("button", { name: "Add account" }));
  await userEvent.click(screen.getByRole("button", { name: "Track account manually" }));
  await userEvent.click(screen.getByRole("button", { name: "Close manual account" }));
  expect(screen.queryByRole("button", { name: "Close manual account" })).not.toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("offers nothing while a setup task is in progress", () => {
  mount("/finances/transactions?financeTask=correct");
  expect(screen.queryByRole("button", { name: /^Add/ })).not.toBeInTheDocument();
});
