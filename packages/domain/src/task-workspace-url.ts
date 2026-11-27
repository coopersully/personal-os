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

export function workspaceQuery(
  params: URLSearchParams,
  inboxId?: string,
): Partial<TaskWorkspaceQuery> {
  const view = workspaceViews.find((value) => value === params.get("view"));
  const projectId = params.get("project");
  const listId = params.get("list") ?? (!view && !projectId ? inboxId : undefined);
  const values: Record<string, unknown> = { view: view ?? "all" };
  for (const key of [...workspaceFilterKeys, "sort", "group"] as const) {
    const value = params.get(key);
    if (value) values[key] = value;
  }
  if (params.get("q")?.trim()) values.query = params.get("q")?.trim();
  if (listId) values.listId = listId;
  if (projectId) values.projectId = projectId;
  // Lists and projects only own tasks. Changing presentation never converts reminders.
  if (listId || projectId) values.kind = "task";
  return values as Partial<TaskWorkspaceQuery>;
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
