import type { Workspace } from "@personal-os/domain";

/**
 * Raised on the browser window when the compatibility renderer saves, or may have saved, a
 * workspace's preferences. Expo keeps its own cache in the same window, so it re-reads that
 * workspace's settings instead of showing the earlier choice until its copy goes stale.
 */
export const workspaceSettingsChangedEvent = "personal-os:workspace-settings-changed";

export type WorkspaceSettingsChangedDetail = { workspace: Workspace };

export function isWorkspaceSettingsChangedDetail(
  detail: unknown,
): detail is WorkspaceSettingsChangedDetail {
  return (
    typeof detail === "object" &&
    detail !== null &&
    typeof (detail as { workspace?: unknown }).workspace === "string"
  );
}
