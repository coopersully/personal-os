import { parseTaskDestination } from "@personal-os/client-features/tasks";
import {
  canonicalWorkspaceParams,
  idSchema,
  taskFilterKeys,
  taskWorkspaceQuerySchema,
  workspaceQuery,
  workspaceViews,
} from "@personal-os/domain";

const keys = new Set<string>([
  ...taskFilterKeys,
  "q",
  "details",
  "view",
  "list",
  "project",
  "task",
  "reminder",
  "from",
  "lifecycle",
  "archive",
  "containerStatus",
  "containerSort",
]);
export function isExpoTaskRoute(pathname: string, search: string | URLSearchParams = ""): boolean {
  if (
    ["/tasks/views", "/tasks/lists", "/tasks/projects", "/tasks/habits", "/tasks/goals"].includes(
      pathname,
    )
  )
    return !String(search).replace(/^\?/, "");
  if (pathname !== "/tasks" && pathname !== "/reminders") return false;
  const p = canonicalWorkspaceParams(new URLSearchParams(search), pathname === "/reminders");
  if ([...p.keys()].some((k) => !keys.has(k))) return false;
  const archive = p.get("archive");
  const when = p.get("when");
  if (when !== null && (p.get("view") !== "all" || !["today", "upcoming", "all"].includes(when)))
    return false;
  if (when !== null || p.has("filterList") || p.has("filterProject")) {
    if (!p.has("view") || p.has("archive") || p.has("list") || p.has("project")) return false;
    if (["filterList", "filterProject", "when"].some((key) => p.getAll(key).length > 1))
      return false;
    if (p.get("kind") === "reminder" && (p.has("filterList") || p.has("filterProject")))
      return false;
  }
  if (archive === "list" || archive === "project") {
    if (pathname !== "/tasks" || !archivedContainerShape(p, archive)) return false;
  } else if (p.has("archive") && archive !== "all") return false;
  if (["lists", "projects"].includes(p.get("view") ?? "") || p.get("archive") === "all")
    return (
      ["all", "active", "archived", "completed", "cancelled"].includes(
        p.get("containerStatus") ?? "active",
      ) && ["updated", "newest", "name", "target"].includes(p.get("containerSort") ?? "updated")
    );
  if (p.has("view") && !workspaceViews.some((v) => v === p.get("view"))) return false;
  // A record link follows the shared destination contract; `from` only qualifies a record.
  if ((p.has("task") || p.has("reminder") || p.has("from")) && !taskDestination(pathname, p))
    return false;
  for (const field of ["task", "reminder", "project", "list", "filterList", "filterProject"])
    if (p.has(field) && !idSchema.safeParse(p.get(field)).success) return false;
  if (
    p.has("details") &&
    !p
      .get("details")
      ?.split(",")
      .every((v) => ["notes", "estimate", "tags", "none"].includes(v))
  )
    return false;
  return taskWorkspaceQuerySchema.safeParse(workspaceQuery(p)).success;
}

/**
 * An archived List, or an archived or finished Project, read-only (`taskDirectoryRecordPath`,
 * workspace search links D-2): `?archive=list&list=<id>` or `?archive=project&project=<id>`.
 * It takes the container's filters, search and a selected `task`; a view, a reminder, a
 * directory key or a repeated key stays with the compatibility renderer.
 */
function archivedContainerShape(p: URLSearchParams, archive: "list" | "project") {
  const excluded = ["view", "reminder", "from", "containerStatus", "containerSort"];
  if (archive === "list") excluded.push("project");
  if (!p.has(archive) || excluded.some((key) => p.has(key))) return false;
  return [...new Set(p.keys())].every((key) => p.getAll(key).length === 1);
}

function taskDestination(pathname: string, params: URLSearchParams) {
  const parsed = parseTaskDestination(`${pathname}?${params}`);
  return parsed.status === "valid" ? parsed.destination : null;
}

export function detailScope(pathname: string, search: string) {
  const params = canonicalWorkspaceParams(new URLSearchParams(search), pathname === "/reminders");
  const project = params.get("project"),
    list = params.get("list"),
    view = params.get("view");
  const destination = taskDestination(pathname, params);
  const selected = destination?.id ?? null;
  const kind = destination?.kind ?? ("task" as const);
  const directory: "lists" | "projects" | "archive" | null =
    params.get("archive") === "all"
      ? ("archive" as const)
      : view === "lists" || view === "projects"
        ? view
        : null;
  const archive = params.get("archive");
  const archived: "list" | "project" | null =
    archive === "list" || archive === "project" ? archive : null;
  const query = workspaceQuery(params);
  return {
    params,
    selected,
    kind,
    directory,
    archived,
    view,
    project,
    list,
    query,
  };
}
