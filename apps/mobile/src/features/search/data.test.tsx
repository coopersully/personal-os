// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useWorkspaceSearch } from "./data";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  searchWorkspace: vi.fn(),
  getWorkspaceSettings: vi.fn(async () => ({ preferences: { includeArchivedInSearch: true } })),
}));
vi.mock("sonner-native", () => ({ toast: { error: vi.fn(), loading: vi.fn(), success: vi.fn() } }));
vi.mock("../auth/context", () => {
  const api = h;
  return { useAuth: () => ({ state: { user: { id: "owner" } }, session: { api: () => api } }) };
});

beforeEach(() => {
  vi.useFakeTimers();
  h.searchWorkspace.mockReset().mockResolvedValue({ items: [], nextOffset: null });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("asks Mail last, so a slow mailbox holds up nothing else", async () => {
  const asked: string[] = [];
  h.searchWorkspace.mockImplementation((workspace: string) => {
    asked.push(workspace);
    return workspace === "mail"
      ? new Promise(() => undefined)
      : Promise.resolve({ items: [], nextOffset: null, coverage: "synced" });
  });
  const client = new QueryClient();
  const wrapper = ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const view = renderHook(
    () => useWorkspaceSearch(["tasks", "mail", "finances", "calendar", "notes"], "invoice", null),
    { wrapper },
  );
  for (let turn = 0; turn < 9; turn += 1) await act(async () => vi.advanceTimersByTimeAsync(300));
  expect(asked).toEqual(["tasks", "finances", "calendar", "notes", "mail"]);
  // Notes has no settings to read first.
  expect(h.getWorkspaceSettings).not.toHaveBeenCalledWith("notes");
  expect(view.result.current.groups.map(({ workspace, status }) => [workspace, status])).toEqual([
    ["tasks", "ready"],
    ["mail", "waiting"],
    ["finances", "ready"],
    ["calendar", "ready"],
    ["notes", "ready"],
  ]);
  client.clear();
});

it("searches a long sentence by the first words the server accepts", async () => {
  const client = new QueryClient();
  const wrapper = ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const typed =
    "Ask the the landlord whether The new boiler can be fitted before the first week of January";
  const view = renderHook(() => useWorkspaceSearch(["tasks"], typed, true), { wrapper });
  await act(async () => vi.advanceTimersByTimeAsync(300));
  await act(async () => vi.advanceTimersByTimeAsync(10));
  const { q } = h.searchWorkspace.mock.calls[0]?.[1] ?? {};
  expect(new Set(String(q).toLowerCase().split(" ")).size).toBe(12);
  expect(typed.startsWith(q)).toBe(true);
  expect(view.result.current.groups[0]?.status).toBe("ready");
  client.clear();
});
