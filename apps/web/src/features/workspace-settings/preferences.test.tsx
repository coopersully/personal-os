// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import { workspaceSettingsChangedEvent } from "@personal-os/client-features/query";
import { resolveWorkspaceSettings } from "@personal-os/domain";
import { QueryClient, QueryClientProvider, QueryObserver } from "@tanstack/react-query";
import { act, renderHook, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { api } from "@/api";
import { useSaveWorkspacePreferences, useWorkspacePreferences } from "./preferences";
import { WorkspacePreferenceRecovery } from "./save-recovery";

afterEach(() => vi.restoreAllMocks());
it("tells Expo screens in the window that a workspace's settings changed after a save", async () => {
  const settings = resolveWorkspaceSettings("calendar");
  vi.spyOn(api, "getWorkspaceSettings").mockResolvedValue(settings);
  vi.spyOn(api, "updateWorkspaceSettings").mockResolvedValue(
    resolveWorkspaceSettings("calendar", { showWeekends: false, revision: 1 }),
  );
  const heard: unknown[] = [];
  const listen = (event: Event) => heard.push((event as CustomEvent).detail);
  window.addEventListener(workspaceSettingsChangedEvent, listen);
  const cache = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  cache.setQueryData(["me"], { id: "owner" });
  cache.setQueryData(["workspace-settings", "calendar"], settings);
  const hook = renderHook(() => useSaveWorkspacePreferences("calendar"), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={cache}>{children}</QueryClientProvider>
    ),
  });
  try {
    act(() => hook.result.current.mutate({ showWeekends: false }));
    await waitFor(() => expect(hook.result.current.isSuccess).toBe(true));
    expect(heard).toEqual([{ workspace: "calendar" }]);
  } finally {
    window.removeEventListener(workspaceSettingsChangedEvent, listen);
  }
});
it("serializes different controls in one workspace and resolves queued relative changes against fresh state", async () => {
  let settings = resolveWorkspaceSettings("tasks");
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  vi.spyOn(api, "getWorkspaceSettings").mockImplementation(async () => settings);
  const update = vi
    .spyOn(api, "updateWorkspaceSettings")
    .mockImplementation(async (_workspace, input) => {
      if (input.expectedRevision === 0) await held;
      expect(input.expectedRevision).toBe(settings.revision);
      settings = resolveWorkspaceSettings("tasks", {
        ...settings.preferences,
        ...input.preferences,
        revision: settings.revision + 1,
      });
      return settings;
    });
  const cache = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  cache.setQueryData(["me"], { id: "owner" });
  cache.setQueryData(["workspace-settings", "tasks"], settings);
  const hooks = renderHook(
    () => ({
      first: useSaveWorkspacePreferences("tasks"),
      second: useSaveWorkspacePreferences("tasks"),
    }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={cache}>{children}</QueryClientProvider>
      ),
    },
  );
  act(() => {
    hooks.result.current.first.mutate({ taskRowDetails: ["notes"] });
    hooks.result.current.second.mutate((current) => ({
      taskRowDetails: [...current.taskRowDetails, "tags"],
    }));
  });
  await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
  release();
  await waitFor(() => expect(hooks.result.current.second.isSuccess).toBe(true));
  expect(settings.preferences.taskRowDetails).toEqual(["notes", "tags"]);
  expect(cache.getQueryData(["workspace-settings", "tasks"])).toEqual(settings);
});

it("rejects a captured same-field edit after another client saves instead of borrowing its revision", async () => {
  const original = resolveWorkspaceSettings("tasks");
  let settings = resolveWorkspaceSettings("tasks", { taskSort: "title", revision: 1 });
  vi.spyOn(api, "getWorkspaceSettings").mockImplementation(async () => settings);
  const update = vi
    .spyOn(api, "updateWorkspaceSettings")
    .mockImplementation(async (_workspace, input) => {
      if (input.expectedRevision !== settings.revision)
        throw new Error("Workspace preferences changed. Reload before saving.");
      settings = resolveWorkspaceSettings("tasks", {
        ...settings.preferences,
        ...input.preferences,
        revision: settings.revision + 1,
      });
      return settings;
    });
  const cache = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  cache.setQueryData(["me"], { id: "owner" });
  cache.setQueryData(["workspace-settings", "tasks"], original);
  const hook = renderHook(() => useSaveWorkspacePreferences("tasks"), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={cache}>{children}</QueryClientProvider>
    ),
  });
  act(() => hook.result.current.mutate({ taskSort: "priority" }));
  await waitFor(() => expect(hook.result.current.isError).toBe(true));
  expect(update).toHaveBeenCalledWith("tasks", {
    expectedRevision: 0,
    preferences: { taskSort: "priority" },
  });
  expect(settings.revision).toBe(1);
  expect(settings.preferences.taskSort).toBe("title");
});

it("does not rebase a queued local edit over a remote write after its predecessor succeeds", async () => {
  let settings = resolveWorkspaceSettings("tasks");
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const cache = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  cache.setQueryData(["me"], { id: "owner" });
  cache.setQueryData(["workspace-settings", "tasks"], settings);
  vi.spyOn(api, "getWorkspaceSettings").mockImplementation(async () => settings);
  const update = vi
    .spyOn(api, "updateWorkspaceSettings")
    .mockImplementation(async (_workspace, input) => {
      if (input.expectedRevision === 0) {
        await held;
        const local = resolveWorkspaceSettings("tasks", {
          ...settings.preferences,
          ...input.preferences,
          revision: 1,
        });
        settings = resolveWorkspaceSettings("tasks", {
          ...local.preferences,
          taskSort: "title",
          revision: 2,
        });
        return local;
      }
      if (input.expectedRevision !== settings.revision)
        throw new Error("Workspace preferences changed. Reload before saving.");
      throw new Error("Unexpected update");
    });
  const hook = renderHook(
    () => ({
      first: useSaveWorkspacePreferences("tasks"),
      second: useSaveWorkspacePreferences("tasks"),
    }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={cache}>{children}</QueryClientProvider>
      ),
    },
  );
  act(() => {
    hook.result.current.first.mutate({ taskRowDetails: ["notes"] });
    hook.result.current.second.mutate({ taskSort: "priority" });
  });
  await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
  release();
  await waitFor(() => expect(hook.result.current.second.isError).toBe(true));
  expect(update.mock.calls[1]?.[1].expectedRevision).toBe(1);
  expect(settings.revision).toBe(2);
  expect(settings.preferences.taskSort).toBe("title");
  expect(settings.preferences.taskRowDetails).toEqual(["notes"]);
});

it("retains attempted values across refresh failure and uses only the explicitly reviewed revision", async () => {
  let settings = resolveWorkspaceSettings("tasks");
  const read = vi.spyOn(api, "getWorkspaceSettings").mockImplementation(async () => settings);
  const update = vi.spyOn(api, "updateWorkspaceSettings").mockRejectedValue(new Error("Changed"));
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  cache.setQueryData(["me"], { id: "owner" });
  cache.setQueryData(["workspace-settings", "tasks"], settings);
  const hook = renderHook(() => useSaveWorkspacePreferences("tasks"), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={cache}>{children}</QueryClientProvider>
    ),
  });
  act(() => hook.result.current.mutate({ taskSort: "priority" }));
  await waitFor(() =>
    expect(hook.result.current.recovery?.attempted).toEqual({ taskSort: "priority" }),
  );
  await waitFor(() => expect(cache.isFetching()).toBe(0));
  read.mockRejectedValueOnce(new Error("Offline"));
  await act(async () => {
    await hook.result.current.refreshRecovery();
  });
  expect(hook.result.current.recovery?.reviewed).toBeUndefined();
  act(() => hook.result.current.reapplyReviewed());
  expect(update).toHaveBeenCalledTimes(1);
  settings = resolveWorkspaceSettings("tasks", { revision: 4, taskSort: "title" });
  await act(async () => {
    await hook.result.current.refreshRecovery();
  });
  await waitFor(() => expect(hook.result.current.recovery?.reviewed?.revision).toBe(4));
  expect(update).toHaveBeenCalledTimes(1);
  // A later remote change must not become an unseen revision for reapply.
  settings = resolveWorkspaceSettings("tasks", { revision: 5, taskSort: "date" });
  act(() => hook.result.current.reapplyReviewed());
  await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
  expect(update).toHaveBeenLastCalledWith("tasks", {
    expectedRevision: 4,
    preferences: { taskSort: "priority" },
  });
  await waitFor(() => expect(hook.result.current.recovery?.reviewed).toBeUndefined());
  await act(async () => {
    await hook.result.current.refreshRecovery();
  });
  await waitFor(() => expect(hook.result.current.recovery?.reviewed?.revision).toBe(5));
  update.mockResolvedValue(
    resolveWorkspaceSettings("tasks", { revision: 6, taskSort: "priority" }),
  );
  act(() => hook.result.current.reapplyReviewed());
  await waitFor(() => expect(hook.result.current.recovery).toBeUndefined());
  expect(update).toHaveBeenLastCalledWith("tasks", {
    expectedRevision: 5,
    preferences: { taskSort: "priority" },
  });
});

it("does not resurrect accepted recovery after a pending cross-hook refresh completes", async () => {
  let settings = resolveWorkspaceSettings("tasks", { revision: 3, taskSort: "title" });
  const read = vi.spyOn(api, "getWorkspaceSettings").mockImplementation(async () => settings);
  const update = vi
    .spyOn(api, "updateWorkspaceSettings")
    .mockRejectedValue(new Error("Write response lost"));
  const cache = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  cache.setQueryData(["me"], { id: "owner" });
  cache.setQueryData(["workspace-settings", "tasks"], settings);
  const hooks = renderHook(
    () => ({
      first: useSaveWorkspacePreferences("tasks"),
      second: useSaveWorkspacePreferences("tasks"),
    }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={cache}>{children}</QueryClientProvider>
      ),
    },
  );
  act(() => hooks.result.current.first.mutate({ taskSort: "priority" }));
  await waitFor(() =>
    expect(hooks.result.current.second.recovery?.attempted).toEqual({ taskSort: "priority" }),
  );
  await waitFor(() => expect(cache.isFetching()).toBe(0));
  let release!: (value: typeof settings) => void;
  read.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  );
  let refreshing!: Promise<void>;
  act(() => {
    refreshing = hooks.result.current.first.refreshRecovery();
  });
  await waitFor(() => expect(cache.isFetching()).toBe(1));
  act(() => hooks.result.current.second.acceptLatest());
  await waitFor(() => expect(hooks.result.current.first.recovery).toBeUndefined());
  settings = resolveWorkspaceSettings("tasks", { revision: 6, taskSort: "title" });
  await act(async () => {
    release(settings);
    await refreshing;
  });
  expect(hooks.result.current.first.recovery).toBeUndefined();
  expect(hooks.result.current.second.recovery).toBeUndefined();
  expect(update).toHaveBeenCalledTimes(1);
  act(() => hooks.result.current.second.mutate({ taskGroup: "list" }));
  await waitFor(() =>
    expect(hooks.result.current.first.recovery?.attempted).toEqual({ taskGroup: "list" }),
  );
  await waitFor(() => expect(cache.isFetching()).toBe(0));
  settings = resolveWorkspaceSettings("tasks", {
    revision: 8,
    taskSort: "title",
    taskGroup: "project",
  });
  await act(async () => {
    await hooks.result.current.first.refreshRecovery();
  });
  await waitFor(() => expect(hooks.result.current.second.recovery?.reviewed?.revision).toBe(8));
  expect(update).toHaveBeenCalledTimes(2);
  update.mockResolvedValue(
    resolveWorkspaceSettings("tasks", { revision: 9, taskSort: "title", taskGroup: "list" }),
  );
  act(() => hooks.result.current.second.reapplyReviewed());
  await waitFor(() => expect(update).toHaveBeenCalledTimes(3));
  expect(update).toHaveBeenLastCalledWith("tasks", {
    expectedRevision: 8,
    preferences: { taskGroup: "list" },
  });
  await waitFor(() => expect(hooks.result.current.first.recovery).toBeUndefined());
  expect(hooks.result.current.second.recovery).toBeUndefined();
});

it("merges queued failed fields across hook instances and retains them after unrelated successful writes and navigation", async () => {
  let settings = resolveWorkspaceSettings("tasks");
  vi.spyOn(api, "getWorkspaceSettings").mockImplementation(async () => settings);
  const update = vi
    .spyOn(api, "updateWorkspaceSettings")
    .mockRejectedValueOnce(new Error("Offline sort"))
    .mockRejectedValueOnce(new Error("Offline grouping"))
    .mockImplementation(async (_workspace, input) => {
      settings = resolveWorkspaceSettings("tasks", {
        ...settings.preferences,
        ...input.preferences,
        revision: settings.revision + 1,
      });
      return settings;
    });
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  cache.setQueryData(["me"], { id: "owner" });
  cache.setQueryData(["workspace-settings", "tasks"], settings);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={cache}>{children}</QueryClientProvider>
  );
  const hooks = renderHook(
    () => ({
      first: useSaveWorkspacePreferences("tasks"),
      second: useSaveWorkspacePreferences("tasks"),
    }),
    { wrapper },
  );
  act(() => {
    hooks.result.current.first.mutate({ taskSort: "priority" });
    hooks.result.current.second.mutate({ taskGroup: "list" });
    hooks.result.current.first.mutate({ showCompletedTasks: false });
  });
  await waitFor(() => expect(update).toHaveBeenCalledTimes(3));
  await waitFor(() => expect(hooks.result.current.first.isSuccess).toBe(true));
  expect(hooks.result.current.first.recovery?.attempted).toEqual({
    taskSort: "priority",
    taskGroup: "list",
  });
  expect(hooks.result.current.second.recovery?.attempted).toEqual({
    taskSort: "priority",
    taskGroup: "list",
  });
  hooks.unmount();
  const settingsPage = renderHook(() => useSaveWorkspacePreferences("tasks"), { wrapper });
  expect(settingsPage.result.current.recovery?.attempted).toEqual({
    taskSort: "priority",
    taskGroup: "list",
  });
  await act(async () => {
    await settingsPage.result.current.refreshRecovery();
  });
  await waitFor(() => expect(settingsPage.result.current.recovery?.reviewed?.revision).toBe(1));
  expect(update).toHaveBeenCalledTimes(3);
  act(() => settingsPage.result.current.reapplyReviewed());
  await waitFor(() => expect(settingsPage.result.current.recovery).toBeUndefined());
  expect(update).toHaveBeenLastCalledWith("tasks", {
    expectedRevision: 1,
    preferences: { taskSort: "priority", taskGroup: "list" },
  });
  expect(settings.preferences.showCompletedTasks).toBe(false);
});

it("keeps the newest failed same-field intent and does not clear it for a different confirmed value", async () => {
  const settings = resolveWorkspaceSettings("tasks");
  vi.spyOn(api, "getWorkspaceSettings").mockResolvedValue(settings);
  const update = vi
    .spyOn(api, "updateWorkspaceSettings")
    .mockRejectedValueOnce(new Error("First failed"))
    .mockRejectedValueOnce(new Error("Second failed"))
    .mockResolvedValue(resolveWorkspaceSettings("tasks", { taskSort: "title", revision: 1 }));
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  cache.setQueryData(["me"], { id: "owner" });
  cache.setQueryData(["workspace-settings", "tasks"], settings);
  const hook = renderHook(() => useSaveWorkspacePreferences("tasks"), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={cache}>{children}</QueryClientProvider>
    ),
  });
  act(() => {
    hook.result.current.mutate({ taskSort: "priority" });
    hook.result.current.mutate({ taskSort: "date" });
    hook.result.current.mutate({ taskSort: "title" });
  });
  await waitFor(() => expect(hook.result.current.isSuccess).toBe(true));
  expect(hook.result.current.recovery?.attempted).toEqual({ taskSort: "date" });
  act(() => hook.result.current.acceptLatest());
  await waitFor(() => expect(hook.result.current.recovery).toBeUndefined());
  expect(update).toHaveBeenCalledTimes(3);
});

it("clears attempts on account transitions and fences deferred old-account failures through A to B to A", async () => {
  const settings = resolveWorkspaceSettings("tasks");
  vi.spyOn(api, "getWorkspaceSettings").mockResolvedValue(settings);
  let fail!: (error: Error) => void;
  vi.spyOn(api, "updateWorkspaceSettings").mockImplementation(
    () =>
      new Promise((_resolve, reject) => {
        fail = reject;
      }),
  );
  const onError = vi.fn();
  const onSettled = vi.fn();
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  cache.setQueryData(["me"], { id: "owner-a" });
  cache.setQueryData(["workspace-settings", "tasks"], settings);
  const hook = renderHook(() => useSaveWorkspacePreferences("tasks"), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={cache}>{children}</QueryClientProvider>
    ),
  });
  act(() => hook.result.current.mutate({ taskSort: "priority" }, { onError, onSettled }));
  await waitFor(() => expect(fail).toBeDefined());
  act(() => {
    cache.removeQueries({ queryKey: ["me"] });
    cache.setQueryData(["me"], { id: "owner-b" });
    cache.setQueryData(["me"], { id: "owner-a" });
  });
  await act(async () => fail(new Error("Old request failed")));
  await waitFor(() => expect(hook.result.current.isError).toBe(true));
  expect(hook.result.current.recovery).toBeUndefined();
  expect(onError).not.toHaveBeenCalled();
  expect(onSettled).not.toHaveBeenCalled();
  expect(
    cache
      .getQueryCache()
      .findAll({ queryKey: ["workspace-settings-recovery"] })
      .every((query) => !query.state.data),
  ).toBe(true);
});

it("rechecks the session after asynchronous cancellation and does not commit old-account success or caller callbacks", async () => {
  const original = resolveWorkspaceSettings("tasks");
  const saved = resolveWorkspaceSettings("tasks", { taskSort: "priority", revision: 1 });
  vi.spyOn(api, "getWorkspaceSettings").mockResolvedValue(original);
  vi.spyOn(api, "updateWorkspaceSettings").mockResolvedValue(saved);
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  cache.setQueryData(["me"], { id: "owner-a" });
  cache.setQueryData(["workspace-settings", "tasks"], original);
  let release!: () => void;
  const canceled = new Promise<void>((resolve) => {
    release = resolve;
  });
  const cancel = vi.spyOn(cache, "cancelQueries").mockReturnValue(canceled);
  const onSuccess = vi.fn();
  const onSettled = vi.fn();
  const hook = renderHook(() => useSaveWorkspacePreferences("tasks"), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={cache}>{children}</QueryClientProvider>
    ),
  });
  act(() => hook.result.current.mutate({ taskSort: "priority" }, { onSuccess, onSettled }));
  await waitFor(() => expect(cancel).toHaveBeenCalled());
  act(() => {
    cache.setQueryData(["me"], { id: "owner-b" });
    cache.setQueryData(["me"], { id: "owner-a" });
  });
  await act(async () => release());
  await waitFor(() => expect(hook.result.current.isSuccess).toBe(true));
  expect(cache.getQueryData(["workspace-settings", "tasks"])).not.toEqual(saved);
  expect(onSuccess).not.toHaveBeenCalled();
  expect(onSettled).not.toHaveBeenCalled();
});

it("rejects late reads from a replaced session and never writes without an authenticated owner", async () => {
  let finish!: (settings: ReturnType<typeof resolveWorkspaceSettings<"tasks">>) => void;
  const read = vi.spyOn(api, "getWorkspaceSettings").mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const update = vi.spyOn(api, "updateWorkspaceSettings");
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={cache}>{children}</QueryClientProvider>
  );
  const hook = renderHook(() => useSaveWorkspacePreferences("tasks"), { wrapper });
  act(() => hook.result.current.mutate({ taskSort: "priority" }));
  await waitFor(() => expect(hook.result.current.isError).toBe(true));
  expect(update).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
  act(() => cache.setQueryData(["me"], { id: "owner-a" }));
  await waitFor(() => expect(finish).toBeDefined());
  const oldFinish = finish;
  act(() => {
    cache.removeQueries({ queryKey: ["me"] });
    cache.setQueryData(["me"], { id: "owner-b" });
  });
  await act(async () =>
    oldFinish(resolveWorkspaceSettings("tasks", { taskSort: "priority", revision: 7 })),
  );
  expect(cache.getQueryData(["workspace-settings", "tasks"])).not.toEqual(
    resolveWorkspaceSettings("tasks", { taskSort: "priority", revision: 7 }),
  );
  expect(hook.result.current.recovery).toBeUndefined();
});

it("keeps uncertainty for an unresolved field after another field conflicts and clears only its confirmed intent", async () => {
  let settings = resolveWorkspaceSettings("tasks");
  vi.spyOn(api, "getWorkspaceSettings").mockImplementation(async () => settings);
  const update = vi
    .spyOn(api, "updateWorkspaceSettings")
    .mockRejectedValueOnce(new Error("Connection lost after write"))
    .mockRejectedValueOnce(
      new ApiClientError({ status: 409, code: "conflict", message: "Changed" }),
    )
    .mockImplementation(async (_workspace, input) => {
      settings = resolveWorkspaceSettings("tasks", {
        ...settings.preferences,
        ...input.preferences,
        revision: 3,
      });
      return settings;
    });
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  cache.setQueryData(["me"], { id: "owner" });
  cache.setQueryData(["workspace-settings", "tasks"], settings);
  const hook = renderHook(() => useSaveWorkspacePreferences("tasks"), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={cache}>{children}</QueryClientProvider>
    ),
  });
  act(() => {
    hook.result.current.mutate({ taskSort: "priority" });
    hook.result.current.mutate({ taskGroup: "list" });
  });
  await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
  await waitFor(() =>
    expect(hook.result.current.recovery?.attempted).toEqual({
      taskSort: "priority",
      taskGroup: "list",
    }),
  );
  expect(hook.result.current.recovery?.outcome).toBe("uncertain");
  act(() => hook.result.current.mutate({ taskSort: "priority" }));
  await waitFor(() => expect(hook.result.current.isSuccess).toBe(true));
  expect(hook.result.current.recovery?.attempted).toEqual({ taskGroup: "list" });
  expect(hook.result.current.recovery?.outcome).toBe("conflict");
});

it("does not turn an uncertain same-field attempt into a known rejection when a newer value conflicts", async () => {
  const settings = resolveWorkspaceSettings("tasks");
  vi.spyOn(api, "getWorkspaceSettings").mockResolvedValue(settings);
  vi.spyOn(api, "updateWorkspaceSettings")
    .mockRejectedValueOnce(new Error("Connection lost"))
    .mockRejectedValueOnce(
      new ApiClientError({ status: 409, code: "conflict", message: "Changed" }),
    );
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  cache.setQueryData(["me"], { id: "owner" });
  cache.setQueryData(["workspace-settings", "tasks"], settings);
  const hook = renderHook(() => useSaveWorkspacePreferences("tasks"), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={cache}>{children}</QueryClientProvider>
    ),
  });
  act(() => {
    hook.result.current.mutate({ taskSort: "priority" });
    hook.result.current.mutate({ taskSort: "title" });
  });
  await waitFor(() =>
    expect(hook.result.current.recovery?.attempted).toEqual({ taskSort: "title" }),
  );
  expect(hook.result.current.recovery?.outcome).toBe("uncertain");
});

it("keeps an explicit replay at its reviewed revision when another hook's same-field predecessor succeeds", async () => {
  let settings = resolveWorkspaceSettings("tasks");
  vi.spyOn(api, "getWorkspaceSettings").mockImplementation(async () => settings);
  let completePredecessor!: () => void;
  const conflict = new ApiClientError({ status: 409, code: "conflict", message: "Changed" });
  const update = vi
    .spyOn(api, "updateWorkspaceSettings")
    .mockRejectedValueOnce(conflict)
    .mockImplementationOnce(
      () =>
        new Promise((done) => {
          completePredecessor = () => {
            settings = resolveWorkspaceSettings("tasks", { taskSort: "title", revision: 1 });
            done(settings);
          };
        }),
    )
    .mockRejectedValue(conflict);
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  cache.setQueryData(["me"], { id: "owner" });
  cache.setQueryData(["workspace-settings", "tasks"], settings);
  const hooks = renderHook(
    () => ({
      writer: useSaveWorkspacePreferences("tasks"),
      recovery: useSaveWorkspacePreferences("tasks"),
    }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={cache}>
          {children}
          <WorkspacePreferenceRecovery workspace="tasks" />
        </QueryClientProvider>
      ),
    },
  );
  act(() => {
    hooks.result.current.writer.mutate({ taskSort: "priority" });
    hooks.result.current.writer.mutate({ taskSort: "title" });
  });
  await waitFor(() => expect(completePredecessor).toBeDefined());
  await waitFor(() =>
    expect(hooks.result.current.recovery.recovery?.attempted).toEqual({ taskSort: "priority" }),
  );
  expect(hooks.result.current.recovery.isPending).toBe(false);
  expect(hooks.result.current.recovery.isWorkspacePending).toBe(true);
  expect(screen.getByRole("button", { name: "Refresh latest settings" })).toBeDisabled();
  // Exercise the race directly: UI is disabled, but correctness must also hold for
  // a reviewed replay already captured when an own predecessor completes later.
  await act(async () => {
    await hooks.result.current.recovery.refreshRecovery();
  });
  await waitFor(() => expect(hooks.result.current.recovery.recovery?.reviewed?.revision).toBe(0));
  expect(screen.getByRole("button", { name: "Reapply reviewed change" })).toBeDisabled();
  act(() => hooks.result.current.recovery.reapplyReviewed());
  await act(async () => completePredecessor());
  await waitFor(() => expect(update).toHaveBeenCalledTimes(3));
  expect(update).toHaveBeenNthCalledWith(2, "tasks", {
    expectedRevision: 0,
    preferences: { taskSort: "title" },
  });
  expect(update).toHaveBeenNthCalledWith(3, "tasks", {
    expectedRevision: 0,
    preferences: { taskSort: "priority" },
  });
  await waitFor(() => expect(hooks.result.current.recovery.isWorkspacePending).toBe(false));
  expect(hooks.result.current.recovery.recovery?.attempted).toEqual({ taskSort: "priority" });
  expect(hooks.result.current.recovery.recovery?.reviewed).toBeUndefined();
  await act(async () => {
    await hooks.result.current.recovery.refreshRecovery();
  });
  await waitFor(() => expect(hooks.result.current.recovery.recovery?.reviewed?.revision).toBe(1));
  act(() => hooks.result.current.recovery.reapplyReviewed());
  await waitFor(() => expect(update).toHaveBeenCalledTimes(4));
  expect(update).toHaveBeenLastCalledWith("tasks", {
    expectedRevision: 1,
    preferences: { taskSort: "priority" },
  });
  await waitFor(() => expect(hooks.result.current.recovery.isWorkspacePending).toBe(false));
  expect(hooks.result.current.recovery.recovery?.attempted).toEqual({ taskSort: "priority" });
  expect(hooks.result.current.recovery.recovery?.reviewed).toBeUndefined();
});

it.each(["rejected", "uncertain"] as const)(
  "settles an awaited %s save with originating callbacks and retains its intent until confirmed",
  async (outcome) => {
    const original = resolveWorkspaceSettings("tasks", { revision: 2 });
    let latest = original;
    const failure =
      outcome === "rejected"
        ? new ApiClientError({ status: 403, code: "forbidden", message: "No access" })
        : new Error("Response lost after submitting");
    vi.spyOn(api, "getWorkspaceSettings").mockImplementation(async () => latest);
    const update = vi
      .spyOn(api, "updateWorkspaceSettings")
      .mockRejectedValueOnce(failure)
      .mockImplementation(async (_workspace, input) => {
        latest = resolveWorkspaceSettings("tasks", {
          ...latest.preferences,
          ...input.preferences,
          revision: input.expectedRevision + 1,
        });
        return latest;
      });
    const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    cache.setQueryData(["me"], { id: "owner" });
    cache.setQueryData(["workspace-settings", "tasks"], original);
    const hook = renderHook(() => useSaveWorkspacePreferences("tasks"), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={cache}>{children}</QueryClientProvider>
      ),
    });
    const callbacks = { onSuccess: vi.fn(), onError: vi.fn(), onSettled: vi.fn() };
    const intent = { taskSort: "title" as const };
    await act(async () => {
      await expect(hook.result.current.mutateAsync(intent, callbacks)).rejects.toBe(failure);
    });
    await waitFor(() => expect(callbacks.onSettled).toHaveBeenCalledTimes(1));
    expect(callbacks.onError.mock.calls[0]?.slice(0, 2)).toEqual([failure, intent]);
    expect(callbacks.onSuccess).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenLastCalledWith("tasks", { expectedRevision: 2, preferences: intent });
    expect(hook.result.current.recovery?.attempted).toEqual(intent);
    expect(hook.result.current.recovery?.outcome).toBe(outcome);
    latest = resolveWorkspaceSettings("tasks", { revision: 5, taskGroup: "list" });
    await act(async () => {
      await hook.result.current.refreshRecovery();
    });
    await waitFor(() => expect(hook.result.current.recovery?.reviewed?.revision).toBe(5));
    expect(update).toHaveBeenCalledTimes(1);
    const confirmed = { onSuccess: vi.fn(), onSettled: vi.fn() };
    // A new explicit save uses the newly displayed snapshot, including its unrelated grouping.
    await act(async () => {
      await hook.result.current.mutateAsync(intent, confirmed);
    });
    await waitFor(() => expect(confirmed.onSettled).toHaveBeenCalledTimes(1));
    expect(confirmed.onSuccess.mock.calls[0]?.slice(0, 2)).toEqual([latest, intent]);
    expect(update).toHaveBeenLastCalledWith("tasks", { expectedRevision: 5, preferences: intent });
    expect(latest.preferences.taskGroup).toBe("list");
    expect(hook.result.current.recovery).toBeUndefined();
  },
);

it("rejects an awaited edit without a loaded snapshot and permits a new explicit edit after loading", async () => {
  const original = resolveWorkspaceSettings("tasks");
  let load!: (value: typeof original) => void;
  vi.spyOn(api, "getWorkspaceSettings").mockReturnValue(
    new Promise((resolve) => {
      load = resolve;
    }),
  );
  const saved = resolveWorkspaceSettings("tasks", { revision: 1, taskSort: "title" });
  const update = vi.spyOn(api, "updateWorkspaceSettings").mockResolvedValue(saved);
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  cache.setQueryData(["me"], { id: "owner" });
  const hook = renderHook(
    () => ({ query: useWorkspacePreferences("tasks"), save: useSaveWorkspacePreferences("tasks") }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={cache}>{children}</QueryClientProvider>
      ),
    },
  );
  expect(hook.result.current.query.isPending).toBe(true);
  await act(async () => {
    await expect(hook.result.current.save.mutateAsync({ taskSort: "title" })).rejects.toThrow(
      "Load workspace preferences before saving.",
    );
  });
  expect(update).not.toHaveBeenCalled();
  expect(hook.result.current.save.isWorkspacePending).toBe(false);
  await act(async () => {
    load(original);
  });
  await waitFor(() => expect(hook.result.current.query.isSuccess).toBe(true));
  await act(async () => {
    await hook.result.current.save.mutateAsync({ taskSort: "title" });
  });
  expect(update).toHaveBeenCalledTimes(1);
  expect(update).toHaveBeenLastCalledWith("tasks", {
    expectedRevision: 0,
    preferences: { taskSort: "title" },
  });
  expect(cache.getQueryData(["workspace-settings", "tasks"])).toEqual(saved);
});

it.each(["same-session", "A-B-A"] as const)(
  "orders reviewed refreshes across hooks and fences late %s completions",
  async (transition) => {
    const original = resolveWorkspaceSettings("tasks", { revision: 4 });
    vi.spyOn(api, "getWorkspaceSettings").mockResolvedValue(original);
    const update = vi
      .spyOn(api, "updateWorkspaceSettings")
      .mockRejectedValue(new ApiClientError({ status: 409, code: "conflict", message: "Changed" }));
    type Result = Awaited<ReturnType<QueryObserver["refetch"]>>;
    let older!: (result: Result) => void;
    let newer!: (result: Result) => void;
    const refetch = vi
      .spyOn(QueryObserver.prototype, "refetch")
      .mockImplementationOnce(
        () =>
          new Promise<Result>((resolve) => {
            older = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<Result>((resolve) => {
            newer = resolve;
          }),
      );
    const cache = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    cache.setQueryData(["me"], { id: "A" });
    cache.setQueryData(["workspace-settings", "tasks"], original);
    const hook = renderHook(
      () => ({
        first: useSaveWorkspacePreferences("tasks"),
        second: useSaveWorkspacePreferences("tasks"),
      }),
      {
        wrapper: ({ children }: { children: ReactNode }) => (
          <QueryClientProvider client={cache}>{children}</QueryClientProvider>
        ),
      },
    );
    await waitFor(() =>
      expect(cache.getQueryData(["workspace-settings", "tasks"])).toEqual(original),
    );
    act(() => hook.result.current.first.mutate({ taskSort: "priority" }));
    await waitFor(() =>
      expect(hook.result.current.second.recovery?.attempted.taskSort).toBe("priority"),
    );
    let firstRead!: Promise<void>;
    let secondRead!: Promise<void>;
    act(() => {
      firstRead = hook.result.current.first.refreshRecovery();
      secondRead = hook.result.current.second.refreshRecovery();
    });
    expect(refetch).toHaveBeenCalledTimes(2);
    const latest = resolveWorkspaceSettings("tasks", { taskSort: "title", revision: 8 });
    await act(async () => {
      newer({ data: latest, isError: false } as Result);
      await secondRead;
    });
    await waitFor(() => expect(hook.result.current.first.recovery?.reviewed).toEqual(latest));
    if (transition === "A-B-A") {
      act(() => {
        cache.setQueryData(["me"], { id: "B" });
        cache.setQueryData(["me"], { id: "A" });
      });
      await waitFor(() => expect(hook.result.current.first.recovery).toBeUndefined());
    }
    await act(async () => {
      older({
        data: resolveWorkspaceSettings("tasks", { taskSort: "estimate", revision: 6 }),
        isError: false,
      } as Result);
      await firstRead;
    });
    expect(update).toHaveBeenCalledTimes(1);
    if (transition === "A-B-A") {
      expect(hook.result.current.first.recovery).toBeUndefined();
      expect(hook.result.current.second.recovery).toBeUndefined();
    } else {
      expect(hook.result.current.second.recovery?.reviewed).toEqual(latest);
      act(() => hook.result.current.second.reapplyReviewed());
      await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
      expect(update).toHaveBeenLastCalledWith("tasks", {
        expectedRevision: 8,
        preferences: { taskSort: "priority" },
      });
      await waitFor(() => expect(hook.result.current.first.recovery?.reviewed).toBeUndefined());
      expect(hook.result.current.first.recovery?.attempted.taskSort).toBe("priority");
    }
  },
);
