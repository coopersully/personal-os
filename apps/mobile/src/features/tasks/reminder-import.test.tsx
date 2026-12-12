// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useReminderImport } from "./reminder-import.ios";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  readOpen: vi.fn(),
  createTask: vi.fn(),
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
  choice: 1,
  epoch: 1,
  alert: vi.fn(),
  refresh: vi.fn(),
  client: {},
  toast: { loading: vi.fn(() => "loading"), success: vi.fn(), error: vi.fn(), dismiss: vi.fn() },
}));
vi.mock("expo", () => ({ requireOptionalNativeModule: () => h }));
vi.mock("expo-router", async () => {
  const { useEffect } = await import("react");
  return { useFocusEffect: (cb: () => void) => useEffect(cb, [cb]) };
});
vi.mock("expo-secure-store", () => ({
  getItemAsync: h.getItemAsync,
  setItemAsync: h.setItemAsync,
}));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => h.client }));
vi.mock("react-native", () => ({ Alert: { alert: h.alert } }));
vi.mock("./data", () => ({ refreshTaskReads: h.refresh }));
vi.mock("../auth/context", () => {
  const session = { epoch: () => h.epoch, api: () => ({ createTask: h.createTask }) };
  return { useAuth: () => ({ state: { user: { id: "owner" } }, session }) };
});
const one = {
  key: "12340000-0000-8000-8000-000000000001",
  title: "Buy milk",
  dueAt: "2026-12-15T15:00:00Z",
};
beforeEach(() => {
  vi.clearAllMocks();
  h.choice = 1;
  h.getItemAsync.mockResolvedValue(null);
  h.readOpen.mockResolvedValue([one]);
  h.alert.mockImplementation((_title, _message, actions) => actions[h.choice].onPress());
});
afterEach(cleanup);
it("records refusal without asking for system access and suppresses future offers", async () => {
  h.choice = 0;
  const first = renderHook(useReminderImport);
  await waitFor(() =>
    expect(h.setItemAsync).toHaveBeenCalledWith("tasks.reminder-import.owner", "declined"),
  );
  first.unmount();
  h.getItemAsync.mockResolvedValue("declined");
  renderHook(useReminderImport);
  await waitFor(() => expect(h.getItemAsync).toHaveBeenCalledTimes(2));
  expect(h.alert).toHaveBeenCalledTimes(1);
  expect(h.readOpen).not.toHaveBeenCalled();
  expect(h.createTask).not.toHaveBeenCalled();
});
it("retries partial imports with the same task keys and confirms only after all writes", async () => {
  h.readOpen.mockResolvedValue([
    one,
    { ...one, key: "12340000-0000-8000-8000-000000000002", title: "Wash car" },
  ]);
  h.createTask.mockResolvedValueOnce({}).mockRejectedValueOnce(Error("offline"));
  renderHook(useReminderImport);
  await waitFor(() => expect(h.toast.error).toHaveBeenCalled());
  expect(h.setItemAsync).not.toHaveBeenCalled();
  h.toast.error.mock.calls[0]?.[1].action.onClick();
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Copied 2 reminders", { id: "loading" }),
  );
  expect(h.createTask.mock.calls[0]).toEqual(h.createTask.mock.calls[2]);
  expect(h.createTask).toHaveBeenCalledWith(
    expect.objectContaining({ title: one.title, idempotencyKey: one.key, dueAt: one.dueAt }),
  );
  expect(h.setItemAsync).toHaveBeenCalledWith("tasks.reminder-import.owner", "copied");
});
it("does not copy reminders into a replaced session", async () => {
  h.readOpen.mockImplementationOnce(async () => {
    h.epoch++;
    return [one];
  });
  renderHook(useReminderImport);
  await waitFor(() => expect(h.toast.dismiss).toHaveBeenCalled());
  expect(h.createTask).not.toHaveBeenCalled();
  expect(h.setItemAsync).not.toHaveBeenCalled();
});
it("keeps permission denial retryable with one Sonner result", async () => {
  h.readOpen.mockRejectedValueOnce(Error("denied"));
  renderHook(useReminderImport);
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ id: "loading" }),
    ),
  );
  expect(h.createTask).not.toHaveBeenCalled();
  expect(h.setItemAsync).not.toHaveBeenCalled();
});

it.each([
  [[], "No open reminders to copy"],
  [[one], "Copied 1 reminder"],
] as const)("confirms the actual reminder count once across overlapping mounts (%#)", async (rows, message) => {
  h.readOpen.mockResolvedValueOnce(rows);
  renderHook(useReminderImport);
  renderHook(useReminderImport);
  await waitFor(() => expect(h.toast.success).toHaveBeenCalledWith(message, { id: "loading" }));
  expect(h.alert).toHaveBeenCalledTimes(1);
  expect(h.createTask).toHaveBeenCalledTimes(rows.length);
  expect(h.setItemAsync).toHaveBeenCalledTimes(1);
});
it("leaves the import retryable when the account changes during the final write", async () => {
  h.createTask.mockImplementationOnce(async () => {
    h.epoch++;
  });
  renderHook(useReminderImport);
  await waitFor(() => expect(h.toast.dismiss).toHaveBeenCalledWith("loading"));
  expect(h.setItemAsync).not.toHaveBeenCalled();
  expect(h.toast.success).not.toHaveBeenCalled();
  expect(h.refresh).not.toHaveBeenCalled();
});
it("ignores consent given after an account switch", async () => {
  h.alert.mockImplementationOnce((_title, _message, actions) => {
    h.epoch++;
    actions[1].onPress();
  });
  renderHook(useReminderImport);
  await waitFor(() => expect(h.alert).toHaveBeenCalled());
  expect(h.readOpen).not.toHaveBeenCalled();
  expect(h.setItemAsync).not.toHaveBeenCalled();
});
it("does not ask for device access if the saved choice cannot be read", async () => {
  h.getItemAsync.mockRejectedValueOnce(Error("locked"));
  renderHook(useReminderImport);
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t save your Reminders choice."),
  );
  expect(h.alert).not.toHaveBeenCalled();
  expect(h.readOpen).not.toHaveBeenCalled();
});
