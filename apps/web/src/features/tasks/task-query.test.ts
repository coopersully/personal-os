// @vitest-environment jsdom
import {
  completeTaskCommand,
  TaskScopeChangedError,
  taskCompletionCachePlan,
  taskDetailQueryOptions,
  taskQueryKeys,
} from "@personal-os/client-features/tasks";
import type { CompleteTaskInput, Task } from "@personal-os/domain";
import { QueryClient } from "@tanstack/react-query";
import { applyTaskCachePlan, discardTaskScope, readTaskQueryScope } from "./task-query";

vi.mock("../../api", () => ({ api: {} }));

const id = "00000000-0000-4000-8000-000000000001";
const origin = window.location.origin;
const accountA = { accountId: "user-a", origin };
const accountB = { accountId: "user-b", origin };

const record = (overrides: Partial<Task> = {}) =>
  ({ id, lifecycle: "open", revision: 3, title: "File taxes", ...overrides }) as Task;

function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

let queryClient: QueryClient;
beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.setQueryData(["me"], { id: "user-a" });
});
afterEach(() => queryClient.clear());

it("scopes reads to the confirmed account and this renderer's API origin", () => {
  expect(readTaskQueryScope(queryClient)).toEqual(accountA);
  queryClient.removeQueries({ queryKey: ["me"] });
  expect(readTaskQueryScope(queryClient)).toBeNull();
});

it("keeps a late read from the previous account out of the new account's cache", async () => {
  const late = deferred<Task>();
  const client = { getTask: vi.fn(() => late.promise) };
  const currentScope = () => readTaskQueryScope(queryClient);
  const read = queryClient.fetchQuery(
    taskDetailQueryOptions({ client, currentScope, scope: accountA, taskId: id }),
  );

  // Account switch: the confirmed user changes while account A's read is outstanding.
  queryClient.setQueryData(["me"], { id: "user-b" });
  late.resolve(record({ title: "Account A secret" }));

  await expect(read).rejects.toBeInstanceOf(TaskScopeChangedError);
  expect(queryClient.getQueryData(taskQueryKeys.detail(accountB, id))).toBeUndefined();
  expect(queryClient.getQueryData(taskQueryKeys.detail(accountA, id))).toBeUndefined();
});

it("cancels and drops the replaced account's outstanding reads", async () => {
  const late = deferred<Task>();
  const client = { getTask: vi.fn(() => late.promise) };
  const options = taskDetailQueryOptions({
    client,
    currentScope: () => accountA,
    scope: accountA,
    taskId: id,
  });
  const read = queryClient.fetchQuery(options).catch((error: unknown) => error);
  queryClient.setQueryData(taskQueryKeys.detail(accountB, id), record({ title: "Account B" }));

  await discardTaskScope(queryClient, accountA);
  late.resolve(record({ title: "Account A secret" }));
  await read;

  expect(queryClient.getQueryCache().find({ queryKey: options.queryKey })).toBeUndefined();
  expect(queryClient.getQueryData(taskQueryKeys.detail(accountB, id))).toMatchObject({
    title: "Account B",
  });
});

it("reconciles a lost completion acknowledgement into the scoped cache once", async () => {
  let current = record();
  let effects = 0;
  const client = {
    getTask: vi.fn(async () => current),
    completeTask: vi.fn(async (_id: string, input: CompleteTaskInput) => {
      if (input.expectedRevision !== current.revision || current.lifecycle !== "open") {
        throw Object.assign(new Error("conflict"), { status: 409 });
      }
      effects += 1;
      current = record({ lifecycle: "completed", revision: 4 });
      // The server committed, but the response never reached the client.
      throw new TypeError("Failed to fetch");
    }),
  };
  queryClient.setQueryData(taskQueryKeys.detail(accountA, id), record());
  queryClient.setQueryData(["tasks", "lists"], { items: [] });

  const outcome = await completeTaskCommand(client, record());
  await applyTaskCachePlan(queryClient, taskCompletionCachePlan(accountA, id, outcome));

  expect(outcome).toMatchObject({ kind: "completed", confirmation: "reconciled" });
  expect(effects).toBe(1);
  expect(client.completeTask).toHaveBeenCalledTimes(1);
  expect(queryClient.getQueryData(taskQueryKeys.detail(accountA, id))).toMatchObject({
    lifecycle: "completed",
    revision: 4,
  });
  expect(queryClient.getQueryState(["tasks", "lists"])?.isInvalidated).toBe(true);
});

it("removes a missing record from the scoped cache", async () => {
  queryClient.setQueryData(taskQueryKeys.detail(accountA, id), record());
  await applyTaskCachePlan(
    queryClient,
    taskCompletionCachePlan(accountA, id, { kind: "missing", error: null }),
  );
  expect(queryClient.getQueryData(taskQueryKeys.detail(accountA, id))).toBeUndefined();
});
