// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren, ReactNode } from "react";
import { Keyboard, type KeyboardEvent } from "react-native";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import ContainerEditorScreen from "../../app/task-container";
import TaskEditorScreen from "../../app/task-editor";
import { MobileDataProvider } from "./data";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
// The goal line reads its own data; goals.test.tsx covers it.
vi.mock("./goal-line", () => ({ TaskGoalLine: () => null }));
vi.mock("../notes/about", () => ({ NotesAbout: () => null }));
const h = vi.hoisted(() => ({
  params: {} as Record<string, string>,
  record: undefined as unknown,
  sharedProjects: [] as unknown[],
  projects: [] as unknown[],
  isError: false,
  loadError: undefined as unknown,
  resourceError: false,
  liveQueries: false,
  headerOptions: {} as { headerLeft?: () => ReactNode; headerRight?: () => ReactNode },
  timezone: "America/New_York" as string | undefined,
  userId: "user-a",
  back: vi.fn(),
  replace: vi.fn(),
  canGoBack: vi.fn(() => true),
  refetch: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  loading: vi.fn(() => "action"),
  api: {
    listTaskWorkspace: vi.fn(),
    getTask: vi.fn(),
    getReminder: vi.fn(),
    getTaskList: vi.fn(),
    getTaskProject: vi.fn(),
    completeTask: vi.fn(),
    reopenTask: vi.fn(),
    cancelTask: vi.fn(),
    skipTask: vi.fn(),
    trashTask: vi.fn(),
    restoreTask: vi.fn(),
    completeReminder: vi.fn(),
    trashReminder: vi.fn(),
    restoreReminder: vi.fn(),
    setAppearance: vi.fn(),
    createTaskList: vi.fn(),
    updateTaskList: vi.fn(),
    archiveTaskList: vi.fn(),
    createTaskProject: vi.fn(),
    updateTaskProject: vi.fn(),
    completeTaskProject: vi.fn(),
    cancelTaskProject: vi.fn(),
    archiveTaskProject: vi.fn(),
    createTask: vi.fn(),
    updateTask: vi.fn(),
    assignTask: vi.fn(),
    createReminder: vi.fn(),
    updateReminder: vi.fn(),
    previewTaskMove: vi.fn(),
    moveTask: vi.fn(),
    previewTaskProjectMove: vi.fn(),
    moveTaskProject: vi.fn(),
  },
}));
// Native primitives are rendered as accessible DOM controls; real form/state/action modules run.
vi.mock("../../components/dropdown", () => import("../../../test/dropdown"));
vi.mock("react-native", () => {
  const Box = ({ children, testID }: PropsWithChildren<{ testID?: string }>) => (
    <div data-testid={testID}>{children}</div>
  );
  return {
    useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1, scale: 3 }),
    Keyboard: { addListener: () => ({ remove: () => {} }) },
    View: Box,
    Text: Box,
    ScrollView: Box,
    KeyboardAvoidingView: Box,
    Image: () => null,
    Pressable: ({
      children,
      onPress,
      disabled,
      accessibilityLabel,
      accessibilityRole,
      accessibilityState,
    }: PropsWithChildren<{
      onPress?: () => void;
      disabled?: boolean;
      accessibilityLabel?: string;
      accessibilityRole?: string;
      accessibilityState?: { checked?: boolean; expanded?: boolean };
    }>) =>
      accessibilityRole === "radio" ? (
        <label>
          <input
            type="radio"
            aria-label={accessibilityLabel}
            checked={accessibilityState?.checked}
            disabled={disabled}
            onChange={onPress}
          />
          {children}
        </label>
      ) : (
        <button
          type="button"
          aria-label={accessibilityLabel}
          aria-expanded={accessibilityState?.expanded}
          disabled={disabled}
          onClick={onPress}
        >
          {children}
        </button>
      ),
    TextInput: ({
      value,
      onChangeText,
      accessibilityLabel,
      placeholder,
      onBlur,
    }: {
      value?: string;
      onChangeText?: (s: string) => void;
      accessibilityLabel?: string;
      placeholder?: string;
      onBlur?: () => void;
    }) => (
      <input
        aria-label={accessibilityLabel}
        placeholder={placeholder}
        value={value ?? ""}
        onChange={(e) => onChangeText?.(e.target.value)}
        onBlur={onBlur}
      />
    ),
    Modal: ({ visible, children }: PropsWithChildren<{ visible: boolean }>) =>
      visible ? <div role="dialog">{children}</div> : null,
    FlatList: ({
      data,
      renderItem,
      ListEmptyComponent,
    }: {
      data: { value: string; label: string }[];
      renderItem: (v: { item: { value: string; label: string } }) => ReactNode;
      ListEmptyComponent: ReactNode;
    }) => (
      <div>
        {data.length
          ? data.map((item) => <div key={item.value}>{renderItem({ item })}</div>)
          : ListEmptyComponent}
      </div>
    ),
    ActivityIndicator: () => <div role="progressbar" />,
    StyleSheet: { create: (v: unknown) => v, hairlineWidth: 1 },
    Platform: { OS: "web" },
    useColorScheme: () => "light",
    Alert: { alert: vi.fn() },
  };
});
vi.mock("react-native-screens", () => ({ FullWindowOverlay: () => null }));
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("react-native-safe-area-context", async () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("expo-glass-effect", () => ({
  GlassView: ({ children }: PropsWithChildren) => <div>{children}</div>,
  isLiquidGlassAvailable: () => false,
}));
vi.mock("expo-router", () => ({
  usePreventRemove: () => () => {},
  router: { back: h.back, replace: h.replace, canGoBack: h.canGoBack },
  useLocalSearchParams: () => h.params,
  usePathname: () => "/task-editor",
  Stack: {
    Screen: ({
      options,
    }: {
      options: { headerLeft?: () => ReactNode; headerRight?: () => ReactNode };
    }) => {
      // Native navigation merges options; omitting a slot retains the previous action.
      Object.assign(h.headerOptions, options);
      return (
        <div>
          {h.headerOptions.headerLeft?.()}
          {h.headerOptions.headerRight?.()}
        </div>
      );
    },
  },
}));
vi.mock("expo-crypto", () => ({ randomUUID: () => "00000000-0000-4000-8000-000000000099" }));
const focusStore = vi.hoisted(() => new Map<string, string>());
vi.mock("expo-secure-store", () => ({
  getItemAsync: async (key: string) => focusStore.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => void focusStore.set(key, value),
  deleteItemAsync: async (key: string) => void focusStore.delete(key),
}));
vi.mock("../../components/icons", () => ({
  Icon: ({ name }: { name: string }) => <span data-icon={name} />,
}));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { status: "signedIn", user: { id: h.userId, planningTimezone: h.timezone } },
    session: { api: () => h.api },
  }),
}));
vi.mock("sonner-native", () => ({
  toast: { success: h.success, error: h.error, loading: h.loading },
  Toaster: () => <div data-testid="editor-toaster" />,
}));
vi.mock("../notifications/events", () => ({ refreshDueAlerts: vi.fn() }));
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  const real = createRequire(`${process.cwd()}/apps/web/package.json`)(
    "@tanstack/react-query",
  ) as typeof import("@tanstack/react-query");
  return {
    ...real,
    // Each test selects its query implementation before mounting, never during a render.
    useQuery: (options: Parameters<typeof real.useQuery>[0]) => {
      const useSelectedQuery = h.liveQueries
        ? real.useQuery
        : () => ({
            data:
              options.queryKey[0] === "appearances"
                ? []
                : options.queryKey[1] === "shared"
                  ? h.sharedProjects
                  : h.record,
            isPending: !h.record && !h.isError,
            isError: h.isError,
            error: h.loadError,
            errorUpdatedAt: h.isError ? 1 : 0,
            isSuccess: !!h.record && !h.isError,
            isFetchedAfterMount: !!h.record || h.isError,
            refetch: h.refetch,
          });
      return useSelectedQuery(options);
    },
    useQueryClient: () => {
      const useSelectedClient = h.liveQueries
        ? real.useQueryClient
        : () => ({
            invalidateQueries: vi.fn(),
            refetchQueries: vi.fn(),
            cancelQueries: vi.fn(async () => {}),
            setQueryData: vi.fn(),
            removeQueries: vi.fn(),
          });
      return useSelectedClient();
    },
  };
});
const inbox = {
  id: "00000000-0000-4000-8000-000000000001",
  name: "Inbox",
  kind: "inbox",
  availability: "active",
  deletedAt: null,
  revision: 1,
};
const garden = {
  id: "00000000-0000-4000-8000-000000000002",
  name: "Garden",
  kind: "list",
  availability: "active",
  deletedAt: null,
  revision: 1,
};
vi.mock("./data", async (original) => ({
  ...(await original<typeof import("./data")>()),
  useTaskApi: () => h.api,
  useTaskResources: () => ({
    lists: { data: [inbox, garden], isError: h.resourceError, refetch: h.refetch },
    projects: { data: h.projects, isError: h.resourceError, refetch: h.refetch },
    settings: {
      data: { preferences: { defaultCaptureListId: null } },
      isError: h.resourceError,
      refetch: h.refetch,
    },
  }),
}));
beforeEach(() => {
  vi.clearAllMocks();
  h.params = {};
  h.record = undefined;
  h.sharedProjects = [];
  h.projects = [];
  h.isError = false;
  h.loadError = undefined;
  h.resourceError = false;
  h.liveQueries = false;
  h.headerOptions = {};
  h.timezone = "America/New_York";
  h.canGoBack.mockReturnValue(true);
  vi.stubGlobal(
    "confirm",
    vi.fn(() => true),
  );
  for (const fn of Object.values(h.api))
    fn.mockReset().mockResolvedValue({ id: "saved", revision: 2 });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const more = () => fireEvent.click(screen.getByRole("button", { name: "More options" }));
const save = () =>
  screen.getByRole("button", { name: /^(Save changes|Add (list|project|task|reminder))$/ });
it.each(["list", "project"])(
  "creates a %s only after editing and preserves compact identity fields",
  async (kind) => {
    h.params = { kind };
    render(<ContainerEditorScreen />);
    expect(save()).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(h.back).toHaveBeenCalledOnce();
    h.back.mockClear();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Balcony garden" } });
    expect(screen.getByRole("button", { name: "Cancel" })).toBeVisible();
    expect(save()).toBeEnabled();
    fireEvent.click(save());
    await waitFor(() =>
      expect(
        kind === "list" ? h.api.createTaskList : h.api.createTaskProject,
      ).toHaveBeenCalledOnce(),
    );
    expect(kind === "list" ? h.api.createTaskList : h.api.createTaskProject).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Balcony garden" }),
    );
    await waitFor(() => expect(h.back).toHaveBeenCalledOnce());
    expect(h.success).toHaveBeenCalledWith("Saved", expect.anything());
  },
);
it.each(["list", "project"])(
  "keeps the %s draft paired with its original revision after a query refresh",
  async (kind) => {
    h.params = { kind, id: garden.id };
    h.record = {
      ...garden,
      name: "Original",
      description: "Old description",
      notes: "Old description",
      icon: "list",
      color: null,
      listId: inbox.id,
      lifecycle: "open",
    };
    const { rerender } = render(<ContainerEditorScreen />);
    h.record = {
      ...(h.record as object),
      revision: 2,
      description: "Remote update",
      notes: "Remote update",
    };
    rerender(<ContainerEditorScreen />);
    const update = kind === "list" ? h.api.updateTaskList : h.api.updateTaskProject;
    update.mockRejectedValue(
      new ApiClientError({ status: 409, code: "CONFLICT", message: "Changed elsewhere" }),
    );
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "My edit" } });
    fireEvent.click(save());
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith(
        garden.id,
        expect.objectContaining({ expectedRevision: 1, name: "My edit" }),
      ),
    );
    expect(screen.getByLabelText("Title")).toHaveValue("My edit");
    expect(h.back).not.toHaveBeenCalled();
    await waitFor(() => expect(h.error).toHaveBeenCalled());
    expect(save()).toBeDisabled();
  },
);
it.each(["task", "reminder"])("creates a %s with edited title and priority", async (kind) => {
  h.params = { kind };
  render(<TaskEditorScreen />);
  expect(save()).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Plan meals" } });
  more();
  fireEvent.click(screen.getByRole("button", { name: "Priority, Medium" }));
  fireEvent.click(screen.getByRole("radio", { name: "High" }));
  fireEvent.click(save());
  const create = kind === "task" ? h.api.createTask : h.api.createReminder;
  await waitFor(() =>
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Plan meals", priority: "high" }),
    ),
  );
  await waitFor(() => expect(h.back).toHaveBeenCalledOnce());
});
it("keeps the toast host available while uncached editors load or fail", () => {
  h.params = { id: garden.id, kind: "list" };
  h.isError = true;
  render(<ContainerEditorScreen />);
  expect(screen.getByTestId("editor-toaster")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Retry loading" }));
  expect(h.refetch).toHaveBeenCalledOnce();
});
it.each(["task", "reminder"])(
  "keeps an uncertain %s creation recoverable without silently duplicating it",
  async (kind) => {
    h.params = { kind };
    const create = kind === "task" ? h.api.createTask : h.api.createReminder;
    create.mockRejectedValueOnce(new Error("Connection lost"));
    render(<TaskEditorScreen />);
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Water plants" } });
    fireEvent.click(save());
    await waitFor(() => expect(h.error).toHaveBeenCalled());
    expect(h.back).not.toHaveBeenCalled();
    if (kind === "task") {
      fireEvent.click(screen.getByRole("button", { name: "Retry the same task creation" }));
      await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
      expect(create.mock.calls[1]).toEqual(create.mock.calls[0]);
      await waitFor(() => expect(h.back).toHaveBeenCalledOnce());
    } else {
      expect(save()).toBeDisabled();
      fireEvent.click(
        screen.getByRole("button", { name: "Review reminders before creating again" }),
      );
      expect(h.replace).toHaveBeenCalledWith(
        expect.objectContaining({
          pathname: "/task-browser",
          params: expect.objectContaining({ kind: "reminder" }),
        }),
      );
      expect(create).toHaveBeenCalledOnce();
    }
  },
);
it("validates a task estimate before making a network mutation and permits correction", async () => {
  render(<TaskEditorScreen />);
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Plan meals" } });
  more();
  fireEvent.change(screen.getByLabelText("Estimate (minutes)"), { target: { value: "-4" } });
  fireEvent.click(save());
  await waitFor(() => expect(h.error).toHaveBeenCalled());
  expect(h.api.createTask).not.toHaveBeenCalled();
  expect(screen.queryByText("recovery")).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Estimate (minutes)"), { target: { value: "30" } });
  fireEvent.click(screen.getByRole("button", { name: /Why it matters/ }));
  fireEvent.change(screen.getByLabelText("Why it matters"), {
    target: { value: " Calm evenings " },
  });
  fireEvent.blur(screen.getByLabelText("Why it matters"));
  expect(screen.getByRole("button", { name: "Why it matters, Calm evenings" })).toBeVisible();
  fireEvent.change(screen.getByLabelText("Description"), { target: { value: " Choose dinners " } });
  fireEvent.click(save());
  await waitFor(() =>
    expect(h.api.createTask).toHaveBeenCalledWith(
      expect.objectContaining({
        estimateMinutes: 30,
        why: "Calm evenings",
        notes: "Choose dinners",
      }),
    ),
  );
});
it("confirms discarding drafts and changing between task and reminder", () => {
  render(<TaskEditorScreen />);
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Draft" } });
  vi.mocked(window.confirm).mockReturnValue(false);
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(h.back).not.toHaveBeenCalled();
  more();
  fireEvent.click(screen.getByRole("radio", { name: "Reminder" }));
  expect(h.replace).not.toHaveBeenCalled();
  vi.mocked(window.confirm).mockReturnValue(true);
  fireEvent.click(screen.getByRole("radio", { name: "Reminder" }));
  expect(h.replace).toHaveBeenCalledWith({
    pathname: "/task-editor",
    params: { kind: "reminder" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(h.back).toHaveBeenCalledOnce();
});
const existingTask = () => ({
  id: garden.id,
  title: "Original task",
  notes: null,
  priority: "medium",
  dueAt: null,
  scheduledAt: null,
  why: null,
  estimateMinutes: null,
  tags: [],
  listId: inbox.id,
  projectId: null,
  lifecycle: "open",
  deletedAt: null,
  revision: 4,
  updatedAt: "2026-11-06T12:00:00Z",
});
it.each(["task", "reminder"])(
  "updates a %s against its original revision and handles conflicts with explicit reload",
  async (kind) => {
    h.params = { kind, id: garden.id };
    h.record = existingTask();
    const update = kind === "task" ? h.api.updateTask : h.api.updateReminder;
    update.mockRejectedValueOnce(
      new ApiClientError({ status: 409, code: "CONFLICT", message: "Changed elsewhere" }),
    );
    render(<TaskEditorScreen />);
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "My draft" } });
    fireEvent.click(save());
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith(
        garden.id,
        expect.objectContaining(
          kind === "task"
            ? { expectedRevision: 4, title: "My draft" }
            : { expectedUpdatedAt: "2026-11-06T12:00:00Z", title: "My draft" },
        ),
      ),
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Reload current record (discard draft)" }),
      ).toBeVisible(),
    );
    expect(save()).toBeDisabled();
    vi.mocked(window.confirm).mockReturnValue(false);
    fireEvent.click(screen.getByRole("button", { name: "Reload current record (discard draft)" }));
    expect(h.refetch).not.toHaveBeenCalled();
    vi.mocked(window.confirm).mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Reload current record (discard draft)" }));
    expect(h.refetch).toHaveBeenCalledOnce();
    expect(h.back).toHaveBeenCalledOnce();
  },
);
it.each([null, "peer"])(
  "edits a shared title without touching hidden timing for assignee %s",
  async (assigneeUserId) => {
    const projectId = "00000000-0000-4000-8000-000000000003";
    const owner = { userId: "peer", displayName: "Sam" };
    h.sharedProjects = [{ id: projectId, access: "member", name: "Move", owner, members: [owner] }];
    h.params = { kind: "task", id: garden.id };
    h.record = { ...existingTask(), projectId, assigneeUserId, timezone: "Asia/Tokyo" };
    render(<TaskEditorScreen />);
    expect(screen.queryByLabelText("Reserved time (ISO date/time)")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Updated title" } });
    fireEvent.click(save());
    await waitFor(() =>
      expect(h.api.updateTask).toHaveBeenCalledWith(
        garden.id,
        expect.objectContaining({ title: "Updated title", expectedRevision: 4 }),
      ),
    );
    const edits = h.api.updateTask.mock.calls[0]?.[1];
    for (const key of ["scheduledAt", "timezone", "dueAt"]) expect(edits).not.toHaveProperty(key);
  },
);

it.each(["reassign", "undo"])(
  "keeps the draft title without reviving a released reservation after %s",
  async (method) => {
    const projectId = "00000000-0000-4000-8000-000000000003";
    const owner = { userId: "peer", displayName: "Sam" };
    const me = { userId: "user-a", displayName: "Alex" };
    h.sharedProjects = [
      { id: projectId, access: "member", name: "Move", owner, members: [owner, me] },
    ];
    h.params = { kind: "task", id: garden.id };
    const task = { ...existingTask(), projectId, assigneeUserId: me.userId };
    h.record = { ...task, scheduledAt: "2026-12-01T11:00:00Z" };
    h.api.assignTask
      .mockResolvedValueOnce({ ...task, assigneeUserId: owner.userId, revision: 5 })
      .mockResolvedValueOnce({ ...task, revision: 6 });
    render(<TaskEditorScreen />);
    const reserved = "Reserved time (ISO date/time)";
    expect(screen.getByLabelText(reserved)).toHaveValue("2026-12-01T11:00:00Z");
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "My title" } });
    fireEvent.click(screen.getByRole("button", { name: "Assigned to, Alex (you)" }));
    fireEvent.click(screen.getByRole("button", { name: "Sam" }));
    const assigned = await screen.findByRole("button", { name: "Assigned to, Sam" });
    await waitFor(() => expect(assigned).toBeEnabled());
    expect(screen.queryByLabelText(reserved)).not.toBeInTheDocument();
    if (method === "undo") {
      const undo = h.success.mock.calls.at(-1)?.[1].action;
      expect(undo.label).toBe("Undo");
      await act(async () => undo.onClick());
    } else {
      fireEvent.click(assigned);
      fireEvent.click(screen.getByRole("button", { name: "Alex (you)" }));
    }
    expect(await screen.findByLabelText(reserved)).toHaveValue("");
    expect(h.api.assignTask).toHaveBeenLastCalledWith(garden.id, {
      assigneeUserId: me.userId,
      expectedRevision: 5,
    });
    fireEvent.click(save());
    await waitFor(() =>
      expect(h.api.updateTask).toHaveBeenCalledWith(
        garden.id,
        expect.objectContaining({ title: "My title", expectedRevision: 6, scheduledAt: null }),
      ),
    );
  },
);

it("confirms release of another assignee separately and keeps the draft through a failed Save", async () => {
  const projectId = "00000000-0000-4000-8000-000000000003";
  const owner = { userId: "user-a", displayName: "Alex" };
  const peer = { userId: "peer", displayName: "Sam" };
  h.projects = [
    { id: projectId, name: "Team", listId: inbox.id, lifecycle: "open", availability: "active" },
  ];
  h.sharedProjects = [
    { id: projectId, name: "Team", access: "owner", owner, members: [owner, peer] },
  ];
  h.params = { kind: "task", id: garden.id, projectId };
  h.record = {
    ...existingTask(),
    projectId,
    assigneeUserId: peer.userId,
    scheduledAt: "2026-12-10T10:00:00Z",
    timezone: "Asia/Tokyo",
  };
  h.api.previewTaskMove.mockResolvedValue({
    destinationListId: garden.id,
    destinationProjectId: null,
    detachedProjectId: projectId,
    previewToken: "reviewed",
    taskRevision: 4,
  });
  h.api.moveTask.mockResolvedValue({
    ...existingTask(),
    listId: garden.id,
    assigneeUserId: null,
    revision: 5,
  });
  h.api.updateTask.mockRejectedValueOnce(
    new ApiClientError({ status: 400, code: "invalid_request", message: "Cannot save changes" }),
  );
  render(<TaskEditorScreen />);
  expect(screen.getByRole("button", { name: "Assigned to, Sam" })).toBeVisible();
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Private draft" } });
  fireEvent.click(screen.getByRole("button", { name: "List, Inbox" }));
  fireEvent.click(screen.getByRole("button", { name: "Garden" }));
  fireEvent.click(save());
  expect(
    await screen.findByText(/removes the assignment and releases any time the assignee reserved/),
  ).toBeVisible();
  expect(screen.queryByText(/Tokyo|10:00/)).not.toBeInTheDocument();
  expect(save()).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Cancel move" }));
  expect(h.api.moveTask).not.toHaveBeenCalled();
  expect(h.api.updateTask).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Title")).toHaveValue("Private draft");
  fireEvent.click(save());
  fireEvent.click(await screen.findByRole("button", { name: "Move task only" }));
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith(
      "Task moved. Edits still in draft",
      expect.objectContaining({ id: "action" }),
    ),
  );
  expect(screen.queryByText(/Task moved/)).not.toBeInTheDocument();
  expect(h.api.moveTask).toHaveBeenCalledWith(garden.id, {
    destinationListId: garden.id,
    destinationProjectId: null,
    expectedRevision: 4,
    previewToken: "reviewed",
  });
  expect(h.api.updateTask).not.toHaveBeenCalled();
  expect(h.back).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: "Assigned to, Sam" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "List, Garden" })).toBeVisible();
  expect(screen.getByLabelText("Reserved time (ISO date/time)")).toHaveValue("");
  expect(screen.getByLabelText("Title")).toHaveValue("Private draft");
  await waitFor(() => expect(save()).toBeEnabled());
  fireEvent.click(save());
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Cannot save changes", { id: "action" }),
  );
  expect(screen.getAllByText("Cannot save changes")).toHaveLength(1);
  expect(h.api.moveTask).toHaveBeenCalledOnce();
  expect(h.api.updateTask).toHaveBeenCalledOnce();
  expect(h.api.updateTask).toHaveBeenCalledWith(
    garden.id,
    expect.objectContaining({
      title: "Private draft",
      expectedRevision: 5,
    }),
  );
  const patch = h.api.updateTask.mock.calls[0]?.[1];
  for (const field of ["scheduledAt", "timezone", "dueAt"]) expect(patch).not.toHaveProperty(field);
  expect(screen.getByLabelText("Title")).toHaveValue("Private draft");
  expect(h.back).not.toHaveBeenCalled();
});

it("previews a list move before committing it and saves content against the returned revision", async () => {
  h.params = { kind: "task", id: garden.id };
  h.record = existingTask();
  h.api.previewTaskMove.mockResolvedValue({
    destinationListId: garden.id,
    destinationProjectId: null,
    detachedProjectId: null,
    previewToken: "preview",
  });
  h.api.moveTask.mockResolvedValue({ ...existingTask(), listId: garden.id, revision: 5 });
  render(<TaskEditorScreen />);
  fireEvent.click(screen.getByRole("button", { name: "List, Inbox" }));
  fireEvent.click(screen.getByRole("button", { name: "Garden" }));
  fireEvent.click(save());
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Confirm move and save" })).toBeVisible(),
  );
  expect(h.api.previewTaskMove).toHaveBeenCalledWith(garden.id, {
    destinationListId: garden.id,
    destinationProjectId: null,
    expectedRevision: 4,
  });
  expect(h.api.moveTask).not.toHaveBeenCalled();
  expect(h.api.updateTask).not.toHaveBeenCalled();
  expect(h.back).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Cancel move" }));
  expect(screen.queryByText("move preview")).not.toBeInTheDocument();
  fireEvent.click(save());
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Confirm move and save" })).toBeVisible(),
  );
  fireEvent.click(screen.getByRole("button", { name: "Confirm move and save" }));
  await waitFor(() =>
    expect(h.api.updateTask).toHaveBeenCalledWith(
      garden.id,
      expect.objectContaining({ expectedRevision: 5 }),
    ),
  );
  expect(h.api.moveTask).toHaveBeenCalledWith(
    garden.id,
    expect.objectContaining({ previewToken: "preview", expectedRevision: 4 }),
  );
  await waitFor(() => expect(h.back).toHaveBeenCalledOnce());
});
it("keeps a failed task fetch recoverable with the editor toast host present", () => {
  h.params = { kind: "task", id: garden.id };
  h.isError = true;
  render(<TaskEditorScreen />);
  expect(screen.getByTestId("editor-toaster")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Retry loading" }));
  expect(h.refetch).toHaveBeenCalledOnce();
});
it.each(["list", "project"])(
  "prevents uncertain %s recreation and offers reviewing existing containers",
  async (kind) => {
    h.params = { kind };
    const create = kind === "list" ? h.api.createTaskList : h.api.createTaskProject;
    create.mockRejectedValueOnce(new Error("Disconnected"));
    render(<ContainerEditorScreen />);
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Garden" } });
    fireEvent.click(save());
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: `Check your ${kind}s before adding it again` }),
      ).toBeVisible(),
    );
    expect(save()).toBeDisabled();
    fireEvent.click(
      screen.getByRole("button", { name: `Check your ${kind}s before adding it again` }),
    );
    expect(h.back).toHaveBeenCalledOnce();
    expect(create).toHaveBeenCalledOnce();
  },
);
it.each(["list", "project"])("lets a person rename a %s whose name is taken", async (kind) => {
  h.params = { kind };
  const create = kind === "list" ? h.api.createTaskList : h.api.createTaskProject;
  create.mockRejectedValueOnce(
    new ApiClientError({
      status: 409,
      code: "CONFLICT",
      message: `An active ${kind} with that name already exists.`,
    }),
  );
  render(<ContainerEditorScreen />);
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Garden" } });
  fireEvent.click(save());
  await waitFor(() => expect(create).toHaveBeenCalledOnce());
  await waitFor(() => expect(save()).toBeEnabled());
  expect(screen.queryByRole("button", { name: /before adding it again/ })).toBeNull();
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Balcony" } });
  fireEvent.click(save());
  await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
});
it("requires an explicit project move preview and commits its token", async () => {
  h.params = { kind: "project", id: garden.id };
  h.record = {
    ...garden,
    listId: inbox.id,
    lifecycle: "open",
    notes: null,
    why: null,
    targetDate: null,
  };
  h.api.previewTaskProjectMove.mockResolvedValue({
    destinationListId: garden.id,
    affectedTaskCount: 3,
    previewToken: "approved-move",
  });
  render(<ContainerEditorScreen />);
  expect(screen.getByRole("button", { name: "Preview project move" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Move to list, None" }));
  fireEvent.click(screen.getByRole("button", { name: "Garden" }));
  fireEvent.click(screen.getByRole("button", { name: "Preview project move" }));
  await waitFor(() =>
    expect(screen.getByText("3 tasks will move with this project.")).toBeVisible(),
  );
  expect(h.api.moveTaskProject).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Cancel move" }));
  expect(screen.queryByText("move preview")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Preview project move" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Confirm move" })).toBeVisible());
  fireEvent.click(screen.getByRole("button", { name: "Confirm move" }));
  await waitFor(() =>
    expect(h.api.moveTaskProject).toHaveBeenCalledWith(garden.id, {
      destinationListId: garden.id,
      expectedRevision: 1,
      previewToken: "approved-move",
    }),
  );
  await waitFor(() => expect(h.back).toHaveBeenCalledOnce());
});
it.each(["Archive", "Cancel project", "Complete project"])(
  "routes %s through the project action menu with revision checks",
  async (label) => {
    h.params = { kind: "project", id: garden.id };
    h.record = { ...garden, listId: inbox.id, lifecycle: "open", notes: null };
    render(<ContainerEditorScreen />);
    fireEvent.click(screen.getByRole("button", { name: "Record actions" }));
    fireEvent.click(screen.getByRole("button", { name: label }));
    const api =
      label === "Archive"
        ? h.api.archiveTaskProject
        : label === "Cancel project"
          ? h.api.cancelTaskProject
          : h.api.completeTaskProject;
    await waitFor(() => expect(api).toHaveBeenCalledWith(garden.id, { expectedRevision: 1 }));
    await waitFor(() => expect(h.back).toHaveBeenCalledOnce());
  },
);
it("keeps Inbox permanent and archived containers read-only", () => {
  h.params = { kind: "list", id: inbox.id };
  h.record = { ...inbox, icon: "list", color: null, description: null };
  const { rerender } = render(<ContainerEditorScreen />);
  expect(screen.queryByRole("button", { name: "Archive" })).not.toBeInTheDocument();
  h.params = { kind: "list", id: garden.id };
  h.record = { ...garden, availability: "archived", icon: "list", color: null, description: null };
  rerender(<ContainerEditorScreen />);
  expect(screen.getByText("This list is archived and read-only.")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Save changes" })).not.toBeInTheDocument();
});
it.each(["Complete", "Cancel task", "Move to Trash"])(
  "offers Undo for accepted task action %s from the editor",
  async (label) => {
    h.params = { kind: "task", id: garden.id };
    h.record = existingTask();
    render(<TaskEditorScreen />);
    fireEvent.click(screen.getByRole("button", { name: "Record actions" }));
    fireEvent.click(screen.getByRole("button", { name: label }));
    const operation =
      label === "Complete"
        ? h.api.completeTask
        : label === "Cancel task"
          ? h.api.cancelTask
          : h.api.trashTask;
    await waitFor(() => expect(operation).toHaveBeenCalledWith(garden.id, { expectedRevision: 4 }));
    await waitFor(() => expect(h.back).toHaveBeenCalledOnce());
    const options = h.success.mock.calls.at(-1)?.[1];
    expect(options.action.label).toBe("Undo");
    options.action.onClick();
    await waitFor(() =>
      expect(label === "Move to Trash" ? h.api.restoreTask : h.api.reopenTask).toHaveBeenCalledWith(
        "saved",
        { expectedRevision: 2 },
      ),
    );
  },
);
it("restores deleted tasks and offers reopening completed reminders", async () => {
  h.params = { kind: "task", id: garden.id, deleted: "1" };
  h.record = existingTask();
  const { unmount } = render(<TaskEditorScreen />);
  expect(screen.queryByRole("button", { name: "Save changes" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Restore" }));
  await waitFor(() =>
    expect(h.api.restoreTask).toHaveBeenCalledWith(garden.id, { expectedRevision: 4 }),
  );
  await waitFor(() => expect(h.back).toHaveBeenCalledOnce());
  unmount();
  h.params = { kind: "reminder", id: garden.id };
  h.record = { ...existingTask(), completedAt: "2026-11-06T10:00:00Z" };
  render(<TaskEditorScreen />);
  fireEvent.click(screen.getByRole("button", { name: "Record actions" }));
  fireEvent.click(screen.getByRole("button", { name: "Reopen" }));
  await waitFor(() =>
    expect(h.api.completeReminder).toHaveBeenCalledWith(garden.id, false, "2026-11-06T12:00:00Z"),
  );
});
it("cannot mutate an explicitly read-only task", () => {
  h.params = { kind: "task", id: garden.id, readOnly: "1" };
  h.record = existingTask();
  render(<TaskEditorScreen />);
  expect(screen.queryByRole("button", { name: "Save changes" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Record actions" }));
  for (const label of ["Complete", "Cancel task", "Move to Trash"])
    expect(screen.getByRole("button", { name: label })).toBeDisabled();
});
it("resolves list archival only after explicitly choosing how to handle active contents", async () => {
  h.params = { kind: "list", id: garden.id };
  h.record = { ...garden, description: null, icon: "list", color: null };
  const details = {
    code: "task_list_has_active_contents",
    currentRevisions: { destinationList: null, project: null, sourceList: 1, task: null },
    openContentCounts: { tasks: 2, projects: 1 },
    resolutions: ["move_active_contents", "archive_contents_together", "cancel"],
  };
  h.api.archiveTaskList.mockRejectedValueOnce(
    new ApiClientError({ status: 409, code: "CONFLICT", message: "Active contents", details }),
  );
  render(<ContainerEditorScreen />);
  fireEvent.click(screen.getByRole("button", { name: "Archive" }));
  await screen.findByText("What happens to its tasks?");
  expect(screen.getByRole("button", { name: "Move active contents" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Destination list, None" }));
  fireEvent.click(screen.getByRole("button", { name: "Inbox" }));
  fireEvent.click(screen.getByRole("button", { name: "Move active contents" }));
  await waitFor(() =>
    expect(h.api.archiveTaskList).toHaveBeenLastCalledWith(garden.id, {
      expectedRevision: 1,
      resolution: "move_active_contents",
      destinationListId: inbox.id,
    }),
  );
  await waitFor(() => expect(h.back).toHaveBeenCalledOnce());
});
it("edits fallback due-date fields inline and clears them without a timezone selector", async () => {
  render(<TaskEditorScreen />);
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Plan meals" } });
  more();
  fireEvent.change(screen.getByLabelText("Due by (ISO date/time)"), {
    target: { value: "2026-12-01T12:00:00Z" },
  });
  fireEvent.change(screen.getByLabelText("Reserved time (ISO date/time)"), {
    target: { value: "2026-12-01T11:00:00Z" },
  });
  fireEvent.change(screen.getByLabelText("Due by (ISO date/time)"), { target: { value: "" } });
  fireEvent.click(save());
  await waitFor(() =>
    expect(h.api.createTask).toHaveBeenCalledWith(
      expect.objectContaining({
        dueAt: null,
        scheduledAt: "2026-12-01T11:00:00Z",
        timezone: "America/New_York",
      }),
    ),
  );
  expect(screen.queryByLabelText(/time zone/i)).not.toBeInTheDocument();
});
it("offers resource retries when task organization cannot load", () => {
  h.resourceError = true;
  render(<TaskEditorScreen />);
  for (const label of ["Retry task organization", "Retry lists", "Retry projects"])
    fireEvent.click(screen.getByRole("button", { name: label }));
  expect(h.refetch).toHaveBeenCalledTimes(5);
});
it("does not invent a task timezone when account configuration is unavailable", async () => {
  h.timezone = undefined;
  render(<TaskEditorScreen />);
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Plan meals" } });
  fireEvent.click(save());
  await waitFor(() => expect(h.error).toHaveBeenCalled());
  expect(h.api.createTask).not.toHaveBeenCalled();
  expect(h.back).not.toHaveBeenCalled();
});
it.each(["Complete open tasks", "Cancel open tasks", "Move open tasks"])(
  "resolves project completion using %s only after confirmation",
  async (resolution) => {
    h.params = { kind: "project", id: garden.id };
    h.record = { ...garden, listId: inbox.id, lifecycle: "open", notes: null };
    const details = {
      code: "task_project_has_open_tasks",
      currentRevisions: { destinationList: null, project: 1, sourceList: 1, task: null },
      openContentCounts: { tasks: 2, projects: 0 },
      resolutions: [
        "complete_open_tasks",
        "cancel_open_tasks",
        "move_open_tasks",
        "keep_project_open",
      ],
    };
    h.api.completeTaskProject.mockRejectedValueOnce(
      new ApiClientError({ status: 409, code: "CONFLICT", message: "Open tasks", details }),
    );
    render(<ContainerEditorScreen />);
    fireEvent.click(screen.getByRole("button", { name: "Record actions" }));
    fireEvent.click(screen.getByRole("button", { name: "Complete project" }));
    await screen.findByText("What happens to its tasks?");
    if (resolution === "Move open tasks") {
      expect(screen.getByRole("button", { name: resolution })).toBeDisabled();
      fireEvent.click(screen.getByRole("button", { name: "Destination list, None" }));
      fireEvent.click(screen.getByRole("button", { name: "Inbox" }));
      fireEvent.click(screen.getByRole("button", { name: "Destination project, None" }));
      fireEvent.click(screen.getByRole("button", { name: "None" }));
    }
    vi.mocked(window.confirm).mockReturnValue(false);
    fireEvent.click(screen.getByRole("button", { name: resolution }));
    expect(h.api.completeTaskProject).toHaveBeenCalledOnce();
    vi.mocked(window.confirm).mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: resolution }));
    await waitFor(() =>
      expect(h.api.completeTaskProject).toHaveBeenLastCalledWith(
        garden.id,
        expect.objectContaining({
          expectedRevision: 1,
          resolution: resolution.toLowerCase().replaceAll(" ", "_"),
        }),
      ),
    );
    await waitFor(() => expect(h.back).toHaveBeenCalledOnce());
  },
);
it("lets the user leave a conflicted project unchanged and exit a stale container editor", async () => {
  h.params = { kind: "project", id: garden.id };
  h.record = { ...garden, listId: inbox.id, lifecycle: "open", notes: null };
  const details = {
    code: "task_project_has_open_tasks",
    currentRevisions: { destinationList: null, project: 1, sourceList: 1, task: null },
    openContentCounts: { tasks: 1, projects: 0 },
    resolutions: [
      "complete_open_tasks",
      "cancel_open_tasks",
      "move_open_tasks",
      "keep_project_open",
    ],
  };
  h.api.completeTaskProject.mockRejectedValueOnce(
    new ApiClientError({ status: 409, code: "CONFLICT", message: "Open tasks", details }),
  );
  render(<ContainerEditorScreen />);
  fireEvent.click(screen.getByRole("button", { name: "Record actions" }));
  fireEvent.click(screen.getByRole("button", { name: "Complete project" }));
  fireEvent.click(await screen.findByRole("button", { name: "Keep unchanged" }));
  expect(screen.queryByText("What happens to its tasks?")).not.toBeInTheDocument();
  expect(h.back).not.toHaveBeenCalled();
  h.api.updateTaskProject.mockRejectedValueOnce(
    new ApiClientError({ status: 409, code: "CONFLICT", message: "Stale" }),
  );
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Changed" } });
  fireEvent.click(save());
  fireEvent.click(
    await screen.findByRole("button", { name: "Close and reopen to load current version" }),
  );
  expect(h.back).toHaveBeenCalledOnce();
});
it.each([{ listId: "unavailable-list" }, { projectId: "unavailable-project" }])(
  "protects a task whose organization is unavailable: %j",
  (overrides) => {
    h.params = { kind: "task", id: garden.id };
    h.record = { ...existingTask(), ...overrides };
    render(<TaskEditorScreen />);
    expect(screen.queryByRole("button", { name: "Save changes" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Record actions" }));
    expect(screen.getByRole("button", { name: "Complete" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Move to Trash" })).toBeDisabled();
  },
);
it.each([422, 503])(
  "distinguishes a rejected task creation from an uncertain server failure (%s)",
  async (status) => {
    h.api.createTask.mockRejectedValueOnce(
      new ApiClientError({ status, code: "REQUEST_FAILED", message: "Unable to save" }),
    );
    render(<TaskEditorScreen />);
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Plan meals" } });
    fireEvent.click(save());
    await waitFor(() => expect(h.error).toHaveBeenCalled());
    expect(h.back).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Title")).toHaveValue("Plan meals");
    if (status >= 500)
      expect(screen.getByRole("button", { name: "Retry the same task creation" })).toBeVisible();
    else
      expect(
        screen.queryByRole("button", { name: "Retry the same task creation" }),
      ).not.toBeInTheDocument();
  },
);

it.each(["task", "list"])(
  "reopens a %s editor with fresh visible fields and a current revision after a successful edit",
  async (kind) => {
    h.liveQueries = true;
    h.params = { kind, id: garden.id };
    let serverRecord =
      kind === "task"
        ? existingTask()
        : { ...garden, name: "Original list", icon: "list", color: null, description: null };
    const get = kind === "task" ? h.api.getTask : h.api.getTaskList;
    const update = kind === "task" ? h.api.updateTask : h.api.updateTaskList;
    get.mockImplementation(async () => serverRecord);
    update.mockImplementation(async (_id, values) => {
      serverRecord = { ...serverRecord, ...values, revision: 8 };
      return serverRecord;
    });
    const Editor = kind === "task" ? TaskEditorScreen : ContainerEditorScreen;
    const frame = (visible: boolean) => (
      <MobileDataProvider>{visible ? <Editor /> : null}</MobileDataProvider>
    );
    const { rerender } = render(frame(true));
    await screen.findByLabelText("Title");
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Accepted edit" } });
    fireEvent.click(save());
    await waitFor(() => expect(h.back).toHaveBeenCalledOnce());
    expect(get).toHaveBeenCalledOnce();
    rerender(frame(false));
    let finish!: (value: unknown) => void;
    get.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    rerender(frame(true));
    expect(screen.queryByLabelText("Title")).not.toBeInTheDocument();
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    await act(async () => finish(serverRecord));
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Accepted edit"));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Second edit" } });
    fireEvent.click(save());
    await waitFor(() =>
      expect(update).toHaveBeenLastCalledWith(
        garden.id,
        expect.objectContaining({ expectedRevision: 8 }),
      ),
    );
  },
);

it.each(["task", "list"])(
  "does not expose a stale %s form when reopening fails, and can retry",
  async (kind) => {
    h.liveQueries = true;
    h.params = { kind, id: garden.id };
    const original =
      kind === "task"
        ? existingTask()
        : { ...garden, name: "Original list", icon: "list", color: null, description: null };
    const get = kind === "task" ? h.api.getTask : h.api.getTaskList;
    get.mockResolvedValueOnce(original).mockRejectedValueOnce(new Error("offline"));
    const Editor = kind === "task" ? TaskEditorScreen : ContainerEditorScreen;
    const frame = (visible: boolean) => (
      <MobileDataProvider>{visible ? <Editor /> : null}</MobileDataProvider>
    );
    const { rerender } = render(frame(true));
    await screen.findByLabelText("Title");
    rerender(frame(false));
    rerender(frame(true));
    const retry = await screen.findByRole("button", { name: "Retry loading" });
    expect(screen.queryByLabelText("Title")).not.toBeInTheDocument();
    expect(h.error).toHaveBeenCalledOnce();
    get.mockResolvedValue({ ...original, title: "Current task", name: "Current list" });
    fireEvent.click(retry);
    await waitFor(() =>
      expect(screen.getByLabelText("Title")).toHaveValue(
        kind === "task" ? "Current task" : "Current list",
      ),
    );
  },
);

it.each(["task", "reminder"])(
  "loads a trashed %s through the Trash projection and restores its current version",
  async (kind) => {
    h.liveQueries = true;
    h.params = { kind, id: garden.id, deleted: "1" };
    const record = {
      ...existingTask(),
      updatedAt: "2026-11-06T12:00:00Z",
      deletedAt: "2026-11-06T11:00:00Z",
    };
    h.api.listTaskWorkspace
      .mockResolvedValueOnce({ items: [], nextCursor: "second" })
      .mockResolvedValueOnce({ items: [{ kind, record }], nextCursor: null });
    render(
      <MobileDataProvider>
        <TaskEditorScreen />
      </MobileDataProvider>,
    );
    await screen.findByLabelText("Title");
    expect(h.api.listTaskWorkspace).toHaveBeenLastCalledWith({
      view: "trash",
      kind,
      limit: 100,
      cursor: "second",
    });
    expect(h.api.getTask).not.toHaveBeenCalled();
    expect(h.api.getReminder).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    await waitFor(() => expect(h.back).toHaveBeenCalled());
    if (kind === "task")
      expect(h.api.restoreTask).toHaveBeenCalledWith(garden.id, { expectedRevision: 4 });
    else expect(h.api.restoreReminder).toHaveBeenCalledWith(garden.id, record.updatedAt);
  },
);
it("keeps Close accessible when an item is no longer in Trash", async () => {
  h.liveQueries = true;
  h.params = { kind: "task", id: garden.id, deleted: "1" };
  h.api.listTaskWorkspace.mockResolvedValue({ items: [], nextCursor: null });
  render(
    <MobileDataProvider>
      <TaskEditorScreen />
    </MobileDataProvider>,
  );
  await screen.findByRole("button", { name: "Retry loading" });
  expect(h.error).toHaveBeenCalledWith(
    "This item is no longer in Trash. Close this screen and refresh Trash.",
  );
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(h.back).toHaveBeenCalledOnce();
});

it.each(["task", "list"])(
  "isolates the %s initial-load gate when route identity changes A to pending B to A",
  async (kind) => {
    h.liveQueries = true;
    h.params = { kind, id: garden.id };
    const original =
      kind === "task"
        ? existingTask()
        : { ...garden, name: "Original list", icon: "list", color: null, description: null };
    const get = kind === "task" ? h.api.getTask : h.api.getTaskList;
    get.mockResolvedValueOnce(original).mockImplementationOnce(() => new Promise(() => {}));
    const Editor = kind === "task" ? TaskEditorScreen : ContainerEditorScreen;
    const { rerender } = render(
      <MobileDataProvider>
        <Editor />
      </MobileDataProvider>,
    );
    await screen.findByLabelText("Title");
    h.params = { kind, id: "another" };
    rerender(
      <MobileDataProvider>
        <Editor />
      </MobileDataProvider>,
    );
    expect(screen.queryByLabelText("Title")).not.toBeInTheDocument();
    expect(h.headerOptions.headerRight).toBeUndefined();
    let finish!: (value: unknown) => void;
    get.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    h.params = { kind, id: garden.id };
    rerender(
      <MobileDataProvider>
        <Editor />
      </MobileDataProvider>,
    );
    expect(screen.queryByLabelText("Title")).not.toBeInTheDocument();
    expect(h.headerOptions.headerRight).toBeUndefined();
    await waitFor(() => expect(get).toHaveBeenCalledTimes(3));
    await act(async () => finish({ ...original, title: "Updated task", name: "Updated list" }));
    await waitFor(() =>
      expect(screen.getByLabelText("Title")).toHaveValue(
        kind === "task" ? "Updated task" : "Updated list",
      ),
    );
  },
);

it("closes an unavailable existing container without inventing an editable record", () => {
  h.params = { kind: "list", id: garden.id };
  h.isError = true;
  render(<ContainerEditorScreen />);
  expect(screen.queryByLabelText("Title")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(h.back).toHaveBeenCalledOnce();
  expect(h.api.updateTaskList).not.toHaveBeenCalled();
});
it("gives a new list the look chosen for it once the list exists", async () => {
  h.params = { kind: "list" };
  h.api.createTaskList.mockResolvedValueOnce({ ...garden, name: "Home improvements" });
  h.api.setAppearance.mockResolvedValueOnce({ kind: "task_list", recordId: garden.id });
  render(<ContainerEditorScreen />);
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Home improvements" } });
  fireEvent.click(screen.getByRole("button", { name: "Choose icon and color" }));
  fireEvent.click(screen.getByRole("radio", { name: "Repair" }));
  fireEvent.click(screen.getByRole("radio", { name: "Green" }));
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  expect(h.api.createTaskList).not.toHaveBeenCalled();
  expect(h.api.setAppearance).not.toHaveBeenCalled();
  fireEvent.click(save());
  await waitFor(() =>
    expect(h.api.setAppearance).toHaveBeenCalledWith("task_list", garden.id, {
      icon: "repair",
      color: "#007f3d",
    }),
  );
  await waitFor(() => expect(h.back).toHaveBeenCalledOnce());
});

it.each([
  [true, 403],
  [true, 404],
  [false, 410],
])("recovers a Today task that can no longer load (history %s, status %s)", (history, status) => {
  h.params = { kind: "task", id: garden.id, from: "today", readOnly: "0" };
  h.isError = true;
  h.loadError = new ApiClientError({ status, code: "not_found", message: "Not found" });
  h.canGoBack.mockReturnValue(history);
  render(<TaskEditorScreen />);
  expect(h.error).toHaveBeenCalledOnce();
  expect(h.error).toHaveBeenCalledWith("This task is no longer available.");
  if (history) expect(h.back).toHaveBeenCalledOnce();
  else expect(h.replace).toHaveBeenCalledWith("/today");
  expect(screen.queryByRole("button", { name: "Retry loading" })).not.toBeInTheDocument();
});
it("keeps a transient load failure retryable with one Sonner error", () => {
  h.params = { kind: "task", id: garden.id, from: "today" };
  h.isError = true;
  h.loadError = new ApiClientError({ status: 503, code: "unavailable", message: "Down" });
  render(<TaskEditorScreen />);
  expect(h.error).toHaveBeenCalledOnce();
  expect(h.back).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Retry loading" })).toBeVisible();
});
it("returns a completed Today task to Today when there is no history to go back through", async () => {
  h.params = { kind: "task", id: garden.id, from: "today", readOnly: "0" };
  h.record = existingTask();
  h.canGoBack.mockReturnValue(false);
  h.api.completeTask.mockResolvedValue({ ...existingTask(), lifecycle: "completed", revision: 5 });
  render(<TaskEditorScreen />);
  fireEvent.click(screen.getByRole("button", { name: "Record actions" }));
  fireEvent.click(screen.getByRole("button", { name: "Complete" }));
  await waitFor(() => expect(h.replace).toHaveBeenCalledWith("/today"));
  expect(h.back).not.toHaveBeenCalled();
  expect(h.api.completeTask).toHaveBeenCalledWith(garden.id, { expectedRevision: 4 });
  expect(h.success).toHaveBeenCalledWith(
    "Task completed",
    expect.objectContaining({ id: "action" }),
  );
});
it("keeps the editor open on a completion conflict and shows the current lifecycle", async () => {
  h.params = { kind: "task", id: garden.id, from: "today" };
  h.record = existingTask();
  h.api.completeTask.mockRejectedValue(
    new ApiClientError({ status: 409, code: "conflict", message: "Changed" }),
  );
  h.api.getTask.mockResolvedValue({ ...existingTask(), lifecycle: "cancelled", revision: 5 });
  render(<TaskEditorScreen />);
  fireEvent.click(screen.getByRole("button", { name: "Record actions" }));
  fireEvent.click(screen.getByRole("button", { name: "Complete" }));
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("This task changed elsewhere", {
      id: "action",
      description: "It is already cancelled.",
    }),
  );
  expect(h.back).not.toHaveBeenCalled();
  expect(h.api.completeTask).toHaveBeenCalledOnce();
  expect(
    screen.getByRole("button", { name: "Reload current record (discard draft)" }),
  ).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Record actions" }));
  expect(screen.getByRole("button", { name: "Reopen" })).toBeDisabled();
});
it("starts focus from the task, offers its estimate first and stops without completing it", async () => {
  h.userId = "00000000-0000-4000-8000-0000000000aa";
  h.params = { kind: "task", id: garden.id };
  h.record = { ...existingTask(), estimateMinutes: 30 };
  try {
    render(<TaskEditorScreen />);
    expect(screen.queryByText("Focus")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Record actions" }));
    fireEvent.click(screen.getByRole("button", { name: "Start focus" }));
    const choices = ["30 min, your estimate", "25 min with 5 min breaks", "No timer", "Not now"];
    for (const label of choices) expect(screen.getByRole("button", { name: label })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "30 min, your estimate" }));
    expect(screen.getByText("Focusing")).toBeVisible();
    expect(screen.getByText(/^(30:00|29:5\d)$/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(screen.getByText("Paused")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    await waitFor(() => expect(focusStore.size).toBe(0));
    expect(screen.queryByText("Focusing")).not.toBeInTheDocument();
    expect(h.success).toHaveBeenCalledWith("Focus ended", {
      description: "The task is still open.",
    });
    expect(h.api.completeTask).not.toHaveBeenCalled();
    expect(h.back).not.toHaveBeenCalled();
  } finally {
    h.userId = "user-a";
  }
});
it("keeps a chosen work day separate from the deadline and sends it only when it changes", async () => {
  h.params = { kind: "task", id: garden.id };
  h.record = { ...existingTask(), dueAt: "2026-12-18T22:00:00.000Z", workDay: "2026-12-15" };
  render(<TaskEditorScreen />);
  const field = screen.getByLabelText("Work day (ISO date/time)");
  expect(field).toHaveValue("2026-12-15");
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Renamed" } });
  fireEvent.click(save());
  await waitFor(() => expect(h.api.updateTask).toHaveBeenCalledTimes(1));
  expect(h.api.updateTask.mock.calls[0]?.[1]).not.toHaveProperty("workDay");
  expect(h.api.updateTask.mock.calls[0]?.[1]).toMatchObject({ dueAt: "2026-12-18T22:00:00.000Z" });
});
it("saves a new work day without touching the deadline", async () => {
  h.params = { kind: "task", id: garden.id };
  h.record = { ...existingTask(), dueAt: "2026-12-18T22:00:00.000Z", workDay: null };
  render(<TaskEditorScreen />);
  fireEvent.click(screen.getByRole("button", { name: "Pick a date" }));
  fireEvent.change(screen.getByLabelText("Work day (ISO date/time)"), {
    target: { value: "2026-12-16" },
  });
  fireEvent.click(save());
  await waitFor(() =>
    expect(h.api.updateTask).toHaveBeenCalledWith(
      garden.id,
      expect.objectContaining({
        workDay: "2026-12-16",
        dueAt: "2026-12-18T22:00:00.000Z",
        expectedRevision: 4,
      }),
    ),
  );
});
it("reads a new title for a work day, a deadline and a List, one yes or no at a time", async () => {
  render(<TaskEditorScreen />);
  fireEvent.change(screen.getByLabelText("Title"), {
    target: { value: "Prune roses tomorrow due Friday list:garden" },
  });
  expect(screen.getByText("From your title")).toBeVisible();
  const work = screen.getByRole("button", { name: /^Use: Work on it/ });
  const list = screen.getByRole("button", { name: "Use: In Garden" });
  fireEvent.click(screen.getByRole("button", { name: /^Not this: Due/ }));
  expect(screen.queryByRole("button", { name: /^Use: Due/ })).not.toBeInTheDocument();
  fireEvent.click(work);
  fireEvent.click(list);
  expect(screen.getByLabelText("Title")).toHaveValue("Prune roses due Friday");
  // The dismissed deadline stays dismissed even though its words remain.
  expect(screen.queryByText("From your title")).not.toBeInTheDocument();
  fireEvent.click(save());
  await waitFor(() => expect(h.api.createTask).toHaveBeenCalledTimes(1));
  const input = h.api.createTask.mock.calls[0]?.[0];
  expect(input).toMatchObject({
    title: "Prune roses due Friday",
    listId: garden.id,
    dueAt: null,
  });
  expect(input.workDay).toMatch(/^\d{4}-\d{2}-\d{2}$/);
});
it("saves a title as typed when its suggestions are left open", async () => {
  render(<TaskEditorScreen />);
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Call Sam Friday" } });
  expect(screen.getByRole("button", { name: /^Use: Work on it/ })).toBeVisible();
  fireEvent.click(save());
  await waitFor(() =>
    expect(h.api.createTask).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Call Sam Friday", workDay: null, dueAt: null }),
    ),
  );
});
it("previews the next three dates of a new repeat and saves it", async () => {
  h.params = { kind: "task", id: garden.id };
  h.record = { ...existingTask(), workDay: "2027-01-31", recurrence: null };
  render(<TaskEditorScreen />);
  more();
  fireEvent.click(screen.getByRole("button", { name: "Repeat, Never" }));
  fireEvent.click(screen.getByRole("radio", { name: "Every month, Day 31" }));
  expect(
    screen.getByText("Every month. Next: Sun, Jan 31; Sun, Feb 28; Wed, Mar 31."),
  ).toBeVisible();
  fireEvent.change(screen.getByLabelText("Repeat every"), { target: { value: "0" } });
  expect(save()).toBeDisabled();
  expect(h.api.updateTask).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Repeat every"), { target: { value: "1" } });
  fireEvent.click(save());
  await waitFor(() => expect(h.api.updateTask).toHaveBeenCalledTimes(1));
  expect(h.api.updateTask.mock.calls[0]?.[1]).toMatchObject({
    recurrence: {
      basis: "calendar",
      frequency: "monthly",
      interval: 1,
      startsOn: "2027-01-31",
      timeZone: h.timezone,
    },
  });
});
it("keeps a custom weekday repeat editable after an out-of-range interval", async () => {
  h.params = { kind: "task", id: garden.id };
  h.record = {
    ...existingTask(),
    recurrence: {
      endsOn: null,
      basis: "calendar",
      frequency: "weekly",
      startsOn: "2026-12-01",
      interval: 1,
      timeZone: h.timezone,
      weekdays: [1, 3, 5],
      minuteOfDay: null,
      skippedDates: [],
    },
  };
  render(<TaskEditorScreen />);
  const field = screen.getByLabelText("Repeat every");
  fireEvent.change(field, { target: { value: "367" } });
  expect(field).toHaveValue("367");
  expect(save()).toBeDisabled();
  expect(h.api.updateTask).not.toHaveBeenCalled();
  fireEvent.change(field, { target: { value: "366" } });
  fireEvent.click(save());
  await waitFor(() => expect(h.api.updateTask).toHaveBeenCalledTimes(1));
  expect(h.api.updateTask.mock.calls[0]?.[1]).toMatchObject({
    recurrence: { interval: 366, weekdays: [1, 3, 5] },
  });
});
it("leaves an unchanged repeat out of a save", async () => {
  h.params = { kind: "task", id: garden.id };
  const recurrence = {
    // Key order as JSONB returns it.
    endsOn: null,
    basis: "completion" as const,
    interval: 3,
    timeZone: h.timezone,
    weekdays: null,
    frequency: "daily" as const,
    startsOn: "2026-12-01",
    minuteOfDay: null,
    skippedDates: [],
  };
  h.record = {
    ...existingTask(),
    recurrence,
    dueAt: "2026-12-01T11:30:00Z",
    deadlineNeedsReview: true,
  };
  render(<TaskEditorScreen />);
  expect(screen.getByText(/Check the due time for future repeats/)).toBeVisible();
  expect(screen.getByRole("button", { name: "Repeat, Days after done" })).toBeVisible();
  expect(screen.getByLabelText("Repeat every")).toHaveValue("3");
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Renamed" } });
  fireEvent.click(save());
  await waitFor(() => expect(h.api.updateTask).toHaveBeenCalledTimes(1));
  expect(h.api.updateTask.mock.calls[0]?.[1]).not.toHaveProperty("recurrence");
});
it("stops a repeat with Never", async () => {
  h.params = { kind: "task", id: garden.id };
  h.record = {
    ...existingTask(),
    recurrence: {
      basis: "calendar",
      endsOn: null,
      frequency: "weekly",
      interval: 1,
      minuteOfDay: null,
      skippedDates: [],
      startsOn: "2026-12-01",
      timeZone: "America/New_York",
      weekdays: [1, 4],
    },
  };
  render(<TaskEditorScreen />);
  fireEvent.click(screen.getByRole("button", { name: "Repeat, Custom" }));
  fireEvent.click(screen.getByRole("radio", { name: "Never" }));
  fireEvent.click(save());
  await waitFor(() => expect(h.api.updateTask).toHaveBeenCalledTimes(1));
  expect(h.api.updateTask.mock.calls[0]?.[1]).toMatchObject({ recurrence: null });
});
function repeatingTask() {
  return {
    ...existingTask(),
    lifecycle: "open",
    recurrence: {
      basis: "calendar",
      endsOn: null,
      frequency: "weekly",
      interval: 1,
      minuteOfDay: null,
      skippedDates: ["2026-12-07"],
      startsOn: "2026-12-01",
      timeZone: "America/New_York",
      weekdays: null,
    },
  };
}
it("asks which occurrences an edit reaches and defaults to just this one", async () => {
  h.params = { kind: "task", id: garden.id };
  h.record = repeatingTask();
  render(<TaskEditorScreen />);
  // An earlier skip does not turn a weekly repeat into a custom one.
  expect(screen.getByRole("button", { name: "Repeat, Every week" })).toBeVisible();
  expect(screen.queryByRole("button", { name: /^Apply edits to/ })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Renamed" } });
  expect(screen.getByRole("button", { name: "Apply edits to, Just this one" })).toBeVisible();
  fireEvent.click(save());
  await waitFor(() => expect(h.api.updateTask).toHaveBeenCalledTimes(1));
  expect(h.api.updateTask.mock.calls[0]?.[1]).toMatchObject({
    applyTo: "occurrence",
    title: "Renamed",
  });
});
it("saves an edit to later occurrences when asked", async () => {
  h.params = { kind: "task", id: garden.id };
  h.record = repeatingTask();
  render(<TaskEditorScreen />);
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Renamed" } });
  fireEvent.click(screen.getByRole("button", { name: "Apply edits to, Just this one" }));
  fireEvent.click(screen.getByRole("radio", { name: "This and later ones" }));
  fireEvent.click(save());
  await waitFor(() => expect(h.api.updateTask).toHaveBeenCalledTimes(1));
  expect(h.api.updateTask.mock.calls[0]?.[1]).toMatchObject({ applyTo: "series" });
});
it.each([
  ["2027-01-04", "Skipped. Next is Mon, Jan 4"],
  [null, "Skipped. No more dates"],
])("skips one occurrence and offers Undo (next %s)", async (occurrenceDate, message) => {
  h.params = { kind: "task", id: garden.id };
  const task = repeatingTask();
  h.record = task;
  h.api.skipTask.mockResolvedValue({
    next: occurrenceDate ? { ...task, occurrenceDate } : null,
    task: { ...task, revision: 9 },
  });
  h.api.reopenTask.mockResolvedValue(task);
  render(<TaskEditorScreen />);
  fireEvent.click(screen.getByRole("button", { name: "Record actions" }));
  fireEvent.click(screen.getByRole("button", { name: "Skip this one" }));
  await waitFor(() => expect(h.success).toHaveBeenCalledWith(message, expect.anything()));
  expect(h.api.skipTask).toHaveBeenCalledWith(task.id, { expectedRevision: task.revision });
  const options = h.success.mock.calls.at(-1)?.[1] as { action: { onClick: () => void } };
  act(() => options.action.onClick());
  await waitFor(() =>
    expect(h.api.reopenTask).toHaveBeenCalledWith(task.id, { expectedRevision: 9 }),
  );
});

it.each([
  ["Today", 1, "2026-12-23"],
  ["Tomorrow", 1, "2026-12-24"],
  ["Tomorrow", 2, null],
])("plans a new task with %s tapped %i times", async (day, taps, workDay) => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-23T18:00:00Z") });
  try {
    render(<TaskEditorScreen />);
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Pack a bag" } });
    for (let tap = 0; tap < taps; tap++) fireEvent.click(screen.getByRole("button", { name: day }));
    fireEvent.click(screen.getByRole("button", { name: "Add task" }));
    await waitFor(() =>
      expect(h.api.createTask).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Pack a bag", workDay, dueAt: null }),
      ),
    );
  } finally {
    vi.useRealTimers();
  }
});

it("ends a new project above its button, with and without the keyboard", async () => {
  const frames = new Set<(event: KeyboardEvent) => void>();
  const listen = vi.spyOn(Keyboard, "addListener").mockImplementation(((
    name: string,
    listener: (event: KeyboardEvent) => void,
  ) => {
    if (name === "keyboardWillChangeFrame") frames.add(listener);
    return { remove: () => frames.delete(listener) };
  }) as never);
  h.params = { kind: "project" };
  render(<ContainerEditorScreen />);
  expect(screen.getByTestId("form-save-space")).toBeInTheDocument();
  act(() => {
    for (const listener of frames) listener({ endCoordinates: { screenY: 0 } } as KeyboardEvent);
  });
  expect(screen.getByTestId("form-save-space")).toBeInTheDocument();
  listen.mockRestore();
});

it("ends the form above Save while there is no keyboard, so no value sits under it", () => {
  h.params = { kind: "task", id: existingTask().id };
  h.record = { ...existingTask(), scheduledAt: "2026-12-01T11:00:00Z" };
  render(<TaskEditorScreen />);
  const space = screen.getByTestId("form-save-space");
  const following = (a: Element, b: Element) =>
    a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING;
  expect(following(screen.getByLabelText("Reserved time (ISO date/time)"), space)).toBeTruthy();
  expect(following(space, save())).toBeTruthy();
});

it("carries what the New task sheet had filled in into the full editor", async () => {
  h.params = {
    kind: "task",
    title: "dentist",
    workDay: "2026-12-25",
    dueAt: "2026-12-25T19:00:00.000Z",
    estimate: "45",
    listId: garden.id,
  };
  h.api.createTask.mockResolvedValueOnce({ id: "new" });
  render(<TaskEditorScreen />);
  expect(screen.getByLabelText("Title")).toHaveValue("dentist");
  // It is already a draft, so it can be saved as it is.
  fireEvent.click(save());
  await waitFor(() =>
    expect(h.api.createTask).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "dentist",
        workDay: "2026-12-25",
        dueAt: "2026-12-25T19:00:00.000Z",
        estimateMinutes: 45,
      }),
    ),
  );
});
