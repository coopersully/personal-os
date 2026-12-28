import { Platform } from "react-native";
import { leaveConversation } from "../mail/composer-guard";
import { leaveEditor } from "./leave-guard";

/**
 * Runs `proceed` once the open editor and any reply being written agree to be left. A browser page
 * is gone when another takes its place, so everything in the frame around the pages (its lists,
 * bars and menus) moves through this. The iPhone keeps its pages, so nothing there needs asking.
 */
export function leavePage(proceed: () => void) {
  if (Platform.OS === "web") leaveEditor(() => leaveConversation(proceed));
  else proceed();
}
