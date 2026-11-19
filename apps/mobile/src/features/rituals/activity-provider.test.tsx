// @vitest-environment jsdom
import { cleanup, render, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { RitualActivityProvider } from "./activity-provider.ios";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  data: {} as { current: unknown; upcoming?: unknown[] },
  owner: "owner" as string | null,
  authStatus: null as string | null,
  storedOwner: null as string | null,
  instances: [] as { update: ReturnType<typeof vi.fn>; end: ReturnType<typeof vi.fn> }[],
  start: vi.fn(),
  schedule: vi.fn(),
  error: vi.fn(),
  refetch: vi.fn(),
}));
const active = {
  id: "morning",
  status: "pending",
  dueAt: "2000-01-01T00:00:00Z",
  expiresAt: "2099-01-01T00:00:00Z",
  snoozedUntil: null,
  responses: [],
  definition: {
    title: "Morning",
    steps: [{ id: "water", label: "Drink water", kind: "checkbox" }],
  },
};
vi.mock("expo-secure-store", () => ({
  getItemAsync: async () => h.storedOwner,
  setItemAsync: async (_key: string, owner: string) => {
    h.storedOwner = owner;
  },
  deleteItemAsync: async () => {
    h.storedOwner = null;
  },
}));
vi.mock("expo-constants", () => ({ default: { executionEnvironment: "standalone" } }));
vi.mock("react-native", () => ({
  AppState: { currentState: "active", addEventListener: () => ({ remove: vi.fn() }) },
}));
vi.mock("../auth/context", () => ({
  useAuth: () => ({
    state: {
      status: h.authStatus ?? (h.owner ? "signedIn" : "signedOut"),
      user: h.owner ? { id: h.owner } : null,
    },
    session: { api: vi.fn() },
  }),
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({ data: h.data, refetch: h.refetch }),
}));
vi.mock("./live-activity", () => ({
  default: { getInstances: () => h.instances, start: h.start, syncScheduled: h.schedule },
}));
vi.mock("sonner-native", () => ({ toast: { error: h.error } }));
beforeEach(() => {
  vi.clearAllMocks();
  h.owner = "owner";
  h.authStatus = null;
  h.storedOwner = null;
  h.data = { current: active };
  h.instances = [];
  h.schedule.mockResolvedValue(true);
});
afterEach(async () => {
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 0));
});
it("starts only once for a dismissed occurrence and schedules future handoffs", async () => {
  const view = render(<RitualActivityProvider />);
  await waitFor(() => expect(h.start).toHaveBeenCalledOnce());
  h.data = { current: { ...active, revision: 2 } };
  view.rerender(<RitualActivityProvider />);
  await waitFor(() => expect(h.schedule).toHaveBeenCalledTimes(3));
  expect(h.start).toHaveBeenCalledOnce();
});
it("removes a confirmed completed activity even if future scheduling fails", async () => {
  const view = render(<RitualActivityProvider />);
  await waitFor(() => expect(h.start).toHaveBeenCalledOnce());
  const instance = { update: vi.fn(), end: vi.fn().mockResolvedValue(undefined) };
  h.instances = [instance];
  h.schedule.mockRejectedValueOnce(new Error("Not allowed"));
  h.data = { current: { ...active, status: "completed" } };
  view.rerender(<RitualActivityProvider />);
  await waitFor(() => expect(instance.end).toHaveBeenCalledWith("immediate"));
  expect(h.error).toHaveBeenCalled();
});
it("clears active and scheduled content when signing out", async () => {
  const view = render(<RitualActivityProvider />);
  await waitFor(() => expect(h.start).toHaveBeenCalledOnce());
  const instance = { update: vi.fn(), end: vi.fn().mockResolvedValue(undefined) };
  h.instances = [instance];
  h.owner = null;
  view.rerender(<RitualActivityProvider />);
  await waitFor(() => expect(instance.end).toHaveBeenCalledWith("immediate"));
  expect(h.schedule).toHaveBeenLastCalledWith([]);
  expect(h.start).toHaveBeenCalledOnce();
});
it("starts a fresh activity for the next ritual instead of inheriting the old activity's lifetime", async () => {
  const view = render(<RitualActivityProvider />);
  await waitFor(() => expect(h.start).toHaveBeenCalledOnce());
  const previous = { update: vi.fn(), end: vi.fn().mockResolvedValue(undefined) };
  h.instances = [previous];
  h.data = {
    current: { ...active, id: "evening", definition: { ...active.definition, title: "Evening" } },
  };
  view.rerender(<RitualActivityProvider />);
  await waitFor(() => expect(h.start).toHaveBeenCalledTimes(2));
  expect(previous.end).toHaveBeenCalledWith("immediate");
  expect(previous.update).not.toHaveBeenCalled();
});

it("does not let a discarded Strict Mode effect start a duplicate activity", async () => {
  render(
    <StrictMode>
      <RitualActivityProvider />
    </StrictMode>,
  );
  await waitFor(() => expect(h.start).toHaveBeenCalledOnce());
  expect(h.schedule).toHaveBeenLastCalledWith([]);
});

it("preserves the same owner's native schedules on an offline launch", async () => {
  h.storedOwner = "owner";
  h.data = undefined as unknown as typeof h.data;
  const existing = { update: vi.fn(), end: vi.fn() };
  h.instances = [existing];
  const view = render(<RitualActivityProvider />);
  await new Promise((resolve) => setTimeout(resolve, 0));
  view.unmount();
  expect(existing.end).not.toHaveBeenCalled();
  expect(h.schedule).not.toHaveBeenCalled();
});

it("does not interpret session restoration or an offline session as signing out", async () => {
  h.storedOwner = "owner";
  h.owner = null;
  h.authStatus = "checking";
  const existing = { update: vi.fn(), end: vi.fn() };
  h.instances = [existing];
  const view = render(<RitualActivityProvider />);
  h.authStatus = "unavailable";
  view.rerender(<RitualActivityProvider />);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(existing.end).not.toHaveBeenCalled();
  expect(h.schedule).not.toHaveBeenCalled();
  expect(h.storedOwner).toBe("owner");
});
