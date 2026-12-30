// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { remindersAsTasks, useRemindersCopy } from "./reminders.ios";
import { remindersLine } from "./sources";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({}), useQuery: vi.fn() }));
const h = vi.hoisted(() => ({
  owner: "one",
  epoch: 1,
  stored: new Map<string, string>(),
  readOpen: vi.fn(),
  createTask: vi.fn(),
  refresh: vi.fn(async () => {}),
}));
vi.mock("react-native", () => import("../../../test/native"));
vi.mock("expo", () => ({ requireOptionalNativeModule: () => ({ readOpen: h.readOpen }) }));
vi.mock("expo-secure-store", () => ({
  getItemAsync: async (key: string) => h.stored.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => void h.stored.set(key, value),
}));
vi.mock("../tasks/data", () => ({ refreshTaskReads: h.refresh }));
vi.mock("../auth/context", () => ({
  useAuth: () => ({
    state: { user: { id: h.owner } },
    session: { epoch: () => h.epoch, api: () => ({ createTask: h.createTask }) },
  }),
}));
let owners = 0;
beforeEach(() => {
  vi.clearAllMocks();
  h.stored.clear();
  // The copy outlives its page, so each case is another person.
  h.owner = `owner-${owners++}`;
  h.epoch = 1;
  h.createTask.mockReset().mockResolvedValue({});
});
afterEach(cleanup);
const key = (last: number) => `00000000-0000-4000-8000-00000000000${last}`;

it("keeps the words, the notes and the due time, and nothing without words", () => {
  const tasks = remindersAsTasks([
    { key: key(1), title: "  Water plants ", notes: "Both of them" },
    { key: key(2), title: "   " },
    { key: key(3), title: "x".repeat(400), dueAt: "2027-01-02T09:00:00Z", timezone: "UTC" },
  ]);
  expect(tasks).toHaveLength(2);
  expect(tasks[0]).toMatchObject({ title: "Water plants", idempotencyKey: key(1) });
  expect(tasks[1]?.title).toHaveLength(240);
  expect(tasks[1]?.dueAt).toBe("2027-01-02T09:00:00Z");
});

it("copies once, says how many, and remembers it", async () => {
  h.readOpen.mockResolvedValue([
    { key: key(1), title: "One" },
    { key: key(2), title: "Two" },
  ]);
  // One was copied before and changed in nohmi since: nohmi's own stays.
  h.createTask.mockRejectedValueOnce(
    new ApiClientError({ code: "conflict", message: "Already used", status: 409 }),
  );
  const { result } = renderHook(() => useRemindersCopy());
  act(() => result.current?.start());
  await waitFor(() => expect(result.current?.copy).toEqual({ status: "copied", total: 2 }));
  expect(h.createTask).toHaveBeenCalledTimes(2);
  expect(h.refresh).toHaveBeenCalledOnce();
  expect([...h.stored.values()]).toEqual(["copied:2"]);
  act(() => result.current?.start());
  expect(h.readOpen).toHaveBeenCalledOnce();
});

it("shows what an earlier launch copied", async () => {
  h.stored.set(`tasks.reminder-import.${h.owner}`, "copied:4");
  const { result } = renderHook(() => useRemindersCopy());
  await waitFor(() => expect(result.current?.copy).toEqual({ status: "copied", total: 4 }));
});

it("tells a no from a failure, and either can be tried again", async () => {
  h.readOpen.mockRejectedValueOnce(
    Object.assign(new Error("no"), { code: "ERR_REMINDER_ACCESS_DENIED" }),
  );
  const { result } = renderHook(() => useRemindersCopy());
  act(() => result.current?.start());
  await waitFor(() => expect(result.current?.copy.status).toBe("denied"));
  h.readOpen.mockResolvedValue([{ key: key(1), title: "One" }]);
  h.createTask.mockRejectedValueOnce(new TypeError("offline"));
  act(() => result.current?.start());
  await waitFor(() => expect(result.current?.copy.status).toBe("failed"));
  act(() => result.current?.start());
  await waitFor(() => expect(result.current?.copy.status).toBe("copied"));
});

it("stops when another person signs in", async () => {
  h.readOpen.mockImplementation(async () => {
    h.epoch = 2;
    return [{ key: key(1), title: "One" }];
  });
  const { result } = renderHook(() => useRemindersCopy());
  act(() => result.current?.start());
  await waitFor(() => expect(result.current?.copy.status).toBe("idle"));
  expect(h.createTask).not.toHaveBeenCalled();
});

it("says each state in words", () => {
  expect(remindersLine({ status: "idle" })).toBe("Your open to-dos, from this iPhone");
  expect(remindersLine({ status: "reading" })).toBe("Reading your reminders…");
  expect(remindersLine({ status: "copying", done: 1, total: 3 })).toBe("1 of 3 copied");
  expect(remindersLine({ status: "copied", total: 1 })).toBe("1 to-do in Tasks");
  expect(remindersLine({ status: "copied", total: 0 })).toBe("No open to-dos to copy");
  expect(remindersLine({ status: "denied" })).toMatch(/iOS Settings/);
  expect(remindersLine({ status: "failed" })).toMatch(/Try again/);
});
