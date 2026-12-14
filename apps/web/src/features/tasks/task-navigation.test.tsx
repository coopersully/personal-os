// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import type { TaskList, TaskProject } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";
import { SidebarCards } from "@/components/sidebar-cards";
import { SidebarProvider } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { WorkspaceNavigationPage } from "@/components/workspace-navigation-page";
import { getTaskListIcon } from "./task-list-icons";
import {
  archiveScopeFromParams,
  TaskContainerActions,
  TaskNavigation,
  taskPath,
  taskViewFromParams,
} from "./task-navigation";

vi.mock("../workspace-settings/preferences", () => ({
  useWorkspacePreferences: () => ({
    isSuccess: true,
    data: { preferences: { pinnedListIds: ["work", "inbox"], pinnedProjectIds: ["launch"] } },
  }),
}));

it("exposes collection views and explicitly pinned containers", () => {
  const lists = [
    { id: "inbox", icon: "list", name: "Inbox", kind: "inbox" },
    { id: "work", icon: "star", name: "Work", kind: "standard" },
    { id: "other", icon: "list", name: "Not pinned", kind: "standard" },
  ] as TaskList[];
  const projects = [{ id: "launch", listId: "work", name: "Launch" }] as TaskProject[];
  render(
    <MemoryRouter initialEntries={["/tasks?view=today"]}>
      <TooltipProvider>
        <SidebarProvider>
          <TaskNavigation
            lists={lists}
            projects={projects}
            counts={{
              inbox: 3,
              today: 12,
              upcoming: 0,
              all: 24,
              lists: 3,
              projects: 1,
              history: 4,
              trash: 0,
              archive: 2,
            }}
            onNavigate={() => {}}
          />
        </SidebarProvider>
      </TooltipProvider>
    </MemoryRouter>,
  );
  for (const name of ["Inbox", "Today", "Upcoming", "All", "Work", "Launch", "History", "Trash"]) {
    expect(screen.getByRole("link", { name })).toBeVisible();
  }
  expect(
    screen.queryByRole("button", { name: /More views|Expand|Collapse/ }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Today" })).toHaveAttribute("aria-current", "page");
  expect(screen.getByRole("link", { name: "All" })).toHaveAttribute("href", "/tasks?view=all");
  expect(screen.getByText("Pinned")).toBeVisible();
  expect(screen.queryByRole("link", { name: "Not pinned" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Inbox options" })).not.toBeInTheDocument();
  const work = screen.getByRole("link", { name: "Work" });
  expect(work).toHaveAttribute("data-user-created", "true");
  expect(work.querySelector('[data-list-icon="star"]')).toBeInTheDocument();
  expect(screen.getByRole("group", { name: "Inbox items: 3" })).toBeVisible();
  expect(screen.getByRole("group", { name: "Today items: 12" })).toBeVisible();
  expect(screen.getByRole("group", { name: "Upcoming items: 0" })).toBeVisible();
});

it("parses bounded destinations and preserves presentation filters", () => {
  expect(taskViewFromParams(new URLSearchParams("view=upcoming"))).toBe("upcoming");
  expect(taskViewFromParams(new URLSearchParams("view=unknown"))).toBeNull();
  expect(archiveScopeFromParams(new URLSearchParams("archive=project"))).toBe("project");
  expect(archiveScopeFromParams(new URLSearchParams("archive=unknown"))).toBeNull();
  expect(
    taskPath(
      new URLSearchParams("q=rent&sort=due&task=t1&ignored=nope"),
      { list: "list-1", project: "project-1", view: "all" },
      true,
    ),
  ).toBe("/tasks?q=rent&sort=due&task=t1&view=all&list=list-1&project=project-1");
  expect(taskPath(new URLSearchParams(), {})).toBe("/tasks");
  expect(getTaskListIcon("unknown" as never)).toBe(getTaskListIcon(null));
});

it("preserves repeated global filters across scopes without converting a container into a filter", () => {
  const filters = new URLSearchParams(
    "view=all&priority=high&priority=low&list=a&list=b&project=x&project=y",
  );
  expect(taskPath(filters, { view: "today" })).toBe(
    "/tasks?priority=high&priority=low&list=a&list=b&project=x&project=y&view=today",
  );
  for (const view of ["trash", "history"] as const) {
    const url = new URL(taskPath(filters, { view }), "https://example.test");
    expect(url.searchParams.getAll("list")).toEqual(["a", "b"]);
    expect(url.searchParams.getAll("project")).toEqual(["x", "y"]);
    expect(taskPath(url.searchParams, { view: "today" })).toBe(
      taskPath(filters, { view: "today" }),
    );
  }
  for (const view of ["scheduled", "completed", "cancelled"] as const) {
    const legacy = new URLSearchParams(filters);
    legacy.set("view", view);
    expect(taskPath(legacy, { view: "today" })).toBe(taskPath(filters, { view: "today" }));
    expect(taskPath(filters, { view })).toContain("list=a&list=b&project=x&project=y");
  }
  for (const view of ["unknown", "inbox", "lists", "projects"]) {
    const stale = new URLSearchParams({ view, list: "a", project: "x" });
    expect(taskPath(stale, { view: "today" })).toBe("/tasks?view=today");
  }
  expect(taskPath(filters, { list: "c" })).toBe("/tasks?priority=high&priority=low&list=c");
  expect(taskPath(filters, { view: "projects" })).toBe("/tasks?view=projects");
  expect(taskPath(new URLSearchParams("list=a&project=x"), { view: "upcoming" })).toBe(
    "/tasks?view=upcoming",
  );
});

it("opens the contextual list and project management surfaces", async () => {
  const user = userEvent.setup();
  const list = {
    id: "work",
    icon: "star",
    name: "Work",
    kind: "standard",
    revision: 1,
  } as TaskList;
  const project = { id: "launch", listId: "work", name: "Launch", revision: 1 } as TaskProject;
  const client = new QueryClient();
  const { unmount } = render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <TooltipProvider>
          <SidebarProvider>
            <TaskContainerActions list={list} lists={[list]} projects={[project]} />
          </SidebarProvider>
        </TooltipProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await user.click(screen.getByRole("button", { name: "Work options" }));
  await user.click(screen.getByRole("menuitem", { name: "Edit list" }));
  expect(screen.getByRole("heading", { name: "Manage Work" })).toBeVisible();
  unmount();

  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <TooltipProvider>
          <SidebarProvider>
            <TaskContainerActions
              list={list}
              project={project}
              lists={[list]}
              projects={[project]}
            />
          </SidebarProvider>
        </TooltipProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await user.click(screen.getByRole("button", { name: "Edit Launch" }));
  expect(screen.getByRole("heading", { name: "Manage Launch" })).toBeVisible();
});

it("normalizes reminder, history, scheduled, archive, and project destinations", () => {
  const lists = [
    { id: "inbox", icon: "list", name: "Inbox", kind: "inbox" },
    { id: "work", icon: null, name: "Work", kind: "standard" },
  ] as TaskList[];
  const projects = [{ id: "launch", listId: "work", name: "Launch" }] as TaskProject[];
  const cases = [
    ["/reminders?view=completed", "Reminders"],
    ["/reminders", "Reminders"],
    ["/tasks?view=scheduled", "All"],
    ["/tasks?view=cancelled", "History"],
    ["/tasks?archive=all", "Archive"],
    ["/tasks", "Inbox"],
    ["/tasks?list=work&project=launch", "Launch"],
  ] as const;

  for (const [entry, selected] of cases) {
    const { unmount } = render(
      <MemoryRouter initialEntries={[entry]}>
        <TooltipProvider>
          <SidebarProvider>
            <TaskNavigation lists={lists} projects={projects} onNavigate={() => {}} />
          </SidebarProvider>
        </TooltipProvider>
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: selected })).toHaveAttribute("aria-current", "page");
    expect(screen.getAllByRole("link", { current: "page" })).toHaveLength(1);
    unmount();
  }
});

it("keeps creation in the primary flow instead of the pinned group", () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/tasks"]}>
        <TooltipProvider>
          <SidebarProvider>
            <TaskNavigation
              lists={[]}
              projects={[]}
              status={<span>Loading lists</span>}
              onNavigate={() => {}}
            />
          </SidebarProvider>
        </TooltipProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(screen.getByText("Loading lists")).toBeVisible();
  expect(screen.queryByRole("button", { name: "New List" })).not.toBeInTheDocument();
  expect(screen.queryByText("My lists")).not.toBeInTheDocument();
});

it("reuses only the requested section in a mobile landing page", () => {
  render(
    <MemoryRouter initialEntries={["/tasks?navigation=history"]}>
      <TooltipProvider>
        <SidebarProvider>
          <WorkspaceNavigationPage section="history">
            <TaskNavigation
              lists={[]}
              projects={[]}
              counts={{ history: 4, trash: 0 }}
              onNavigate={() => {}}
            />
          </WorkspaceNavigationPage>
        </SidebarProvider>
      </TooltipProvider>
    </MemoryRouter>,
  );
  expect(screen.getByRole("link", { name: "History" })).toHaveAttribute(
    "href",
    "/tasks?view=history",
  );
  expect(screen.getByRole("group", { name: "Trash items: 0" })).toBeInTheDocument();
  expect(screen.queryByRole("navigation", { name: "Task views" })).not.toBeInTheDocument();
  expect(
    screen.queryByRole("navigation", { name: "Pinned lists and projects" }),
  ).not.toBeInTheDocument();
});

it("omits direct app-bar shortcuts only inside the mobile category page", () => {
  const { unmount } = render(
    <MemoryRouter>
      <TooltipProvider>
        <SidebarProvider>
          <WorkspaceNavigationPage section="views" shortcuts={["today"]}>
            <TaskNavigation lists={[]} projects={[]} onNavigate={() => {}} />
          </WorkspaceNavigationPage>
        </SidebarProvider>
      </TooltipProvider>
    </MemoryRouter>,
  );
  expect(screen.queryByRole("link", { name: "Today" })).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Upcoming" })).toBeInTheDocument();
  unmount();
  render(
    <MemoryRouter>
      <TooltipProvider>
        <SidebarProvider>
          <TaskNavigation lists={[]} projects={[]} onNavigate={() => {}} />
        </SidebarProvider>
      </TooltipProvider>
    </MemoryRouter>,
  );
  expect(screen.getByRole("link", { name: "Today" })).toBeInTheDocument();
});

it("keeps shortcuts above the lists without losing task search, counts or current view", async () => {
  const user = userEvent.setup();
  const navigate = vi.fn();
  const frame = (enabled: boolean) => (
    <MemoryRouter initialEntries={["/tasks?view=today&q=notes&group=list&priority=high"]}>
      <TooltipProvider>
        <SidebarProvider>
          <SidebarCards enabled={enabled}>
            <TaskNavigation
              lists={[]}
              projects={[]}
              counts={{ today: 142, all: 218, upcoming: 11 }}
              onNavigate={navigate}
            />
          </SidebarCards>
        </SidebarProvider>
      </TooltipProvider>
    </MemoryRouter>
  );
  const { rerender } = render(frame(true));
  const pinned = within(screen.getByRole("navigation", { name: "Pinned views" }));
  const names = ["Today", "All", "Upcoming"];
  const links = pinned.getAllByRole("link");
  expect(links).toHaveLength(names.length);
  for (const [index, name] of names.entries()) expect(links[index]).toHaveAccessibleName(name);
  expect(pinned.getByRole("group", { name: "Today items: 142" })).toHaveAttribute(
    "data-compact-count",
    "99+",
  );
  const upcoming = screen.getByRole("link", { name: "Upcoming" });
  expect(upcoming).toHaveAttribute("href", "/tasks?q=notes&group=list&view=upcoming");
  await user.click(upcoming);
  expect(navigate).toHaveBeenCalledOnce();
  expect(upcoming).toHaveAttribute("aria-current", "page");
  expect(pinned.getByRole("link", { name: "Today" })).not.toHaveAttribute("aria-current");
  rerender(frame(false));
  expect(screen.queryByRole("navigation", { name: "Pinned views" })).toBeNull();
  expect(
    within(screen.getByRole("navigation", { name: "Task views" })).getByRole("link", {
      name: "Upcoming",
    }),
  ).toHaveAttribute("aria-current", "page");
});

it("shows each pinned task destination once and separates the project from its parent", async () => {
  const user = userEvent.setup();
  const lists = [
    { id: "work", name: "Work", kind: "standard", icon: "star" },
    { id: "inbox", name: "Inbox", kind: "inbox", icon: "list" },
  ] as TaskList[];
  const projects = [
    { id: "launch", name: "Launch", listId: "work" },
    { id: "design", name: "Design", listId: "work" },
  ] as TaskProject[];
  render(
    <MemoryRouter initialEntries={["/tasks?list=work&project=design"]}>
      <TooltipProvider>
        <SidebarProvider>
          <SidebarCards ownerId="task-test" enabled>
            <TaskNavigation lists={lists} projects={projects} onNavigate={() => {}} />
          </SidebarCards>
        </SidebarProvider>
      </TooltipProvider>
    </MemoryRouter>,
  );
  expect(screen.getByRole("link", { current: "page" })).toHaveAccessibleName("Design");
  expect(screen.getByRole("link", { name: "Design" })).toHaveAttribute(
    "aria-description",
    "Recently opened",
  );
  for (const name of ["Work", "Launch"])
    expect(screen.getByRole("link", { name })).toHaveAttribute("aria-description", "Pinned");
  for (const name of ["Inbox", "Reminders"])
    expect(screen.queryByRole("link", { name })).toBeNull();
  expect(screen.getByRole("link", { name: "All Projects" })).toHaveAttribute(
    "href",
    "/tasks?view=projects",
  );
  expect(screen.getByRole("link", { name: "All Lists" })).toHaveAttribute(
    "href",
    "/tasks?view=lists",
  );
  const filter = screen.getByRole("button", { name: "Pinned projects only" });
  await user.click(filter);
  expect(screen.queryByRole("link", { name: "Design" })).toBeNull();
  expect(screen.getByRole("link", { name: "Launch" })).toBeInTheDocument();
  await user.click(filter);
  await user.click(screen.getByRole("button", { name: "Choose icon for Launch" }));
  const home = screen.getByRole("button", { name: "Home" });
  await user.click(home);
  expect(home).toHaveAttribute("aria-pressed", "true");
  await user.keyboard("{Escape}");
  await user.click(screen.getByRole("button", { name: "Projects" }));
  expect(screen.queryByRole("link", { name: "Launch" })).toBeNull();
  expect(screen.getByRole("link", { name: "Work" })).toBeInTheDocument();
  localStorage.clear();
});
