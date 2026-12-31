import { workspaceApp } from "./workspace-app";

/**
 * Words for a place that is also an app of its own. There the app's name goes without saying, so
 * nohmi's "Mail settings" is "Settings" in Mail.
 */
export const inOwnApp = (workspace: string, own: string, inNohmi: string) =>
  workspaceApp === workspace ? own : inNohmi;
