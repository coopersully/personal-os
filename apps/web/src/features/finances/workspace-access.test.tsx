// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FinanceWorkspaceAccess } from "./workspace-access";

const mocks = vi.hoisted(() => ({
  state: {
    snapshot: undefined as unknown,
    readiness: undefined as unknown,
    isPending: true,
    isError: false,
    error: null as unknown,
    reload: vi.fn(),
  },
  error: vi.fn(),
  openSync: vi.fn(),
}));
vi.mock("./use-finance-open-sync", () => ({ useFinanceOpenSync: mocks.openSync }));
vi.mock("./use-finance-workspace-readiness", () => ({
  useFinanceWorkspaceReadiness: () => mocks.state,
}));
vi.mock("sonner", () => ({ toast: { error: mocks.error, loading: vi.fn(), dismiss: vi.fn() } }));
afterEach(cleanup);
it("asks for a Finance sync whenever the workspace is shown", () => {
  show("/finances");
  expect(mocks.openSync).toHaveBeenCalled();
});
beforeEach(() => {
  mocks.state.snapshot = undefined;
  mocks.state.readiness = undefined;
  mocks.state.isPending = true;
  mocks.state.isError = false;
  mocks.state.error = null;
  vi.clearAllMocks();
});
function show(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/finances/setup" element={<p>Setup route</p>} />
        <Route
          path="*"
          element={
            <FinanceWorkspaceAccess>
              <p>Domain task</p>
            </FinanceWorkspaceAccess>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}
it("does not infer new access or redirect from loading or failure", async () => {
  const mounted = show("/finances/spending");
  expect(screen.queryByText("Setup route")).toBeNull();
  expect(screen.queryByText("Domain task")).toBeNull();
  expect(screen.getByRole("status", { name: "Loading finances" })).toBeTruthy();
  expect(screen.queryByRole("link", { name: "Open setup" })).toBeNull();
  mounted.unmount();
  mocks.state.isPending = false;
  mocks.state.isError = true;
  mocks.state.error = new Error("offline");
  show("/finances/spending");
  expect(screen.queryByText("Setup route")).toBeNull();
  expect(screen.getByRole("button", { name: "Retry Finance setup" })).toBeTruthy();
  await waitFor(() => expect(mocks.error).toHaveBeenCalled());
});
it("routes confirmed new owners to setup but preserves task-specific repairs", () => {
  mocks.state.snapshot = { existingAccess: false, completedAt: null };
  mocks.state.readiness = { workspaceAccessible: false };
  let view = show("/finances/transactions");
  expect(screen.getByText("Setup route")).toBeTruthy();
  view.unmount();
  view = show("/finances/transactions?financeTask=correct");
  expect(screen.getByText("Domain task")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Return to setup" })).toBeTruthy();
  view.unmount();
  show("/finances/spending?financeTask=correct");
  expect(screen.getByText("Setup route")).toBeTruthy();
});
it.each(["accounts", "chat", "automations", "review", "activity"])(
  "keeps %s repair/evidence reachable without access evidence",
  (section) => {
    show(`/finances/${section}`);
    expect(screen.getByText("Domain task")).toBeTruthy();
  },
);
it.each([
  { completedAt: "2026-10-18T00:00:00Z", existingAccess: false },
  { completedAt: null, existingAccess: true },
])("never relocks completed or grandfathered owners", (snapshot) => {
  mocks.state.snapshot = snapshot;
  mocks.state.readiness = { workspaceAccessible: true };
  show("/finances/spending");
  expect(screen.getByText("Domain task")).toBeTruthy();
  expect(screen.queryByText("Setup route")).toBeNull();
});

it.each([
  ["/finances/transactions?financeTask=import", "Import your records"],
  ["/finances/plan?financeTask=approve", "Review your budget approval"],
])("keeps the %s setup task open with its label", (path, label) => {
  mocks.state.snapshot = { existingAccess: false, completedAt: null };
  mocks.state.readiness = { workspaceAccessible: false };
  mocks.state.isPending = false;
  show(path);
  expect(screen.getByText(label)).toBeTruthy();
  expect(screen.getByText("Domain task")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Return to setup" }).getAttribute("href")).toBe(
    "/finances/setup",
  );
});

it("offers setup without a retry when setup evidence is simply absent", () => {
  mocks.state.isPending = false;
  show("/finances/spending");
  expect(screen.queryByRole("button", { name: "Retry Finance setup" })).toBeNull();
  expect(screen.getByRole("link", { name: "Open setup" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "Manage accounts" })).toBeTruthy();
  expect(mocks.error).not.toHaveBeenCalled();
});
