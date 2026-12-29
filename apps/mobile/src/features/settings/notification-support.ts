import { Platform } from "react-native";
import { isDesktopHost } from "../shell/desktop-host";

/** Notifications are managed on the installed device. The browser has no device settings. */
export function canManageNotifications() {
  return Platform.OS !== "web" || isDesktopHost();
}
