import { Platform } from "react-native";
import { workspaceApp } from "../../navigation/workspace-app";
import { isDesktopHost } from "../shell/desktop-host";

/** Notifications are managed on the installed device. The browser has no device settings,
 * and an app that is one workspace has its one switch in its own Settings. */
export function canManageNotifications() {
  return !workspaceApp && (Platform.OS !== "web" || isDesktopHost());
}
