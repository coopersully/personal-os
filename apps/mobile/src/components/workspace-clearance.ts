import { createContext, useContext } from "react";
import { Platform } from "react-native";
import { workspacePages } from "../navigation/workspace-pages";

/** Finances' conversation takes the whole iPhone page, with Back in the header. */
export function hasWorkspaceDock(path: string) {
  if (Platform.OS === "ios" && (path === "/finances/assistant" || path === "/finances/chat"))
    return false;
  // An open page is for writing, and its own bar takes the dock's place.
  if (path === "/notes/page") return false;
  return Object.hasOwn(workspacePages, path.split("/")[1]);
}

export const captureSize = 56;
export const captureGap = 16;

/** Leave pinned message fields unobscured. Other pages scroll under the fade. */
export function dockOverlap(path: string) {
  const page = path.split("/")[2];
  return page === "assistant" || page === "chat" ? 0 : 56;
}

/** The native inset already includes the row and home indicator. */
export function nativePageClearance(path: string, bottom: number) {
  const [, workspace, page] = path.split("/");
  const capture =
    (workspace === "tasks" && page !== "views") ||
    (workspace === "notes" && page !== "trash") ||
    (workspace === "mail" && dockOverlap(path) > 0)
      ? captureSize + captureGap
      : 0;
  return bottom + Math.max(dockOverlap(path), capture);
}

// Keep extra scroll space separate from the safe area so floating controls don't move.
export const WorkspaceClearance = createContext(0);
export function useWorkspaceListPadding() {
  return Math.max(100, useContext(WorkspaceClearance));
}
