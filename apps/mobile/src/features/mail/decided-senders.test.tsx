// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DecidedSenders } from "./decided-senders";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({
  list: vi.fn(),
  screen: vi.fn(async () => {}),
  toast: { error: vi.fn(), loading: vi.fn(() => "t"), success: vi.fn(), dismiss: vi.fn() },
}));
vi.mock("react-native", async () => import("../../../test/native"));
vi.mock("../../components/device-storage", () => ({
  getItemAsync: async () => null,
  setItemAsync: async () => {},
}));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("./data", () => ({
  useMail: () => ({ owner: "owner", api: { listScreenedMailSenders: h.list } }),
}));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { user: { id: "owner" } },
    session: {
      epoch: () => 0,
      api: () => ({ screenMailSender: h.screen }),
    },
  }),
}));
afterEach(cleanup);

const show = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <DecidedSenders />
    </QueryClientProvider>,
  );

it("lists the latest answers first and asks about a sender again on Undo", async () => {
  h.list.mockResolvedValue([
    { address: "old@example.test", decision: "allowed", decidedAt: "2026-12-01T00:00:00.000Z" },
    { address: "new@example.test", decision: "blocked", decidedAt: "2026-12-02T00:00:00.000Z" },
  ]);
  show();
  // Folded to its title and count until it is opened.
  const title = await screen.findByRole("button", { name: "You decided, 2" });
  expect(title).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByText("Screened out")).toBeNull();
  fireEvent.click(title);
  expect(screen.getByText("Screened out")).toBeTruthy();
  expect(screen.getByText("Let in to your inbox")).toBeTruthy();
  const undos = screen.getAllByRole("button", { name: /^Undo/ });
  expect(undos.map((button) => button.getAttribute("aria-label"))).toEqual([
    "Undo for new@example.test",
    "Undo for old@example.test",
  ]);
  fireEvent.click(undos[0] as HTMLElement);
  await waitFor(() => expect(h.screen).toHaveBeenCalledWith("new@example.test", null));
  await waitFor(() => expect(h.toast.success).toHaveBeenCalled());
  expect(screen.queryByText("Answer undone")).toBeNull();
});

it("shows nothing before the first answer", async () => {
  h.list.mockResolvedValue([]);
  const view = show();
  await waitFor(() => expect(h.list).toHaveBeenCalled());
  expect(view.container.textContent).toBe("");
});
