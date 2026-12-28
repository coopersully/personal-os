import type { WorkspaceName } from "./workspace-order";

let open: WorkspaceName | null = null;
/** The iPhone's workspaces say which one is open, or null while a page above them is. */
export function setOnScreen(workspace: WorkspaceName | null) {
  open = workspace;
}

/** The workspace that shows a read, from its key. Calendar draws the tasks it asks for itself. */
export const readOwner = ([first, second]: readonly unknown[]) =>
  first === "tasks" && second === "calendar" ? "calendar" : first;

/**
 * Whether a read belongs to a workspace that is loaded but not open. Its failure would show on the
 * wrong page, and the read is made again when its workspace is opened.
 */
export function isOffScreen(key: readonly unknown[]) {
  const owner = readOwner(key);
  return (
    open !== null &&
    owner !== open &&
    ["tasks", "mail", "finances", "calendar", "notes"].includes(String(owner))
  );
}
