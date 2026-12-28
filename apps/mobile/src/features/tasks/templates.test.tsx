// @vitest-environment jsdom
import type { TaskTemplate } from "@personal-os/domain";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren, ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ContainerEditorScreen } from "./container-editor";
import { MobileDataProvider } from "./data";
import { templateItemDue, undoneMessage } from "./template-logic";
import { TaskTemplatesScreen } from "./templates";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
vi.mock("react-native", () => import("../../../test/native"));
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: PropsWithChildren) => <div>{children}</div>,
  useSafeAreaInsets: () => ({ bottom: 20, top: 0 }),
}));
vi.mock("expo-glass-effect", () => ({
  isLiquidGlassAvailable: () => false,
  GlassView: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("../../components/screen", () => ({
  Screen: ({ children }: PropsWithChildren) => <main>{children}</main>,
}));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/app-toaster", () => ({ AppToaster: () => null }));
vi.mock("../../components/forms/use-dirty-dismiss", () => ({ useDirtyDismiss: () => () => {} }));
vi.mock("expo-crypto", () => ({ randomUUID: () => crypto.randomUUID() }));
type Choice = { label: string; options: { value: string; label: string }[] };
vi.mock("./searchable-choice", () => ({
  SearchableChoice: ({
    label,
    options,
    onChange,
  }: Choice & { onChange: (value: string) => void }) => (
    <div>
      {options.map((option) => (
        <button key={option.value} type="button" onClick={() => onChange(option.value)}>
          {`${label}: ${option.label}`}
        </button>
      ))}
    </div>
  ),
}));
const h = vi.hoisted(() => ({
  params: {} as { id?: string; kind?: string },
  templates: [] as TaskTemplate[],
  listTaskTemplates: vi.fn(),
  saveTaskTemplate: vi.fn(),
  updateTaskTemplate: vi.fn(),
  copyTaskTemplate: vi.fn(),
  undoTaskTemplateCopy: vi.fn(),
  getTaskProject: vi.fn(),
  listTaskLists: vi.fn(),
  listTaskProjects: vi.fn(),
  getWorkspaceSettings: vi.fn(),
  push: vi.fn(),
  replace: vi.fn(),
  back: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  loading: vi.fn(() => "toast"),
  dismiss: vi.fn(),
}));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { status: "signedIn", user: { id: "fixture", planningTimezone: "UTC" } },
    session: { api: () => h, epoch: () => 1 },
  }),
}));
type Header = { headerLeft?: () => ReactNode; headerRight?: () => ReactNode };
vi.mock("expo-router", () => ({
  router: { push: h.push, back: h.back, replace: h.replace, canGoBack: () => true },
  useLocalSearchParams: () => h.params,
  Stack: {
    Screen: ({ options }: { options: Header }) => (
      <div>
        {options.headerLeft?.()}
        {options.headerRight?.()}
      </div>
    ),
  },
}));
vi.mock("sonner-native", () => ({ toast: h }));
type HeaderAction = { label: string; disabled?: boolean; onPress: () => void };
vi.mock("../../components/editor-header", () => ({
  editorOppositeActionsOptions: (_label: string, actions: HeaderAction[]) => ({
    headerRight: () =>
      actions.map((action) => (
        <button
          key={action.label}
          type="button"
          disabled={action.disabled}
          onClick={action.onPress}
        >
          {action.label}
        </button>
      )),
  }),
  editorDismissOptions: ({ label, onPress }: HeaderAction) => ({
    headerLeft: () => (
      <button type="button" onClick={onPress}>
        {label}
      </button>
    ),
  }),
}));
vi.mock("../auth/origin", () => ({ mobileApiOrigin: "https://api.example.test" }));
vi.mock("../notifications/events", () => ({ refreshDueAlerts: vi.fn() }));

const id = "11111111-1111-4111-8111-111111111111";
const project = "22222222-2222-4222-8222-222222222222";
const inbox = "33333333-3333-4333-8333-333333333333";
const task = (title: string, dueInDays: number | null) => ({
  title,
  dueInDays,
  dueMinute: null,
  notes: null,
  why: null,
  priority: "medium" as const,
  estimateMinutes: null,
  tags: [],
});
const template = (overrides: Partial<TaskTemplate> = {}): TaskTemplate => ({
  id,
  name: "Host a dinner",
  notes: null,
  why: null,
  anchor: "end",
  tasks: [task("Send invites", -14), task("Cook", 0), task("Return the chairs", null)],
  revision: 3,
  createdAt: "2026-12-01T12:00:00.000Z",
  updatedAt: "2026-12-01T12:00:00.000Z",
  ...overrides,
});
const show = (node: ReactNode) => render(<MobileDataProvider>{node}</MobileDataProvider>);
const undo = () => {
  const [, options] = h.success.mock.calls.at(-1) as [string, { action: { onClick: () => void } }];
  options.action.onClick();
};
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const toasted = (message: string) =>
  waitFor(() => expect(h.success).toHaveBeenCalledWith(message, expect.anything()));
async function openTemplate() {
  show(<TaskTemplatesScreen />);
  fireEvent.click(await screen.findByRole("button", { name: /Host a dinner/ }));
  await screen.findByText("Send invites");
  await waitFor(() => expect(screen.getByRole("button", { name: "Create project" })).toBeEnabled());
}
beforeEach(() => {
  vi.clearAllMocks();
  h.params = {};
  h.templates = [template()];
  h.listTaskTemplates.mockImplementation(async () => h.templates);
  h.updateTaskTemplate.mockResolvedValue(template({ revision: 4 }));
  h.listTaskLists.mockResolvedValue({
    items: [
      { id: inbox, name: "Inbox", kind: "inbox", availability: "active", deletedAt: null },
      { id: project, name: "Home", kind: "custom", availability: "active", deletedAt: null },
    ],
    nextCursor: null,
  });
  h.listTaskProjects.mockResolvedValue({ items: [], nextCursor: null });
  h.getWorkspaceSettings.mockResolvedValue({ preferences: {}, revision: 1 });
});
afterEach(cleanup);

it("previews every date before creating, then creates one project and says what Undo kept", async () => {
  h.copyTaskTemplate.mockResolvedValue({ id: "copy", name: "New Year dinner" });
  h.undoTaskTemplateCopy.mockResolvedValue({
    removedTasks: 2,
    keptTasks: 1,
    projectRemoved: false,
  });
  await openTemplate();
  expect(screen.getByText("14 days before the finish date")).toBeVisible();
  fireEvent.change(screen.getByLabelText(/Finish date/), { target: { value: "2026-12-31" } });
  expect(screen.getByText("Dec 17, 2026")).toBeVisible();
  expect(screen.getByText("Dec 31, 2026")).toBeVisible();
  expect(screen.getByText("No due date")).toBeVisible();
  fireEvent.change(screen.getByLabelText("Project name"), { target: { value: "New Year dinner" } });
  click("Create project");
  await toasted("New Year dinner created");
  expect(h.copyTaskTemplate).toHaveBeenCalledWith(id, {
    id: expect.any(String),
    listId: inbox,
    name: "New Year dinner",
    date: "2026-12-31",
  });
  expect(screen.queryByText("New Year dinner created")).toBeNull();
  expect(h.back).toHaveBeenCalled();
  undo();
  await waitFor(() => expect(h.undoTaskTemplateCopy).toHaveBeenCalledWith("copy"));
  await toasted("Project kept with 1 task you changed or added");
});

it("retries a failed create with the same id, so it never makes two projects", async () => {
  h.copyTaskTemplate.mockRejectedValue(new Error("offline"));
  await openTemplate();
  click("Create project");
  await waitFor(() => expect(h.error).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(screen.getByRole("button", { name: "Create project" })).toBeEnabled());
  click("Create project");
  await waitFor(() => expect(h.copyTaskTemplate).toHaveBeenCalledTimes(2));
  const [first, second] = h.copyTaskTemplate.mock.calls;
  expect(second).toEqual(first);
  expect(h.back).not.toHaveBeenCalled();
});

it("removes a task, renames and deletes a template, each with Undo", async () => {
  await openTemplate();
  click("Remove Cook from the template");
  await toasted("Cook removed from the template");
  expect(h.updateTaskTemplate).toHaveBeenLastCalledWith(id, {
    expectedRevision: 3,
    tasks: [task("Send invites", -14), task("Return the chairs", null)],
  });
  undo();
  await waitFor(() =>
    expect(h.updateTaskTemplate).toHaveBeenLastCalledWith(id, {
      expectedRevision: 4,
      tasks: template().tasks,
    }),
  );
  expect(screen.getByRole("button", { name: "Rename template to match" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Project name"), { target: { value: "Dinner party" } });
  click("Rename template to match");
  await toasted("Template renamed to Dinner party");
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Delete template" })).toBeEnabled(),
  );
  click("Delete template");
  await toasted("Host a dinner template deleted");
  expect(h.updateTaskTemplate).toHaveBeenLastCalledWith(id, { deleted: true, expectedRevision: 3 });
  undo();
  await waitFor(() =>
    expect(h.updateTaskTemplate).toHaveBeenLastCalledWith(id, {
      deleted: false,
      expectedRevision: 4,
    }),
  );
});

it("asks for no date when the template has none", async () => {
  h.templates = [template({ anchor: null, tasks: [task("Pack", null)] })];
  show(<TaskTemplatesScreen />);
  fireEvent.click(await screen.findByRole("button", { name: /1 task$/ }));
  expect(await screen.findByText("No due date")).toBeVisible();
  expect(screen.queryByLabelText(/date/)).toBeNull();
});

it("offers templates on a new project only when there are some", async () => {
  h.params = { kind: "project" };
  const view = show(<ContainerEditorScreen />);
  fireEvent.click(await screen.findByRole("button", { name: "Start from a template" }));
  expect(h.replace).toHaveBeenCalledWith("/task-templates");
  view.unmount();
  h.templates = [];
  show(<ContainerEditorScreen />);
  await waitFor(() => expect(h.listTaskTemplates).toHaveBeenCalledTimes(2));
  expect(screen.queryByRole("button", { name: "Start from a template" })).toBeNull();
});

it("saves a project as a template with Undo", async () => {
  h.params = { id: project, kind: "project" };
  h.getTaskProject.mockResolvedValue({
    id: project,
    name: "Host a dinner",
    notes: null,
    why: null,
    targetDate: null,
    listId: inbox,
    lifecycle: "open",
    availability: "active",
    deletedAt: null,
    revision: 1,
  });
  h.saveTaskTemplate.mockResolvedValue(template());
  show(<ContainerEditorScreen />);
  fireEvent.click(await screen.findByRole("button", { name: "Save as template" }));
  await toasted("Host a dinner saved as a template");
  expect(h.saveTaskTemplate).toHaveBeenCalledWith({ id: expect.any(String), projectId: project });
  expect(h.listTaskTemplates).not.toHaveBeenCalled();
  undo();
  await waitFor(() =>
    expect(h.updateTaskTemplate).toHaveBeenCalledWith(id, { deleted: true, expectedRevision: 3 }),
  );
});

it("describes offsets and undo results plainly", () => {
  const due = (days: number | null, anchor: TaskTemplate["anchor"]) =>
    templateItemDue(task("x", days), anchor, null, "UTC");
  expect(due(0, "start")).toBe("On the start date");
  expect(due(1, "start")).toBe("1 day after the start date");
  expect(due(-3, "end")).toBe("3 days before the finish date");
  expect(due(null, "end")).toBe("No due date");
  expect(undoneMessage({ keptTasks: 0, projectRemoved: true, removedTasks: 3 })).toBe(
    "Project removed",
  );
  expect(undoneMessage({ keptTasks: 0, projectRemoved: false, removedTasks: 3 })).toContain(
    "Project kept because it changed",
  );
});
