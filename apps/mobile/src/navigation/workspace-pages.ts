import type { IconName } from "../components/icons";

// Mobile navigation shares domain data with web, with platform-specific grouping.
export type WorkspacePageDefinition = {
  name: string;
  label: string;
  icon: IconName;
  /** On iPhone, the round button above the bar instead of a place in it. */
  apart?: boolean;
  /** Only in the phone app. The browser and the Mac show the same thing another way. */
  phone?: boolean;
};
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
    { name: "sorted", label: "Sorted", icon: "categoryLayers", phone: true },
    { name: "chat", label: "Chat", icon: "comment" },
  ],
  finances: [
    { name: "index", label: "Overview", icon: "grid" },
    { name: "spending", label: "Spending", icon: "receipt" },
    { name: "plan", label: "Plan", icon: "target" },
    { name: "accounts", label: "Accounts", icon: "wallet" },
    { name: "assistant", label: "Ask", icon: "comment", apart: true },
  ],
  notes: [
    { name: "index", label: "Recent", icon: "clock" },
    { name: "pages", label: "Pages", icon: "note" },
    { name: "collections", label: "Collections", icon: "grid" },
  ],
} as const satisfies Record<string, readonly WorkspacePageDefinition[]>;
/** Pages reached from inside another page keep that page selected in the dock and sidebar. */
const parentPages: Record<string, string> = {
  // The browser's address for Decisions.
  "mail/decisions": "review",
  "tasks/habits": "views",
  "tasks/goals": "views",
  "tasks/project": "projects",
  "notes/page": "pages",
  "notes/trash": "pages",
};
/** The page to show as selected for a path such as "/tasks/habits". */
export function selectedPage(path: string) {
  const [, owner, page] = path.split("/");
  return parentPages[`${owner}/${page}`] ?? (page || "index");
}
export type WorkspaceWithPages = keyof typeof workspacePages;
