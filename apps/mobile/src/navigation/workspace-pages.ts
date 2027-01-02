import type { IconName } from "../components/icons";

// Mobile navigation shares domain data with web, with platform-specific grouping.
export type WorkspacePageDefinition = {
  name: string;
  label: string;
  icon: IconName;
  /** Not always in the bar, so nothing loads it ahead of time. */
  sometimes?: boolean;
};
/** Every workspace's chat is the last page of its bar. */
const chat = { name: "chat", label: "Chat", icon: "comment", sometimes: true } as const;
/** Each workspace's bar, in order. A workspace opens on its first page. */
export const workspacePages = {
  tasks: [
    { name: "index", label: "To-do", icon: "calendar" },
    { name: "projects", label: "Projects", icon: "project" },
    { name: "lists", label: "Lists", icon: "views" },
    { name: "views", label: "Browse", icon: "grid" },
    chat,
  ],
  mail: [
    { name: "overview", label: "Overview", icon: "grid" },
    { name: "index", label: "Inbox", icon: "inbox" },
    chat,
  ],
  finances: [
    { name: "index", label: "Overview", icon: "grid" },
    { name: "spending", label: "Spending", icon: "receipt" },
    { name: "plan", label: "Plan", icon: "target" },
    { name: "accounts", label: "Accounts", icon: "wallet" },
    chat,
  ],
  calendar: [{ name: "index", label: "Calendar", icon: "calendar" }, chat],
  notes: [
    { name: "index", label: "Recent", icon: "clock" },
    { name: "pages", label: "Pages", icon: "note" },
    { name: "collections", label: "Collections", icon: "grid" },
  ],
} as const satisfies Record<string, readonly WorkspacePageDefinition[]>;
/** Pages reached from inside another page keep that page selected in the dock and sidebar. */
const parentPages: Record<string, string> = {
  // Where a link to one decision opens.
  "mail/decisions": "overview",
  // Reviews and what changed open from the chat.
  "finances/assistant": "chat",
  "tasks/habits": "views",
  "tasks/goals": "views",
  "tasks/project": "projects",
  "notes/page": "pages",
  "notes/templates": "pages",
  "notes/trash": "pages",
  "notes/import": "pages",
};
/** The page to show as selected for a path such as "/tasks/habits". */
export function selectedPage(path: string) {
  const [, owner, page] = path.split("/");
  return parentPages[`${owner}/${page}`] ?? (page || "index");
}
export type WorkspaceWithPages = keyof typeof workspacePages;

/** The address a workspace opens on. */
export function workspaceHome(id: string) {
  if (id === "index") return "/";
  const pages: readonly WorkspacePageDefinition[] =
    id in workspacePages ? workspacePages[id as WorkspaceWithPages] : [];
  const first = pages[0]?.name ?? "index";
  return first === "index" ? `/${id}` : `/${id}/${first}`;
}

/** Which way the bar goes from one page to another: 1 to the right, -1 to the left, and 0 if neither. */
export function wayBetween(workspace: WorkspaceWithPages, from: string | null, to: string | null) {
  const place = (page: string | null) =>
    workspacePages[workspace].findIndex(({ name }) => name === page);
  return place(from) < 0 || place(to) < 0 ? 0 : Math.sign(place(to) - place(from));
}

/** Whether going from one path to another moves along the bar of one workspace. */
export function slidesBetween(from: string, to: string) {
  const [workspace, other] = [from, to].map((path) => path.split("/")[1] ?? "");
  return (
    !!workspace &&
    workspace === other &&
    workspace in workspacePages &&
    wayBetween(workspace as WorkspaceWithPages, selectedPage(from), selectedPage(to)) !== 0
  );
}
