import {
  parseTaskDestination,
  type TaskDestination,
  taskDestinationHref,
} from "../tasks/destination.js";
import { type FamilyParse, href, invalid, isId, readKeys, valid } from "./url.js";

/**
 * Tasks and Reminders destinations.
 * - `record`: the pilot task destination (`tasks/destination.ts`), consumed unchanged. Its
 *   canonical form is `/tasks?task|reminder=<id>`; `/reminders?reminder=` is legacy and the Expo
 *   editor `/task-editor?id&kind` is a screen address.
 * - `container`: a list or project link from search, `/tasks?list=<id>` or `/tasks?project=<id>`,
 *   optionally archived. Canonical archived form: `/tasks?archive=list&list=<id>` (the order the
 *   web Tasks page writes); the search link `?list=<id>&archive=list` is legacy order.
 * - `workspace`: any other Tasks or Reminders view, including the directories. Filters, sort and
 *   lifecycle normalization belong to the workspace URL rules (`canonicalWorkspaceParams`), so the
 *   query is carried exactly as written.
 */
export type TasksDestination =
  | { family: "tasks"; kind: "record"; record: TaskDestination }
  | {
      family: "tasks";
      kind: "container";
      container: "list" | "project";
      id: string;
      archived: boolean;
    }
  | { family: "tasks"; kind: "workspace"; path: TasksWorkspacePath; query: string };

export const tasksWorkspacePaths = [
  "/tasks",
  "/reminders",
  "/tasks/views",
  "/tasks/lists",
  "/tasks/projects",
  "/tasks/habits",
  "/tasks/goals",
] as const;
export type TasksWorkspacePath = (typeof tasksWorkspacePaths)[number];

const recordKeys = ["task", "reminder"];
const destinationKeys = new Set(["task", "reminder", "from", "list", "project"]);

function container(params: URLSearchParams): FamilyParse<TasksDestination> | null {
  const read = readKeys(params, ["list", "project", "archive"]);
  if (read === "unmodeled") return null;
  if (read === "ambiguous") return invalid("ambiguous-parameter");
  const { list, project, archive } = read.one;
  // Exactly one container, and an archive scope that names it.
  if ((list === undefined) === (project === undefined)) return null;
  const kind = list !== undefined ? "list" : "project";
  if (archive !== undefined && archive !== kind) return null;
  const id = (list ?? project) as string;
  if (!isId(id)) return invalid("malformed-id");
  return valid({ family: "tasks", kind: "container", container: kind, id, archived: !!archive });
}

export function parseTasksDestination(
  path: string,
  params: URLSearchParams,
): FamilyParse<TasksDestination> | undefined {
  const editor = path === "/task-editor";
  if (
    editor ||
    ((path === "/tasks" || path === "/reminders") && recordKeys.some((k) => params.has(k)))
  ) {
    const parsed = parseTaskDestination(`${path}?${params}`);
    if (parsed.status === "invalid") return invalid(parsed.reason);
    const result = {
      status: "valid" as const,
      destination: { family: "tasks", kind: "record", record: parsed.destination } as const,
    };
    if (parsed.shape === "native-editor") return { ...result, hold: "screen" };
    // A record opened inside a filtered or sorted view keeps that view where it is written.
    return [...params.keys()].some((key) => !destinationKeys.has(key))
      ? { ...result, hold: "presentation" }
      : result;
  }
  if (path === "/tasks") {
    const parsed = container(params);
    if (parsed) return parsed;
  }
  const workspacePath = tasksWorkspacePaths.find((candidate) => candidate === path);
  if (!workspacePath) return undefined;
  return valid({
    family: "tasks",
    kind: "workspace",
    path: workspacePath,
    query: params.toString(),
  });
}

export function tasksDestinationHref(destination: TasksDestination): string {
  switch (destination.kind) {
    case "record":
      return taskDestinationHref(destination.record);
    case "container":
      return href("/tasks", [
        ["archive", destination.archived ? destination.container : undefined],
        [destination.container, destination.id],
      ]);
    case "workspace":
      return destination.query ? `${destination.path}?${destination.query}` : destination.path;
  }
}
