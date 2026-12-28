import { type Icon, PanelTopIcon } from "../components/icons.js";
import { workspaceIdentities } from "../components/workspace-identity.js";

export const workspaceIds = ["today", "calendar", "tasks", "mail", "finances"] as const;

export type WorkspaceId = (typeof workspaceIds)[number];

export type WorkspaceDefinition = {
  description: string;
  icon: Icon;
  id: WorkspaceId;
  label: string;
  path: string;
};

export const workspaceDefinitions: WorkspaceDefinition[] = [
  {
    description: "See what matters now and what comes next.",
    icon: PanelTopIcon,
    id: "today",
    label: "Today at a Glance",
    path: "/today",
  },
  { ...workspaceIdentities.calendar, description: "Plan and review your time." },
  { ...workspaceIdentities.tasks, description: "Capture and complete what matters." },
  { ...workspaceIdentities.mail, description: "Read and act on your messages." },
  { ...workspaceIdentities.finances, description: "Understand your money and decisions." },
];
