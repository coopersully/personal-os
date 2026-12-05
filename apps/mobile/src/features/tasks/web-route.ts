import { parseTaskDestination } from "@personal-os/client-features/tasks";
import {
  canonicalWorkspaceParams,
  idSchema,
  taskWorkspaceQuerySchema,
  workspaceFilterKeys,
  workspaceQuery,
  workspaceViews,
} from "@personal-os/domain";

const keys = new Set<string>([
  ...workspaceFilterKeys,
  "q",
  "sort",
  "group",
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
  if (["/tasks/views", "/tasks/lists", "/tasks/projects"].includes(pathname))
    return !String(search).replace(/^\?/, "");
  if (pathname !== "/tasks" && pathname !== "/reminders") return false;
  const p = canonicalWorkspaceParams(new URLSearchParams(search), pathname === "/reminders");
  if ([...p.keys()].some((k) => !keys.has(k))) return false;
  if (p.has("archive") && p.get("archive") !== "all") return false;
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
  for (const field of ["task", "reminder", "project", "list"])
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
  const query = workspaceQuery(params);
  return {
    params,
    selected,
    kind,
    directory,
    view,
    project,
    list,
    query,
  };
}
