// @vitest-environment jsdom
import type { Reminder } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { useReminderCompletion } from "./reminder-completion";

type ToastOptions = { id?: string; action?: { label: string; onClick: () => void } };
const h = vi.hoisted(() => ({
  me: { id: "user-a" },
  api: {} as Record<string, unknown>,
  toast: {
    loading: vi.fn((_title: string, _options?: ToastOptions) => "toast-1"),
    success: vi.fn((_title: string, _options?: ToastOptions) => "toast-1"),
    error: vi.fn((_title: string, _options?: ToastOptions) => "toast-1"),
    dismiss: vi.fn(),
  },
}));
vi.mock("sonner", () => ({ toast: h.toast }));
vi.mock("../../api", () => ({
  api: new Proxy({}, { get: (_target, key: string) => h.api[key] }),
  errorMessage: (error: Error) => error.message,
}));

const id = "00000000-0000-4000-8000-000000000301";
const at = (minute: number) => `2026-12-07T14:${String(minute).padStart(2, "0")}:00.000Z`;
let queryClient: QueryClient;
const wrapper = ({ children }: PropsWithChildren) => (
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
);

beforeEach(() => {
  vi.clearAllMocks();
  h.me = { id: "user-a" };
  h.api = { getMe: vi.fn(async () => h.me) };
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.setQueryDefaults(["me"], { staleTime: Number.POSITIVE_INFINITY });
  queryClient.setQueryData(["me"], h.me);
});

it("guards the first write on a fresh read and Undo on the version the write returned", async () => {
  h.api.getReminder = vi.fn(async () => ({ id, updatedAt: at(0) }) as Reminder);
  h.api.completeReminder = vi.fn(
    async (_id: string, done: boolean) => ({ id, updatedAt: done ? at(1) : at(2) }) as Reminder,
  );
  const { result } = renderHook(() => useReminderCompletion(), { wrapper });
  await act(async () => {
    expect(await result.current.setCompleted(id, true)).toBe(true);
  });
  expect(h.api.completeReminder).toHaveBeenCalledWith(id, true, at(0));
  const undo = h.toast.success.mock.calls[0]?.[1]?.action;
  expect(undo?.label).toBe("Undo");
  await act(async () => undo?.onClick());
  expect(h.api.completeReminder).toHaveBeenLastCalledWith(id, false, at(1));
  expect(h.api.getReminder).toHaveBeenCalledOnce();
  // The Undo result offers no further Undo.
  expect(h.toast.success).toHaveBeenLastCalledWith("Reminder reopened.", { id: "toast-1" });
});

it("drops a write that resolves after the account was replaced", async () => {
  let release: (reminder: Reminder) => void = () => {};
  h.api.completeReminder = vi.fn(() => new Promise<Reminder>((done) => (release = done)));
  const { result, rerender } = renderHook(() => useReminderCompletion(), { wrapper });
  let pending: Promise<boolean> = Promise.resolve(false);
  act(() => {
    pending = result.current.setCompleted(id, false, { expectedUpdatedAt: at(1) });
  });
  h.me = { id: "user-b" };
  act(() => queryClient.setQueryData(["me"], h.me));
  rerender();
  await act(async () => {
    release({ id, updatedAt: at(2) } as Reminder);
    expect(await pending).toBe(false);
  });
  expect(h.toast.dismiss).toHaveBeenCalledWith("toast-1");
  expect(h.toast.success).not.toHaveBeenCalled();
  expect(h.toast.error).not.toHaveBeenCalled();
});

it("suppresses success and Undo when the account changes during refresh", async () => {
  h.api.completeReminder = vi.fn(async () => ({ id, updatedAt: at(2) }));
  vi.spyOn(queryClient, "invalidateQueries").mockImplementationOnce(async () => {
    queryClient.setQueryData(["me"], { id: "user-b" });
  });
  const { result } = renderHook(() => useReminderCompletion(), { wrapper });
  await act(async () => {
    expect(await result.current.setCompleted(id, true, { expectedUpdatedAt: at(1) })).toBe(false);
  });
  expect(h.api.completeReminder).toHaveBeenCalledOnce();
  expect(h.toast.dismiss).toHaveBeenCalledWith("toast-1");
  expect(h.toast.success).not.toHaveBeenCalled();
});

it.each([
  "resolved",
  "rejected",
])("drops a %s reminder read from the previous account", async (outcome) => {
  h.api.getReminder = vi.fn(async () => {
    queryClient.setQueryData(["me"], { id: "user-b" });
    if (outcome === "rejected") throw new Error("offline");
    return { id, updatedAt: at(1) };
  });
  h.api.completeReminder = vi.fn();
  const { result } = renderHook(() => useReminderCompletion(), { wrapper });
  await act(async () => {
    expect(await result.current.setCompleted(id, true)).toBe(false);
  });
  expect(h.api.getReminder).toHaveBeenCalledOnce();
  expect(h.api.completeReminder).not.toHaveBeenCalled();
  expect(h.toast.dismiss).toHaveBeenCalledWith("toast-1");
  expect(h.toast.error).not.toHaveBeenCalled();
  expect(h.toast.success).not.toHaveBeenCalled();
});

it("ignores competing taps and reports a rejected reopen on the original toast", async () => {
  h.api.completeReminder = vi.fn().mockRejectedValue(new Error("offline"));
  const { result } = renderHook(() => useReminderCompletion(), { wrapper });
  await act(async () => {
    const first = result.current.setCompleted(id, false, { expectedUpdatedAt: at(1) });
    expect(await result.current.setCompleted(id, true)).toBe(false);
    expect(await first).toBe(false);
  });
  expect(h.api.completeReminder).toHaveBeenCalledExactlyOnceWith(id, false, at(1));
  expect(h.toast.loading).toHaveBeenCalledOnce();
  expect(h.toast.error).toHaveBeenCalledExactlyOnceWith(
    expect.stringContaining("reopen this reminder"),
    { id: "toast-1" },
  );
  expect(h.toast.success).not.toHaveBeenCalled();
  expect(result.current.pending).toBe(false);
});
