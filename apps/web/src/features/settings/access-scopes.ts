import type { AccessScope } from "@personal-os/domain";

/** Spec §5.11 names the memory pair with one line; each switch keeps its short verb name. */
export const memoryScopesSummary = "Memory: read and save what nohmi knows about you";
export const memoryScopes: AccessScope[] = ["knowledge:read", "knowledge:write"];
export const scopeLabels: Record<AccessScope, string> = {
  "knowledge:read": "Read memory",
  "knowledge:write": "Save memory",
  "mail:execute":
    "Execute Mail approvals, sending, and settings; with Calendar and Tasks execution, sync or disconnect shared sources when review bypass is enabled",
  "finances:execute":
    "Execute Finance approvals, account changes, and settings when review bypass is enabled",
  "calendar:execute":
    "Change Calendar settings; with Mail and Tasks execution, sync or disconnect shared sources when review bypass is enabled",
  "tasks:execute":
    "Change Tasks settings; with Mail and Calendar execution, sync or disconnect shared sources when review bypass is enabled",
  "texting:execute":
    "Change notification preferences or disconnect the verified Texting destination when review bypass is enabled",
  "today:read": "Read dashboard and manager summaries",
  "today:delegate": "Exchange prompts and replies with workspace specialists",
  "today:publish": "Publish dashboard and manager summaries",
  "audit:read": "Read activity",
  "automations:read": "Read daily brief",
  "automations:write": "Legacy automation access (inactive)",
  "bookmarks:read": "Read X bookmarks",
  "calendar:read": "Read calendar",
  "calendar:write": "Manage calendar",
  "finances:read": "Read sensitive financial accounts and activity",
  "finances:write": "Manage financial records, plans, and reviews",
  "finances:maintain":
    "Maintain Finances: sync providers, reconcile and categorize under approved rules, create durable runs; questions and approvals stay pending",
  "goals:read": "Read goals & motives",
  "goals:write": "Manage goals & motives",
  "notes:read": "Read notes, except private pages",
  "notes:write": "Write notes, except private pages",
  "tracking:read": "Read private ritual responses",
  "tracking:write": "Manage rituals and responses",
  "mail:read": "Read mail",
  "mail:write": "Manage mail",
  "reminders:read": "Read reminders",
  "reminders:write": "Manage reminders",
  "storage:read": "See and open files in cloud storage",
  "storage:write": "Move, rename and trash files in cloud storage",
  "tasks:read": "Read tasks",
  "tasks:write": "Manage tasks",
  "texting:read": "Read text conversation",
  "texting:write": "Send text messages",
};

export const selectableScopes = (Object.keys(scopeLabels) as AccessScope[]).filter(
  (scope) => scope !== "automations:write" && scope !== "tracking:write",
);
