// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { ApiClientError } from "@personal-os/api-client";
import { taskDetailQueryOptions, taskQueryKeys } from "@personal-os/client-features/tasks";
import type { Task } from "@personal-os/domain";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { MemoryRouter } from "react-router-dom";
import { createAppQueryClient } from "@/lib/query-client";
import { useTaskCompletion } from "./task-completion";

type ToastOptions = {
  id?: string;
  description?: string;
  action?: { label: string; onClick?: () => void };
};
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

const origin = new URL(import.meta.env.VITE_API_BASE_URL || "/", window.location.origin).origin;
const scopeA = { accountId: "user-a", origin };
const ids = ["00000000-0000-4000-8000-000000000146", "00000000-0000-4000-8000-000000000147"];

/** An in-memory task service with the server's compare-and-set completion and audit trail. */
function server() {
  const task = (id: string, title: string) =>
    ({
      id,
      title,
      lifecycle: "open",
      revision: 3,
      listId: "inbox",
      projectId: null,
      deletedAt: null,
      completedAt: null,
      dueAt: null,
      scheduledAt: null,
      estimateMinutes: null,
      priority: "medium",
      tags: [],
      notes: null,
      why: null,
      source: { provider: "local" },
      createdAt: "2026-12-05T10:00:00.000Z",
      updatedAt: "2026-12-05T10:00:00.000Z",
    }) as unknown as Task;
  const state = {
    tasks: new Map([
      [ids[0] as string, task(ids[0] as string, "Pay rent")],
      [ids[1] as string, task(ids[1] as string, "Book dentist")],
    ]),
    audits: [] as string[],
    loseAcknowledgement: false,
    offline: false,
  };
  const network = () => new TypeError("Failed to fetch");
  const missing = () => new ApiClientError({ status: 404, code: "not_found", message: "Gone" });
  h.api = {
    getMe: vi.fn(async () => h.me),
    getWorkspaceSettings: vi.fn(async () => ({ preferences: { defaultCaptureListId: null } })),
    listTaskLists: vi.fn(async () => ({
      items: [{ id: "inbox", name: "Inbox", kind: "inbox", availability: "active" }],
      nextCursor: null,
    })),
    listTaskProjects: vi.fn(async () => ({ items: [], nextCursor: null })),
    getTask: vi.fn(async (id: string) => {
      if (state.offline) throw network();
      const found = state.tasks.get(id);
      if (!found) throw missing();
      return { ...found };
    }),
    completeTask: vi.fn(async (id: string, input: { expectedRevision?: number }) => {
      if (state.offline) throw network();
      const found = state.tasks.get(id);
      if (!found) throw missing();
      if (input.expectedRevision !== found.revision)
        throw new ApiClientError({ status: 409, code: "conflict", message: "Changed" });
      const completed = {
        ...found,
        lifecycle: "completed",
        completedAt: "2026-12-05T12:00:00.000Z",
        revision: found.revision + 1,
      } as Task;
      state.tasks.set(id, completed);
      state.audits.push("task.completed");
      if (state.loseAcknowledgement) throw network();
      return { ...completed };
    }),
  };
  return state;
}

function wrapper(client: QueryClient) {
  return ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/today"]}>{children}</MemoryRouter>
    </QueryClientProvider>
  );
}
let queryClient: QueryClient;
beforeEach(() => {
  vi.clearAllMocks();
  h.me = { id: "user-a" };
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // The signed-in identity is seeded; a mount refetch must not race the account switch.
  queryClient.setQueryDefaults(["me"], { staleTime: Number.POSITIVE_INFINITY });
  queryClient.setQueryData(["me"], h.me);
});

const completion = () => renderHook(() => useTaskCompletion(), { wrapper: wrapper(queryClient) });

it("reconciles a lost acknowledgement to one result that a second session also reads", async () => {
  const state = server();
  state.loseAcknowledgement = true;
  queryClient.setQueryData(["today-glance"], { needsYou: [] });
  const { result } = completion();
  await act(async () => {
    expect(await result.current.complete({ id: ids[0] as string, revision: 3 })).toMatchObject({
      kind: "completed",
      confirmation: "reconciled",
    });
  });
  expect(h.api.completeTask).toHaveBeenCalledOnce();
  expect(state.audits).toEqual(["task.completed"]);
  expect(h.toast.loading).toHaveBeenCalledOnce();
  expect(h.toast.success).toHaveBeenCalledOnce();
  expect(h.toast.success).toHaveBeenCalledWith("Task completed.", {
    id: "toast-1",
    description: "Confirmed after reconnecting.",
  });
  expect(h.toast.error).not.toHaveBeenCalled();
  expect(queryClient.getQueryState(["today-glance"])?.isInvalidated).toBe(true);

  // A separate client and cache read the same persisted state.
  const secondCache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const secondApi = { getTask: vi.fn(async (id: string) => ({ ...state.tasks.get(id) }) as Task) };
  const second = renderHook(
    () =>
      useQuery(
        taskDetailQueryOptions({
          client: secondApi,
          currentScope: () => scopeA,
          scope: scopeA,
          taskId: ids[0],
        }),
      ),
    { wrapper: wrapper(secondCache) },
  );
  await waitFor(() =>
    expect(second.result.current.data).toMatchObject({ lifecycle: "completed", revision: 4 }),
  );
});

it("rereads a conflict and keeps the current record instead of completing it", async () => {
  const state = server();
  const edited = {
    ...(state.tasks.get(ids[0] as string) as Task),
    revision: 5,
    title: "Pay rent today",
  };
  state.tasks.set(ids[0] as string, edited);
  const { result } = completion();
  await act(async () => {
    expect(await result.current.complete({ id: ids[0] as string, revision: 3 })).toMatchObject({
      kind: "conflict",
    });
  });
  expect(state.audits).toEqual([]);
  expect(h.toast.error).toHaveBeenCalledWith(
    "This task changed elsewhere.",
    expect.objectContaining({ id: "toast-1" }),
  );
  expect(queryClient.getQueryData(taskQueryKeys.detail(scopeA, ids[0] as string))).toMatchObject({
    title: "Pay rent today",
    revision: 5,
  });
});

it.each([
  "task",
  "toast",
])("rereads an unknown completion from the %s before writing again", async (source) => {
  const state = server();
  state.offline = true;
  const { result } = completion();
  await act(async () => {
    expect(await result.current.complete({ id: ids[0] as string, revision: 3 })).toMatchObject({
      kind: "unknown",
    });
  });
  const offlineCheck = h.toast.error.mock.lastCall?.[1]?.action;
  expect(offlineCheck?.label).toBe("Check again");
  await act(async () => {
    offlineCheck?.onClick?.();
    offlineCheck?.onClick?.();
  });
  // A second tap while rechecking cannot start another read or write.
  expect(h.api.getTask).toHaveBeenCalledTimes(2);
  expect(h.api.completeTask).toHaveBeenCalledOnce();
  expect(h.toast.error).toHaveBeenCalledTimes(2);
  const check = h.toast.error.mock.lastCall?.[1]?.action;
  expect(check?.label).toBe("Check again");
  state.offline = false;
  await act(async () => {
    if (source === "toast") check?.onClick?.();
    else {
      expect(await result.current.complete({ id: ids[0] as string, revision: 3 })).toMatchObject({
        kind: "not_applied",
      });
    }
  });
  expect(h.api.completeTask).toHaveBeenCalledOnce();
  expect(h.toast.loading).toHaveBeenLastCalledWith("Checking this task…");
  expect(h.toast.error).toHaveBeenLastCalledWith(
    "Couldn’t complete this task.",
    expect.objectContaining({ description: "Nothing changed. Try again." }),
  );
  const retry = h.toast.error.mock.lastCall?.[1]?.action;
  expect(retry?.label).toBe("Retry");
  await act(async () => retry?.onClick?.());
  expect(h.api.completeTask).toHaveBeenCalledTimes(2);
  expect(h.api.completeTask).toHaveBeenLastCalledWith(ids[0], { expectedRevision: 3 });
  expect(state.audits).toEqual(["task.completed"]);
});

it("drops a completion that resolves after the account was replaced", async () => {
  server();
  let release: (task: Task) => void = () => {};
  (h.api.completeTask as ReturnType<typeof vi.fn>).mockImplementationOnce(
    () => new Promise<Task>((done) => (release = done)),
  );
  queryClient.setQueryData(taskQueryKeys.detail(scopeA, ids[0] as string), { id: ids[0] });
  const { result, rerender } = completion();
  let pending: Promise<unknown> = Promise.resolve();
  act(() => {
    pending = result.current.complete({ id: ids[0] as string, revision: 3 });
  });
  h.me = { id: "user-b" };
  act(() => queryClient.setQueryData(["me"], h.me));
  rerender();
  await waitFor(() =>
    expect(
      queryClient.getQueryData(taskQueryKeys.detail(scopeA, ids[0] as string)),
    ).toBeUndefined(),
  );
  await act(async () => {
    release({ id: ids[0], lifecycle: "completed", revision: 4 } as Task);
    expect(await pending).toEqual({ kind: "abandoned" });
  });
  expect(h.toast.dismiss).toHaveBeenCalledWith("toast-1");
  expect(h.toast.success).not.toHaveBeenCalled();
  expect(queryClient.getQueryData(taskQueryKeys.detail(scopeA, ids[0] as string))).toBeUndefined();
});

it("offers Undo on an acknowledged completion and reopens the exact completed revision", async () => {
  const state = server();
  h.api.reopenTask = vi.fn(async (id: string, input: { expectedRevision?: number }) => {
    const found = state.tasks.get(id) as Task;
    if (input.expectedRevision !== found.revision)
      throw new ApiClientError({ status: 409, code: "conflict", message: "Changed" });
    const reopened = { ...found, lifecycle: "open", revision: found.revision + 1 } as Task;
    state.tasks.set(id, reopened);
    state.audits.push("task.reopened");
    return reopened;
  });
  const { result } = renderHook(() => useTaskCompletion({ offerUndo: true }), {
    wrapper: wrapper(queryClient),
  });
  await act(async () => {
    await result.current.complete({ id: ids[0] as string, revision: 3 });
  });
  const options = h.toast.success.mock.calls[0]?.[1] as
    | { action?: { label: string; onClick: () => void } }
    | undefined;
  expect(options?.action?.label).toBe("Undo");
  await act(async () => options?.action?.onClick());
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenLastCalledWith("Task reopened.", { id: "toast-1" }),
  );
  expect(h.api.reopenTask).toHaveBeenCalledWith(ids[0], { expectedRevision: 4 });
  expect(state.audits).toEqual(["task.completed", "task.reopened"]);
});

it("keeps Undo off unless the caller asks for it", async () => {
  server();
  const { result } = completion();
  await act(async () => {
    await result.current.complete({ id: ids[0] as string, revision: 3 });
  });
  expect(h.toast.success).toHaveBeenCalledWith("Task completed.", { id: "toast-1" });
});

it("reopens a task at the given revision through the exposed reopen", async () => {
  server();
  h.api.reopenTask = vi.fn(async (id: string) => ({ id, lifecycle: "open", revision: 7 }));
  const { result } = completion();
  await act(async () => {
    expect(await result.current.reopen({ id: ids[0] as string, revision: 6 })).toBe(true);
  });
  expect(h.api.reopenTask).toHaveBeenCalledWith(ids[0], { expectedRevision: 6 });
  expect(h.toast.success).toHaveBeenCalledWith("Task reopened.", { id: "toast-1" });
});

it("bounds the Undo chain: a completion's Undo reopens without offering a further Undo", async () => {
  const state = server();
  h.api.reopenTask = vi.fn(async (id: string, input: { expectedRevision?: number }) => {
    const found = state.tasks.get(id) as Task;
    if (input.expectedRevision !== found.revision)
      throw new ApiClientError({ status: 409, code: "conflict", message: "Changed" });
    const reopened = { ...found, lifecycle: "open", revision: found.revision + 1 } as Task;
    state.tasks.set(id, reopened);
    return reopened;
  });
  const { result } = renderHook(() => useTaskCompletion({ offerUndo: true }), {
    wrapper: wrapper(queryClient),
  });
  await act(async () => {
    await result.current.complete({ id: ids[0] as string, revision: 3 });
  });
  const completed = h.toast.success.mock.lastCall?.[1] as
    | { action?: { label: string; onClick: () => void } }
    | undefined;
  expect(completed?.action?.label).toBe("Undo");
  await act(async () => completed?.action?.onClick());
  await waitFor(() =>
    expect(h.api.reopenTask).toHaveBeenCalledWith(ids[0], { expectedRevision: 4 }),
  );
  await waitFor(() => expect(h.toast.success.mock.lastCall?.[0]).toBe("Task reopened."));
  // The reopen's result carries no action and no extended duration: the chain ends here.
  expect(h.toast.success.mock.lastCall?.[1]).toEqual({ id: "toast-1" });
});

it("offers a ten-second Undo on a reopen only when asked, completing the reopened revision", async () => {
  const state = server();
  // The task starts completed at revision 3; reopening returns revision 4.
  state.tasks.set(
    ids[0] as string,
    {
      ...(state.tasks.get(ids[0] as string) as Task),
      lifecycle: "completed",
    } as Task,
  );
  h.api.reopenTask = vi.fn(async (id: string, input: { expectedRevision?: number }) => {
    const found = state.tasks.get(id) as Task;
    if (input.expectedRevision !== found.revision)
      throw new ApiClientError({ status: 409, code: "conflict", message: "Changed" });
    const reopened = { ...found, lifecycle: "open", revision: found.revision + 1 } as Task;
    state.tasks.set(id, reopened);
    state.audits.push("task.reopened");
    return reopened;
  });
  const { result } = completion();
  await act(async () => {
    expect(
      await result.current.reopen({ id: ids[0] as string, revision: 3 }, { offerUndo: true }),
    ).toBe(true);
  });
  const options = h.toast.success.mock.lastCall?.[1] as
    | { duration?: number; action?: { label: string; onClick: () => void } }
    | undefined;
  expect(h.toast.success).toHaveBeenLastCalledWith(
    "Task reopened.",
    expect.objectContaining({ id: "toast-1", duration: 10_000 }),
  );
  expect(options?.action?.label).toBe("Undo");
  await act(async () => options?.action?.onClick());
  await waitFor(() =>
    expect(h.api.completeTask).toHaveBeenCalledWith(
      ids[0],
      expect.objectContaining({
        expectedRevision: 4,
      }),
    ),
  );
  await waitFor(() => expect(state.audits).toEqual(["task.reopened", "task.completed"]));
  // The hook was not asked for completion Undo, so the Undo's own result offers none.
  expect(h.toast.success).toHaveBeenLastCalledWith("Task completed.", { id: "toast-1" });
});

it("drops a reopen (including Undo) that resolves after the account was replaced", async () => {
  server();
  let release: (task: Task) => void = () => {};
  h.api.reopenTask = vi.fn(() => new Promise<Task>((done) => (release = done)));
  const { result, rerender } = completion();
  let pending: Promise<boolean> = Promise.resolve(false);
  act(() => {
    pending = result.current.reopen({ id: ids[0] as string, revision: 4 });
  });
  h.me = { id: "user-b" };
  act(() => queryClient.setQueryData(["me"], h.me));
  rerender();
  await act(async () => {
    release({ id: ids[0], lifecycle: "open", revision: 5 } as Task);
    expect(await pending).toBe(false);
  });
  expect(h.toast.dismiss).toHaveBeenCalledWith("toast-1");
  expect(h.toast.success).not.toHaveBeenCalled();
  expect(h.toast.error).not.toHaveBeenCalled();
});

it.each([
  "user-a",
  "user-b",
])("rejects a retained Undo when the session is replaced by a session for %s", async (id) => {
  server();
  queryClient = createAppQueryClient(
    { queries: { retry: false, staleTime: Infinity } },
    { origin: () => origin },
  );
  queryClient.setQueryData(["me"], h.me);
  h.api.reopenTask = vi.fn();
  const { result } = renderHook(() => useTaskCompletion({ offerUndo: true }), {
    wrapper: wrapper(queryClient),
  });
  await act(async () => {
    await result.current.complete({ id: ids[0] as string, revision: 3 });
  });
  const undo = h.toast.success.mock.calls[0]?.[1]?.action;
  expect(undo?.label).toBe("Undo");
  act(() => {
    if (id === h.me.id) queryClient.removeQueries({ queryKey: ["me"] });
    queryClient.setQueryData(["me"], { id });
  });
  await act(async () => undo?.onClick?.());
  expect(h.api.reopenTask).not.toHaveBeenCalled();
  expect(h.toast.loading).toHaveBeenCalledOnce();
});

it("shows a definitive access denial once without reconciliation or Retry", async () => {
  server();
  h.api.completeTask = vi
    .fn()
    .mockRejectedValue(new ApiClientError({ status: 403, code: "forbidden", message: "Denied" }));
  const { result } = completion();
  await act(async () => {
    expect(await result.current.complete({ id: ids[0] as string, revision: 3 })).toMatchObject({
      kind: "rejected",
    });
  });
  expect(h.api.getTask).not.toHaveBeenCalled();
  expect(h.toast.error).toHaveBeenCalledExactlyOnceWith(
    expect.stringContaining("access to complete this task"),
    { id: "toast-1", duration: Infinity },
  );
  expect(h.toast.success).not.toHaveBeenCalled();
});

it("does not retry a stale reopen or offer Undo for a failed write", async () => {
  server();
  h.api.reopenTask = vi
    .fn()
    .mockRejectedValue(new ApiClientError({ status: 409, code: "conflict", message: "Changed" }));
  const { result } = completion();
  await act(async () => {
    expect(
      await result.current.reopen({ id: ids[0] as string, revision: 4 }, { offerUndo: true }),
    ).toBe(false);
  });
  expect(h.api.reopenTask).toHaveBeenCalledOnce();
  expect(h.toast.error).toHaveBeenCalledExactlyOnceWith(
    expect.stringContaining("changed or is no longer available"),
    { id: "toast-1", duration: Infinity },
  );
  expect(h.toast.success).not.toHaveBeenCalled();
  expect(result.current.pending).toBe(false);
});

it.each([
  "complete",
  "reopen",
] as const)("drops %s feedback when the account changes during cache refresh", async (kind) => {
  server();
  h.api.reopenTask = vi.fn(async () => ({ id: ids[0], revision: 5, lifecycle: "open" }));
  const { result } = completion();
  vi.spyOn(queryClient, "invalidateQueries").mockImplementationOnce(async () => {
    queryClient.setQueryData(["me"], { id: "user-b" });
  });
  await act(async () => {
    const target = { id: ids[0] as string, revision: 3 };
    if (kind === "complete")
      expect(await result.current.complete(target)).toEqual({ kind: "abandoned" });
    else expect(await result.current.reopen(target, { offerUndo: true })).toBe(false);
  });
  expect(h.toast.dismiss).toHaveBeenCalledWith("toast-1");
  expect(h.toast.success).not.toHaveBeenCalled();
  expect(h.toast.error).not.toHaveBeenCalled();
});
