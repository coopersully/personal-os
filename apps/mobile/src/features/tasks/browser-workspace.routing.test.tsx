// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BrowserTaskWorkspace } from "./browser-workspace.web";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", () => import("../../../test/native"));

type Record = { [key: string]: unknown };
type ListProps = {
  title: string;
  scope: Record;
  initialFilters: Record;
  browser: {
    details: string[] | undefined;
    defaultStatus: string | undefined;
    open: (item: { kind: string; record: { id: string } }, index: number) => void;
    setFilters: (next: Record) => void;
  };
};
type HubProps = {
  mode: string;
  browser: {
    params: URLSearchParams;
    onStatus: (status: string) => void;
    open: (type: string, record: Record) => void;
  };
};
const h = vi.hoisted(() => ({
  location: { pathname: "/tasks", search: "" },
  navigate: vi.fn(),
  params: vi.fn(),
  lists: [] as Record[] | undefined,
  projects: [] as Record[] | undefined,
  pending: false,
  settings: undefined as undefined | { preferences: Record },
  refetchLists: vi.fn(),
  refetchProjects: vi.fn(),
  list: null as ListProps | null,
  hub: null as HubProps | null,
}));
vi.mock("expo-router", () => ({ router: { setParams: h.params } }));
vi.mock("@personal-os/web/renderer", () => ({
  useRendererLocation: () => h.location,
  useRendererNavigate: () => h.navigate,
}));
vi.mock("./data", () => ({
  useTaskResources: () => ({
    lists: {
      data: h.lists,
      isSuccess: !!h.lists,
      isPending: h.pending,
      refetch: h.refetchLists,
    },
    projects: {
      data: h.projects,
      isSuccess: !!h.projects,
      isPending: h.pending,
      refetch: h.refetchProjects,
    },
    settings: { data: h.settings },
  }),
  TaskSearchProvider: ({
    value,
    children,
  }: PropsWithChildren<{ value: { search: string; setSearch: (value: string) => void } }>) => (
    <div>
      <input
        aria-label="Search tasks"
        value={value.search}
        onChange={(event) => value.setSearch(event.target.value)}
      />
      {children}
    </div>
  ),
}));
vi.mock("./task-list", () => ({
  TaskListScreen: (props: ListProps) => {
    h.list = props;
    return <h1>{props.title}</h1>;
  },
}));
vi.mock("./hub", () => ({
  TasksHub: (props: HubProps) => {
    h.hub = props;
    return <p>Directory {props.mode}</p>;
  },
}));
vi.mock("./task-editor", () => ({
  TaskEditorRecord: ({ params, close }: { params: Record; close: () => void }) => (
    <button type="button" onClick={close}>
      Close {JSON.stringify(params)}
    </button>
  ),
}));
vi.mock("./ui", () => ({
  State: ({ loading, empty, retry }: { loading?: boolean; empty?: string; retry?: () => void }) =>
    loading ? (
      <p>Loading</p>
    ) : (
      <div>
        <p>{empty}</p>
        <button type="button" onClick={retry}>
          Retry loading
        </button>
      </div>
    ),
}));

const inbox = "20000000-0000-4000-8000-000000000001";
const home = "20000000-0000-4000-8000-000000000002";
const attic = "20000000-0000-4000-8000-000000000003";
const move = "30000000-0000-4000-8000-000000000001";
const done = "30000000-0000-4000-8000-000000000002";
const taskId = "40000000-0000-4000-8000-000000000001";

const list = (id: string, name: string, extra: Record = {}) => ({
  id,
  name,
  kind: "list",
  availability: "active",
  deletedAt: null,
  ...extra,
});
const project = (id: string, name: string, listId: string, extra: Record = {}) => ({
  id,
  name,
  listId,
  availability: "active",
  lifecycle: "open",
  deletedAt: null,
  ...extra,
});

const go = (search: string) => {
  h.location = { pathname: "/tasks", search };
};
const show = () => render(<BrowserTaskWorkspace />);
const lastHref = () => h.navigate.mock.lastCall?.[0];

beforeEach(() => {
  vi.clearAllMocks();
  h.lists = [
    list(inbox, "Inbox", { kind: "inbox" }),
    list(home, "Home"),
    list(attic, "Attic", { availability: "archived" }),
  ];
  h.projects = [
    project(move, "Move house", home),
    project(done, "Finished trip", home, { lifecycle: "completed" }),
  ];
  h.pending = false;
  h.settings = undefined;
  h.list = null;
  h.hub = null;
});
afterEach(cleanup);

it("opens an active project in its list scope and writes filters and search back to the URL", () => {
  go(`?list=${home}&project=${move}&priority=high`);
  show();
  expect(screen.getByRole("heading", { name: "Move house" })).toBeVisible();
  expect(h.list?.scope).toEqual({ view: "all", kind: "task", listId: home, projectId: move });
  expect(h.list?.initialFilters).toEqual({ priority: "high" });
  expect(h.navigate).not.toHaveBeenCalled();

  h.list?.browser.setFilters({ priority: "", status: "open", listId: home, projectId: move });
  expect(h.params).toHaveBeenLastCalledWith(
    expect.objectContaining({ status: "open", filterList: undefined, filterProject: undefined }),
  );
  h.list?.browser.setFilters({});
  expect(h.params.mock.lastCall?.[0]).not.toHaveProperty("list");

  h.list?.browser.open({ kind: "task", record: { id: taskId } }, 0);
  expect(h.navigate).toHaveBeenLastCalledWith(
    `/tasks?list=${home}&project=${move}&priority=high&task=${taskId}`,
    { replace: false },
  );

  fireEvent.change(screen.getByLabelText("Search tasks"), { target: { value: "boxes" } });
  expect(h.params).toHaveBeenLastCalledWith({ q: "boxes" });
});

it.each(["today", "upcoming"])(
  "round trips When=%s and container filters without replacing All",
  (when) => {
    go("?view=all&q=green");
    const first = show();
    h.list?.browser.setFilters({ view: when, listId: home, projectId: move });
    const written = h.params.mock.lastCall?.[0];
    expect(written).toMatchObject({ when, filterList: home, filterProject: move });
    expect(written).not.toHaveProperty("view");
    first.unmount();
    go(`?view=all&q=green&when=${when}&filterList=${home}&filterProject=${move}`);
    show();
    expect(h.list?.scope).toEqual({ view: "all" });
    expect(h.list?.initialFilters).toEqual({ view: when, listId: home, projectId: move });
    h.list?.browser.setFilters({});
    expect(h.params.mock.lastCall?.[0]).toMatchObject({
      when: undefined,
      filterList: undefined,
      filterProject: undefined,
    });
    expect(h.params.mock.lastCall?.[0]).not.toHaveProperty("q");
    expect(h.navigate).not.toHaveBeenCalled();
  },
);

it("clears an empty search from the URL", () => {
  go(`?list=${home}&q=boxes`);
  show();
  expect(screen.getByLabelText("Search tasks")).toHaveValue("boxes");
  fireEvent.change(screen.getByLabelText("Search tasks"), { target: { value: "" } });
  expect(h.params).toHaveBeenLastCalledWith({ q: undefined });
});

it("derives a project's list, drops an unknown project and folds the Inbox list into the root", () => {
  go(`?project=${move}`);
  const view = show();
  expect(h.navigate).toHaveBeenLastCalledWith(`/tasks?project=${move}&list=${home}`, {
    replace: true,
  });
  view.unmount();
  go(`?project=${done}`);
  const finished = show();
  expect(h.navigate).toHaveBeenLastCalledWith("/tasks", { replace: true });
  finished.unmount();
  go(`?list=${inbox}`);
  show();
  expect(h.navigate).toHaveBeenLastCalledWith("/tasks", { replace: true });
  expect(screen.getByRole("heading", { name: "Inbox" })).toBeVisible();
});

it("offers a retry when the Inbox cannot be resolved", () => {
  h.lists = [list(home, "Home")];
  go("");
  show();
  expect(screen.getByText("Inbox unavailable.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Retry loading" }));
  expect(h.refetchLists).toHaveBeenCalledOnce();
  expect(h.refetchProjects).toHaveBeenCalledOnce();
});

it("opens a finished project from the archive read-only and keeps filters off its scope", () => {
  go(`?archive=project&project=${done}&list=${home}`);
  show();
  expect(screen.getByRole("heading", { name: "Finished trip" })).toBeVisible();
  expect(h.list?.scope).toEqual({ view: "all", kind: "task", status: "all", projectId: done });
  expect(h.navigate).toHaveBeenLastCalledWith(`/tasks?archive=project&project=${done}`, {
    replace: true,
  });
  h.list?.browser.setFilters({ status: "completed", listId: home, projectId: move });
  expect(h.params).toHaveBeenLastCalledWith(
    expect.objectContaining({
      status: "completed",
      filterList: undefined,
      filterProject: undefined,
    }),
  );
});

it("treats a project in an archived list as archived and recovers others to the archive", () => {
  h.projects = [project(move, "Attic boxes", attic)];
  go(`?archive=project&project=${move}`);
  const view = show();
  expect(screen.getByRole("heading", { name: "Attic boxes" })).toBeVisible();
  view.unmount();
  h.projects = [project(move, "Move house", home)];
  show();
  expect(h.navigate).toHaveBeenLastCalledWith("/tasks?archive=all", { replace: true });
  expect(screen.getByText("Archive unavailable.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Retry loading" }));
  expect(h.refetchLists).toHaveBeenCalledOnce();
  expect(h.refetchProjects).toHaveBeenCalledOnce();
});

it("waits for containers before deciding an archive link", () => {
  h.lists = undefined;
  h.projects = undefined;
  h.pending = true;
  go(`?archive=project&project=${done}&list=${home}`);
  show();
  expect(screen.getByText("Loading")).toBeVisible();
  expect(h.navigate).toHaveBeenLastCalledWith(`/tasks?archive=project&project=${done}`, {
    replace: true,
  });
});

it("opens a trashed record as deleted and closes it without history", () => {
  go(`?view=trash&task=${taskId}`);
  show();
  const close = screen.getByRole("button", { name: /Close/ });
  expect(close).toHaveTextContent(`"deleted":"1"`);
  fireEvent.click(close);
  expect(h.navigate).toHaveBeenLastCalledWith("/tasks?view=trash", { replace: true });
});

it("names views, reads row details and applies the completed-task preference to containers", () => {
  h.settings = {
    preferences: { showCompletedTasks: true, taskContainerSort: "name" },
  };
  go("?view=today&details=none");
  const today = show();
  expect(screen.getByRole("heading", { name: "Today" })).toBeVisible();
  expect(h.list?.browser.details).toEqual([]);
  expect(h.list?.browser.defaultStatus).toBeUndefined();
  today.unmount();

  go("?view=all&kind=reminder&details=bogus");
  const reminders = show();
  expect(screen.getByRole("heading", { name: "Reminders" })).toBeVisible();
  expect(h.list?.scope).toEqual({ view: "all", kind: "reminder" });
  expect(h.list?.browser.details).toBeUndefined();
  reminders.unmount();

  go("?view=all");
  const all = show();
  expect(screen.getByRole("heading", { name: "All tasks & reminders" })).toBeVisible();
  all.unmount();

  go(`?view=all&list=${home}`);
  show();
  expect(screen.getByRole("heading", { name: "Home" })).toBeVisible();
  expect(h.list?.browser.defaultStatus).toBe("open_and_completed");
});

it("lists containers in a directory and opens projects and lists at their canonical paths", () => {
  h.settings = { preferences: { taskContainerSort: "name" } };
  go("?view=projects");
  show();
  expect(screen.getByText("Directory projects")).toBeVisible();
  expect(h.hub?.browser.params.get("containerSort")).toBe("name");
  h.hub?.browser.onStatus("archived");
  expect(h.navigate).toHaveBeenLastCalledWith("/tasks?view=projects&containerStatus=archived", {
    replace: false,
  });
  h.hub?.browser.open("project", project(move, "Attic boxes", attic));
  expect(lastHref()).toBe(`/tasks?archive=project&project=${move}`);
  h.hub?.browser.open("list", list(home, "Home"));
  expect(lastHref()).toBe(`/tasks?list=${home}`);
});

it("keeps an explicit container sort for the directory", () => {
  go("?archive=all&containerSort=newest");
  show();
  expect(screen.getByText("Directory archive")).toBeVisible();
  expect(h.hub?.browser.params.get("containerSort")).toBe("newest");
});
