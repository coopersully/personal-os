import { Platform } from "react-native";

/** React Native Web treats every scroll event as a drag, including delayed events from
 * revealing an input. Dismissing the keyboard there blurs whichever field is focused now. */
export function dragDismissMode() {
  return Platform.OS === "web" ? "none" : "on-drag";
}
