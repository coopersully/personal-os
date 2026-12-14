import { isTauri } from "@tauri-apps/api/core";
import { hasGlass } from "@/features/desktop/glass";

export function usesDesktopTitles() {
  return isTauri() || hasGlass();
}

// Qualify ambiguous built-in destinations. User-named lists and projects
// bypass this lookup so their original names stay intact.
const titles: Record<string, Record<string, string>> = {
  tasks: {
    Today: "Today's Tasks",
    Upcoming: "Upcoming Tasks",
    "All Lists": "Task Lists",
    Projects: "Task Projects",
    History: "Task History",
    Archive: "Task Archive",
    Trash: "Task Trash",
    "All tasks": "To Do List",
    history: "Task History",
    pinned: "Pinned Tasks",
  },
  mail: {
    mailboxes: "Mailboxes",
    "Mail agent": "Workspace Automations",
    Unread: "Unread Mail",
    Starred: "Starred Mail",
    Snoozed: "Snoozed Mail",
    Sent: "Sent Mail",
    Drafts: "Mail Drafts",
    "Managed lists": "Managed Mailing Lists",
  },
  finances: {
    money: "Financial Accounts and Spending",
    planning: "Financial Planning",
    manage: "Manage Finances",
    Overview: "My Finances",
    Accounts: "Financial Accounts",
    Chat: "Finances Chat",
    Activity: "Financial Activity",
    Automations: "Workspace Automations",
    Review: "Financial Review",
    "Import history": "Transaction Imports",
  },
  settings: {
    account: "Account Settings",
    personal: "Personal Settings",
    workspaces: "Workspace Settings",
    app: "App Settings",
    Calendar: "Calendar Settings",
    Tasks: "Task Settings",
    Mail: "Mail Settings",
    Finances: "Finance Settings",
    Profile: "Profile Settings",
  },
};

export function desktopPageTitle(owner: string, label: string) {
  if (!usesDesktopTitles()) return label;
  const name = owner.charAt(0).toUpperCase() + owner.slice(1);
  if (/^inbox$/i.test(label)) {
    if (owner === "mail") return "Conversations";
    if (owner === "tasks") return "To Do List";
    return `${name} Inbox`;
  }
  if (label === "Messages" && ["tasks", "mail", "calendar", "finances"].includes(owner))
    return `${name} Messages`;
  if (label === "Needs review") return `${name} Decisions`;
  if (/^views?$/i.test(label)) return `${name} Views`;
  const labels = titles[owner];
  return labels && Object.hasOwn(labels, label) ? (labels[label] ?? label) : label;
}
