import {
  parseTaskDestination,
  type TaskDestination,
  taskDestinationReturnHref,
} from "@personal-os/client-features/tasks";

/** The destination keys `taskEditorRoute` writes into `/task-editor`. */
export type TaskEditorDestinationParams = {
  id?: string;
  kind?: string;
  from?: string;
  list?: string;
  project?: string;
};

/** Re-reads the editor's own route params through the shared destination parser. */
export function taskEditorDestination(params: TaskEditorDestinationParams): TaskDestination | null {
  if (!params.id) return null;
  const search = new URLSearchParams();
  for (const key of ["id", "kind", "from", "list", "project"] as const) {
    const value = params[key];
    if (typeof value === "string") search.set(key, value);
  }
  const parsed = parseTaskDestination(`/task-editor?${search}`);
  return parsed.status === "valid" ? parsed.destination : null;
}

type EditorRouter = {
  canGoBack(): boolean;
  back(): void;
  replace(href: string): void;
};

/**
 * Leaves the record editor. A presented editor closes itself; a pushed one goes back, so the
 * iPhone's native back and Expo web's history both land on the screen that opened it. With no
 * history (a cold deep link or reload) it replaces itself with the destination's origin.
 */
export function leaveTaskEditor(
  router: EditorRouter,
  destination: TaskDestination | null,
  options: { close?: (() => void) | undefined; href?: string } = {},
) {
  if (options.close) return options.close();
  if (router.canGoBack()) return router.back();
  router.replace(options.href ?? (destination ? taskDestinationReturnHref(destination) : "/tasks"));
}
