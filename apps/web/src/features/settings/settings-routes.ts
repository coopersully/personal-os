/** Canonical Settings hierarchy; all navigation and search links use this contract. */
const settingsParents: Record<string, string> = {
  setup: "profile",
  "ritual-morning": "rituals",
  "ritual-evening": "rituals",
  "ritual-history": "rituals",
  "completed-outcomes": "goals",
  "agent-connections": "connections",
  "agent-settings": "connections",
  "workspace-access": "security",
  sessions: "security",
  invitations: "security",
};

export function settingsPath(section: string): string {
  if (section === "ritual-data") section = "rituals";
  if (section === "motives") section = "goals";
  const parent = settingsParents[section];
  const params = new URLSearchParams({ page: parent ?? section });
  if (parent) params.set("subpage", section);
  return `/settings?${params}`;
}
