import type { PropsWithChildren } from "react";
import type { WorkspaceApp } from "../../navigation/workspace-app";

export function OwnAppsProvider({ children }: PropsWithChildren) {
  return children;
}
/** The workspaces whose own iPhone app shows their alerts. None anywhere else; null is not known yet. */
export const useOwnApps = (): readonly WorkspaceApp[] | null => [];
export const openOwnAppSettings = (_app: WorkspaceApp): void => {};
