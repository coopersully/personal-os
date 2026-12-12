import { ApiClientError } from "@personal-os/api-client";
import type { CompleteTaskInput, Task } from "@personal-os/domain";
import { describe, expect, it, vi } from "vitest";
import {
  completeTaskCommand,
  isTaskQueryKeyInScope,
  readTaskInScope,
  reconcileTaskCompletion,
  sameTaskQueryScope,
  TaskScopeChangedError,
  taskCompletionCachePlan,
  taskDetailQueryOptions,
  taskQueryKeys,
  taskQueryScope,
} from "./index.js";

const id = "00000000-0000-4000-8000-000000000001";
const accountA = { accountId: "user-a", origin: "https://api.example.test" };
const accountB = { accountId: "user-b", origin: "https://api.example.test" };

function task(overrides: Partial<Task> = {}): Task {
  return {
    activeReminder: false,
    cancelledAt: null,
    completedAt: null,
    createdAt: "2026-12-05T10:00:00.000Z",
    deletedAt: null,
    dueAt: null,
    estimateMinutes: null,
    id,
    legacyStatus: null,
    lifecycle: "open",
    listId: "00000000-0000-4000-8000-0000000000aa",
    notes: null,
    priority: "medium",
    projectId: null,
    revision: 3,
    scheduledAt: null,
    source: { accountId: null, provider: "local", remoteId: id, revision: "3", sourceType: "task" },
    tags: [],
    timezone: null,
    title: "File taxes",
    updatedAt: "2026-12-05T10:00:00.000Z",
    why: null,
    ...overrides,
  };
}

const completed = (revision = 4) =>
  task({ completedAt: "2026-12-05T11:00:00.000Z", lifecycle: "completed", revision });

const apiError = (status: number, code = "conflict") =>
  new ApiClientError({ code, message: code, status });

/** Mirrors the server's compare-and-set: a stale revision or closed Task is a 409. */
function fakeServer(initial: Task) {
  let current = initial;
  let effects = 0;
  return {
    get effects() {
      return effects;
    },
    set(next: Task) {
      current = next;
    },
    async completeTask(taskId: string, input: CompleteTaskInput) {
      if (taskId !== current.id) throw apiError(404, "not_found");
      if (input.expectedRevision !== undefined && input.expectedRevision !== current.revision) {
        throw apiError(409);
      }
      if (current.lifecycle !== "open") throw apiError(409);
      effects += 1;
      current = completed(current.revision + 1);
      return current;
    },
    async getTask(taskId: string) {
      if (taskId !== current.id) throw apiError(404, "not_found");
      return current;
    },
  };
}

describe("task query scope", () => {
  it("requires both account and origin and normalizes the origin", () => {
    expect(taskQueryScope({ accountId: null, origin: "https://api.example.test" })).toBeNull();
    expect(taskQueryScope({ accountId: "user-a", origin: undefined })).toBeNull();
    expect(taskQueryScope({ accountId: "user-a", origin: "https://api.example.test/" })).toEqual(
      accountA,
    );
    expect(sameTaskQueryScope(accountA, { ...accountA })).toBe(true);
    expect(sameTaskQueryScope(accountA, accountB)).toBe(false);
    expect(sameTaskQueryScope(accountA, { ...accountA, origin: "https://other.test" })).toBe(false);
    expect(sameTaskQueryScope(null, accountA)).toBe(false);
  });

  it("keys detail reads by account and server under the tasks prefix", () => {
    const key = taskQueryKeys.detail(accountA, id);
    expect(key).toEqual(["tasks", "detail", accountA, id]);
    expect(key).not.toEqual(taskQueryKeys.detail(accountB, id));
    expect(isTaskQueryKeyInScope(key, accountA)).toBe(true);
    expect(isTaskQueryKeyInScope(key, accountB)).toBe(false);
    expect(isTaskQueryKeyInScope(["tasks", "lists"], accountA)).toBe(false);
    expect(isTaskQueryKeyInScope(["tasks", "detail", null, id], accountA)).toBe(false);
    expect(isTaskQueryKeyInScope(["today", "detail", accountA, id], accountA)).toBe(false);
  });

  it("refuses a read whose account was replaced while it was outstanding", async () => {
    let current: typeof accountA | null = accountA;
    let resolve: (value: Task) => void = () => {};
    const client = { getTask: () => new Promise<Task>((done) => (resolve = done)) };
    const options = taskDetailQueryOptions({
      client,
      currentScope: () => current,
      scope: accountA,
      taskId: id,
    });
    expect(options.staleTime).toBe(0);
    expect(options.enabled).toBe(true);
    expect(options.queryKey).toEqual(taskQueryKeys.detail(accountA, id));
    const pending = options.queryFn();
    current = accountB;
    resolve(task());
    await expect(pending).rejects.toBeInstanceOf(TaskScopeChangedError);
  });

  it("does not start a read for a scope that is no longer current", async () => {
    const client = { getTask: vi.fn() };
    await expect(
      readTaskInScope({ client, currentScope: () => null, scope: accountA, taskId: id }),
    ).rejects.toThrow("Your account changed before this task loaded.");
    expect(client.getTask).not.toHaveBeenCalled();
  });

  it("returns the record while the scope stays current", async () => {
    const client = { getTask: vi.fn().mockResolvedValue(task()) };
    await expect(
      readTaskInScope({ client, currentScope: () => accountA, scope: accountA, taskId: id }),
    ).resolves.toEqual(task());
    expect(client.getTask).toHaveBeenCalledWith(id);
  });
});

it("keeps a detail read disabled until account, server and Task are known", async () => {
  const client = { getTask: vi.fn() };
  const options = taskDetailQueryOptions({
    client,
    currentScope: () => accountA,
    scope: null,
    taskId: id,
  });
  expect(options).toMatchObject({ enabled: false, queryKey: ["tasks", "detail", null, id] });
  await expect(options.queryFn()).rejects.toBeInstanceOf(TaskScopeChangedError);
  const noTask = taskDetailQueryOptions({
    client,
    currentScope: () => accountA,
    scope: accountA,
    taskId: undefined,
  });
  expect(noTask).toMatchObject({ enabled: false, queryKey: ["tasks", "detail", accountA, null] });
  expect(client.getTask).not.toHaveBeenCalled();
});

describe("task completion command", () => {
  it("acknowledges a confirmed completion at the observed revision", async () => {
    const server = fakeServer(task());
    const spy = vi.spyOn(server, "completeTask");
    await expect(completeTaskCommand(server, task())).resolves.toEqual({
      kind: "completed",
      confirmation: "acknowledged",
      task: completed(4),
    });
    expect(spy).toHaveBeenCalledWith(id, { expectedRevision: 3 });
  });

  it("reconciles a lost acknowledgement by rereading, without a second effect", async () => {
    const server = fakeServer(task());
    const lostAck: typeof server = {
      ...server,
      effects: 0,
      set: server.set,
      getTask: server.getTask,
      async completeTask(taskId, input) {
        await server.completeTask(taskId, input);
        throw new TypeError("Network request failed");
      },
    };
    const outcome = await completeTaskCommand(lostAck, task());
    expect(outcome).toEqual({ kind: "completed", confirmation: "reconciled", task: completed(4) });
    expect(server.effects).toBe(1);

    // A replay of the same command after the lost acknowledgement is rejected by the
    // revision check and resolves to the same authoritative end state.
    await expect(completeTaskCommand(server, task())).resolves.toEqual(outcome);
    expect(server.effects).toBe(1);
  });

  it("reports a request that never reached the server as safe to retry", async () => {
    const server = fakeServer(task());
    const failure = new TypeError("Network request failed");
    const offline = { getTask: server.getTask, completeTask: vi.fn().mockRejectedValue(failure) };
    await expect(completeTaskCommand(offline, task())).resolves.toEqual({
      kind: "not_applied",
      error: failure,
      task: task(),
    });
  });

  it("reports a Task changed elsewhere as a conflict with the current record", async () => {
    const server = fakeServer(task());
    const edited = task({ revision: 4, title: "File taxes today" });
    server.set(edited);
    await expect(completeTaskCommand(server, task())).resolves.toEqual({
      kind: "conflict",
      task: edited,
    });
    const cancelled = task({ cancelledAt: "2026-12-05T11:00:00.000Z", lifecycle: "cancelled" });
    server.set(cancelled);
    await expect(completeTaskCommand(server, { id, revision: 3 })).resolves.toEqual({
      kind: "conflict",
      task: cancelled,
    });
    expect(server.effects).toBe(0);
  });

  it("reconciles a server failure that may have committed", async () => {
    const server = fakeServer(task());
    const failure = apiError(503, "service_unavailable");
    const flaky = { getTask: server.getTask, completeTask: vi.fn().mockRejectedValue(failure) };
    await expect(completeTaskCommand(flaky, task())).resolves.toMatchObject({
      kind: "not_applied",
    });
  });

  it("reports a trashed or inaccessible Task as missing", async () => {
    const gone = apiError(404, "not_found");
    const client = { getTask: vi.fn(), completeTask: vi.fn().mockRejectedValue(gone) };
    await expect(completeTaskCommand(client, task())).resolves.toEqual({
      kind: "missing",
      error: gone,
    });
    expect(client.getTask).not.toHaveBeenCalled();
    const vanished = { getTask: vi.fn().mockRejectedValue(gone) };
    await expect(reconcileTaskCompletion(vanished, task(), apiError(409))).resolves.toEqual({
      kind: "missing",
      error: gone,
    });
  });

  it("keeps the result unknown when the reread also fails", async () => {
    const offline = new TypeError("Network request failed");
    const client = {
      getTask: vi.fn().mockRejectedValue(offline),
      completeTask: vi.fn().mockRejectedValue(offline),
    };
    await expect(completeTaskCommand(client, task())).resolves.toEqual({
      kind: "unknown",
      error: offline,
    });
  });

  it.each([400, 401, 403, 422, 429])("rethrows a definitive %i rejection", async (code) => {
    const rejection = apiError(code, "denied");
    const client = { getTask: vi.fn(), completeTask: vi.fn().mockRejectedValue(rejection) };
    await expect(completeTaskCommand(client, task())).rejects.toBe(rejection);
    expect(client.getTask).not.toHaveBeenCalled();
  });
});

describe("task completion cache plan", () => {
  const detail = taskQueryKeys.detail(accountA, id);

  it("writes the authoritative record for every outcome that read one", () => {
    for (const outcome of [
      { kind: "completed", confirmation: "reconciled", task: completed() } as const,
      { kind: "conflict", task: task({ revision: 5 }) } as const,
      { kind: "not_applied", error: null, task: task() } as const,
    ]) {
      expect(taskCompletionCachePlan(accountA, id, outcome)).toEqual({
        set: { queryKey: detail, task: outcome.task },
        remove: [],
        invalidate: [["tasks"]],
      });
    }
  });

  it("drops a missing record and marks an unknown one stale", () => {
    expect(taskCompletionCachePlan(accountA, id, { kind: "missing", error: null })).toEqual({
      set: null,
      remove: [detail],
      invalidate: [["tasks"]],
    });
    expect(taskCompletionCachePlan(accountA, id, { kind: "unknown", error: null })).toEqual({
      set: null,
      remove: [],
      invalidate: [detail, ["tasks"]],
    });
  });
});
