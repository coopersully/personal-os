// @vitest-environment jsdom
import type { TaskWorkspaceItem } from "@personal-os/domain";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WebShellOwnsCapture } from "../../navigation/web-shell-capture";
import { BrowserTaskWorkspace } from "./browser-workspace.web";
import { MobileDataProvider } from "./data";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
vi.mock("react-native-svg", async () => import("../../../test/svg"));
vi.mock("../../components/screen", () => ({ Screen: () => null }));
vi.mock("react-native", () => import("../../../test/native"));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: PropsWithChildren) => <div>{children}</div>,
  useSafeAreaInsets: () => ({ bottom: 20, top: 0 }),
}));
vi.mock("expo-glass-effect", () => ({
  isLiquidGlassAvailable: () => false,
  GlassView: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
const h = vi.hoisted(() => ({
  location: { pathname: "/tasks", search: "" },
  navigate: vi.fn(),
  items: [] as TaskWorkspaceItem[],
  lists: [] as object[],
  projects: [] as object[],
  listTaskWorkspace: vi.fn(),
  listTaskLists: vi.fn(),
  listTaskProjects: vi.fn(),
  getWorkspaceSettings: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  loading: vi.fn(() => "toast"),
  dismiss: vi.fn(),
}));
vi.mock("@personal-os/web/renderer", () => ({
  useRendererLocation: () => h.location,
  useRendererNavigate: () => h.navigate,
}));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { status: "signedIn", user: { id: "fixture", planningTimezone: "UTC" } },
    session: { api: () => h, epoch: () => 1 },
  }),
}));
vi.mock("../auth/origin", () => ({ mobileApiOrigin: "https://api.example.test" }));
vi.mock("../notifications/events", () => ({ refreshDueAlerts: vi.fn() }));
vi.mock("expo-router", () => ({
  router: { push: vi.fn(), back: vi.fn() },
  useFocusEffect: () => {},
}));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("sonner-native", () => ({ toast: h }));
vi.mock("./task-editor", () => ({
  TaskEditorRecord: ({ params, close }: { params: { id: string }; close: () => void }) => (
    <button type="button" onClick={close}>
      Close {params.id}
    </button>
  ),
}));
vi.mock("./hub", () => ({ TasksHub: ({ mode }: { mode: string }) => <p>Directory {mode}</p> }));

const archivedId = "10000000-0000-4000-8000-0000000000a1";
const taskId = (n: number) => `10000000-0000-4000-8000-00000000000${n}`;
const list = (id: string, name: string, overrides: object = {}) => ({
  id,
  name,
  kind: "list",
  availability: "active",
  deletedAt: null,
  revision: 1,
  createdAt: "2026-01-01",
  updatedAt: "2026-01-02",
  ...overrides,
});
const task = (id: string, overrides: Partial<TaskWorkspaceItem> = {}) =>
  ({
    kind: "task",
    deletedAt: null,
    readOnly: false,
    groupKey: "none",
    relevantAt: null,
    record: {
      id,
      title: `Task ${id.slice(-1)}`,
      notes: null,
      lifecycle: "open",
      revision: 1,
      dueAt: null,
      scheduledAt: null,
      tags: [],
      priority: "medium",
      estimateMinutes: null,
      listId: archivedId,
      projectId: null,
      deletedAt: null,
    },
    ...overrides,
  }) as TaskWorkspaceItem;

const go = (search: string) => {
  h.location = { pathname: "/tasks", search };
};
const show = () =>
  render(
    <MobileDataProvider>
      <BrowserTaskWorkspace />
    </MobileDataProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  h.items = [task(taskId(1), { readOnly: true })];
  h.lists = [
    list("inbox", "Inbox", { kind: "inbox" }),
    list(archivedId, "Old trips", { availability: "archived" }),
  ];
  h.projects = [];
  h.listTaskWorkspace.mockImplementation(async () => ({
    items: h.items,
    total: h.items.length,
    nextCursor: null,
  }));
  h.listTaskLists.mockImplementation(async () => ({ items: h.lists, nextCursor: null }));
  h.listTaskProjects.mockImplementation(async () => ({ items: h.projects, nextCursor: null }));
  h.getWorkspaceSettings.mockResolvedValue({ revision: 1, preferences: {} });
  h.navigate.mockImplementation((href: string) => {
    const url = new URL(href, "https://nohmi.invalid");
    go(url.search);
  });
});
afterEach(cleanup);

it("opens an archived list read-only with every lifecycle and no capture", async () => {
  go(`?archive=list&list=${archivedId}`);
  show();
  expect(await screen.findByRole("heading", { name: "Old trips" })).toBeVisible();
  expect(h.listTaskWorkspace).toHaveBeenCalledWith(
    expect.objectContaining({ listId: archivedId, kind: "task", status: "all" }),
  );
  expect(await screen.findByRole("checkbox", { name: "Complete Task 1" })).toBeDisabled();
  expect(screen.queryByRole("button", { name: "Add task" })).not.toBeInTheDocument();
  expect(h.navigate).not.toHaveBeenCalled();
});

it("leaves Inbox capture to the compatibility host's web shell so one add button shows", async () => {
  h.items = [task(taskId(1))];
  go("");
  const { unmount } = show();
  expect(await screen.findByRole("button", { name: "Add task" })).toBeInTheDocument();
  unmount();
  render(
    <WebShellOwnsCapture.Provider value={true}>
      <MobileDataProvider>
        <BrowserTaskWorkspace />
      </MobileDataProvider>
    </WebShellOwnsCapture.Provider>,
  );
  expect(await screen.findByRole("checkbox", { name: "Complete Task 1" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Add task" })).not.toBeInTheDocument();
});

it("lets a tag filter hold a space, and asks for the tag without one at its end", async () => {
  go("?view=all");
  const view = show();
  fireEvent.click(await screen.findByRole("button", { name: "Task view options" }));
  fireEvent.click(screen.getByRole("button", { name: "Filters…" }));
  fireEvent.change(screen.getByLabelText("Tag"), { target: { value: "home " } });
  expect(h.navigate).toHaveBeenLastCalledWith("/tasks?view=all&tag=home+", { replace: true });
  go("?view=all&tag=home+");
  view.rerender(
    <MobileDataProvider>
      <BrowserTaskWorkspace />
    </MobileDataProvider>,
  );
  // The next letter lands after the space, so "home office" can be typed.
  expect(screen.getByLabelText("Tag")).toHaveValue("home ");
  await waitFor(() =>
    expect(h.listTaskWorkspace).toHaveBeenLastCalledWith(expect.objectContaining({ tag: "home" })),
  );
});

it("recovers an archive link to a container that is not archived to the archive directory", async () => {
  h.lists = [list("inbox", "Inbox", { kind: "inbox" }), list(archivedId, "Old trips")];
  go(`?archive=list&list=${archivedId}`);
  show();
  await waitFor(() =>
    expect(h.navigate).toHaveBeenCalledWith("/tasks?archive=all", { replace: true }),
  );
});

it("returns keyboard focus to the opened row when its record closes", async () => {
  h.lists = [list("inbox", "Inbox", { kind: "inbox" })];
  h.items = [task(taskId(1)), task(taskId(2))].map(
    (item) => ({ ...item, record: { ...item.record, listId: "inbox" } }) as TaskWorkspaceItem,
  );
  go("?view=all");
  const view = show();
  fireEvent.click(await screen.findByRole("button", { name: "Open task: Task 2" }));
  expect(h.location.search).toBe(`?view=all&task=${taskId(2)}`);
  view.rerender(
    <MobileDataProvider>
      <BrowserTaskWorkspace />
    </MobileDataProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: `Close ${taskId(2)}` }));
  view.rerender(
    <MobileDataProvider>
      <BrowserTaskWorkspace />
    </MobileDataProvider>,
  );
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Open task: Task 2" })).toHaveFocus(),
  );
});
