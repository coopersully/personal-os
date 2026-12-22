import type { IconName } from "../components/icons";

// Mobile navigation shares domain data with web, with platform-specific grouping.
export type WorkspacePageDefinition = { name: string; label: string; icon: IconName };
export const workspacePages = {
  tasks: [
    { name: "index", label: "To-do", icon: "calendar" },
    { name: "projects", label: "Projects", icon: "project" },
    { name: "lists", label: "Lists", icon: "views" },
    { name: "views", label: "Browse", icon: "grid" },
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
export type WorkspaceWithPages = keyof typeof workspacePages;
