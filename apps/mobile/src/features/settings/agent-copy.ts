import type { AgentAccessWorkItem } from "@personal-os/domain";

const areaLabels: Record<string, string> = {
  today: "Today",
  audit: "Activity",
  automations: "Daily brief",
  bookmarks: "X bookmarks",
  calendar: "Calendar",
  finances: "Finances",
  goals: "Goals & motives",
  knowledge: "Memory",
  mail: "Mail",
  reminders: "Reminders",
  tasks: "Tasks",
  texting: "Texting",
  tracking: "Rituals",
};
export const areaLabel = (area: string) =>
  areaLabels[area] ?? area.charAt(0).toUpperCase() + area.slice(1);

export const workItemKindLabels: Record<AgentAccessWorkItem["kind"], string> = {
  attention: "Attention",
  review: "Review",
};
export const workItemPriorityLabels: Record<AgentAccessWorkItem["priority"], string> = {
  blocked: "Blocked",
  critical: "Critical",
  high: "High",
  low: "Low",
  normal: "Normal",
  person_review: "Needs your review",
};
