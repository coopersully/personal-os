// @vitest-environment jsdom

import { ApiClientError } from "@personal-os/api-client";
import { taskDetailQueryOptions, taskQueryKeys } from "@personal-os/client-features/tasks";
import type { Task } from "@personal-os/domain";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TASK_COMPLETION_UNDO_MS, useTaskCompletion } from "./task-completion";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
// Same React peer as the DOM renderer; this is the real QueryClient implementation.
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});

type Action = { label: string; onClick: () => void };
type ToastOptions = { id?: string; description?: string; duration?: number; action?: Action };
const h = vi.hoisted(() => ({
  account: "user-a",
  api: {} as Record<string, unknown>,
  toast: {
    loading: vi.fn((_title: string) => "toast-1"),
    success: vi.fn((_title: string, _options?: ToastOptions) => "toast-1"),
    error: vi.fn((_title: string, _options?: ToastOptions) => "toast-1"),
    dismiss: vi.fn(),
  },
  alerts: vi.fn(),
}));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("../notifications/events", () => ({ refreshDueAlerts: h.alerts }));
vi.mock("../auth/origin", () => ({ mobileApiOrigin: "https://api.example.test" }));
vi.mock("../auth/context", () => ({
  useAuth: () => ({
    state: { status: "signedIn", user: { id: h.account } },
    session: { api: () => h.api },
  }),
}));

const id = "00000000-0000-4000-8000-000000000146";
const origin = "https://api.example.test";
const scopeA = { accountId: "user-a", origin };

/** An in-memory task service with the server's compare-and-set completion and audit trail. */
function server() {
  const state = {
    task: { id, title: "File taxes", lifecycle: "open", revision: 3 } as Task,
    audits: [] as string[],
    loseAcknowledgement: false,
    offline: false,
  };
  const network = () => new TypeError("Network request failed");
  const client = {
    getTask: vi.fn(async (taskId: string) => {
      if (state.offline) throw network();
      if (taskId !== id) throw new ApiClientError({ status: 404, code: "not_found", message: "" });
      return { ...state.task };
    }),
    completeTask: vi.fn(async (_taskId: string, input: { expectedRevision?: number }) => {
      if (state.offline) throw network();
      if (input.expectedRevision !== state.task.revision)
        throw new ApiClientError({ status: 409, code: "conflict", message: "Changed" });
      if (state.task.lifecycle !== "open")
        throw new ApiClientError({ status: 409, code: "task_lifecycle_conflict", message: "" });
      state.task = { ...state.task, lifecycle: "completed", revision: state.task.revision + 1 };
      state.audits.push("task.completed");
      if (state.loseAcknowledgement) throw network();
      return { ...state.task };
    }),
    reopenTask: vi.fn(async (_taskId: string, input: { expectedRevision?: number }) => {
      if (input.expectedRevision !== state.task.revision)
        throw new ApiClientError({ status: 409, code: "conflict", message: "Changed" });
      state.task = { ...state.task, lifecycle: "open", revision: state.task.revision + 1 };
      state.audits.push("task.reopened");
      return { ...state.task };
    }),
  };
  return { state, client };
}

function setup(client: QueryClient) {
  const wrapper = ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(() => useTaskCompletion({ origin: { view: "today" } }), { wrapper });
}

const open = (revision = 3) => ({ id, revision });
let queryClient: QueryClient;
beforeEach(() => {
  vi.clearAllMocks();
  h.account = "user-a";
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(cleanup);

it("reconciles a lost completion acknowledgement to one terminal toast and a persisted record", async () => {
  const { state, client } = server();
  state.loseAcknowledgement = true;
  h.api = client;
  queryClient.setQueryData(["today", "user-a", "glance"], { items: [] });
  const { result } = setup(queryClient);

  let outcome: unknown;
  await act(async () => {
    outcome = await result.current.complete(open());
  });

  expect(outcome).toMatchObject({ kind: "completed", confirmation: "reconciled" });
  expect(client.completeTask).toHaveBeenCalledOnce();
  expect(state.audits).toEqual(["task.completed"]);
  expect(h.toast.loading).toHaveBeenCalledOnce();
  expect(h.toast.success).toHaveBeenCalledOnce();
  expect(h.toast.success).toHaveBeenCalledWith("Task completed", {
    id: "toast-1",
    description: "Confirmed after reconnecting.",
  });
  expect(h.toast.error).not.toHaveBeenCalled();
  expect(queryClient.getQueryData(taskQueryKeys.detail(scopeA, id))).toMatchObject({
    lifecycle: "completed",
    revision: 4,
  });
  expect(queryClient.getQueryState(["today", "user-a", "glance"])?.isInvalidated).toBe(true);

  // A second session with its own cache rereads the same persisted completion.
  const secondCache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // Its own API client reads the same persisted service state.
  const secondApi = { getTask: vi.fn(async () => ({ ...state.task })) };
  const second = renderHook(
    () =>
      useQuery(
        taskDetailQueryOptions({
          client: secondApi,
          currentScope: () => scopeA,
          scope: scopeA,
          taskId: id,
        }),
      ),
    {
      wrapper: ({ children }: PropsWithChildren) => (
        <QueryClientProvider client={secondCache}>{children}</QueryClientProvider>
      ),
    },
  );
  await waitFor(() =>
    expect(second.result.current.data).toMatchObject({ lifecycle: "completed", revision: 4 }),
  );
});

it("offers a ten-second Undo that reopens the acknowledged revision once", async () => {
  const { state, client } = server();
  h.api = client;
  const { result } = setup(queryClient);
  await act(async () => {
    await result.current.complete(open());
  });
  const options = h.toast.success.mock.calls[0]?.[1];
  expect(options).toMatchObject({ id: "toast-1", duration: TASK_COMPLETION_UNDO_MS });
  expect(options?.action?.label).toBe("Undo");

  await act(async () => {
    options?.action?.onClick();
    options?.action?.onClick();
  });
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenLastCalledWith("Task reopened", expect.anything()),
  );
  expect(client.reopenTask).toHaveBeenCalledOnce();
  expect(client.reopenTask).toHaveBeenCalledWith(id, { expectedRevision: 4 });
  expect(state.task).toMatchObject({ lifecycle: "open", revision: 5 });
  expect(queryClient.getQueryData(taskQueryKeys.detail(scopeA, id))).toMatchObject({
    lifecycle: "open",
    revision: 5,
  });
});

it("rereads a conflicting completion and shows the current task instead of writing again", async () => {
  const { state, client } = server();
  state.task = { ...state.task, title: "File taxes by Friday", revision: 4 };
  h.api = client;
  const { result } = setup(queryClient);
  await act(async () => {
    await result.current.complete(open(3));
  });
  expect(client.completeTask).toHaveBeenCalledOnce();
  expect(state.audits).toEqual([]);
  expect(h.toast.error).toHaveBeenCalledWith("This task changed elsewhere", {
    id: "toast-1",
    description: "It was edited somewhere else. Review the current version before completing it.",
  });
  expect(queryClient.getQueryData(taskQueryKeys.detail(scopeA, id))).toMatchObject({
    title: "File taxes by Friday",
    revision: 4,
  });
});

it("reconciles an unknown result before it offers another completion", async () => {
  const { state, client } = server();
  state.offline = true;
  h.api = client;
  const { result } = setup(queryClient);
  await act(async () => {
    expect(await result.current.complete(open())).toMatchObject({ kind: "unknown" });
  });
  const options = h.toast.error.mock.calls[0]?.[1];
  expect(h.toast.error.mock.calls[0]?.[0]).toBe("Couldn’t confirm this completion");
  expect(options?.action?.label).toBe("Check again");

  // The earlier write did land; checking again must reread, never complete a second time.
  state.offline = false;
  state.task = { ...state.task, lifecycle: "completed", revision: 4 };
  await act(async () => {
    expect(await result.current.complete(open())).toMatchObject({
      kind: "completed",
      confirmation: "reconciled",
    });
  });
  expect(client.completeTask).toHaveBeenCalledOnce();
  expect(h.toast.loading).toHaveBeenLastCalledWith("Checking this task…");
});

it("recovers a task that no longer exists with the destination notice", async () => {
  const { client } = server();
  h.api = client;
  queryClient.setQueryData(taskQueryKeys.detail(scopeA, "gone"), { id: "gone" });
  const { result } = setup(queryClient);
  client.completeTask.mockRejectedValueOnce(
    new ApiClientError({ status: 404, code: "not_found", message: "" }),
  );
  await act(async () => {
    await result.current.complete({ id: "gone", revision: 1 });
  });
  expect(h.toast.error).toHaveBeenCalledWith("This task is no longer available.", {
    id: "toast-1",
  });
  expect(queryClient.getQueryData(taskQueryKeys.detail(scopeA, "gone"))).toBeUndefined();
});

it("drops a completion that resolves after the account was replaced", async () => {
  const { client } = server();
  let release: (task: Task) => void = () => {};
  client.completeTask.mockImplementationOnce(() => new Promise<Task>((done) => (release = done)));
  h.api = client;
  queryClient.setQueryData(taskQueryKeys.detail(scopeA, id), { id, revision: 3 });
  const hook = setup(queryClient);
  let pending: Promise<unknown> = Promise.resolve();
  act(() => {
    pending = hook.result.current.complete(open());
  });

  h.account = "user-b";
  hook.rerender();
  // The replaced account's shared reads are discarded as soon as the scope changes.
  await waitFor(() =>
    expect(queryClient.getQueryData(taskQueryKeys.detail(scopeA, id))).toBeUndefined(),
  );
  await act(async () => {
    release({ id, title: "Account A task", lifecycle: "completed", revision: 4 } as Task);
    expect(await pending).toEqual({ kind: "abandoned" });
  });
  expect(h.toast.dismiss).toHaveBeenCalledWith("toast-1");
  expect(h.toast.success).not.toHaveBeenCalled();
  expect(queryClient.getQueryData(taskQueryKeys.detail(scopeA, id))).toBeUndefined();
});

it("ignores a second completion while one is running and says when Undo can't reopen", async () => {
  const { state, client } = server();
  h.api = client;
  const { result } = setup(queryClient);
  let second: unknown = "unset";
  await act(async () => {
    const first = result.current.complete(open());
    second = await result.current.complete(open());
    await first;
  });
  expect(second).toBeNull();
  expect(client.completeTask).toHaveBeenCalledOnce();
  const options = h.toast.success.mock.calls[0]?.[1];
  // Someone else edited it after completion, so the exact-revision reopen conflicts.
  state.task = { ...state.task, revision: state.task.revision + 1 };
  await act(async () => {
    options?.action?.onClick();
  });
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith(
      "Couldn’t reopen this task",
      expect.objectContaining({ id: "toast-1" }),
    ),
  );
});

it("drops an Undo pressed after the account was replaced", async () => {
  const { client } = server();
  h.api = client;
  const { result, rerender } = setup(queryClient);
  await act(async () => {
    await result.current.complete(open());
  });
  const options = h.toast.success.mock.calls[0]?.[1];
  h.account = "user-b";
  rerender();
  await act(async () => {
    options?.action?.onClick();
  });
  expect(client.reopenTask).not.toHaveBeenCalled();
});

it("offers Retry when a failed completion did not apply, and reports a definite rejection", async () => {
  const { state, client } = server();
  h.api = client;
  client.completeTask.mockRejectedValueOnce(
    new ApiClientError({ status: 503, code: "unavailable", message: "Down" }),
  );
  const { result } = setup(queryClient);
  await act(async () => {
    expect(await result.current.complete(open())).toMatchObject({ kind: "not_applied" });
  });
  expect(h.toast.error).toHaveBeenCalledWith(
    "Couldn’t complete this task",
    expect.objectContaining({ id: "toast-1", description: "Nothing changed. Try again." }),
  );
  const retry = h.toast.error.mock.calls[0]?.[1]?.action;
  expect(retry?.label).toBe("Retry");
  await act(async () => {
    retry?.onClick();
  });
  await waitFor(() => expect(state.audits).toEqual(["task.completed"]));
  expect(client.completeTask).toHaveBeenLastCalledWith(id, { expectedRevision: 3 });

  h.toast.error.mockClear();
  client.completeTask.mockRejectedValueOnce(
    new ApiClientError({ status: 422, code: "invalid", message: "Not allowed" }),
  );
  await act(async () => {
    expect(await result.current.complete(open(4))).toMatchObject({ kind: "rejected" });
  });
  expect(h.toast.error).toHaveBeenCalledWith("Couldn’t complete this task", {
    id: "toast-1",
    description: "Not allowed",
  });
});

it("checks an unconfirmed completion again from the toast action", async () => {
  const { state, client } = server();
  state.offline = true;
  h.api = client;
  const { result } = setup(queryClient);
  await act(async () => {
    await result.current.complete(open());
  });
  const check = h.toast.error.mock.calls[0]?.[1]?.action;
  state.offline = false;
  state.task = { ...state.task, lifecycle: "completed", revision: 4 };
  await act(async () => {
    check?.onClick();
  });
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Task completed", {
      id: "toast-1",
      description: "Confirmed after reconnecting.",
    }),
  );
  expect(client.completeTask).toHaveBeenCalledOnce();
});
