// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren, ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ContainerEditorScreen } from "./container-editor";
import { TaskEditorScreen } from "./task-editor";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("./date-field", () => import("./date-field.web"));
vi.mock("./goal-line", () => ({ TaskGoalLine: () => null }));
vi.mock("../notes/about", () => ({ NotesAbout: () => null }));
const h = vi.hoisted(() => ({
  params: {} as Record<string, string>,
  record: undefined as unknown,
  back: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  api: {
    createTask: vi.fn(),
    updateTask: vi.fn(),
    completeTask: vi.fn(),
    trashTask: vi.fn(),
    previewTaskMove: vi.fn(),
    moveTask: vi.fn(),
    previewTaskProjectMove: vi.fn(),
    moveTaskProject: vi.fn(),
    completeTaskProject: vi.fn(),
    cancelTaskProject: vi.fn(),
  },
}));
vi.mock("../../components/dropdown", () => import("../../../test/dropdown"));
vi.mock("react-native", () => {
  const Box = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1, scale: 3 }),
    Keyboard: { addListener: () => ({ remove: () => {} }) },
    View: ({ children, pointerEvents }: PropsWithChildren<{ pointerEvents?: string }>) => (
      <div data-pointer-events={pointerEvents}>{children}</div>
    ),
    Text: Box,
    ScrollView: Box,
    KeyboardAvoidingView: Box,
    Image: () => null,
    Pressable: ({
      children,
      onPress,
      disabled,
      accessibilityLabel,
    }: PropsWithChildren<{
      onPress?: () => void;
      disabled?: boolean;
      accessibilityLabel?: string;
    }>) => (
      <button type="button" aria-label={accessibilityLabel} disabled={disabled} onClick={onPress}>
        {children}
      </button>
    ),
    TextInput: ({
      value,
      onChangeText,
      onBlur,
      accessibilityLabel,
    }: {
      value?: string;
      onChangeText?: (text: string) => void;
      onBlur?: () => void;
      accessibilityLabel?: string;
    }) => (
      <input
        aria-label={accessibilityLabel}
        value={value ?? ""}
        onBlur={onBlur}
        onChange={(event) => onChangeText?.(event.target.value)}
      />
    ),
    Modal: ({ visible, children }: PropsWithChildren<{ visible: boolean }>) =>
      visible ? <div role="dialog">{children}</div> : null,
    FlatList: ({
      data,
      renderItem,
    }: {
      data: { value: string }[];
      renderItem: (row: { item: { value: string } }) => ReactNode;
    }) => (
      <div>
        {data.map((item) => (
          <div key={item.value}>{renderItem({ item })}</div>
        ))}
      </div>
    ),
    ActivityIndicator: () => <div role="progressbar" />,
    StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1 },
    Platform: { OS: "web" },
    useColorScheme: () => "light",
    Alert: { alert: vi.fn() },
  };
});
vi.mock("react-native-screens", () => ({ FullWindowOverlay: () => null }));
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("expo-glass-effect", () => ({
  GlassView: ({ children }: PropsWithChildren) => <div>{children}</div>,
  isLiquidGlassAvailable: () => false,
}));
vi.mock("expo-router", () => ({
  usePreventRemove: () => () => {},
  router: { back: h.back, replace: vi.fn(), canGoBack: () => true },
  useLocalSearchParams: () => h.params,
  usePathname: () => "/task-editor",
  Stack: {
    Screen: ({
      options,
    }: {
      options: { headerLeft?: () => ReactNode; headerRight?: () => ReactNode };
    }) => (
      <div>
        {options.headerLeft?.()}
        {options.headerRight?.()}
      </div>
    ),
  },
}));
vi.mock("expo-crypto", () => ({ randomUUID: () => "00000000-0000-4000-8000-000000000099" }));
vi.mock("expo-secure-store", () => ({
  getItemAsync: async () => null,
  setItemAsync: async () => {},
  deleteItemAsync: async () => {},
}));
vi.mock("../../components/icons", () => ({
  Icon: ({ name }: { name: string }) => <span data-icon={name} />,
}));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: {
      status: "signedIn",
      user: { id: "user-a", planningTimezone: "America/New_York" },
    },
    session: { api: () => h.api },
  }),
}));
vi.mock("sonner-native", () => ({
  toast: { success: h.success, error: h.error, loading: () => "action", dismiss: vi.fn() },
  Toaster: () => null,
}));
vi.mock("../notifications/events", () => ({ refreshDueAlerts: vi.fn() }));
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  const real = createRequire(`${process.cwd()}/apps/web/package.json`)(
    "@tanstack/react-query",
  ) as typeof import("@tanstack/react-query");
  return {
    ...real,
    useQuery: ({ queryKey }: { queryKey: readonly unknown[] }) => ({
      data: queryKey[0] === "appearances" || queryKey[1] === "shared" ? [] : h.record,
      isPending: false,
      isError: false,
      error: null,
      errorUpdatedAt: 0,
      isSuccess: true,
      isFetchedAfterMount: true,
      refetch: vi.fn(),
    }),
    useQueryClient: () => ({
      invalidateQueries: vi.fn(),
      refetchQueries: vi.fn(),
      cancelQueries: vi.fn(async () => {}),
      setQueryData: vi.fn(),
      removeQueries: vi.fn(),
    }),
  };
});
const list = (id: string, name: string, kind = "list") => ({
  id: `00000000-0000-4000-8000-00000000000${id}`,
  name,
  kind,
  availability: "active",
  deletedAt: null,
  revision: 1,
});
const inbox = list("1", "Inbox", "inbox");
const garden = list("2", "Garden");
const kitchen = list("3", "Kitchen");
vi.mock("./data", async (original) => ({
  ...(await original<typeof import("./data")>()),
  useTaskApi: () => h.api,
  useTaskResources: () => ({
    lists: { data: [inbox, garden, kitchen], isError: false, refetch: vi.fn() },
    projects: { data: [], isError: false, refetch: vi.fn() },
    settings: {
      data: { preferences: { defaultCaptureListId: null } },
      isError: false,
      refetch: vi.fn(),
    },
  }),
}));
const task = {
  id: "00000000-0000-4000-8000-000000000009",
  title: "Water plants",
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
};
beforeEach(() => {
  vi.clearAllMocks();
  h.params = { kind: "task", id: task.id };
  h.record = task;
  vi.stubGlobal(
    "confirm",
    vi.fn(() => true),
  );
  for (const call of Object.values(h.api))
    call.mockReset().mockResolvedValue({ ...task, revision: 5 });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const project = {
  ...garden,
  id: "00000000-0000-4000-8000-000000000008",
  name: "Repot the ferns",
  listId: inbox.id,
  lifecycle: "open",
  notes: null,
  why: null,
  targetDate: null,
};
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

it("reviews a move again when another list is chosen after the preview", async () => {
  h.api.previewTaskMove.mockImplementation(async (_id, { destinationListId }) => ({
    destinationListId,
    destinationProjectId: null,
    detachedProjectId: null,
    previewToken: destinationListId,
  }));
  render(<TaskEditorScreen />);
  press("List, Inbox");
  press("Garden");
  press("Save changes");
  expect(await screen.findByRole("button", { name: "Confirm move and save" })).toBeVisible();
  press("List, Garden");
  press("Kitchen");
  // The move to Garden was reviewed, and the screen now says Kitchen.
  expect(screen.queryByRole("button", { name: "Confirm move and save" })).not.toBeInTheDocument();
  press("Save changes");
  fireEvent.click(await screen.findByRole("button", { name: "Confirm move and save" }));
  await waitFor(() => expect(h.api.moveTask).toHaveBeenCalledOnce());
  expect(h.api.moveTask).toHaveBeenCalledWith(
    task.id,
    expect.objectContaining({ destinationListId: kitchen.id, previewToken: kitchen.id }),
  );
});

it("never previews or creates a repeating task from a missing local minute", async () => {
  h.params = { kind: "task" };
  h.record = undefined;
  render(<TaskEditorScreen />);
  type("Title", "Water plants");
  press("More options");
  type("Due by", "2027-03-14T02:30");
  press("Repeat, Never");
  press("Every day");
  expect(screen.getByText(/The clock skips that time/)).toBeVisible();
  expect(screen.queryByText(/Every day. Next/)).toBeNull();
  expect(screen.getByRole("button", { name: "Add task" })).toBeDisabled();
  expect(h.api.createTask).not.toHaveBeenCalled();
  type("Due by", "2027-03-14T03:30");
  expect(screen.queryByText(/The clock skips that time/)).toBeNull();
  press("Add task");
  await waitFor(() =>
    expect(h.api.createTask).toHaveBeenCalledWith(
      expect.objectContaining({
        dueAt: "2027-03-14T07:30:00.000Z",
        recurrence: expect.objectContaining({ frequency: "daily", startsOn: "2027-03-14" }),
      }),
    ),
  );
});

it.each([
  ["Repeat every", "0", "Repeat every needs a whole number from 1 to 366."],
  ["Estimate (minutes)", "2", "Estimate needs a whole number of minutes from 5 to 1,440."],
])("says what to correct in %s and keeps a new task open", async (label, wrong, message) => {
  h.params = { kind: "task" };
  h.record = undefined;
  render(<TaskEditorScreen />);
  type("Title", "Water plants");
  press("More options");
  press("Repeat, Never");
  press("Every day");
  type(label, wrong);
  if (label === "Repeat every") {
    fireEvent.blur(screen.getByLabelText(label));
    expect(screen.getByText(message)).toBeVisible();
    expect(screen.getByRole("button", { name: "Add task" })).toBeDisabled();
  } else {
    press("Add task");
    await waitFor(() => expect(h.error).toHaveBeenCalledWith(message));
  }
  expect(h.api.createTask).not.toHaveBeenCalled();
  // Nothing was sent, so there is no creation to retry and the field can still be changed.
  expect(screen.queryByRole("button", { name: /Retry the same/ })).not.toBeInTheDocument();
  type(label, "5");
  press("Add task");
  await waitFor(() => expect(h.api.createTask).toHaveBeenCalledOnce());
  await waitFor(() => expect(h.back).toHaveBeenCalledOnce());
});

it("asks before completing a task drops what was typed", async () => {
  render(<TaskEditorScreen />);
  type("Description", "Half a can each");
  vi.mocked(window.confirm).mockReturnValue(false);
  press("Record actions");
  press("Complete");
  expect(window.confirm).toHaveBeenCalledWith("Discard changes?\n\nUnsaved edits will be lost.");
  expect(h.api.completeTask).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Description")).toHaveValue("Half a can each");
  vi.mocked(window.confirm).mockReturnValue(true);
  press("Record actions");
  press("Complete");
  await waitFor(() => expect(h.api.completeTask).toHaveBeenCalledOnce());
});

it("completes an unedited task without asking", async () => {
  render(<TaskEditorScreen />);
  press("Record actions");
  press("Complete");
  await waitFor(() => expect(h.api.completeTask).toHaveBeenCalledOnce());
  expect(window.confirm).not.toHaveBeenCalled();
});

it("says that Move to Trash also drops unsaved edits", () => {
  render(<TaskEditorScreen />);
  type("Title", "Water every plant");
  vi.mocked(window.confirm).mockReturnValue(false);
  press("Record actions");
  press("Move to Trash");
  expect(window.confirm).toHaveBeenCalledWith(
    "Move to Trash?\n\nYou can restore this item from Trash. Unsaved edits will be lost.",
  );
});

it("reviews a project move again when another list is chosen after the preview", async () => {
  h.params = { kind: "project", id: project.id };
  h.record = project;
  h.api.previewTaskProjectMove.mockImplementation(async (_id, { destinationListId }) => ({
    destinationListId,
    affectedTaskCount: 3,
    previewToken: destinationListId,
  }));
  render(<ContainerEditorScreen />);
  press("Move to list, None");
  press("Garden");
  press("Preview project move");
  expect(await screen.findByRole("button", { name: "Confirm move" })).toBeVisible();
  press("Move to list, Garden");
  press("Kitchen");
  expect(screen.queryByRole("button", { name: "Confirm move" })).not.toBeInTheDocument();
  press("Preview project move");
  fireEvent.click(await screen.findByRole("button", { name: "Confirm move" }));
  await waitFor(() => expect(h.api.moveTaskProject).toHaveBeenCalledOnce());
  expect(h.api.moveTaskProject).toHaveBeenCalledWith(
    project.id,
    expect.objectContaining({ destinationListId: kitchen.id, previewToken: kitchen.id }),
  );
});

it("asks before completing a project drops what was typed", async () => {
  h.params = { kind: "project", id: project.id };
  h.record = project;
  render(<ContainerEditorScreen />);
  type("Description", "Two need bigger pots");
  vi.mocked(window.confirm).mockReturnValue(false);
  press("Record actions");
  press("Complete project");
  expect(window.confirm).toHaveBeenCalledWith("Discard changes?\n\nUnsaved edits will be lost.");
  expect(h.api.completeTaskProject).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Description")).toHaveValue("Two need bigger pots");
  press("Record actions");
  press("Cancel project");
  expect(vi.mocked(window.confirm).mock.lastCall?.[0]).toMatch(/Unsaved edits will be lost\.$/);
  expect(h.api.cancelTaskProject).not.toHaveBeenCalled();
  vi.mocked(window.confirm).mockReturnValue(true);
  press("Record actions");
  press("Complete project");
  await waitFor(() => expect(h.api.completeTaskProject).toHaveBeenCalledOnce());
});

it("completes an unedited project without asking", async () => {
  h.params = { kind: "project", id: project.id };
  h.record = project;
  render(<ContainerEditorScreen />);
  press("Record actions");
  press("Complete project");
  await waitFor(() => expect(h.api.completeTaskProject).toHaveBeenCalledOnce());
  expect(window.confirm).not.toHaveBeenCalled();
});

it("saves a tag that was typed but not added yet", async () => {
  h.params = { kind: "task" };
  h.record = undefined;
  const view = render(<TaskEditorScreen />);
  type("Title", "Water plants");
  press("More options");
  press("Add tag");
  type("New tag", " balcony ");
  press("Add task");
  await waitFor(() => expect(h.api.createTask).toHaveBeenCalledOnce());
  expect(h.api.createTask.mock.calls[0]?.[0].tags).toEqual(["balcony"]);
  view.unmount();
  // On a saved task it is an edit like any other, so it can be saved on its own.
  h.params = { kind: "task", id: task.id };
  h.record = { ...task, tags: ["home"] };
  render(<TaskEditorScreen />);
  press("Add tag");
  type("New tag", "balcony");
  press("Save changes");
  await waitFor(() =>
    expect(h.api.updateTask).toHaveBeenCalledWith(
      task.id,
      expect.objectContaining({ tags: ["home", "balcony"] }),
    ),
  );
});

it.each([
  ["task", TaskEditorScreen],
  ["list", ContainerEditorScreen],
  ["project", ContainerEditorScreen],
])(
  "asks before a browser refresh drops a new %s, and only once it holds something",
  (kind, Page) => {
    const asks = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    h.params = { kind };
    h.record = undefined;
    const view = render(<Page />);
    expect(asks()).toBe(false);
    type("Title", "Balcony garden");
    expect(asks()).toBe(true);
    view.unmount();
    expect(asks()).toBe(false);
  },
);
