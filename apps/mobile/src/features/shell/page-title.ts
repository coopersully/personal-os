import { parseMailDestination } from "@personal-os/client-features/navigation";
import { scopeTitle } from "../mail/logic";

/**
 * The one page title the wide shell shows above the content (NOH-300, from PR 562's workspace
 * switching contract). Browsers use the page's own name; the Mac app qualifies shared names such
 * as Inbox or Chat with their workspace, so the window never needs a breadcrumb trail.
 */
const pageNames: Record<string, Record<string, string>> = {
  tasks: {
    index: "To-do",
    progress: "Progress",
    projects: "Projects",
    lists: "Lists",
    views: "Browse",
    habits: "Habits",
    goals: "Goals",
    chat: "Chat",
  },
  calendar: { index: "Calendar", progress: "Progress", chat: "Chat" },
  mail: {
    index: "Inbox",
    progress: "Progress",
    overview: "Overview",
    chat: "Chat",
    compose: "Compose",
    mailboxes: "Mailboxes",
  },
  finances: {
    index: "Overview",
    progress: "Progress",
    spending: "Spending",
    plan: "Plan",
    accounts: "Accounts",
    assistant: "Assistant",
    transactions: "Transactions",
    money: "Money",
    planning: "Planning",
    manage: "Manage",
    chat: "Chat",
    cashflow: "Cash flow",
    wealth: "Wealth",
    subscriptions: "Subscriptions",
    automations: "Automations",
    setup: "Financial profile",
  },
  notes: {
    index: "Recent",
    progress: "Progress",
    pages: "Pages",
    collections: "Collections",
    templates: "Templates",
    trash: "Trash",
  },
};

const macNames: Record<string, Record<string, string>> = {
  tasks: {
    index: "To Do List",
    progress: "Tasks Progress",
    projects: "Task Projects",
    lists: "Task Lists",
    views: "Task Views",
    habits: "Habits",
    goals: "Goals",
    chat: "Tasks Chat",
  },
  calendar: { index: "Calendar", progress: "Calendar Progress", chat: "Calendar Chat" },
  mail: {
    index: "Conversations",
    progress: "Mail Progress",
    overview: "Mail Overview",
    chat: "Mail Chat",
    compose: "New Message",
    mailboxes: "Mailboxes",
  },
  finances: {
    index: "My Finances",
    progress: "Finances Progress",
    spending: "Spending",
    plan: "Financial Planning",
    accounts: "Financial Accounts",
    assistant: "Finances Chat",
    transactions: "Transactions",
    money: "Financial Accounts and Spending",
    planning: "Financial Planning",
    manage: "Manage Finances",
    chat: "Finances Chat",
    cashflow: "Cash Flow",
    wealth: "Wealth",
    subscriptions: "Subscriptions",
    automations: "Finances Automations",
    setup: "Financial Profile",
  },
  notes: {
    index: "Recent Notes",
    progress: "Notes Progress",
    pages: "Note Pages",
    collections: "Note Collections",
    trash: "Notes Trash",
  },
};

const workspaceNames: Record<string, string> = {
  today: "Today",
  calendar: "Calendar",
  tasks: "Tasks",
  mail: "Mail",
  finances: "Finances",
  notes: "Notes",
  messages: "Messages",
  settings: "Settings",
  "agent-chat": "Agent Chat",
};

/** Pages outside the workspace tabs that draw no title of their own, named as on the iPhone. */
const standaloneNames: Record<string, string> = {
  "/reviews": "Decisions",
  "/progress": "How it’s going",
  "/calendar/agent": "Calendar agent",
  "/tasks/agent": "Tasks agent",
  "/task-templates": "Templates",
  "/task-preferences": "Task preferences",
  "/mail/managed": "Mail",
};

/** The title for a location, or null where the page draws its own (editors, detail screens). */
export function shellPageTitle(
  path: string,
  mac: boolean,
  params?: URLSearchParams,
): string | null {
  if (path === "/mail" && params) {
    const parsed = parseMailDestination(path, params);
    if (parsed?.status === "valid" && parsed.destination.scope !== "all")
      return scopeTitle({ kind: parsed.destination.scope });
  }
  if (Object.hasOwn(standaloneNames, path)) return standaloneNames[path] as string;
  const [first = "", second] = path.split("/").filter(Boolean);
  const workspace = path === "/" ? "today" : first;
  if (second === "messages" && workspace in workspaceNames)
    return mac ? `${workspaceNames[workspace]} Messages` : "Messages";
  if (second === "decisions" && workspace in workspaceNames)
    return mac ? `${workspaceNames[workspace]} Decisions` : "Decisions";
  const pages = (mac ? macNames : pageNames)[workspace];
  if (pages) {
    const page = second ?? "index";
    return Object.hasOwn(pages, page) ? (pages[page] as string) : null;
  }
  if (second !== undefined && workspace !== "settings") return null;
  return Object.hasOwn(workspaceNames, workspace) ? (workspaceNames[workspace] as string) : null;
}
