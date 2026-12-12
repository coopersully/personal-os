import { idSchema } from "@personal-os/domain";

/**
 * Task destination contract (NOH-173): one typed address for a task or reminder record and the
 * view the person opened it from. Renderer-neutral: route adapters turn it into a browser path or
 * an Expo Router href, and back.
 *
 * Supported shapes:
 * - canonical: `/tasks?task=<id>` or `/tasks?reminder=<id>`, with `list`/`project` for a container
 *   origin and `from=today` for the Today dashboard. Other workspace keys (filters, sort, view) are
 *   presentation and are ignored, after legacy lifecycle normalization by the workspace URL rules.
 * - legacy: `/reminders?reminder=<id>`, the older reminders workspace address.
 * - native editor: `/task-editor?id=<id>&kind=task|reminder`, with the same `from`, `list` and
 *   `project` keys. Expo Router serves it on iPhone and in the browser.
 */
export type TaskRecordKind = "task" | "reminder";

export type TaskDestinationOrigin =
  | { view: "today" }
  | { view: "tasks" }
  | { view: "list"; listId: string }
  | { view: "project"; projectId: string; listId?: string };

export type TaskDestination = {
  kind: TaskRecordKind;
  id: string;
  origin: TaskDestinationOrigin;
};

export type TaskDestinationShape = "canonical" | "legacy-reminders" | "native-editor";

export type TaskDestinationInvalidReason =
  /** Another origin, a protocol-relative URL or credentials in the URL. */
  | "foreign-origin"
  /** The path is not one of the supported shapes. */
  | "unsupported-path"
  /** No record id, or an empty one. */
  | "missing-record"
  /** A repeated record key, or both a task and a reminder. */
  | "ambiguous-record"
  /** A record, list or project id that is not a nohmi id. */
  | "malformed-id"
  /** An unknown `from` value, or a repeated origin key. */
  | "malformed-origin";

export type TaskDestinationParseResult =
  | { status: "valid"; destination: TaskDestination; shape: TaskDestinationShape }
  | { status: "invalid"; reason: TaskDestinationInvalidReason };

/** Where a person lands, and the Sonner notice they see, when a destination cannot open. */
export type TaskDestinationRecovery = { href: string; notice: string };

export type TaskEditorRoute = {
  pathname: "/task-editor";
  params: Record<string, string>;
};

const canonicalPath = "/tasks";
const legacyRemindersPath = "/reminders";
const editorPath = "/task-editor";
const placeholderOrigin = "https://nohmi.invalid";

const invalid = (reason: TaskDestinationInvalidReason): TaskDestinationParseResult => ({
  status: "invalid",
  reason,
});
const isId = (value: string) => idSchema.safeParse(value).success;

function resolveUrl(input: string | URL, origin: string): URL | null {
  if (typeof input !== "string") return new URL(input.href);
  // A backslash or control character can turn a path into another host in some URL parsers.
  if (input.includes("\\") || Array.from(input).some((c) => c.charCodeAt(0) < 32)) return null;
  try {
    return new URL(input, origin);
  } catch {
    return null;
  }
}

/** Reads the one value of `key`; `undefined` when absent, `null` when repeated. */
function single(params: URLSearchParams, key: string): string | null | undefined {
  const values = params.getAll(key);
  if (values.length === 0) return undefined;
  return values.length === 1 ? (values[0] as string) : null;
}

function parseOrigin(
  params: URLSearchParams,
  kind: TaskRecordKind,
): TaskDestinationOrigin | TaskDestinationInvalidReason {
  const from = single(params, "from");
  const list = single(params, "list");
  const project = single(params, "project");
  if (from === null || list === null || project === null) return "malformed-origin";
  if (from !== undefined && from !== "today") return "malformed-origin";
  if ((list !== undefined && !isId(list)) || (project !== undefined && !isId(project)))
    return "malformed-id";
  if (from === "today") return list || project ? "malformed-origin" : { view: "today" };
  // Lists and projects only own tasks, so a container never becomes a reminder's origin.
  if (kind === "reminder") return { view: "tasks" };
  if (project)
    return list
      ? { view: "project", projectId: project, listId: list }
      : { view: "project", projectId: project };
  if (list) return { view: "list", listId: list };
  return { view: "tasks" };
}

/**
 * Parses a task destination from a same-origin path or URL. `origin` is the app origin an
 * absolute URL must match; without it only relative paths can be valid.
 */
export function parseTaskDestination(
  input: string | URL,
  options: { origin?: string } = {},
): TaskDestinationParseResult {
  const base = options.origin ?? placeholderOrigin;
  const url = resolveUrl(input, base);
  if (!url || url.origin !== new URL(base).origin || url.username || url.password)
    return invalid("foreign-origin");
  let end = url.pathname.length;
  while (end > 0 && url.pathname.charCodeAt(end - 1) === 47) end -= 1;
  const path = url.pathname.slice(0, end) || "/";
  const params = url.searchParams;
  let kind: TaskRecordKind;
  let id: string | null | undefined;
  let shape: TaskDestinationShape;
  if (path === editorPath) {
    shape = "native-editor";
    const kindValue = single(params, "kind");
    if (kindValue === null) return invalid("ambiguous-record");
    if (kindValue !== undefined && kindValue !== "task" && kindValue !== "reminder")
      return invalid("ambiguous-record");
    kind = kindValue ?? "task";
    id = single(params, "id");
  } else if (path === canonicalPath) {
    shape = "canonical";
    const task = single(params, "task");
    const reminder = single(params, "reminder");
    if (task !== undefined && reminder !== undefined) return invalid("ambiguous-record");
    kind = reminder !== undefined ? "reminder" : "task";
    id = reminder !== undefined ? reminder : task;
  } else if (path === legacyRemindersPath) {
    shape = "legacy-reminders";
    if (params.has("task")) return invalid("ambiguous-record");
    kind = "reminder";
    id = single(params, "reminder");
  } else return invalid("unsupported-path");
  if (id === null) return invalid("ambiguous-record");
  if (!id) return invalid("missing-record");
  if (!isId(id)) return invalid("malformed-id");
  const origin = parseOrigin(params, kind);
  if (typeof origin === "string") return invalid(origin);
  return { status: "valid", destination: { kind, id, origin }, shape };
}

function originParams(origin: TaskDestinationOrigin): Array<[string, string]> {
  switch (origin.view) {
    case "today":
      return [["from", "today"]];
    case "list":
      return [["list", origin.listId]];
    case "project":
      return origin.listId
        ? [
            ["list", origin.listId],
            ["project", origin.projectId],
          ]
        : [["project", origin.projectId]];
    default:
      return [];
  }
}

/** Lists and projects only own tasks, so a reminder's container origin is the workspace. */
function effectiveOrigin({ kind, origin }: TaskDestination): TaskDestinationOrigin {
  return kind === "reminder" && (origin.view === "list" || origin.view === "project")
    ? { view: "tasks" }
    : origin;
}

/** The canonical browser path. Always relative, so it stays on the current origin. */
export function taskDestinationHref(destination: TaskDestination): string {
  const params = new URLSearchParams(originParams(effectiveOrigin(destination)));
  params.set(destination.kind, destination.id);
  return `${canonicalPath}?${params}`;
}

/** The Expo Router href for the record editor, on iPhone and in the browser. */
export function taskEditorRoute(
  destination: TaskDestination,
  options: { readOnly?: boolean } = {},
): TaskEditorRoute {
  const params: Record<string, string> = { id: destination.id, kind: destination.kind };
  for (const [key, value] of originParams(effectiveOrigin(destination))) params[key] = value;
  if (options.readOnly !== undefined) params.readOnly = options.readOnly ? "1" : "0";
  return { pathname: editorPath, params };
}

/** Where returning from the record goes when there is no history to go back through. */
export function taskDestinationReturnHref(destination: TaskDestination): string {
  const origin = effectiveOrigin(destination);
  if (origin.view === "today") return "/today";
  if (origin.view === "tasks") return canonicalPath;
  return `${canonicalPath}?${new URLSearchParams(originParams(origin))}`;
}

/**
 * The defined result for a destination whose record could not be read. 404 and 410 (deleted or
 * unknown) and 403 (no longer accessible) recover to the origin with a notice; any other failure
 * returns null so the caller keeps its retry state.
 */
export function staleTaskDestinationRecovery(
  destination: TaskDestination,
  status: number | undefined,
): TaskDestinationRecovery | null {
  if (status !== 403 && status !== 404 && status !== 410) return null;
  return {
    href: taskDestinationReturnHref(destination),
    notice: `This ${destination.kind} is no longer available.`,
  };
}

/** The defined result for input that is not a valid task destination. */
export const invalidTaskDestinationRecovery: TaskDestinationRecovery = {
  href: canonicalPath,
  notice: "This link can’t be opened in nohmi.",
};

/**
 * Re-derives a sign-in return target. Only a relative, same-origin path naming a valid task
 * destination is kept, rewritten to its canonical form; anything else returns null so the
 * sign-in flow uses its own default.
 */
export function taskDestinationReturnTarget(next: string | null | undefined): string | null {
  if (!next?.startsWith("/") || next.startsWith("//")) return null;
  const parsed = parseTaskDestination(next);
  return parsed.status === "valid" ? taskDestinationHref(parsed.destination) : null;
}
