// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { ApiClientError } from "@personal-os/api-client";
import { taskDetailQueryOptions, taskQueryKeys } from "@personal-os/client-features/tasks";
import type { Task, User } from "@personal-os/domain";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type PropsWithChildren, useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { ItemGroup } from "@/components/ui/item";
import { currentApiOrigin } from "../../api-origin";
import { useTaskCompletion } from "./task-completion";
import { TaskDialog } from "./task-dialog";
import { taskMotion } from "./task-motion";
import { TodayCommitmentRow } from "./today-row";

type ToastOptions = { id?: string; description?: string; action?: { label: string } };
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

const origin = currentApiOrigin();
const scopeA = { accountId: "user-a", origin };
const ids = ["00000000-0000-4000-8000-000000000146", "00000000-0000-4000-8000-000000000147"];
const user = { id: "user-a", planningTimezone: "UTC" } as User;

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
  queryClient.setQueryData(["daily-brief"], { tasks: [] });
  const { result } = completion();
  await act(async () => {
    expect(await result.current.complete({ id: ids[0] as string, revision: 3 })).toMatchObject({
      kind: "completed",
      confirmation: "reconciled",
    });
  });
  expect(h.api.completeTask).toHaveBeenCalledOnce();
  expect(state.audits).toEqual(["task.completed"]);
  expect(taskMotion(queryClient, `task:${ids[0]}`)).toBe("complete");
  expect(h.toast.loading).toHaveBeenCalledOnce();
  expect(h.toast.success).toHaveBeenCalledOnce();
  expect(h.toast.success).toHaveBeenCalledWith("Task completed.", {
    id: "toast-1",
    description: "Confirmed after reconnecting.",
  });
  expect(h.toast.error).not.toHaveBeenCalled();
  expect(queryClient.getQueryState(["daily-brief"])?.isInvalidated).toBe(true);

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
  expect(taskMotion(queryClient, `task:${ids[0]}`)).toBeUndefined();
  expect(h.toast.error).toHaveBeenCalledWith(
    "This task changed elsewhere.",
    expect.objectContaining({ id: "toast-1" }),
  );
  expect(queryClient.getQueryData(taskQueryKeys.detail(scopeA, ids[0] as string))).toMatchObject({
    title: "Pay rent today",
    revision: 5,
  });
});

it("rereads an unknown completion before writing again", async () => {
  const state = server();
  state.offline = true;
  const { result } = completion();
  await act(async () => {
    expect(await result.current.complete({ id: ids[0] as string, revision: 3 })).toMatchObject({
      kind: "unknown",
    });
  });
  expect(h.toast.error.mock.calls[0]?.[1]?.action?.label).toBe("Check again");
  expect(taskMotion(queryClient, `task:${ids[0]}`)).toBeUndefined();
  state.offline = false;
  await act(async () => {
    expect(await result.current.complete({ id: ids[0] as string, revision: 3 })).toMatchObject({
      kind: "not_applied",
    });
  });
  expect(h.api.completeTask).toHaveBeenCalledOnce();
  expect(h.toast.loading).toHaveBeenLastCalledWith("Checking this task…");
  expect(h.toast.error).toHaveBeenLastCalledWith(
    "Couldn’t complete this task.",
    expect.objectContaining({ description: "Nothing changed. Try again." }),
  );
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
  expect(taskMotion(queryClient, `task:${ids[0]}`)).toBeUndefined();
  expect(h.toast.success).not.toHaveBeenCalled();
  expect(queryClient.getQueryData(taskQueryKeys.detail(scopeA, ids[0] as string))).toBeUndefined();
});

function TodayHarness() {
  const [editing, setEditing] = useState<Task | null>(null);
  const tasks = useQuery({
    queryKey: ["tasks", "today-harness"],
    queryFn: async () =>
      Promise.all(ids.map((id) => (h.api.getTask as (id: string) => Promise<Task>)(id))),
  });
  return (
    <>
      <ItemGroup aria-label="Commitments">
        {(tasks.data ?? [])
          .filter((task) => task.lifecycle === "open")
          .map((task) => (
            <TodayCommitmentRow
              key={task.id}
              kind="task"
              record={task}
              timeZone="UTC"
              onOpen={() => setEditing(task)}
            />
          ))}
      </ItemGroup>
      {editing ? <TaskDialog task={editing} user={user} close={() => setEditing(null)} /> : null}
    </>
  );
}

it("returns keyboard focus to the opening Today row, or the row in its place after completion", async () => {
  const state = server();
  const person = userEvent.setup();
  render(<TodayHarness />, { wrapper: wrapper(queryClient) });
  const openRent = await screen.findByRole("button", { name: "Open Pay rent" });

  await person.click(openRent);
  await person.click(await screen.findByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Open Pay rent" })).toHaveFocus());

  await person.click(screen.getByRole("button", { name: "Open Pay rent" }));
  await person.click(await screen.findByRole("button", { name: "Complete task" }));
  await waitFor(() =>
    expect(screen.queryByRole("button", { name: "Open Pay rent" })).not.toBeInTheDocument(),
  );
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Open Book dentist" })).toHaveFocus(),
  );
  expect(state.audits).toEqual(["task.completed"]);
  expect(h.toast.success).toHaveBeenCalledWith("Task completed.", { id: "toast-1" });
});

it("closes the editor with the destination notice when the task no longer exists", async () => {
  const state = server();
  const person = userEvent.setup();
  render(<TodayHarness />, { wrapper: wrapper(queryClient) });
  await person.click(await screen.findByRole("button", { name: "Open Pay rent" }));
  state.tasks.delete(ids[0] as string);
  await person.click(await screen.findByRole("button", { name: "Complete task" }));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith(
      "This task is no longer available.",
      expect.objectContaining({ id: "toast-1" }),
    ),
  );
  await waitFor(() =>
    expect(screen.queryByRole("button", { name: "Complete task" })).not.toBeInTheDocument(),
  );
  expect(state.audits).toEqual([]);
});

it("completes from the Today row checkbox through the shared contract", async () => {
  const state = server();
  const person = userEvent.setup();
  render(<TodayHarness />, { wrapper: wrapper(queryClient) });
  await person.click(await screen.findByRole("checkbox", { name: "Complete Pay rent" }));
  await waitFor(() =>
    expect(screen.queryByRole("button", { name: "Open Pay rent" })).not.toBeInTheDocument(),
  );
  expect(h.api.completeTask).toHaveBeenCalledWith(ids[0], { expectedRevision: 3 });
  expect(state.audits).toEqual(["task.completed"]);
  expect(h.toast.loading).toHaveBeenCalledWith("Completing task…");
  expect(h.toast.success).toHaveBeenCalledWith("Task completed.", { id: "toast-1" });
  // No inline action-result copy renders beside the row.
  expect(screen.queryByText(/Task completed/)).not.toBeInTheDocument();
});
