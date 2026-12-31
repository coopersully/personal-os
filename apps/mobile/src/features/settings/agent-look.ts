import type { WorkspaceAgentKey } from "@personal-os/domain";
import { rowTone } from "../../components/forms/row-look";
import type { IconName } from "../../components/icons";
import type { useWorkspaceAccess } from "../../navigation/access";
import type { useTheme } from "../../theme";

/** The tile an agent wears wherever it is listed. */
export const agentIcon = (key: WorkspaceAgentKey): IconName =>
  key === "coordinator" ? "memory" : key === "notes" ? "note" : key;
export const agentColor = (key: WorkspaceAgentKey, t: ReturnType<typeof useTheme>) =>
  key === "coordinator" ? rowTone.ink : t[key];

/** An account opens the agents of its own workspaces. Two of them need a whole account. */
export const opensAgent = (
  key: WorkspaceAgentKey,
  access: ReturnType<typeof useWorkspaceAccess>,
) => (key === "coordinator" || key === "notes" ? access.full : access.includes(key));
