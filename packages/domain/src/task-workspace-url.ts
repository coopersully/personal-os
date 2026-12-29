import type { TaskList, TaskProject } from "./task-organization.js";
import type { TaskWorkspaceQuery } from "./task-workspace.js";

export const workspaceFilterKeys = [
  "kind",
  "status",
  "priority",
  "tag",
  "due",
  "reserved",
  "dueAfter",
  "dueBefore",
  "scheduledAfter",
  "scheduledBefore",
] as const;
export const workspaceViews = ["all", "today", "upcoming", "history", "trash"] as const;

export function canonicalWorkspaceParams(current: URLSearchParams, reminders = false) {
  const params = new URLSearchParams(current);
  const view = params.get("view");
  if (view === "scheduled") {
    params.set("view", "all");
    params.set("reserved", "scheduled");
    if (!params.has("sort")) params.set("sort", "reserved");
  }
  if (view === "completed" || view === "cancelled") {
    params.set("view", "history");
    params.set("status", view);
  }
  if (params.has("lifecycle")) {
    params.set("status", params.get("lifecycle") as string);
    params.delete("lifecycle");
  }
  if (reminders) {
    if (!params.has("view")) params.set("view", "all");
    params.set("kind", "reminder");
  }
  return params;
}

// Sidebar destinations own view/list/project. Editable filters have separate URL keys so Reset
// and direct links preserve the destination, including an explicitly chosen project or archive.
export const taskFilterKeys = [
  ...workspaceFilterKeys,
  "sort",
  "group",
  "when",
  "filterList",
  "filterProject",
] as const;
function filterField(key: (typeof taskFilterKeys)[number]) {
  if (key === "when") return "view";
  if (key === "filterList") return "listId";
  if (key === "filterProject") return "projectId";
  return key;
}

export function taskViewFilters(params: URLSearchParams): Partial<TaskWorkspaceQuery> {
  const values: Partial<TaskWorkspaceQuery> = {};
  for (const key of taskFilterKeys) {
    const value = params.get(key);
    if (value) Object.assign(values, { [filterField(key)]: value });
  }
  return values;
}

export function withTaskViewFilters(
  current: URLSearchParams,
  filters: Partial<TaskWorkspaceQuery>,
) {
  const next = new URLSearchParams(current);
  const inDestination =
    !next.has("view") || next.has("list") || next.has("project") || next.has("archive");
  for (const key of taskFilterKeys) {
    const value = filters[filterField(key)];
    const scoped =
      (key === "when" && next.get("view") !== "all") ||
      (inDestination && (key === "when" || key === "filterList" || key === "filterProject"));
    if (scoped || !value || (key === "when" && value === "all")) next.delete(key);
    else next.set(key, value);
  }
  return next;
}

export function workspaceQuery(
  params: URLSearchParams,
  inboxId?: string,
): Partial<TaskWorkspaceQuery> {
  const view = workspaceViews.find((value) => value === params.get("view"));
  const projectId = params.get("project");
  const listId = params.get("list") ?? (!view && !projectId ? inboxId : undefined);
  const values: Partial<TaskWorkspaceQuery> = { view: view ?? "all", ...taskViewFilters(params) };
  if (params.get("q")?.trim()) values.query = params.get("q")?.trim();
  if (listId) values.listId = listId;
  if (projectId) values.projectId = projectId;
  // Lists and projects only own tasks. Changing presentation never converts reminders.
  if (values.listId || values.projectId) values.kind = "task";
  return values;
}

export function workspacePath(params: URLSearchParams) {
  return params.size ? `/tasks?${params}` : "/tasks";
}

type ContainerKind = "lists" | "projects" | "archive";
export function containerSort(kind: ContainerKind, params: URLSearchParams) {
  const requested = params.get("containerSort") ?? "updated";
  return kind === "lists" && requested === "target" ? "updated" : requested;
}

export function selectTaskContainers(
  kind: ContainerKind,
  lists: TaskList[],
  projects: TaskProject[],
  params: URLSearchParams,
) {
  const query = (params.get("q") ?? "").trim().toLocaleLowerCase();
  const state = params.get("containerStatus") ?? (kind === "archive" ? "all" : "active");
  const records: Array<TaskList | TaskProject> =
    kind === "archive" ? [...lists, ...projects] : kind === "lists" ? lists : projects;
  return records
    .filter((record) => {
      if (record.deletedAt) return false;
      const project = "listId" in record ? record : undefined;
      const owner = project ? lists.find((list) => list.id === project.listId) : undefined;
      const archived = record.availability === "archived" || owner?.availability === "archived";
      if (owner?.deletedAt) return false;
      if (kind === "archive" && !archived && (!project || project.lifecycle === "open"))
        return false;
      if (state === "active" && (archived || (project && project.lifecycle !== "open")))
        return false;
      if (state === "archived" && !archived) return false;
      if (
        (state === "completed" || state === "cancelled") &&
        (!project || project.lifecycle !== state)
      )
        return false;
      const text = project
        ? [project.name, project.why, project.notes, owner?.name]
        : [record.name, "description" in record ? record.description : ""];
      return text.join(" ").toLocaleLowerCase().includes(query);
    })
    .sort((a, b) => {
      const sort = containerSort(kind, params);
      const order =
        sort === "updated"
          ? b.updatedAt.localeCompare(a.updatedAt)
          : sort === "newest"
            ? b.createdAt.localeCompare(a.createdAt)
            : sort === "target"
              ? (("targetDate" in a ? a.targetDate : null) ?? "9999").localeCompare(
                  ("targetDate" in b ? b.targetDate : null) ?? "9999",
                )
              : a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
      return order || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
    });
}

export function taskDirectoryRecordPath(record: TaskList | TaskProject, owner?: TaskList) {
  const params = new URLSearchParams();
  const type = "listId" in record ? "project" : "list";
  if (owner?.availability === "archived" || record.availability === "archived") {
    params.set("archive", type);
    params.set(type, record.id);
  } else if ("lifecycle" in record && record.lifecycle !== "open") {
    params.set("view", "history");
    params.set("project", record.id);
    params.set("status", record.lifecycle);
  } else if ("listId" in record) {
    params.set("list", record.listId);
    params.set("project", record.id);
  } else if (record.kind !== "inbox") params.set("list", record.id);
  return workspacePath(params);
}
