export const workspaceOrder = ["index", "tasks", "mail", "finances", "calendar", "notes"] as const;
export type WorkspaceName = (typeof workspaceOrder)[number];

/** Pages whose address starts with a workspace's name but that open above it, from `src/app`. */
const pagesAbove = new Set(
  Object.entries({
    tasks: ["agent", "chat", "decisions", "messages", "plan", "progress"],
    mail: ["decisions", "managed", "messages", "progress"],
    finances: ["decisions", "messages", "months", "payday", "progress"],
    calendar: ["agent", "chat", "decisions", "messages", "progress"],
    notes: ["progress"],
  }).flatMap(([workspace, pages]) => pages.map((page) => `/${workspace}/${page}`)),
);

/** The workspace a path is in, or null for a page above the workspaces. */
export function ownerOf(path: string): WorkspaceName | null {
  if (pagesAbove.has(path)) return null;
  const workspace = path.split("/")[1] || "index";
  return workspaceOrder.find((name) => name === workspace) ?? null;
}
