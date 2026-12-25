/** Pages with the workspace header that are not workspaces themselves. */
export const headerPlaces = {
  memory: { label: "Memory", icon: "memory", path: "/memory" },
  agents: { label: "Agents", icon: "bolt", path: "/settings/agents" },
} as const;
export type HeaderPlace = keyof typeof headerPlaces;
