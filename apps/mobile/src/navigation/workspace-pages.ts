import type { IconName } from "../components/icons";

// Mobile navigation shares domain data with web, with platform-specific grouping.
export type WorkspacePageDefinition = {
  name: string;
  label: string;
  icon: IconName;
  /** Drawn apart from the tabs, as the round button at the end of the bar. */
  apart?: boolean;
};
export const workspacePages = {
  tasks: [
    { name: "index", label: "to-do", icon: "calendar" },
    { name: "projects", label: "projects", icon: "project" },
    { name: "lists", label: "lists", icon: "views" },
    { name: "views", label: "browse", icon: "grid" },
  ],
  mail: [
    { name: "review", label: "Decisions", icon: "hand" },
    { name: "index", label: "Inbox", icon: "inbox" },
    { name: "chat", label: "Chat", icon: "comment" },
  ],
  finances: [
    { name: "index", label: "overview", icon: "grid" },
    { name: "spending", label: "spending", icon: "receipt" },
    { name: "plan", label: "plan", icon: "target" },
    { name: "accounts", label: "accounts", icon: "wallet" },
    { name: "assistant", label: "ask", icon: "comment", apart: true },
  ],
} as const satisfies Record<string, readonly WorkspacePageDefinition[]>;
export type WorkspaceWithPages = keyof typeof workspacePages;
