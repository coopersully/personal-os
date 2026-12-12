// @vitest-environment jsdom

import {
  completeTaskCommand,
  TaskScopeChangedError,
  taskCompletionCachePlan,
  taskDetailQueryOptions,
  taskQueryKeys,
} from "@personal-os/client-features/tasks";
import type { Task } from "@personal-os/domain";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { applyTaskCachePlan, discardTaskScope, useTaskQueryScope } from "./task-query";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
// Use the same React peer as the DOM renderer; this is the real QueryClient implementation.
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({
  state: { status: "signedIn", user: { id: "user-a" } } as
    | { status: "signedIn"; user: { id: string } }
    | { status: "signedOut"; user: null },
}));
vi.mock("../auth/context", () => ({ useAuth: () => ({ state: h.state }) }));
vi.mock("../auth/origin", () => ({ mobileApiOrigin: "https://api.example.test" }));

const id = "00000000-0000-4000-8000-000000000001";
const origin = "https://api.example.test";
const accountA = { accountId: "user-a", origin };
const accountB = { accountId: "user-b", origin };
const record = (overrides: Partial<Task> = {}) =>
  ({ id, lifecycle: "open", revision: 3, title: "File taxes", ...overrides }) as Task;

function wrapper(client: QueryClient) {
  return ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

afterEach(() => {
  cleanup();
  h.state = { status: "signedIn", user: { id: "user-a" } };
});

it("scopes reads to the signed-in account and the configured API origin", () => {
  const client = new QueryClient();
  const { result, rerender } = renderHook(() => useTaskQueryScope(), {
    wrapper: wrapper(client),
  });
  expect(result.current.scope).toEqual(accountA);
  const firstCheck = result.current.currentScope;
  h.state = { status: "signedOut", user: null };
  rerender();
  expect(result.current.scope).toBeNull();
  // The stable check observes the newest identity, so in-flight reads see sign-out.
  expect(firstCheck()).toBeNull();
});

it("keeps an outstanding read from populating the next account's cache", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let resolveA: (task: Task) => void = () => {};
  const api = {
    getTask: vi
      .fn()
      .mockImplementationOnce(() => new Promise<Task>((done) => (resolveA = done)))
      .mockResolvedValue(record({ title: "Account B task" })),
  };
  const { result, rerender } = renderHook(
    () => {
      const { scope, currentScope } = useTaskQueryScope();
      return useQuery(taskDetailQueryOptions({ client: api, currentScope, scope, taskId: id }));
    },
    { wrapper: wrapper(client) },
  );
  await waitFor(() => expect(api.getTask).toHaveBeenCalledTimes(1));

  h.state = { status: "signedIn", user: { id: "user-b" } };
  rerender();
  await waitFor(() => expect(result.current.data).toMatchObject({ title: "Account B task" }));
  resolveA(record({ title: "Account A secret" }));

  await waitFor(() =>
    expect(client.getQueryState(taskQueryKeys.detail(accountA, id))?.error).toBeInstanceOf(
      TaskScopeChangedError,
    ),
  );
  expect(client.getQueryData(taskQueryKeys.detail(accountA, id))).toBeUndefined();
  expect(client.getQueryData(taskQueryKeys.detail(accountB, id))).toMatchObject({
    title: "Account B task",
  });

  await discardTaskScope(client, accountA);
  expect(client.getQueryCache().find({ queryKey: taskQueryKeys.detail(accountA, id) })).toBe(
    undefined,
  );
});

it("applies a reconciled completion to the scoped detail and task lists", async () => {
  const client = new QueryClient();
  client.setQueryData(taskQueryKeys.detail(accountA, id), record());
  client.setQueryData(["tasks", "workspace"], { items: [] });
  const done = record({ lifecycle: "completed", revision: 4 });
  const api = {
    completeTask: vi.fn().mockRejectedValue(new Error("Your session changed. Please try again.")),
    getTask: vi.fn().mockResolvedValue(done),
  };
  const outcome = await completeTaskCommand(api, record());
  await applyTaskCachePlan(client, taskCompletionCachePlan(accountA, id, outcome));
  expect(outcome).toEqual({ kind: "completed", confirmation: "reconciled", task: done });
  expect(client.getQueryData(taskQueryKeys.detail(accountA, id))).toEqual(done);
  expect(client.getQueryState(["tasks", "workspace"])?.isInvalidated).toBe(true);

  await applyTaskCachePlan(
    client,
    taskCompletionCachePlan(accountA, id, { kind: "missing", error: null }),
  );
  expect(client.getQueryData(taskQueryKeys.detail(accountA, id))).toBeUndefined();
});
