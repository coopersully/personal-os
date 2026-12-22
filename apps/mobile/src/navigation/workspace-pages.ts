import type { IconName } from "../components/icons";

// Mobile navigation shares domain data with web, with platform-specific grouping.
export type WorkspacePageDefinition = { name: string; label: string; icon: IconName };
export const workspacePages = {
  tasks: [
    { name: "index", label: "to-do", icon: "calendar" },
    { name: "lists", label: "lists & projects", icon: "views" },
    { name: "habits", label: "habits", icon: "refresh" },
    { name: "goals", label: "goals", icon: "target" },
  ],
  mail: [
    { name: "review", label: "Decisions", icon: "hand" },
    { name: "index", label: "Inbox", icon: "inbox" },
    { name: "chat", label: "Chat", icon: "comment" },
  ],
  finances: [
    { name: "index", label: "overview", icon: "grid" },
    { name: "spending", label: "spending", icon: "receipt" },
    { name: "plan", label: "plan", icon: "wallet" },
    { name: "accounts", label: "accounts", icon: "finances" },
    { name: "assistant", label: "assistant", icon: "star" },
  ],
} as const satisfies Record<string, readonly WorkspacePageDefinition[]>;
/** Pages reached from inside another page keep that page selected in the dock and sidebar. */
const parentPages: Record<string, string> = { "tasks/projects": "lists", "tasks/views": "lists" };
/** The page to show as selected for a path such as "/tasks/projects". */
export function selectedPage(path: string) {
  const [, owner, page] = path.split("/");
  return parentPages[`${owner}/${page}`] ?? (page || "index");
}
export type WorkspaceWithPages = keyof typeof workspacePages;
