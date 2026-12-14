import type { TaskList, TaskProject, TaskSystemView } from "@personal-os/domain";
import { type ReactNode, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { ActionButton as Button } from "@/components/action-button";
import {
  ArchiveIcon,
  CalendarIcon,
  CheckSquareIcon,
  CircleCheckIcon,
  ClockIcon,
  EditIcon,
  HistoryIcon,
  type Icon,
  InboxIcon,
  ListTodoIcon,
  MoreHorizontalIcon,
  NotificationIcon,
  ProjectIcon,
  TrashIcon,
  XIcon,
} from "@/components/icons";
import { useSidebarCards } from "@/components/sidebar-cards";
import { SidebarCollection } from "@/components/sidebar-collection";
import { SidebarItemMeta } from "@/components/sidebar-item-meta";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from "@/components/ui/sidebar";
import {
  useNavigationSection,
  useNavigationShortcuts,
} from "@/components/workspace-navigation-page";
import { useWorkspacePreferences } from "../workspace-settings/preferences";
import { TaskListDialog } from "./task-list-dialog";
import { getTaskListIcon } from "./task-list-icons";
import { TaskProjectDialog } from "./task-project-dialog";

export const taskViews: Array<{ icon: Icon; label: string; value: TaskSystemView }> = [
  { icon: CalendarIcon, label: "Today", value: "today" },
  { icon: ClockIcon, label: "Upcoming", value: "upcoming" },
  { icon: CalendarIcon, label: "Scheduled", value: "scheduled" },
  { icon: CircleCheckIcon, label: "Completed", value: "completed" },
  { icon: XIcon, label: "Cancelled", value: "cancelled" },
  { icon: TrashIcon, label: "Trash", value: "trash" },
];

export function taskViewFromParams(params: URLSearchParams): TaskSystemView | null {
  const value = params.get("view");
  return taskViews.some((view) => view.value === value) ? (value as TaskSystemView) : null;
}

export function archiveScopeFromParams(params: URLSearchParams) {
  const scope = params.get("archive");
  return scope === "all" || scope === "list" || scope === "project" ? scope : null;
}

export function taskPath(
  current: URLSearchParams,
  selection: {
    list?: string | null;
    project?: string | null;
    view?: TaskSystemView | "all" | "history" | "lists" | "projects";
  },
  preserveTask = false,
) {
  const params = new URLSearchParams();
  for (const key of [
    "q",
    "dueAfter",
    "dueBefore",
    "scheduledAfter",
    "scheduledBefore",
    "lifecycle",
    "kind",
    "status",
    "priority",
    "tag",
    "due",
    "reserved",
    "sort",
    "group",
    "details",
  ]) {
    if (
      (current.get("view") === "lists" ||
        current.get("view") === "projects" ||
        selection.view === "lists" ||
        selection.view === "projects") &&
      key !== "q"
    )
      continue;
    for (const value of current.getAll(key)) {
      if (value) params.append(key, value);
    }
  }
  // In a global view lists and projects are filters. A container or directory
  // navigation changes their meaning, so never carry them into that route.
  const globalView = (view: string | null | undefined) =>
    view === "today" || view === "all" || view === "upcoming";
  if (
    globalView(current.get("view")) &&
    globalView(selection.view) &&
    !selection.list &&
    !selection.project
  ) {
    for (const key of ["list", "project"]) {
      for (const value of current.getAll(key)) if (value) params.append(key, value);
    }
  }
  if (preserveTask && current.get("task")) params.set("task", current.get("task") as string);
  if (selection.view) params.set("view", selection.view);
  if (selection.list) params.set("list", selection.list);
  if (selection.project) params.set("project", selection.project);
  return params.size ? `/tasks?${params}` : "/tasks";
}

export function TaskContainerActions({
  list,
  project,
  lists,
  projects,
  sidebar = false,
}: {
  list: TaskList;
  project?: TaskProject;
  lists: TaskList[];
  projects: TaskProject[];
  sidebar?: boolean;
}) {
  const [dialog, setDialog] = useState<"edit" | "archive" | null>(null);
  const label = `${project?.name ?? list.name} options`;
  const close = () => setDialog(null);
  if (!project && list.kind === "inbox") return null;
  return (
    <>
      {project ? (
        sidebar ? (
          <SidebarMenuAction
            aria-label={`Edit ${project.name}`}
            title={`Edit ${project.name}`}
            onClick={() => setDialog("edit")}
            showOnHover
            className="[@media(hover:none)]:opacity-100"
          >
            <EditIcon aria-hidden="true" />
          </SidebarMenuAction>
        ) : (
          <Button
            aria-label={`Edit ${project.name}`}
            title={`Edit ${project.name}`}
            size="icon-sm"
            variant="ghost"
            onClick={() => setDialog("edit")}
          >
            <EditIcon aria-hidden="true" />
          </Button>
        )
      ) : (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            {sidebar ? (
              <SidebarMenuAction
                aria-label={label}
                title={label}
                className="[@media(hover:none)]:opacity-100"
                showOnHover
              >
                <MoreHorizontalIcon aria-hidden="true" />
              </SidebarMenuAction>
            ) : (
              <Button aria-label={label} title={label} size="icon-sm" variant="ghost">
                <MoreHorizontalIcon aria-hidden="true" />
              </Button>
            )}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuGroup>
              {project || list.kind !== "inbox" ? (
                <DropdownMenuItem onSelect={() => setDialog("edit")}>
                  <EditIcon aria-hidden="true" />
                  {project ? "Manage project" : "Edit list"}
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuGroup>
            {!project && list.kind !== "inbox" ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuItem onSelect={() => setDialog("archive")}>
                    <ArchiveIcon aria-hidden="true" />
                    Archive list
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {dialog === "edit" && project ? (
        <TaskProjectDialog
          close={close}
          listId={list.id}
          lists={lists}
          project={project}
          projects={projects}
        />
      ) : null}
      {(dialog === "edit" && !project) || dialog === "archive" ? (
        <TaskListDialog
          close={close}
          list={list}
          lists={lists}
          archiveOnly={dialog === "archive"}
        />
      ) : null}
    </>
  );
}

function TaskListBranch({
  list,
  count,
  lists,
  projects,
  params,
  selectedListId,
  selectedProjectId,
  onNavigate,
}: {
  list: TaskList;
  count?: number | undefined;
  lists: TaskList[];
  projects: TaskProject[];
  params: URLSearchParams;
  selectedListId: string | null;
  selectedProjectId: string | null;
  onNavigate: () => void;
}) {
  const children = projects.filter((project) => project.listId === list.id);
  const selected = selectedListId === list.id && !selectedProjectId;
  const ListIcon = list.kind === "inbox" ? InboxIcon : getTaskListIcon(list.icon);
  return (
    <SidebarMenuItem>
      <div className="relative flex items-center">
        <SidebarMenuButton
          asChild
          isActive={selected}
          tooltip={list.name}
          className={
            count === undefined
              ? "min-w-0 max-md:h-10"
              : "min-w-0 max-md:h-10 sidebar-item-with-meta"
          }
          data-user-created={list.kind === "standard" ? "true" : undefined}
        >
          <Link
            aria-current={selected ? "page" : undefined}
            onClick={onNavigate}
            to={taskPath(params, { list: list.kind === "inbox" ? null : list.id })}
          >
            <ListIcon
              aria-hidden="true"
              data-list-icon={list.kind === "standard" ? list.icon : undefined}
              weight={selected ? "Filled" : "Outline"}
            />
            <span data-user-content>{list.name}</span>
          </Link>
        </SidebarMenuButton>
        <SidebarItemMeta count={count} label={`${list.name} items`} />
        <TaskContainerActions list={list} lists={lists} projects={projects} sidebar />
      </div>
      {children.length > 0 ? (
        <SidebarMenuSub>
          {children.map((project) => (
            <SidebarMenuSubItem key={project.id} className="group/menu-item">
              <SidebarMenuSubButton
                asChild
                isActive={selectedProjectId === project.id}
                className="pr-8 max-md:h-10"
              >
                <Link
                  aria-current={selectedProjectId === project.id ? "page" : undefined}
                  onClick={onNavigate}
                  to={taskPath(params, { list: list.id, project: project.id })}
                >
                  <ProjectIcon
                    aria-hidden="true"
                    weight={selectedProjectId === project.id ? "Filled" : "Outline"}
                  />
                  <span data-user-content>{project.name}</span>
                </Link>
              </SidebarMenuSubButton>
              <TaskContainerActions
                list={list}
                project={project}
                lists={lists}
                projects={projects}
                sidebar
              />
            </SidebarMenuSubItem>
          ))}
        </SidebarMenuSub>
      ) : null}
    </SidebarMenuItem>
  );
}

export function TaskNavigation({
  lists,
  counts = {},
  projects,
  status,
  onNavigate,
}: {
  lists: TaskList[];
  counts?: Record<string, number | undefined>;
  projects: TaskProject[];
  status?: ReactNode;
  onNavigate: () => void;
}) {
  const pin = useSidebarCards();
  const navigationSection = useNavigationSection();
  const navigationShortcuts = useNavigationShortcuts();
  const [params] = useSearchParams();
  const pathname = useLocation().pathname;
  const decisions = pathname === "/tasks/decisions";
  const messages = pathname === "/tasks/messages";
  const reminders = pathname === "/reminders";
  const rawView = params.get("view");
  const taskPage = !reminders && !decisions && !messages;
  const archive = taskPage && archiveScopeFromParams(params) !== null;
  const selectedView =
    !taskPage || archive
      ? null
      : rawView === "all" || rawView === "history" || rawView === "lists" || rawView === "projects"
        ? rawView
        : rawView === "scheduled"
          ? "all"
          : rawView === "completed" || rawView === "cancelled"
            ? "history"
            : taskViewFromParams(params);
  const selectedProject =
    taskPage && !selectedView && !archive
      ? projects.find((project) => project.id === params.get("project"))
      : undefined;
  const selectedListId =
    !taskPage || selectedView || archive
      ? null
      : (selectedProject?.listId ??
        params.get("list") ??
        lists.find((list) => list.kind === "inbox")?.id ??
        null);
  const pins = useWorkspacePreferences("tasks");
  const parents = pin && new Map(lists.map((list) => [list.id, list]));
  // A destination changes scope, not the user's presentation preferences.
  const taskParams = new URLSearchParams();
  for (const key of ["q", "sort", "group", "details"]) {
    const value = params.get(key);
    if (value) taskParams.set(key, value);
  }
  const renderView = (
    value: TaskSystemView | "all" | "history" | "lists" | "projects" | "archive",
  ) => {
    const view =
      value === "archive"
        ? { icon: ArchiveIcon, label: "Archive" }
        : value === "lists"
          ? { icon: ListTodoIcon, label: "All Lists" }
          : value === "projects"
            ? { icon: ProjectIcon, label: pin ? "All Projects" : "Projects" }
            : value === "all"
              ? { icon: CheckSquareIcon, label: "All" }
              : value === "history"
                ? { icon: HistoryIcon, label: "History" }
                : taskViews.find((candidate) => candidate.value === value);
    if (!view) return null;
    const ViewIcon = view.icon;
    const active = archive ? value === "archive" : selectedView === value;
    return (
      <SidebarMenuItem key={value}>
        <SidebarMenuButton
          asChild
          isActive={active}
          className="max-md:h-10 sidebar-item-with-meta"
          tooltip={view.label}
        >
          <Link
            aria-current={active ? "page" : undefined}
            onClick={onNavigate}
            to={value === "archive" ? "/tasks?archive=all" : taskPath(taskParams, { view: value })}
          >
            <ViewIcon aria-hidden="true" weight={active ? "Filled" : "Outline"} />
            <span>{view.label}</span>
          </Link>
        </SidebarMenuButton>
        <SidebarItemMeta count={counts[value]} label={`${view.label} items`} />
      </SidebarMenuItem>
    );
  };
  const renderList = (list: TaskList) => (
    <TaskListBranch
      key={list.id}
      count={list.kind === "inbox" ? counts.inbox : undefined}
      list={list}
      lists={lists}
      projects={[]}
      params={taskParams}
      selectedListId={selectedListId}
      selectedProjectId={selectedProject?.id ?? null}
      onNavigate={onNavigate}
    />
  );
  return (
    <>
      {pin
        ? pin(
            <>
              {renderView("today")}
              {renderView("all")}
              {renderView("upcoming")}
            </>,
            "tasks",
          )
        : (!navigationSection || navigationSection === "views") && (
            <SidebarGroup>
              <SidebarGroupLabel>Views</SidebarGroupLabel>
              <SidebarGroupContent>
                <nav aria-label="Task views">
                  <SidebarMenu>
                    {lists.filter((list) => list.kind === "inbox").map(renderList)}
                    {!navigationShortcuts.includes("today") && renderView("today")}
                    {renderView("upcoming")}
                    {renderView("all")}
                    {renderView("lists")}
                    {renderView("projects")}
                    <SidebarMenuItem>
                      <SidebarMenuButton asChild isActive={reminders} tooltip="Reminders">
                        <Link
                          to="/reminders"
                          aria-current={reminders ? "page" : undefined}
                          onClick={onNavigate}
                        >
                          <NotificationIcon aria-hidden="true" />
                          <span>Reminders</span>
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  </SidebarMenu>
                </nav>
              </SidebarGroupContent>
            </SidebarGroup>
          )}
      {pin ? (
        <>
          {status}
          <SidebarCollection
            kind="projects"
            selected={selectedProject?.id ?? null}
            pinnedIds={pins.data?.preferences.pinnedProjectIds}
            onNavigate={onNavigate}
            items={projects.map((project) => {
              const parent = parents?.get(project.listId);
              return {
                id: project.id,
                label: project.name,
                icon: ProjectIcon,
                to: taskPath(taskParams, { list: project.listId, project: project.id }),
                action: parent && (
                  <TaskContainerActions
                    list={parent}
                    project={project}
                    lists={lists}
                    projects={projects}
                    sidebar
                  />
                ),
              };
            })}
          />
          <SidebarCollection
            kind="lists"
            selected={selectedProject ? null : selectedListId}
            pinnedIds={pins.data?.preferences.pinnedListIds}
            onNavigate={onNavigate}
            items={lists
              .filter((list) => list.kind !== "inbox")
              .map((list) => ({
                id: list.id,
                label: list.name,
                icon: getTaskListIcon(list.icon),
                to: taskPath(taskParams, { list: list.id }),
                action: (
                  <TaskContainerActions list={list} lists={lists} projects={projects} sidebar />
                ),
              }))}
          />
        </>
      ) : (
        (!navigationSection || navigationSection === "pinned") && (
          <SidebarGroup>
            <SidebarGroupLabel>Pinned</SidebarGroupLabel>
            <SidebarGroupContent>
              {status}
              <nav aria-label="Pinned lists and projects">
                <SidebarMenu>
                  {lists
                    .filter(
                      (list) =>
                        (navigationSection || list.kind !== "inbox") &&
                        pins.data?.preferences.pinnedListIds?.includes(list.id),
                    )
                    .map((list) => (
                      <TaskListBranch
                        key={list.id}
                        list={list}
                        lists={lists}
                        projects={[]}
                        params={taskParams}
                        selectedListId={selectedListId}
                        selectedProjectId={selectedProject?.id ?? null}
                        onNavigate={onNavigate}
                      />
                    ))}
                  {projects
                    .filter((project) =>
                      pins.data?.preferences.pinnedProjectIds?.includes(project.id),
                    )
                    .map((project) => (
                      <SidebarMenuItem key={project.id}>
                        <SidebarMenuButton
                          asChild
                          isActive={selectedProject?.id === project.id}
                          tooltip={project.name}
                        >
                          <Link
                            to={taskPath(taskParams, { list: project.listId, project: project.id })}
                            onClick={onNavigate}
                            aria-current={selectedProject?.id === project.id ? "page" : undefined}
                          >
                            <ProjectIcon aria-hidden="true" />
                            <span data-user-content>{project.name}</span>
                          </Link>
                        </SidebarMenuButton>
                        {lists
                          .filter((list) => list.id === project.listId)
                          .map((list) => (
                            <TaskContainerActions
                              key={list.id}
                              list={list}
                              project={project}
                              lists={lists}
                              projects={projects}
                              sidebar
                            />
                          ))}
                      </SidebarMenuItem>
                    ))}
                </SidebarMenu>
                {pins.isError ? (
                  <p className="sidebar-helper-text px-2 text-xs text-muted-foreground">
                    Couldn’t load pins.
                  </p>
                ) : pins.isSuccess &&
                  !(
                    lists.some((list) => pins.data.preferences.pinnedListIds?.includes(list.id)) ||
                    projects.some((project) =>
                      pins.data.preferences.pinnedProjectIds?.includes(project.id),
                    )
                  ) ? (
                  <p className="sidebar-helper-text px-2 text-xs text-muted-foreground">
                    Pin items from Lists or Projects.
                  </p>
                ) : null}
              </nav>
            </SidebarGroupContent>
          </SidebarGroup>
        )
      )}
      {(!navigationSection || navigationSection === "history") && (
        <SidebarGroup>
          <SidebarGroupLabel>History</SidebarGroupLabel>
          <SidebarGroupContent>
            <nav aria-label="Task history">
              <SidebarMenu>
                {renderView("history")}
                {renderView("trash")}
                {renderView("archive")}
              </SidebarMenu>
            </nav>
          </SidebarGroupContent>
        </SidebarGroup>
      )}
    </>
  );
}
