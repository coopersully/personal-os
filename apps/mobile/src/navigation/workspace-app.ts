import type { WorkspaceName } from "./workspace-order";

export type WorkspaceApp = Exclude<WorkspaceName, "index">;

/**
 * The workspace this copy of nohmi is, or null for nohmi itself. Mail, Tasks, Calendar, Finances and
 * Notes can each be on the iPhone as an app of their own: the same app, opened on one workspace
 * (scripts/workspace-apps.mjs). Browsers and the Mac are always nohmi itself.
 */
export const workspaceApp: WorkspaceApp | null = null;

/** Opens a place in the main nohmi app. False when it isn't on this device. */
export const openMainApp = async (_path = ""): Promise<boolean> => false;
