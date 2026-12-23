import type { IconName } from "../components/icons";

// Mobile navigation shares domain data with web, with platform-specific grouping.
export type WorkspacePageDefinition = { name: string; label: string; icon: IconName };
export const workspacePages = {
  tasks: [
    { name: "index", label: "To-do", icon: "calendar" },
    { name: "lists", label: "Lists & projects", icon: "views" },
    { name: "habits", label: "Habits", icon: "refresh" },
    { name: "goals", label: "Goals", icon: "target" },
  ],
  mail: [
    { name: "review", label: "Decisions", icon: "hand" },
    { name: "index", label: "Inbox", icon: "inbox" },
    { name: "chat", label: "Chat", icon: "comment" },
  ],
  finances: [
    { name: "index", label: "Overview", icon: "grid" },
    { name: "spending", label: "Spending", icon: "receipt" },
    { name: "plan", label: "Plan", icon: "wallet" },
    { name: "accounts", label: "Accounts", icon: "finances" },
    { name: "assistant", label: "Assistant", icon: "star" },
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
